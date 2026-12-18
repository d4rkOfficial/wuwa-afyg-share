'use client'

import { useEffect, useMemo, useState, useTransition, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { deleteBuffEntity, upsertBuffEntity } from '@/lib/actions/buff-sets'
import { setBuffSetLock } from '@/lib/actions/edit-locks'
import {
    WkButton,
    WkConfirm,
    WkDialog,
    WkDropdown,
    WkField,
    WkIconButton,
    WkInput,
    WkSegmented,
    wkToast
} from '@/design'
import WkGlyph from '@/components/wk/wk-glyph'
import RestoreChanges, {
    type RestoreChangeGroup,
    type RestoreChangeRow
} from '@/components/admin/restore-changes'
import type { SegmentedOption } from '@/ui'
import {
    BUFF_ENTITY_LABELS,
    BUFF_ZONE_MAP,
    ZONE_NO_OVERRIDE_IDS,
    BUFF_ZONE_SECTION_VIEWS,
    BUFF_REF_ZONE_MAP,
    BUFF_ELEMENTS,
    BUFF_DAMAGE_TYPES,
    BUFF_DAMAGE_TYPE_SHORT,
    BUFF_RULE_KIND_LABELS,
    BUFF_ZONE_COMPARE_OPTIONS,
    BUFF_ZONE_COMPARE_OPS,
    BUFF_ENEMY_TYPES,
    CHAIN_MAX,
    REFINE_MAX,
    sanitizeCondition,
    sanitizeZoneCondition,
    isConditionEmpty,
    describeCondition,
    describeZoneConditionBadge,
    slotNameFor
} from '@/lib/consts/buff-zones'
import type {
    BuffCondition,
    BuffEntityType,
    BuffEnemyTypeKind,
    BuffFolderRow,
    BuffRefOwner,
    BuffRule,
    BuffScope,
    BuffSetRow,
    BuffZoneCompareId,
    BuffZoneCompareOp
} from '@/lib/types/db'
import { buffFolderName, buffLeafName, joinBuffPath } from '@/lib/buff-names'
import BuffRefModal from '@/components/admin/buff-ref-modal'

function gcd(a: number, b: number): number {
    a = Math.abs(a)
    b = Math.abs(b)
    while (b) {
        const t = b
        b = a % b
        a = t
    }
    return a
}

// pct → 最简分数（divisor/multiplier），用于引用摘要展示（对齐工具箱）
function simplifyPct(pct: number): { divisor: number; multiplier: number } {
    if (pct === 0) return { divisor: 1, multiplier: 0 }
    const num = Math.round(pct)
    const g = gcd(num, 100)
    return { divisor: 100 / g, multiplier: num / g }
}

/** @desc 实例级条件的参考角色槽位（工坊没有配队上下文，统一按 0 号位描述） */
const LIBRARY_CHAR_IDX = 0

/** @desc 规则区可添加的种类：链/阶走上方快捷按钮，这里只放需要参数的三类 */
const RULE_ADD_KINDS: BuffRule['kind'][] = ['damageNameRegex', 'zoneCompare', 'enemyType']

/** @desc 规则归属两选一：本角色（0）/ 出伤者（-1） */
const RULE_OWNER_OPTIONS: ReadonlyArray<SegmentedOption<'0' | '-1'>> = [
    { value: '0', label: '本角色' },
    { value: '-1', label: '出伤者' }
]

const chainMinOf = (cond: BuffCondition | null | undefined): number | undefined =>
    cond?.chains?.[0]?.min ?? cond?.chain

interface Props {
    initial: {
        entityType: BuffEntityType
        entityName: string
        buffs: BuffSetRow[]
        folders?: BuffFolderRow[]
    }

    isAdmin: boolean
    /** @desc 当前实体是否可编辑（编辑锁开着且该实体未被单独锁定；管理员恒为 true） */
    canEdit?: boolean
    /** @desc 该实体是否被单独锁定（条目级锁）；管理员可以在头部一键切换 */
    locked?: boolean
    /** @deprecated 实体不再整体删除；保留字段兼容旧调用 */
    onEntityDeleted?: () => void
    /** @desc 草稿脏状态变化（上层据此在 sidebar / 标签页上打未保存标记） */
    onDirtyChange?: (dirty: boolean) => void
    /** @desc 保存成功后回调（上层写进底部「输出」面板） */
    onSaved?: (count: number) => void
    /** @desc 页头标题右侧附加控件（例如套装件数下拉） */
    headerExtra?: ReactNode
}

interface ZoneRefRow {
    targetZoneId: string
    pct: string
    threshold?: string
    lower?: string
    upper?: string
    discrete?: boolean
    divisor?: string
    multiplier?: string
    /** @desc 引用归属：本角色（self/owner）/ 出伤者（active） */
    refOwner?: BuffRefOwner
}

interface ZoneRow {
    zoneId: string
    value: string
    override: boolean
    /** @desc 乘区级生效条件（只允许伤害类型 / 伤害属性；链阶由实例级统一把关） */
    condition: BuffCondition | null
    ref?: ZoneRefRow | null
}

interface BuffRow {
    buffName: string
    scope: BuffScope
    exclusive: boolean
    /** @desc 实例级生效条件（链/阶门槛可并存 + rules 规则列表） */
    condition?: BuffCondition | null
    zones: ZoneRow[]
}

/** @desc 乘区条件徽标（伤害类型在前、属性在后，类内 `/`、类间 `·`） */
const zoneConditionBadge = (cond: BuffCondition | null): string => describeZoneConditionBadge(cond)


/** @desc DB 行 → 编辑器行（载入与「脏状态基线」共用同一份映射，避免两侧形状不一致） */
function toBuffRows(rows: BuffSetRow[]): BuffRow[] {
    return rows.map((r) => ({
        buffName: r.buff_name,
        scope: r.scope ?? 'team',
        exclusive: !!r.exclusive,
        condition: sanitizeCondition(r.condition, 'buff') ?? null,
        zones: (r.buff_set ?? []).map((z) => ({
            zoneId: z.zoneId,
            value: String(z.value),
            override: !!z.override,
            condition: sanitizeZoneCondition(z.condition) ?? null,
            ref: z.ref
                ? {
                      targetZoneId: z.ref.targetZoneId,
                      pct: String(z.ref.pct),
                      ...(z.ref.threshold !== undefined ? { threshold: String(z.ref.threshold) } : {}),
                      ...(z.ref.lower !== undefined ? { lower: String(z.ref.lower) } : {}),
                      ...(z.ref.upper !== undefined ? { upper: String(z.ref.upper) } : {}),
                      ...(z.ref.discrete ? { discrete: true } : {}),
                      ...(z.ref.divisor !== undefined ? { divisor: String(z.ref.divisor) } : {}),
                      ...(z.ref.multiplier !== undefined ? { multiplier: String(z.ref.multiplier) } : {}),
                      ...(z.ref.refOwner ? { refOwner: z.ref.refOwner } : {})
                  }
                : null
        }))
    }))
}

const BUFF_SCOPE_TEXT: Record<BuffScope, string> = {
    self: '自己',
    self_except: '队友',
    team: '全队',
    effect_only: '效应'
}

/** @desc 当前草稿 / 已保存内容 → 默认空 Buff 集的完整删除清单 */
function buildBuffRestoreGroups(
    savedRows: BuffSetRow[],
    savedFolders: BuffFolderRow[],
    draftRows: BuffRow[]
): RestoreChangeGroup[] {
    type Entry = { saved?: BuffSetRow; draft?: BuffRow }
    const byName = new Map<string, Entry>()
    for (const row of savedRows) {
        const key = row.buff_name.trim() || '（未命名 Buff）'
        byName.set(key, { saved: row })
    }
    for (const row of draftRows) {
        const key = row.buffName.trim() || '（未命名 Buff）'
        const previous = byName.get(key)
        byName.set(key, { ...previous, draft: row })
    }
    const buffRows: RestoreChangeRow[] = [...byName.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'zh-Hans-CN'))
        .map(([name, entry]) => {
            if (entry.draft) {
                const meta = `${BUFF_SCOPE_TEXT[entry.draft.scope] ?? entry.draft.scope} · ${entry.draft.zones.length} 个乘区`
                return {
                    label: entry.draft.buffName.trim() || '（未命名 Buff）',
                    before: `${meta}${entry.saved ? '' : ' · 未保存'}`,
                    after: '（无）',
                    kind: 'remove' as const
                }
            }
            const saved = entry.saved!
            return {
                label: name,
                before: `${BUFF_SCOPE_TEXT[saved.scope] ?? saved.scope} · ${(saved.buff_set ?? []).length} 个乘区 · 已保存`,
                after: '（无）',
                kind: 'remove' as const
            }
        })

    const folderNames = new Set<string>()
    for (const folder of savedFolders) {
        if (folder.name.trim()) folderNames.add(folder.name.trim())
    }
    for (const row of savedRows) {
        const folder = buffFolderName(row.buff_name).trim()
        if (folder) folderNames.add(folder)
    }
    for (const row of draftRows) {
        const folder = buffFolderName(row.buffName).trim()
        if (folder) folderNames.add(folder)
    }
    const folderRows: RestoreChangeRow[] = [...folderNames]
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
        .map((name) => ({
            label: name,
            before: '分组',
            after: '（无）',
            kind: 'remove' as const
        }))

    const groups: RestoreChangeGroup[] = [
        {
            title: 'Buff 条目',
            rows: buffRows,
            empty: '没有 Buff 条目。'
        }
    ]
    if (folderRows.length > 0) {
        groups.push({ title: '分组', rows: folderRows })
    }
    return groups
}

export default function BuffEntityEditor({
    initial,

    isAdmin,
    canEdit = true,
    locked = false,
    onDirtyChange,
    onSaved,
    headerExtra
}: Props) {
    const router = useRouter()
    const [pending, startTransition] = useTransition()

    const entityType = initial.entityType
    const entityName = initial.entityName
    const [buffs, setBuffs] = useState<BuffRow[]>(() => toBuffRows(initial.buffs))

    const canSave = entityName.trim().length > 0

    /**
     * @desc 未保存判定：当前草稿 vs 载入时快照（两边都走 toBuffRows，形状一致）。
     *  用 JSON 全量比较，避免在几十处 mutation 里手工维护 dirty 标志。
     */
    const baselineSignature = useMemo(() => JSON.stringify(toBuffRows(initial.buffs)), [initial.buffs])
    const currentSignature = useMemo(() => JSON.stringify(buffs), [buffs])
    const dirty = canEdit && currentSignature !== baselineSignature
    useEffect(() => {
        onDirtyChange?.(dirty)
    }, [dirty, onDirtyChange])
    const [confirmRestore, setConfirmRestore] = useState(false)
    const hasRestoreContent =
        buffs.length > 0 || initial.buffs.length > 0 || (initial.folders?.length ?? 0) > 0
    const canRestore = isAdmin && hasRestoreContent
    const restoreGroups = useMemo(
        () =>
            confirmRestore
                ? buildBuffRestoreGroups(initial.buffs, initial.folders ?? [], buffs)
                : [],
        [confirmRestore, initial.buffs, initial.folders, buffs]
    )

    function run(fn: () => Promise<unknown>): Promise<boolean> {
        return new Promise((resolve) => {
            startTransition(async () => {
                const res = await fn()
                const r = res as { error?: string; data?: { saved?: number } } | undefined
                if (r?.error) {
                    wkToast(r.error, 'error')
                    resolve(false)
                } else {
                    router.refresh()
                    resolve(true)
                }
            })
        })
    }

    // ── buff 列表与就地编辑 ──
    // 默认选中第一条：进来就有内容可编辑（窄屏下拉也才不会与状态不一致）
    const [activeBuffIdx, setActiveBuffIdx] = useState<number | null>(buffs.length > 0 ? 0 : null)
    /** @desc 展开行内「乘区条件」面板的乘区下标（同一乘区可有多条，故用下标定位） */
    const [expandedZoneIdx, setExpandedZoneIdx] = useState<number | null>(null)
    /** @desc 「添加乘区」浮层开关：大屏右侧抽屉、小屏二级弹窗，避免常驻右列挤压编辑区 */
    const [zoneAddOpen, setZoneAddOpen] = useState(false)
    const [buffPickerOpen, setBuffPickerOpen] = useState(false)

    const activeBuff = activeBuffIdx !== null ? buffs[activeBuffIdx] : null
    const activeZones = activeBuff?.zones ?? []

    /** @desc 各实体类型可配置的快捷门槛：角色 = 共鸣链、武器 = 精炼（与工具箱一致；两者可并存） */
    const canChain = entityType === 'character'
    const canRefinement = entityType === 'weapon'

    const conditionSummary = (() => {
        const cond = activeBuff?.condition
        if (!cond || isConditionEmpty(cond)) return ''
        return describeCondition(cond, slotNameFor(entityType))
    })()

    const SCOPE_TABS: Array<{ value: BuffScope; label: string }> = [
        { value: 'self', label: '自己' },
        { value: 'self_except', label: '队友' },
        { value: 'team', label: '全队' },
        { value: 'effect_only', label: '效应' }
    ]

    function addBuff() {
        const next = [
            ...buffs,
            { buffName: '', scope: 'team' as BuffScope, exclusive: false, condition: null, zones: [] }
        ]
        setBuffs(next)
        setActiveBuffIdx(next.length - 1)
        setExpandedZoneIdx(null)
    }

    function removeBuffAt(idx: number) {
        setBuffs((prev) => prev.filter((_, i) => i !== idx))
        setActiveBuffIdx((prev) => {
            if (prev === null) return null
            if (prev === idx) return null
            return prev > idx ? prev - 1 : prev
        })
        setExpandedZoneIdx(null)
    }

    function updateActiveBuff(patch: Partial<BuffRow>) {
        if (activeBuffIdx === null) return
        setBuffs((prev) => prev.map((b, i) => (i === activeBuffIdx ? { ...b, ...patch } : b)))
    }

    function setBuffScope(scope: BuffScope) {
        updateActiveBuff({ scope, exclusive: scope === 'effect_only' })
    }

    /**
     * @desc 设置实例级链门槛（再次点击取消）。
     * 链与阶**可以并存**：设置链只改动 chains，不动 refinements。
     */
    function setBuffChain(min: number | null) {
        const cond = { ...(activeBuff?.condition ?? {}) }
        delete cond.chain
        if (min === null) delete cond.chains
        else cond.chains = [{ charIdx: LIBRARY_CHAR_IDX, min }]
        updateActiveBuff({ condition: isConditionEmpty(cond) ? null : cond })
    }

    function setBuffRefinement(min: number | null) {
        const cond = { ...(activeBuff?.condition ?? {}) }
        delete cond.refinement
        if (min === null) delete cond.refinements
        else cond.refinements = [{ charIdx: LIBRARY_CHAR_IDX, min }]
        updateActiveBuff({ condition: isConditionEmpty(cond) ? null : cond })
    }

    function clearBuffCondition() {
        updateActiveBuff({ condition: null })
    }

    // ── Buff 级规则（rules）：伤害名 / 面板数值 / 敌人类型（同类只能有一条）──
    const activeRules = activeBuff?.condition?.rules ?? []

    /** @desc 「添加规则」只给出还没用过的种类 */
    const availableRuleKinds = RULE_ADD_KINDS.filter((kind) => !activeRules.some((rule) => rule.kind === kind))

    function setBuffRules(rules: BuffRule[]) {
        const next: BuffCondition = { ...(activeBuff?.condition ?? {}) }
        if (rules.length > 0) next.rules = rules
        else delete next.rules
        updateActiveBuff({ condition: isConditionEmpty(next) ? null : next })
    }

    function addRule(kind: BuffRule['kind']) {
        if (activeRules.some((rule) => rule.kind === kind)) return
        const rule: BuffRule = (() => {
            switch (kind) {
                case 'damageNameRegex':
                    return { kind, pattern: '' }
                case 'zoneCompare':
                    return { kind, charIdx: -1, zone: 'critRate', op: 'ge', value: 60 }
                case 'enemyType':
                    return { kind, types: ['BOSS'] }
                default:
                    return { kind: 'chain', charIdx: LIBRARY_CHAR_IDX, min: 0 }
            }
        })()
        setBuffRules([...activeRules, rule])
    }

    function patchRuleAt(index: number, patch: Partial<BuffRule>) {
        setBuffRules(activeRules.map((rule, i) => (i === index ? ({ ...rule, ...patch } as BuffRule) : rule)))
    }

    /** @desc 敌人类型多选：最后一类取消时保持不变（至少留一项） */
    function toggleEnemyTypeAt(index: number, kind: BuffEnemyTypeKind) {
        const rule = activeRules[index]
        if (!rule || rule.kind !== 'enemyType') return
        const types = rule.types.includes(kind) ? rule.types.filter((item) => item !== kind) : [...rule.types, kind]
        if (types.length === 0) return
        patchRuleAt(index, { types })
    }

    function removeRuleAt(index: number) {
        setBuffRules(activeRules.filter((_, i) => i !== index))
    }

    /** @desc 添加一条乘区贡献条目（同一乘区可添加多次，各自独立配置） */
    function addZone(zoneId: string) {
        if (activeBuffIdx === null) return
        setBuffs((prev) =>
            prev.map((b, i) =>
                i === activeBuffIdx ? { ...b, zones: [...b.zones, { zoneId, value: '', override: false, condition: null, ref: null }] } : b
            )
        )
        setZoneAddOpen(false)
    }

    /** @desc 「添加乘区」清单内容：统一在一个二级弹窗中挑选 */
    function zoneAddContent() {
        return (
            <div className="wk-fx-inner">
                {BUFF_ZONE_SECTION_VIEWS.map((section) => (
                    <section key={section.title} className="wk-fx-card">
                        <h3 className="wk-fx-card-title">{section.title}</h3>
                        <div className="wk-fx-pick-grid">
                            {section.defs.map((def) => (
                                <button
                                    key={def.id}
                                    type="button"
                                    className="wk-btn wk-btn--sm"
                                    onClick={() => addZone(def.id)}
                                    title={def.label}
                                >
                                    <span>{def.label}</span>
                                </button>
                            ))}
                        </div>
                    </section>
                ))}
            </div>
        )
    }

    /** @desc 按下标移除某个乘区条目 */
    function removeZoneAt(idx: number) {
        if (activeBuffIdx === null) return
        setBuffs((prev) => prev.map((b, i) => (i === activeBuffIdx ? { ...b, zones: b.zones.filter((_, k) => k !== idx) } : b)))
        setExpandedZoneIdx((prev) => (prev === idx ? null : prev))
    }

    function patchZoneAt(idx: number, patch: Partial<ZoneRow>) {
        if (activeBuffIdx === null) return
        setBuffs((prev) =>
            prev.map((b, i) => (i === activeBuffIdx ? { ...b, zones: b.zones.map((z, k) => (k === idx ? { ...z, ...patch } : z)) } : b))
        )
    }

    /** @desc 切换覆盖：extraRatio / 百分比类乘区恒为追加；开启覆盖时清掉同乘区其它条目的覆盖（覆盖唯一） */
    function setZoneOverride(idx: number, override: boolean) {
        if (activeBuffIdx === null) return
        const target = activeZones[idx]
        if (!target) return
        const nextOverride = override && !ZONE_NO_OVERRIDE_IDS.has(target.zoneId)
        setBuffs((prev) =>
            prev.map((b, i) => {
                if (i !== activeBuffIdx) return b
                return {
                    ...b,
                    zones: b.zones.map((z, k) => {
                        if (k === idx) return { ...z, override: nextOverride, ref: nextOverride ? null : z.ref }
                        if (nextOverride && z.zoneId === target.zoneId && z.override) return { ...z, override: false }
                        return z
                    })
                }
            })
        )
    }

    // 乘区级条件的行内面板
    function toggleZoneCondition(idx: number) {
        setExpandedZoneIdx((prev) => (prev === idx ? null : idx))
    }

    function patchZoneCondition(idx: number, part: Partial<BuffCondition>) {
        const current = activeZones[idx]?.condition ?? {}
        const next: BuffCondition = { ...current, ...part }
        const clean = sanitizeZoneCondition(next) ?? null
        patchZoneAt(idx, { condition: clean })
    }

    function toggleZoneConditionDamageType(idx: number, dt: string) {
        const list = activeZones[idx]?.condition?.damageTypes ?? []
        const next = list.includes(dt) ? list.filter((d) => d !== dt) : [...list, dt]
        patchZoneCondition(idx, { damageTypes: next.length ? next : undefined })
    }

    function toggleZoneConditionElement(idx: number, el: string) {
        const list = activeZones[idx]?.condition?.elements ?? []
        const next = list.includes(el) ? list.filter((e) => e !== el) : [...list, el]
        patchZoneCondition(idx, { elements: next.length ? next : undefined })
    }

    // ── 引用配置弹窗（按下标定位，同一乘区可有多条） ──
    const [refTargetIdx, setRefTargetIdx] = useState<number | null>(null)
    const refZone = refTargetIdx !== null ? (activeZones[refTargetIdx] ?? null) : null

    function saveRef(ref: ZoneRefRow | null) {
        if (refTargetIdx === null) return
        patchZoneAt(refTargetIdx, { ref, ...(ref ? { override: false } : {}) })
        setRefTargetIdx(null)
    }

    /**
     * @desc 把编辑中的草稿行转成写入数据库的载荷（「保存」按钮与 AI 的「直接写入」共用）。
     *  非法乘区条目（空 zoneId / 数值非数字）在这一步被剔除，与历史行为一致。
     * @param rows 可选：按这份行数据生成载荷（AI 在同一轮里改了草稿但 React state 可能还没刷新）
     */
    function buildSavePayload(rows: BuffRow[] = buffs) {
        return rows.map((b) => {
            const zones = b.zones
                .map(
                    (z): { zoneId: string; value: number; override?: boolean; condition?: BuffCondition; ref?: unknown } | null => {
                        const n = Number(z.value)
                        if (!z.zoneId || Number.isNaN(n)) return null
                        const condition = sanitizeZoneCondition(z.condition)
                        return {
                            zoneId: z.zoneId,
                            value: n,
                            ...(condition ? { condition } : {}),
                            ...(z.ref
                                ? {
                                      ref: {
                                          targetZoneId: z.ref.targetZoneId,
                                          pct: Number(z.ref.pct) || 0,
                                          ...(z.ref.threshold !== undefined && z.ref.threshold !== ''
                                              ? { threshold: Number(z.ref.threshold) || 0 }
                                              : {}),
                                          ...(z.ref.lower !== undefined && z.ref.lower !== ''
                                              ? { lower: Number(z.ref.lower) || 0 }
                                              : {}),
                                          ...(z.ref.upper !== undefined && z.ref.upper !== ''
                                              ? { upper: Number(z.ref.upper) || 0 }
                                              : {}),
                                          ...(z.ref.discrete ? { discrete: true } : {}),
                                          ...(z.ref.divisor !== undefined && z.ref.divisor !== ''
                                              ? { divisor: Number(z.ref.divisor) || 0 }
                                              : {}),
                                          ...(z.ref.multiplier !== undefined && z.ref.multiplier !== ''
                                              ? { multiplier: Number(z.ref.multiplier) || 0 }
                                              : {}),
                                          ...(z.ref.refOwner ? { refOwner: z.ref.refOwner } : {})
                                      }
                                  }
                                : {}),
                            ...(z.override ? { override: true } : {})
                        }
                    }
                )
                .filter((z): z is { zoneId: string; value: number; override?: boolean; condition?: BuffCondition; ref?: unknown } => z !== null)
            const condition = sanitizeCondition(b.condition, 'buff')
            return {
                buffName: b.buffName,
                scope: b.scope,
                exclusive: b.exclusive,
                ...(condition ? { condition } : {}),
                zones
            }
        })
    }

    function onSave() {
        const name = entityName.trim()
        if (!name) {
            wkToast('请先选择实体名', 'error')
            return
        }
        const payload = buildSavePayload()
        const savedCount = payload.filter((b) => b.zones.length > 0).length
        run(() =>
            upsertBuffEntity({
                entityType,
                entityName: name,
                buffs: payload as Parameters<typeof upsertBuffEntity>[0]['buffs']
            })
        ).then((ok) => {
            if (ok) {
                wkToast(`已保存 ${savedCount} 条 Buff`, 'success')
                onSaved?.(savedCount)
            }
        })
    }


    /**
     * @desc 条目级编辑锁：锁定后这个实体只有管理员能写（全局锁之外的第二道闸）。
     * 只影响「谁能写」，不影响管理员自己；切换后 router.refresh() 让服务端重新下发 buffLocks，
     * 头部图标、标签页小锁、保存按钮的可用性会一起更新。
     */
    function onToggleLock() {
        if (!entityName) return
        const next = !locked
        startTransition(async () => {
            const result = await setBuffSetLock(entityType, entityName, next)
            if (result?.error) {
                wkToast(result.error, 'error')
                return
            }
            wkToast(next ? '已锁定：该实体仅管理员可编辑' : '已解锁：登录用户可编辑', 'ok')
            router.refresh()
        })
    }

    function onRestoreDefault() {
        if (!isAdmin || !canSave) return
        const name = entityName.trim()
        if (!name) return
        startTransition(async () => {
            const result = await deleteBuffEntity(entityType, name)
            if (result.error) {
                wkToast(result.error, 'error')
                return
            }
            setBuffs([])
            setActiveBuffIdx(null)
            setExpandedZoneIdx(null)
            setConfirmRestore(false)
            wkToast(`已恢复「${name}」的默认 Buff 集`, 'success')
            router.refresh()
        })
    }

    // ── AI ──
    // 把 AI 生成的 buffs 应用到列表（数字 → 字符串草稿）
        // 整体替换：用 AI 结果替换整个列表
        // 追加合并：同名覆盖（保持原位置），无同名则追加到末尾
        /**
     * @desc 当前编辑中的 Buff 集 → AI 结构（数字从草稿字符串还原）。
     *
     * 两个用途：AI 面板「润色」的请求体，以及「应用 / 追加」写回列表时的同一口径
     * （写回走 `toBuffRow`，这里只负责反向序列化）。
     */
        /**
     * @desc AI 工具可读写的 Buff 草稿接口。
     *  改草稿的工具（改名 / 改细节 / 增删）直接落到编辑器列表上 —— 管理员看得见、也能继续手改；
     *  「直接写入数据库」走 `saveDraftDirect`（与保存按钮同一条服务端链路 + 管理员确认）。
     */
    const selectedChain = chainMinOf(activeBuff?.condition)
    const selectedRefine =
        activeBuff?.condition?.refinements?.[0]?.min ?? activeBuff?.condition?.refinement
    const buffGroups = (() => {
        const map = new Map<string, Array<{ buff: BuffRow; idx: number }>>()
        buffs.forEach((buff, idx) => {
            const folder = buffFolderName(buff.buffName).trim()
            const list = map.get(folder) ?? []
            list.push({ buff, idx })
            map.set(folder, list)
        })
        return [...map.entries()].sort(([a], [b]) => Number(a === '') - Number(b === ''))
    })()

    return (
        <>
            <div className="wk-fx-shell">
                <header className="wk-fx-top">
                    <Link href="/buff-sets" className="wk-fx-back" aria-label="返回 Buff 集" title="返回 Buff 集">
                        <WkGlyph name="arrow-left" className="wk-nav-icon" />
                    </Link>
                    <div className="wk-fx-top-main">
                        <h1 className="wk-fx-title">{entityName}</h1>
                        {headerExtra}
                    </div>
                    <div className="wk-fx-actions">
                        {isAdmin && (
                            <WkIconButton
                                size="sm"
                                variant="quiet"
                                label={locked ? '解锁该实体' : '锁定该实体'}
                                aria-pressed={locked}
                                disabled={pending}
                                onClick={onToggleLock}
                            >
                                <WkGlyph name={locked ? 'lock' : 'unlock'} className="wk-nav-icon" />
                            </WkIconButton>
                        )}
                        {isAdmin && (
                            <WkButton
                                size="sm"
                                variant="quiet"
                                disabled={pending || !canRestore}
                                onClick={() => setConfirmRestore(true)}
                            >
                                恢复默认
                            </WkButton>
                        )}
                        <WkButton
                            size="sm"
                            variant="primary"
                            onClick={onSave}
                            disabled={pending || !canSave || !canEdit || !dirty}
                        >
                            {pending ? '保存中…' : '保存'}
                        </WkButton>
                    </div>
                </header>

                <div className="wk-buff-workspace">
                    <aside className="wk-buff-side" aria-label="Buff 列表">
                        <div className="wk-buff-side-head">Buff</div>
                        {buffGroups.length === 0 ? (
                            <p className="wk-fx-empty">暂无 Buff</p>
                        ) : (
                            buffGroups.map(([folder, items]) => (
                                <div key={folder || '__root'} className="wk-buff-side-group">
                                    <div className="wk-buff-side-folder">{folder || '未归组'}</div>
                                    {items.map(({ buff, idx }) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            className="wk-buff-side-item"
                                            aria-pressed={idx === activeBuffIdx}
                                            onClick={() => {
                                                setActiveBuffIdx(idx)
                                                setExpandedZoneIdx(null)
                                            }}
                                        >
                                            {buffLeafName(buff.buffName).trim() || '（未命名）'}
                                        </button>
                                    ))}
                                </div>
                            ))
                        )}
                    </aside>

                    <div className="wk-fx-scroll wk-buff-main">
                    <div className="wk-fx-inner">
                        <section className="wk-fx-card">
                            <div className="wk-fx-card-head">
                                <h2 className="wk-fx-card-title">Buff</h2>
                                <div className="wk-fx-card-actions">
                                    <WkButton
                                        size="sm"
                                        className="wk-mobile-only"
                                        disabled={buffs.length === 0}
                                        title="切换 Buff"
                                        onClick={() => setBuffPickerOpen(true)}
                                    >
                                        切换
                                    </WkButton>
                                    <WkButton
                                        size="sm"
                                        onClick={addBuff}
                                        leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                                    >
                                        新增
                                    </WkButton>
                                    <WkButton
                                        size="sm"
                                        variant="danger"
                                        disabled={!activeBuff}
                                        onClick={() => {
                                            if (activeBuffIdx !== null) removeBuffAt(activeBuffIdx)
                                        }}
                                    >
                                        删除
                                    </WkButton>
                                </div>
                            </div>

                            {activeBuff && (
                                <>
                                    <div className="wk-buff-fields">
                                        <WkField label="组名">
                                            <WkInput
                                                value={buffFolderName(activeBuff.buffName)}
                                                onChange={(e) =>
                                                    updateActiveBuff({
                                                        buffName: joinBuffPath(
                                                            e.target.value,
                                                            buffLeafName(activeBuff.buffName) || '（未命名）'
                                                        )
                                                    })
                                                }
                                            />
                                        </WkField>
                                        <WkField label="Buff 名">
                                            <WkInput
                                                value={buffLeafName(activeBuff.buffName)}
                                                onChange={(e) =>
                                                    updateActiveBuff({
                                                        buffName: joinBuffPath(
                                                            buffFolderName(activeBuff.buffName),
                                                            e.target.value
                                                        )
                                                    })
                                                }
                                            />
                                        </WkField>
                                        <WkField label="作用范围">
                                            <WkSegmented<BuffScope>
                                                ariaLabel="作用范围"
                                                value={activeBuff.scope ?? 'team'}
                                                onChange={setBuffScope}
                                                options={SCOPE_TABS.map((t) => ({
                                                    value: t.value,
                                                    label: t.label
                                                }))}
                                            />
                                        </WkField>
                                    </div>
                                </>
                            )}
                        </section>

                        {activeBuff && (
                            <>
                                <section className="wk-fx-card">
                                    <div className="wk-fx-card-head">
                                        <h2 className="wk-fx-card-title">条件</h2>
                                        <div className="wk-fx-card-actions">
                                            <WkButton
                                                size="sm"
                                                disabled={!conditionSummary}
                                                onClick={clearBuffCondition}
                                            >
                                                清除条件
                                            </WkButton>
                                        </div>
                                    </div>

                                    {(canChain || canRefinement) && (
                                        <div className="wk-fx-grid">
                                            {canChain && (
                                                <WkField label="共鸣链">
                                                    <WkDropdown
                                                        value={selectedChain === undefined ? '' : String(selectedChain)}
                                                        ariaLabel="共鸣链条件"
                                                        onChange={(next) =>
                                                            setBuffChain(next === '' ? null : Number(next))
                                                        }
                                                        options={[
                                                            { value: '', label: '无' },
                                                            ...Array.from(
                                                                { length: CHAIN_MAX + 1 },
                                                                (_, n) => ({
                                                                    value: String(n),
                                                                    label: n === 0 ? '本体' : `${n} 链`
                                                                })
                                                            )
                                                        ]}
                                                    />
                                                </WkField>
                                            )}
                                            {canRefinement && (
                                                <WkField label="精炼">
                                                    <WkDropdown
                                                        value={
                                                            selectedRefine === undefined
                                                                ? ''
                                                                : String(selectedRefine)
                                                        }
                                                        ariaLabel="精炼条件"
                                                        onChange={(next) =>
                                                            setBuffRefinement(
                                                                next === '' ? null : Number(next)
                                                            )
                                                        }
                                                        options={[
                                                            { value: '', label: '无' },
                                                            ...Array.from(
                                                                { length: REFINE_MAX },
                                                                (_, k) => ({
                                                                    value: String(k + 1),
                                                                    label: `${k + 1} 阶`
                                                                })
                                                            )
                                                        ]}
                                                    />
                                                </WkField>
                                            )}
                                        </div>
                                    )}

                                    <div className="wk-fx-card-head">
                                        <h3 className="wk-fx-card-title">规则</h3>
                                        <div className="wk-fx-card-actions">
                                            {availableRuleKinds.map((kind) => (
                                                <WkButton
                                                    key={kind}
                                                    size="sm"
                                                    onClick={() => addRule(kind)}
                                                    leading={
                                                        <WkGlyph name="plus" className="wk-nav-icon" />
                                                    }
                                                >
                                                    {BUFF_RULE_KIND_LABELS[kind]}
                                                </WkButton>
                                            ))}
                                        </div>
                                    </div>

                                    {activeRules.length > 0 && (
                                        <div className="wk-fx-slots">
                                            {activeRules.map((rule, index) => (
                                                <div
                                                    key={`${rule.kind}-${index}`}
                                                    className="wk-fx-rule"
                                                >
                                                    <div className="wk-fx-item-head">
                                                        <span className="wk-fx-item-title">
                                                            {BUFF_RULE_KIND_LABELS[rule.kind]}
                                                        </span>
                                                        <div className="wk-fx-item-actions">
                                                            <WkIconButton
                                                                size="sm"
                                                                variant="danger"
                                                                label="删除规则"
                                                                onClick={() => removeRuleAt(index)}
                                                            >
                                                                <WkGlyph
                                                                    name="close"
                                                                    className="wk-nav-icon"
                                                                />
                                                            </WkIconButton>
                                                        </div>
                                                    </div>

                                                    {rule.kind === 'damageNameRegex' && (
                                                        <WkField label="伤害名正则">
                                                            <WkInput
                                                                value={rule.pattern}
                                                                onChange={(e) =>
                                                                    patchRuleAt(index, {
                                                                        pattern: e.target.value
                                                                    })
                                                                }
                                                            />
                                                        </WkField>
                                                    )}

                                                    {rule.kind === 'zoneCompare' && (
                                                        <>
                                                            <WkSegmented
                                                                ariaLabel="规则归属"
                                                                value={rule.charIdx < 0 ? '-1' : '0'}
                                                                onChange={(next) =>
                                                                    patchRuleAt(index, {
                                                                        charIdx: next === '-1' ? -1 : 0
                                                                    })
                                                                }
                                                                options={RULE_OWNER_OPTIONS}
                                                            />
                                                            <div className="wk-fx-grid">
                                                                <WkField label="面板属性">
                                                                    <WkDropdown
                                                                        value={rule.zone}
                                                                        ariaLabel="面板属性"
                                                                        onChange={(value) =>
                                                                            patchRuleAt(index, {
                                                                                zone: value as BuffZoneCompareId
                                                                            })
                                                                        }
                                                                        options={BUFF_ZONE_COMPARE_OPTIONS.map(
                                                                            (option) => ({
                                                                                value: option.value,
                                                                                label: option.label
                                                                            })
                                                                        )}
                                                                    />
                                                                </WkField>
                                                                <WkField label="比较">
                                                                    <WkDropdown
                                                                        value={rule.op}
                                                                        ariaLabel="比较运算符"
                                                                        onChange={(value) =>
                                                                            patchRuleAt(index, {
                                                                                op: value as BuffZoneCompareOp
                                                                            })
                                                                        }
                                                                        options={BUFF_ZONE_COMPARE_OPS.map(
                                                                            (option) => ({
                                                                                value: option.value,
                                                                                label: option.label
                                                                            })
                                                                        )}
                                                                    />
                                                                </WkField>
                                                                <WkField
                                                                    label={`数值${
                                                                        BUFF_ZONE_COMPARE_OPTIONS.find(
                                                                            (option) =>
                                                                                option.value === rule.zone
                                                                        )?.unit === '%'
                                                                            ? ' %'
                                                                            : ''
                                                                    }`}
                                                                >
                                                                    <WkInput
                                                                        type="number"
                                                                        value={rule.value}
                                                                        onChange={(e) =>
                                                                            patchRuleAt(index, {
                                                                                value:
                                                                                    Number(
                                                                                        e.target.value
                                                                                    ) || 0
                                                                            })
                                                                        }
                                                                        aria-label="比较数值"
                                                                    />
                                                                </WkField>
                                                            </div>
                                                        </>
                                                    )}

                                                    {rule.kind === 'enemyType' && (
                                                        <div className="wk-fx-chip-row">
                                                            {BUFF_ENEMY_TYPES.map((option) => {
                                                                const on = rule.types.includes(option.value)
                                                                return (
                                                                    <button
                                                                        key={option.value}
                                                                        type="button"
                                                                        className="wk-fx-chip"
                                                                        data-on={on}
                                                                        aria-pressed={on}
                                                                        disabled={on && rule.types.length <= 1}
                                                                        onClick={() =>
                                                                            toggleEnemyTypeAt(index, option.value)
                                                                        }
                                                                    >
                                                                        {option.label}
                                                                    </button>
                                                                )
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                <section className="wk-fx-card">
                                    <div className="wk-fx-card-head">
                                        <h2 className="wk-fx-card-title">乘区</h2>
                                        <div className="wk-fx-card-actions">
                                            <WkButton
                                                size="sm"
                                                className="wk-mobile-only"
                                                onClick={() => setZoneAddOpen(true)}
                                                leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                                            >
                                                添加乘区
                                            </WkButton>
                                        </div>
                                    </div>

                                    {activeZones.length > 0 && (
                                        <div className="wk-fx-slots">
                                            {activeZones.map((z, idx) => {
                                                const def = BUFF_ZONE_MAP.get(z.zoneId)
                                                const noOverride = ZONE_NO_OVERRIDE_IDS.has(z.zoneId)
                                                const badge = zoneConditionBadge(z.condition)
                                                const label = def?.label ?? z.zoneId
                                                const refDef = z.ref
                                                    ? BUFF_REF_ZONE_MAP.get(z.ref.targetZoneId)
                                                    : undefined
                                                const refText = z.ref
                                                    ? (() => {
                                                          const th = Number(z.ref.threshold ?? 0)
                                                          const refS = simplifyPct(Number(z.ref.pct))
                                                          const hasThreshold = th !== 0
                                                          const hasLower = z.ref.lower !== undefined
                                                          const hasUpper = z.ref.upper !== undefined
                                                          return `引用 (${refDef?.label ?? '?'}${
                                                              hasThreshold
                                                                  ? ` ${th < 0 ? '+' : '-'} ${Math.abs(th)}${
                                                                        refDef?.unit === '%' ? '%' : ''
                                                                    }`
                                                                  : ''
                                                          }) ÷${refS.divisor}×${refS.multiplier}${
                                                              hasLower || hasUpper
                                                                  ? ` (${z.ref.lower ?? ''}~${z.ref.upper ?? ''})`
                                                                  : ''
                                                          }`
                                                      })()
                                                    : ''
                                                return (
                                                    <div key={`${z.zoneId}-${idx}`} className="wk-fx-zone">
                                                        <div className="wk-fx-zone-main">
                                                            <span className="wk-fx-zone-name">{label}</span>
                                                            {badge && (
                                                                <span className="wk-fx-zone-unit">{badge}</span>
                                                            )}
                                                            {z.ref ? (
                                                                <span className="wk-fx-ref">{refText}</span>
                                                            ) : (
                                                                <>
                                                                    <WkInput
                                                                        type="number"
                                                                        className="wk-fx-zone-value"
                                                                        value={z.value}
                                                                        onChange={(e) =>
                                                                            patchZoneAt(idx, {
                                                                                value: e.target.value
                                                                            })
                                                                        }
                                                                        aria-label={`${label} 数值`}
                                                                    />
                                                                    <span className="wk-fx-zone-unit">
                                                                        {def?.unit === '%' ? '%' : ''}
                                                                    </span>
                                                                </>
                                                            )}
                                                        </div>

                                                        <div className="wk-fx-zone-actions">
                                                            {!noOverride && (
                                                                <button
                                                                    type="button"
                                                                    className="wk-btn wk-btn--sm"
                                                                    aria-pressed={z.override}
                                                                    onClick={() =>
                                                                        setZoneOverride(idx, !z.override)
                                                                    }
                                                                >
                                                                    {z.override ? '覆盖' : '追加'}
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                className="wk-btn wk-btn--sm"
                                                                aria-pressed={Boolean(z.ref)}
                                                                onClick={() => setRefTargetIdx(idx)}
                                                            >
                                                                {z.ref ? '已引用' : '引用'}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="wk-btn wk-btn--sm"
                                                                aria-pressed={Boolean(z.condition)}
                                                                onClick={() => toggleZoneCondition(idx)}
                                                            >
                                                                条件
                                                            </button>
                                                            <WkIconButton
                                                                size="sm"
                                                                variant="danger"
                                                                label="删除乘区条目"
                                                                onClick={() => removeZoneAt(idx)}
                                                            >
                                                                <WkGlyph
                                                                    name="close"
                                                                    className="wk-nav-icon"
                                                                />
                                                            </WkIconButton>
                                                        </div>

                                                        {expandedZoneIdx === idx && (
                                                            <div className="wk-fx-zone-panel">
                                                                <div className="wk-fx-field">
                                                                    <span className="wk-fx-label">伤害类型</span>
                                                                    <div className="wk-fx-chip-row">
                                                                        {BUFF_DAMAGE_TYPES.map((dt) => {
                                                                            const on = (
                                                                                z.condition?.damageTypes ?? []
                                                                            ).includes(dt)
                                                                            return (
                                                                                <button
                                                                                    key={dt}
                                                                                    type="button"
                                                                                    className="wk-fx-chip"
                                                                                    data-on={on}
                                                                                    aria-pressed={on}
                                                                                    onClick={() =>
                                                                                        toggleZoneConditionDamageType(
                                                                                            idx,
                                                                                            dt
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    {BUFF_DAMAGE_TYPE_SHORT[dt] ?? dt}
                                                                                </button>
                                                                            )
                                                                        })}
                                                                    </div>
                                                                </div>
                                                                <div className="wk-fx-field">
                                                                    <span className="wk-fx-label">伤害属性</span>
                                                                    <div className="wk-fx-chip-row">
                                                                        {BUFF_ELEMENTS.map((el) => {
                                                                            const on = (
                                                                                z.condition?.elements ?? []
                                                                            ).includes(el)
                                                                            return (
                                                                                <button
                                                                                    key={el}
                                                                                    type="button"
                                                                                    className="wk-fx-chip"
                                                                                    data-on={on}
                                                                                    aria-pressed={on}
                                                                                    onClick={() =>
                                                                                        toggleZoneConditionElement(
                                                                                            idx,
                                                                                            el
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    {el}
                                                                                </button>
                                                                            )
                                                                        })}
                                                                    </div>
                                                                </div>
                                                                {!isConditionEmpty(z.condition) && (
                                                                    <div className="wk-fx-card-head">
                                                                        <div className="wk-fx-card-actions">
                                                                            <WkButton
                                                                                size="sm"
                                                                                onClick={() =>
                                                                                    patchZoneAt(idx, {
                                                                                        condition: null
                                                                                    })
                                                                                }
                                                                            >
                                                                                清除条件
                                                                            </WkButton>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    )}
                                </section>
                            </>
                        )}
                    </div>
                    </div>

                    <aside className="wk-buff-add" aria-label="添加乘区">
                        <div className="wk-buff-add-head">添加乘区</div>
                        {BUFF_ZONE_SECTION_VIEWS.map((section) => (
                            <div key={section.title} className="wk-buff-add-section">
                                <div className="wk-buff-add-title">{section.title}</div>
                                <div className="wk-buff-add-list">
                                    {section.defs.map((def) => (
                                        <button
                                            key={def.id}
                                            type="button"
                                            className="wk-buff-add-item"
                                            disabled={!activeBuff}
                                            title={def.label}
                                            onClick={() => addZone(def.id)}
                                        >
                                            <WkGlyph name="plus" className="wk-nav-icon" />
                                            <span>{def.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </aside>
                </div>
            </div>

            <WkDialog
                open={buffPickerOpen}
                onClose={() => setBuffPickerOpen(false)}
                title="切换 Buff"
                width={420}
                footer={
                    <WkButton variant="quiet" size="sm" onClick={() => setBuffPickerOpen(false)}>
                        关闭
                    </WkButton>
                }
            >
                <div className="wk-fx-buff-pick">
                    {buffGroups.map(([folder, items]) => (
                        <div key={folder || '__root'} className="wk-fx-buff-group">
                            <div className="wk-fx-buff-group-title">{folder || '未归组'}</div>
                            {items.map(({ buff, idx }) => (
                                <button
                                    key={idx}
                                    type="button"
                                    className="wk-btn wk-btn--sm"
                                    aria-pressed={idx === activeBuffIdx}
                                    onClick={() => {
                                        setActiveBuffIdx(idx)
                                        setExpandedZoneIdx(null)
                                        setBuffPickerOpen(false)
                                    }}
                                >
                                    {buffLeafName(buff.buffName).trim() || '（未命名）'}
                                </button>
                            ))}
                        </div>
                    ))}
                </div>
            </WkDialog>

            <WkDialog
                open={zoneAddOpen}
                onClose={() => setZoneAddOpen(false)}
                title="添加乘区"
                width={440}
                footer={
                    <WkButton variant="quiet" size="sm" onClick={() => setZoneAddOpen(false)}>
                        关闭
                    </WkButton>
                }
            >
                <div style={{ maxHeight: '60dvh', overflowY: 'auto' }}>{zoneAddContent()}</div>
            </WkDialog>

            <WkConfirm
                open={confirmRestore}
                title={`恢复「${entityName}」的默认 Buff 集？`}
                description={`当前编辑：${BUFF_ENTITY_LABELS[entityType]}。将清空该范围的 Buff 与分组；恢复后没有任何 Buff。不可撤销。${
                    dirty ? '当前未保存的改动也会丢弃。' : ''
                }`}
                confirmLabel="恢复默认"
                busy={pending}
                onClose={() => setConfirmRestore(false)}
                onConfirm={onRestoreDefault}
            >
                <RestoreChanges
                    summary="以下内容将全部变为默认的空 Buff 集。"
                    groups={restoreGroups}
                />
            </WkConfirm>

            {refTargetIdx !== null && (
                <BuffRefModal
                    open
                    entityType={entityType}
                    zoneId={refZone?.zoneId ?? ''}
                    initialRef={refZone?.ref ?? null}
                    onSave={saveRef}
                    onClose={() => setRefTargetIdx(null)}
                />
            )}
        </>
    )
}
