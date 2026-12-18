'use client'

// ── 实体 info 工作台外壳 ─────────────────────────────────────────────────
// 顶部：实体类型页签 / 搜索 / 来源筛选 / 保存状态；左侧：实体列表；右侧：按实体分派的
// 可视化编辑器；底部：保存 / 恢复默认 / 最后更新时间。
//
// 数据流：
//   1. 服务端 page 读上游列表与 entity_infos 覆盖行（用于「仅覆盖」与来源徽标）；
//   2. 选中实体时客户端 fetch /api/game/info/{entity}/{name}，拿到当前生效 info 与 source；
//   3. 草稿只存在本组件，保存前用 validate.ts 再跑一遍同一套校验。
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Icon } from '@iconify/react'
import WkGlyph from '@/components/wk/wk-glyph'
import RestoreChanges, {
    type RestoreChangeGroup,
    type RestoreChangeRow
} from '@/components/admin/restore-changes'
import { deleteEntityInfo, upsertEntityInfo } from '@/lib/actions/entity-infos'
import { useCompactViewport } from '@/lib/use-mobile'
import { setEntityInfoLock } from '@/lib/actions/edit-locks'
import {
    WkBadge,
    WkButton,
    WkConfirm,
    WkDialog,
    WkIconButton,
    WkInput,
    WkLoading,
    WkSegmented,
    WkSpacer,
    wkToast,
    type WkBadgeTone,
    type WkSegmentedOption
} from '@/design'
import { validateEntityInfo } from '@/lib/entity-info/validate'
import type { ToolListEntry } from '@/lib/upstream'
import {
    GAME_ENTITIES,
    type CharacterInfo,
    type EchoInfo,
    type EchoSetInfo,
    type EntityInfo,
    type GameEntity,
    type WeaponInfo
} from '@/lib/upstream/types'
import { timeAgo } from '@/lib/utils/format'
import { diffValues, formatDiffValue } from '@/lib/utils/change-diff'
import EntityInfoCharacterEditor from './entity-info-character'
import EntityInfoEchoEditor from './entity-info-echo'
import EntityInfoEchoSetEditor from './entity-info-echo-set'
import EntityInfoWeaponEditor from './entity-info-weapon'

/** @desc 服务端传下来的覆盖行投影（不传 info，选中时再走 info 接口） */
export interface EntityInfoOverrideRow {
    entity_type: GameEntity
    entity_name: string
    updated_at: string
}

export interface EntityInfoEditorProps {
    lists: Record<GameEntity, ToolListEntry[]>
    versions: Partial<Record<GameEntity, string>>
    listErrors: Partial<Record<GameEntity, string>>
    overrideRows: EntityInfoOverrideRow[]
    icons: Record<GameEntity, Record<string, string>>
    /** @desc 当前账号是否为管理员（管理员可切换条目级锁） */
    isAdmin: boolean
    /** @desc 当前账号是否可保存（全局锁是否放开；条目级锁再单独判定） */
    canEdit: boolean
    /** @desc 实体 info 编辑域是否处于锁定状态（仅用于文案） */
    locked: boolean
    /** @desc 被单独锁定的实体 info（key = `类型/名称`） */
    entityInfoLocks: Record<string, boolean>
    title: string
    /** @desc 图鉴纠错深链带入的初始实体类型（须是合法 GameEntity，否则忽略） */
    initialEntity?: string
    /** @desc 图鉴纠错深链带入的初始实体名 */
    initialName?: string
    /** @desc 单实体专注模式：隐藏实体列表与顶部工具栏，只编辑初始选中的实体 */
    focus?: boolean
}

type SourceFilter = 'all' | 'covered' | 'default'

interface MergedItem extends ToolListEntry {
    /** @desc entity_infos 有行但上游列表没有这个名字 */
    overrideOnly: boolean
}

interface GameInfoResponse {
    entity: GameEntity
    name: string
    version: string
    source: 'upstream' | 'workshop'
    info: EntityInfo
    icon: string
    recommendedWeapons?: string[]
}

type GameInfoFetch = GameInfoResponse & { error?: string }

type OverrideIndex = Record<GameEntity, Record<string, string>>

/** @desc 本次会话内对覆盖索引的增量：string = 保存后的时间戳，null = 已恢复默认 */
type OverrideDelta = Record<GameEntity, Record<string, string | null>>

const TAB_LABELS: Record<GameEntity, string> = {
    character: '角色',
    weapon: '武器',
    echo: '声骸',
    'echo-set': '套装'
}

const TAB_OPTIONS: ReadonlyArray<WkSegmentedOption<GameEntity>> = GAME_ENTITIES.map((entity) => ({
    value: entity,
    label: TAB_LABELS[entity]
}))

const SOURCE_OPTIONS: ReadonlyArray<WkSegmentedOption<SourceFilter>> = [
    { value: 'all', label: '全部' },
    { value: 'covered', label: '已覆盖' },
    { value: 'default', label: '默认' }
]

const INFO_FIELD_LABELS: Record<string, string> = {
    rarity: '稀有度',
    element: '属性',
    weaponType: '武器类型',
    tags: '标签',
    lv90BaseStats: '满级基础属性',
    hp: '生命',
    atk: '攻击',
    def: '防御',
    tuneBreakBoost: '谐度破坏增幅',
    skills: '技能',
    inherentSkills: '固有技能',
    statNodes: '固有属性',
    chains: '共鸣链',
    name: '名称',
    type: '类型',
    desc: '描述',
    values: '倍率',
    damageTypes: '伤害类型',
    damage: '伤害数据',
    cost: 'Cost',
    skill: '声骸技能',
    groups: '合鸣效果',
    bonuses: '套装效果',
    lv90BaseAtk: '满级基础攻击',
    substat: '副属性',
    effect: '效果',
    value: '数值',
    unit: '单位',
    id: 'ID',
    color: '颜色',
    icon: '图标'
}

class UpstreamInfoMissingError extends Error {}

/** @desc 覆盖行 → 按实体分组的时间索引（key 是实体名） */
function buildOverrideIndex(rows: EntityInfoOverrideRow[]): OverrideIndex {
    const index: OverrideIndex = {
        character: {},
        weapon: {},
        echo: {},
        'echo-set': {}
    }
    for (const row of rows) {
        if (!row?.entity_name) continue
        const bucket = index[row.entity_type]
        // 防御历史脏行：entity_type 只可能来自 check 约束，缺桶时直接跳过
        if (!bucket) continue
        bucket[row.entity_name] = row.updated_at
    }
    return index
}

/** @desc 请求当前生效 info（纯取数，不碰 React 状态；effect 与事件处理器共用） */
async function requestInfo(type: GameEntity, name: string): Promise<GameInfoResponse> {
    const response = await fetch(`/api/game/info/${type}/${encodeURIComponent(name)}`, {
        cache: 'no-store'
    })
    const body = (await response.json()) as GameInfoFetch
    if (!response.ok) throw new Error(body.error || `加载失败（HTTP ${response.status}）`)
    return body
}

/** @desc 取上游默认 info，忽略工坊覆盖行；上游没有该实体时抛出 UpstreamInfoMissingError */
async function requestUpstreamInfo(type: GameEntity, name: string): Promise<GameInfoResponse> {
    const response = await fetch(
        `/api/game/info/${type}/${encodeURIComponent(name)}?source=upstream`,
        { cache: 'no-store' }
    )
    const body = (await response.json()) as GameInfoFetch
    if (response.status === 404) throw new UpstreamInfoMissingError(body.error || '上游已无此实体')
    if (!response.ok) throw new Error(body.error || `加载失败（HTTP ${response.status}）`)
    return body
}

function buildEntityRestoreGroups(
    current: EntityInfo,
    upstream: EntityInfo | null,
    hasOverride: boolean,
    hasUnsaved: boolean
): RestoreChangeGroup[] {
    const changes = diffValues(current, upstream ?? {}, { labels: INFO_FIELD_LABELS })
    const rows: RestoreChangeRow[] = changes.map((change) => ({
        label: change.path,
        before: formatDiffValue(change.before),
        after: formatDiffValue(change.after),
        kind: change.kind
    }))
    const groups: RestoreChangeGroup[] = [
        {
            title: upstream ? '内容变化（当前 → 上游默认）' : '覆盖数据（当前 → 删除）',
            rows,
            empty: upstream ? '当前内容与上游默认一致。' : '当前没有可显示的覆盖数据。'
        }
    ]
    if (hasOverride) {
        groups.push({
            title: '工坊覆盖记录',
            rows: [
                {
                    label: '覆盖行',
                    before: '已保存',
                    after: hasUnsaved ? '（删除，未保存改动一并丢弃）' : '（删除）',
                    kind: 'remove'
                }
            ]
        })
    }
    return groups
}

/** @desc 列表行的副标题：用上游列表已有的字段拼，不额外请求 */
function listItemMeta(entity: GameEntity, item: ToolListEntry): string {
    switch (entity) {
        case 'character':
            return [item.star ? `${item.star}★` : '', item.element ?? '', item.weaponType ?? '']
                .filter(Boolean)
                .join(' · ')
        case 'weapon':
            return [item.star ? `${item.star}★` : '', item.weaponType ?? '']
                .filter(Boolean)
                .join(' · ')
        case 'echo':
            return [item.cost !== undefined ? `${item.cost}C` : '', (item.sets ?? []).join(' / ')]
                .filter(Boolean)
                .join(' · ')
        default:
            return item.pieces && item.pieces.length > 0
                ? `${item.pieces.join(' / ')} 件套`
                : ''
    }
}

export default function EntityInfoEditor({
    lists,
    versions,
    listErrors,
    overrideRows,
    icons,
    isAdmin,
    canEdit,
    locked,
    entityInfoLocks,
    title,
    initialEntity,
    initialName,
    focus = false
}: EntityInfoEditorProps) {
    const router = useRouter()
    const [pending, startTransition] = useTransition()

    // 图鉴纠错深链：类型合法则用深链的实体类型与名字，否则回退到默认的第一项
    const linkedType: GameEntity =
        initialEntity && GAME_ENTITIES.includes(initialEntity as GameEntity)
            ? (initialEntity as GameEntity)
            : 'character'
    const fallbackSelected =
        lists[linkedType]?.[0]?.name ??
        overrideRows.find((row) => row.entity_type === linkedType)?.entity_name ??
        null
    const initialSelected = initialName || fallbackSelected

    const [entityType, setEntityType] = useState<GameEntity>(linkedType)
    const compact = useCompactViewport()
    const [toolbarOpen, setToolbarOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
    const [selected, setSelected] = useState<string | null>(initialSelected)

    // 覆盖状态 = 服务端行 + 本次会话增量（保存 / 恢复默认立即反映，不必等整页刷新）
    const [overrideDelta, setOverrideDelta] = useState<OverrideDelta>(() => ({
        character: {},
        weapon: {},
        echo: {},
        'echo-set': {}
    }))
    const overrides = useMemo(() => {
        const index = buildOverrideIndex(overrideRows)
        for (const entity of GAME_ENTITIES) {
            for (const [name, value] of Object.entries(overrideDelta[entity])) {
                if (value === null) delete index[entity][name]
                else index[entity][name] = value
            }
        }
        return index
    }, [overrideRows, overrideDelta])

    const [detail, setDetail] = useState<GameInfoResponse | null>(null)
    const [draft, setDraft] = useState<EntityInfo | null>(null)
    const [baseline, setBaseline] = useState('')
    const [loading, setLoading] = useState(Boolean(initialSelected))
    const [loadError, setLoadError] = useState<string | null>(null)
    const [restoreDialog, setRestoreDialog] = useState<{
        upstream: GameInfoResponse | null
        groups: RestoreChangeGroup[]
        summary: string
        hadOverride: boolean
    } | null>(null)
    const [restoreLoading, setRestoreLoading] = useState(false)
    const [pendingIntent, setPendingIntent] = useState<
        { kind: 'entity'; entity: GameEntity } | { kind: 'select'; name: string } | null
    >(null)

    const merged = useMemo(() => {
        const result = {
            character: [],
            weapon: [],
            echo: [],
            'echo-set': []
        } as Record<GameEntity, MergedItem[]>
        for (const entity of GAME_ENTITIES) {
            const seen = new Set<string>()
            const items: MergedItem[] = []
            for (const item of lists[entity] ?? []) {
                if (!item.name || seen.has(item.name)) continue
                seen.add(item.name)
                items.push({ ...item, overrideOnly: false })
            }
            // 覆盖表里有、上游列表没有的名字也并入（标「仅覆盖」）
            const extras = Object.keys(overrides[entity])
                .filter((name) => !seen.has(name))
                .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
            for (const name of extras) items.push({ name, overrideOnly: true })
            result[entity] = items
        }
        return result
    }, [lists, overrides])

    const visible = useMemo(() => {
        const keyword = search.trim().toLowerCase()
        return merged[entityType].filter((item) => {
            if (keyword && !item.name.toLowerCase().includes(keyword)) return false
            const covered = Boolean(overrides[entityType][item.name])
            if (sourceFilter === 'covered') return covered
            if (sourceFilter === 'default') return !covered
            return true
        })
    }, [merged, entityType, search, sourceFilter, overrides])

    const covered = selected ? Boolean(overrides[entityType][selected]) : false
    const lastUpdated = selected ? overrides[entityType][selected] : undefined
    /** @desc 当前实体是否被条目级锁单独锁定 */
    const currentLocked = Boolean(selected && entityInfoLocks[`${entityType}/${selected}`])
    /** @desc 当前实体是否真正可写：全局放开 + 该实体未被单独锁定（管理员恒可写） */
    const canEditCurrent = isAdmin || (canEdit && !currentLocked)
    /** @desc 条目级锁开关：仅管理员可切换，切换后路由刷新让服务端重新下发锁状态 */
    function onToggleLock() {
        if (!selected || !isAdmin) return
        const next = !currentLocked
        startTransition(async () => {
            const result = await setEntityInfoLock(entityType, selected, next)
            if (result.error) {
                wkToast(result.error, 'error')
                return
            }
            wkToast(next ? '已锁定：该实体仅管理员可编辑' : '已解锁：登录用户可编辑', 'ok')
            window.location.reload()
        })
    }

    const loadSeq = useRef(0)

    /** @desc 把一份 info 装进编辑器（保存按钮 / 重试 / effect 共用） */
    const applyLoaded = useCallback((body: GameInfoResponse) => {
        setDetail(body)
        setDraft(body.info)
        setBaseline(JSON.stringify(body.info))
        setLoadError(null)
        setLoading(false)
    }, [])

    const applyLoadFailed = useCallback((error: unknown) => {
        setDetail(null)
        setDraft(null)
        setBaseline('')
        setLoadError(error instanceof Error ? error.message : '加载失败')
        setLoading(false)
    }, [])

    /** @desc 取当前生效 info（source=workshop 为覆盖行，upstream 为默认计算） */
    const loadInfo = useCallback(
        async (type: GameEntity, name: string) => {
            const seq = ++loadSeq.current
            setLoading(true)
            setLoadError(null)
            try {
                const body = await requestInfo(type, name)
                if (seq !== loadSeq.current) return
                applyLoaded(body)
            } catch (error) {
                if (seq !== loadSeq.current) return
                applyLoadFailed(error)
            }
        },
        [applyLoaded, applyLoadFailed]
    )

    // 选中对象变化时取数：effect 内只发起请求，状态更新放在 Promise 回调里
    useEffect(() => {
        if (!selected) return
        let cancelled = false
        const seq = ++loadSeq.current
        requestInfo(entityType, selected)
            .then((body) => {
                if (cancelled || seq !== loadSeq.current) return
                applyLoaded(body)
            })
            .catch((error: unknown) => {
                if (cancelled || seq !== loadSeq.current) return
                applyLoadFailed(error)
            })
        return () => {
            cancelled = true
        }
    }, [entityType, selected, applyLoaded, applyLoadFailed])

    /** @desc 切换对象前清空上一份草稿，避免旧 info 在新实体名下闪一帧 */
    function clearLoaded() {
        setDetail(null)
        setDraft(null)
        setBaseline('')
        setLoadError(null)
    }

    const dirty = Boolean(draft) && JSON.stringify(draft) !== baseline
    const validation = useMemo(
        () => (draft ? validateEntityInfo(entityType, draft) : null),
        [draft, entityType]
    )

    const readOnlyReason = currentLocked
        ? `「${selected ?? ''}」的实体资料已被管理员锁定，仅管理员可修改。`
        : locked
          ? '实体数据编辑当前处于锁定状态，仅管理员可修改。'
          : '当前账号不是管理员，只能查看；保存与恢复默认需要管理员权限。'

    const status = loading
        ? { text: '加载中…', tone: 'default' as WkBadgeTone }
        : loadError
          ? { text: '加载失败', tone: 'danger' as WkBadgeTone }
            : !selected
              ? { text: '未选择实体', tone: 'default' as WkBadgeTone }
              : !canEditCurrent
                ? { text: currentLocked ? '该实体已锁定' : '只读', tone: 'warn' as WkBadgeTone }
                : dirty
                ? { text: '有未保存改动', tone: 'warn' as WkBadgeTone }
                : detail?.source === 'workshop'
                  ? { text: '已覆盖（已保存）', tone: 'ok' as WkBadgeTone }
                  : { text: '上游默认数据', tone: 'default' as WkBadgeTone }

    function applyEntity(next: GameEntity) {
        const first = merged[next][0]?.name ?? null
        setEntityType(next)
        setSearch('')
        setSourceFilter('all')
        setSelected(first)
        setPendingIntent(null)
        clearLoaded()
        setLoading(Boolean(first))
    }

    function selectNow(name: string) {
        setSelected(name)
        setPendingIntent(null)
        clearLoaded()
        setLoading(true)
    }

    function changeEntity(next: GameEntity) {
        if (next === entityType) return
        if (dirty) {
            setPendingIntent({ kind: 'entity', entity: next })
            return
        }
        applyEntity(next)
    }

    function changeSelection(name: string) {
        if (name === selected) return
        if (dirty) {
            setPendingIntent({ kind: 'select', name })
            return
        }
        selectNow(name)
    }

    function confirmPending() {
        if (!pendingIntent) return
        if (pendingIntent.kind === 'entity') applyEntity(pendingIntent.entity)
        else selectNow(pendingIntent.name)
        setPendingIntent(null)
    }

    function onSave() {
        if (!canEditCurrent) {
            wkToast(readOnlyReason, 'error')
            return
        }
        if (!selected || !draft) return

        // 保存前客户端按同一份 schema 校验；服务端 validate.ts 会再校验一次
        const checked = validateEntityInfo(entityType, draft)
        if (!checked.ok) {
            wkToast(checked.error, 'error')
            return
        }

        const name = selected
        startTransition(async () => {
            const result = await upsertEntityInfo({
                entityType,
                entityName: name,
                info: checked.info
            })
            if (result.error) {
                wkToast(result.error, 'error')
                return
            }
            setBaseline(JSON.stringify(draft))
            setOverrideDelta((prev) => ({
                ...prev,
                [entityType]: { ...prev[entityType], [name]: new Date().toISOString() }
            }))
            setDetail((prev) => (prev ? { ...prev, source: 'workshop' } : prev))
            wkToast(`已保存「${name}」的覆盖数据`, 'ok')
        })
    }

    async function openRestore() {
        if (!canEditCurrent) {
            wkToast(readOnlyReason, 'error')
            return
        }
        if (!isAdmin || !selected || !draft || restoreLoading) return
        const name = selected
        const type = entityType
        setRestoreLoading(true)
        try {
            let upstream: GameInfoResponse | null = null
            try {
                upstream = await requestUpstreamInfo(type, name)
            } catch (error) {
                if (!(error instanceof UpstreamInfoMissingError)) throw error
            }
            setRestoreDialog({
                upstream,
                groups: buildEntityRestoreGroups(draft, upstream?.info ?? null, covered, dirty),
                summary: upstream
                    ? covered
                        ? '以下内容将从当前工坊覆盖变为上游默认，并删除覆盖行。'
                        : '当前没有工坊覆盖行，将丢弃未保存的改动并恢复上游默认。'
                    : '上游已无该实体；覆盖行与整份覆盖数据将被删除。',
                hadOverride: covered
            })
        } catch (error) {
            wkToast(error instanceof Error ? error.message : '读取上游默认数据失败', 'error')
        } finally {
            setRestoreLoading(false)
        }
    }

    function onRestore() {
        if (!restoreDialog || !selected || !canEditCurrent) return
        const name = selected
        const type = entityType
        const snapshot = restoreDialog
        startTransition(async () => {
            if (snapshot.hadOverride) {
                const result = await deleteEntityInfo(type, name)
                if (result.error) {
                    wkToast(result.error, 'error')
                    return
                }
            }
            setRestoreDialog(null)
            setOverrideDelta((prev) => ({
                ...prev,
                [type]: { ...prev[type], [name]: null }
            }))
            if (!snapshot.upstream) {
                clearLoaded()
                setLoading(false)
                wkToast(`已恢复「${name}」的默认状态：上游已无该实体，覆盖数据已删除`, 'ok')
                if (focus) {
                    router.push('/entity-infos')
                    return
                }
                setSelected(null)
            } else {
                const info = snapshot.upstream.info
                setDetail({ ...snapshot.upstream, source: 'upstream' })
                setDraft(info)
                setBaseline(JSON.stringify(info))
                setLoadError(null)
                setLoading(false)
                wkToast(`已恢复「${name}」的上游默认数据`, 'ok')
            }
            router.refresh()
        })
    }

    const icon = detail?.icon || (selected ? icons[entityType]?.[selected] : '') || ''

    function renderEditor() {
        if (!selected) return <p className="wk-fx-empty">未选择实体</p>
        if (loading) return <WkLoading label={`读取「${selected}」…`} />
        if (loadError) {
            return (
                <div className="wk-fx-inner">
                    <section className="wk-fx-card">
                        <p className="wk-fx-error">{loadError}</p>
                        <div className="wk-fx-card-actions">
                            <WkButton
                                size="sm"
                                onClick={() => void loadInfo(entityType, selected)}
                            >
                                重试
                            </WkButton>
                        </div>
                    </section>
                </div>
            )
        }
        if (!draft) return null

        switch (entityType) {
            case 'character':
                return (
                    <EntityInfoCharacterEditor
                        name={selected}
                        icon={icon}
                        disabled={!canEditCurrent}
                        info={draft as CharacterInfo}
                        onChange={(next) => setDraft(next)}
                    />
                )
            case 'weapon':
                return (
                    <EntityInfoWeaponEditor
                        name={selected}
                        icon={icon}
                        disabled={!canEditCurrent}
                        info={draft as WeaponInfo}
                        onChange={(next) => setDraft(next)}
                    />
                )
            case 'echo':
                return (
                    <EntityInfoEchoEditor
                        name={selected}
                        icon={icon}
                        disabled={!canEditCurrent}
                        info={draft as EchoInfo}
                        onChange={(next) => setDraft(next)}
                    />
                )
            default:
                return (
                    <EntityInfoEchoSetEditor
                        name={selected}
                        icon={icon}
                        disabled={!canEditCurrent}
                        info={draft as EchoSetInfo}
                        onChange={(next) => setDraft(next)}
                    />
                )
        }
    }

    const canOpenRestore =
        isAdmin &&
        canEditCurrent &&
        Boolean(selected) &&
        Boolean(draft) &&
        !restoreLoading &&
        (covered || dirty)

    const restoreConfirm = (
        <WkConfirm
            open={Boolean(restoreDialog)}
            title={
                restoreDialog?.upstream
                    ? `恢复「${selected ?? ''}」的上游默认数据？`
                    : `恢复「${selected ?? ''}」的默认状态？`
            }
            description="此操作不可撤销。请确认以下全部变化："
            confirmLabel="恢复默认"
            busy={pending}
            onClose={() => {
                if (!pending) setRestoreDialog(null)
            }}
            onConfirm={onRestore}
        >
            {restoreDialog && (
                <RestoreChanges summary={restoreDialog.summary} groups={restoreDialog.groups} />
            )}
        </WkConfirm>
    )

    if (focus) {
        return (
            <>
                <div className="wk-fx-shell">
                    <header className="wk-fx-top">
                        <Link
                            href="/entity-infos"
                            className="wk-fx-back"
                            aria-label="返回实体信息"
                            title="返回实体信息"
                        >
                            <WkGlyph name="arrow-left" className="wk-nav-icon" />
                        </Link>
                        <div className="wk-fx-top-main">
                            <h1 className="wk-fx-title">{selected ?? title}</h1>
                        </div>
                        <div className="wk-fx-actions">
                            {!canEditCurrent && selected ? <span className="wk-fx-note">只读</span> : null}
                            {isAdmin && selected ? (
                                <WkIconButton
                                    size="sm"
                                    variant="quiet"
                                    label={currentLocked ? '解锁该实体' : '锁定该实体'}
                                    aria-pressed={currentLocked}
                                    disabled={pending}
                                    onClick={onToggleLock}
                                >
                                    <WkGlyph
                                        name={currentLocked ? 'lock' : 'unlock'}
                                        className="wk-nav-icon"
                                    />
                                </WkIconButton>
                            ) : null}
                            {isAdmin && selected ? (
                                <WkButton
                                    size="sm"
                                    variant="quiet"
                                    disabled={!canOpenRestore || pending}
                                    onClick={() => void openRestore()}
                                >
                                    {restoreLoading ? '读取默认…' : '恢复默认'}
                                </WkButton>
                            ) : null}
                            <WkButton
                                size="sm"
                                variant="primary"
                                disabled={
                                    !canEditCurrent || pending || !selected || !dirty || !validation?.ok
                                }
                                onClick={onSave}
                            >
                                {pending ? '保存中…' : '保存'}
                            </WkButton>
                        </div>
                    </header>

                    <div className="wk-fx-scroll">
                        <div className="wk-fx-inner">
                            {draft && validation && !validation.ok ? (
                                <p className="wk-fx-error">{validation.error}</p>
                            ) : null}
                            {renderEditor()}
                        </div>
                    </div>
                </div>
                {restoreConfirm}
            </>
        )
    }

    const toolbar = <div className="wk-ei-top">                <span className="wk-ei-top-title">{title}</span>
                <span className="wk-ei-seg-wrap">
                    <WkSegmented
                        options={TAB_OPTIONS}
                        value={entityType}
                        onChange={changeEntity}
                        ariaLabel="实体类型"
                    />
                </span>
                <span className="wk-ei-search">
                    <Icon icon="mdi:magnify" width={15} height={15} className="wk-ei-search-icon" aria-hidden="true" />
                    <WkInput
                        className="wk-ei-search-input"
                        value={search}
                        placeholder="搜索实体名"
                        aria-label="搜索实体"
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </span>
                <span className="wk-ei-seg-wrap">
                    <WkSegmented
                        options={SOURCE_OPTIONS}
                        value={sourceFilter}
                        onChange={setSourceFilter}
                        ariaLabel="来源筛选"
                    />
                </span>
                <WkSpacer />
                <WkBadge tone={status.tone}>{status.text}</WkBadge>
                {versions[entityType] ? (
                    <span className="wk-ei-note">版本 {versions[entityType]}</span>
                ) : null}
</div>

    const compactToolbar = (
        <>
            <div className="wk-ei-top wk-ei-top--compact">
                <WkButton
                    type="button"
                    size="sm"
                    variant="quiet"
                    onClick={() => setToolbarOpen(true)}
                    title="编辑工具栏"
                    aria-label="编辑工具栏"
                    leading={<Icon icon="mdi:tune-variant" className="wk-nav-icon" aria-hidden="true" />}
                >
                    工具
                </WkButton>
            </div>
            {toolbarOpen && (
                <WkDialog
                    open
                    onClose={() => setToolbarOpen(false)}
                    title="编辑工具栏"
                    width={520}
                    footer={
                        <WkButton size="sm" variant="quiet" onClick={() => setToolbarOpen(false)}>
                            关闭
                        </WkButton>
                    }
                >
                    <div className="wk-ei-toolbar-dialog">
                        <div className="wk-ei-top">                <span className="wk-ei-top-title">{title}</span>
                <span className="wk-ei-seg-wrap">
                    <WkSegmented
                        options={TAB_OPTIONS}
                        value={entityType}
                        onChange={changeEntity}
                        ariaLabel="实体类型"
                    />
                </span>
                <span className="wk-ei-search">
                    <Icon icon="mdi:magnify" width={15} height={15} className="wk-ei-search-icon" aria-hidden="true" />
                    <WkInput
                        className="wk-ei-search-input"
                        value={search}
                        placeholder="搜索实体名"
                        aria-label="搜索实体"
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </span>
                <span className="wk-ei-seg-wrap">
                    <WkSegmented
                        options={SOURCE_OPTIONS}
                        value={sourceFilter}
                        onChange={setSourceFilter}
                        ariaLabel="来源筛选"
                    />
                </span>
                <WkSpacer />
                <WkBadge tone={status.tone}>{status.text}</WkBadge>
                {versions[entityType] ? (
                    <span className="wk-ei-note">版本 {versions[entityType]}</span>
                ) : null}
</div>
                    </div>
                </WkDialog>
            )}
        </>
    )

    return (
        <div className="wk-ei-shell">
            {!focus && (compact ? compactToolbar : toolbar)}
            <div className={focus ? 'wk-ei-body wk-ei-body--focus' : 'wk-ei-body'}>
                {!focus && (
                <aside className="wk-ei-side" aria-label="实体列表">
                    <div className="wk-ei-side-head">
                        <span className="wk-ei-side-count">
                            {TAB_LABELS[entityType]} · {visible.length}/{merged[entityType].length}
                        </span>
                        <span className="wk-ei-note">
                            已覆盖 {Object.keys(overrides[entityType]).length}
                        </span>
                    </div>
                    {listErrors[entityType] ? (
                        <p className="wk-ei-error-text">
                            上游列表加载失败：{listErrors[entityType]}
                        </p>
                    ) : null}
                    <div className="wk-ei-list" role="listbox" aria-label={`${TAB_LABELS[entityType]}列表`}>
                        {visible.length === 0 ? (
                            <p className="wk-ei-empty-inline">没有匹配的实体。</p>
                        ) : (
                            visible.map((item) => {
                                const itemCovered = Boolean(overrides[entityType][item.name])
                                const active = item.name === selected
                                const itemIcon = icons[entityType]?.[item.name] ?? ''
                                return (
                                    <button
                                        key={item.name}
                                        type="button"
                                        role="option"
                                        aria-selected={active}
                                        className="wk-ei-item"
                                        data-active={active}
                                        onClick={() => changeSelection(item.name)}
                                    >
                                        <span className="wk-ei-item-icon">
                                            {itemIcon ? (
                                                /* eslint-disable-next-line @next/next/no-img-element */
                                                <img src={itemIcon} alt="" loading="lazy" />
                                            ) : (
                                                <Icon icon="mdi:cube-outline" width={16} height={16} aria-hidden="true" />
                                            )}
                                        </span>
                                        <span className="wk-ei-item-main">
                                            <span className="wk-ei-item-name">{item.name}</span>
                                            <span className="wk-ei-item-sub">
                                                {listItemMeta(entityType, item) || '—'}
                                            </span>
                                        </span>
                                        <span className="wk-ei-item-badges">
                                            {item.overrideOnly ? (
                                                <WkBadge tone="warn">仅覆盖</WkBadge>
                                            ) : itemCovered ? (
                                                <WkBadge tone="accent">已覆盖</WkBadge>
                                            ) : (
                                                <WkBadge>默认</WkBadge>
                                            )}
                                        </span>
                                    </button>
                                )
                            })
                        )}
                    </div>
                </aside>
                )}

                <section className="wk-ei-main" aria-label="实体编辑器">
                    <div className="wk-ei-main-scroll">
                        {!canEditCurrent ? (
                            <div className="wk-ei-readonly-banner">
                                <Icon icon="mdi:lock-outline" width={15} height={15} aria-hidden="true" />
                                {readOnlyReason}
                            </div>
                        ) : null}
                        {renderEditor()}
                    </div>

                    <div className="wk-ei-savebar">
                        <WkBadge tone={status.tone}>{status.text}</WkBadge>
                        {isAdmin && selected ? (
                            <button
                                type="button"
                                className="wk-ei-lock-toggle"
                                aria-pressed={currentLocked}
                                title={
                                    currentLocked
                                        ? '解锁该实体（当前仅管理员可编辑）'
                                        : '锁定该实体（仅管理员可编辑）'
                                }
                                disabled={pending}
                                onClick={onToggleLock}
                            >
                                <Icon
                                    icon={currentLocked ? 'mdi:lock-outline' : 'mdi:lock-open-variant-outline'}
                                    width={15}
                                    height={15}
                                    aria-hidden="true"
                                />
                                <span>{currentLocked ? '已锁定' : '锁定'}</span>
                            </button>
                        ) : null}
                        {draft && validation && !validation.ok ? (
                            <span className="wk-ei-error-text">{validation.error}</span>
                        ) : null}
                        <WkSpacer />
                        <span className="wk-ei-note">
                            {selected
                                ? lastUpdated
                                    ? `最后更新：${timeAgo(lastUpdated)}`
                                    : '当前为上游默认数据（未覆盖）'
                                : '未选择实体'}
                        </span>
                        {isAdmin ? (
                            <WkButton
                                size="sm"
                                variant="quiet"
                                disabled={!canOpenRestore || pending}
                                onClick={() => void openRestore()}
                            >
                                {restoreLoading ? '读取默认…' : '恢复默认'}
                            </WkButton>
                        ) : null}
                        <WkButton
                            size="sm"
                            variant="primary"
                            disabled={!canEditCurrent || pending || !selected || !dirty || !validation?.ok}
                            onClick={onSave}
                        >
                            {pending ? '保存中…' : canEditCurrent ? '保存' : '保存（仅管理员）'}
                        </WkButton>
                    </div>
                </section>
            </div>

            <WkConfirm
                open={Boolean(pendingIntent)}
                title="有未保存的改动"
                description="切换实体后，当前编辑内容会丢失。"
                confirmLabel="放弃并切换"
                onClose={() => setPendingIntent(null)}
                onConfirm={confirmPending}
            />
            {restoreConfirm}
        </div>
    )
}
