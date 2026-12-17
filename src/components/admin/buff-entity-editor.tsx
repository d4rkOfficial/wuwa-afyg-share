'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '@iconify/react'
import { upsertBuffEntity, deleteBuffEntity } from '@/lib/actions/buff-sets'
import { setBuffSetLock } from '@/lib/actions/edit-locks'
import { WkDialog, WkDropdown, WkIconButton, wkToast } from '@/design'
import { useCompactViewport, useIsMobile } from '@/lib/use-mobile'
import {
    BUFF_ENTITY_LABELS,
    BUFF_ZONE_MAP,
    ZONE_NO_OVERRIDE_IDS,
    BUFF_ZONE_SECTION_VIEWS,
    BUFF_REF_ZONE_MAP,
    BUFF_SCOPE_LABELS,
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
    isRuleDraft,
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
import { Button, Input, Segmented, type SegmentedOption } from '@/ui'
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
    onEntityDeleted?: () => void
    /** @desc 草稿脏状态变化（上层据此在 sidebar / 标签页上打未保存标记） */
    onDirtyChange?: (dirty: boolean) => void
    /** @desc 保存成功后回调（上层写进底部「输出」面板） */
    onSaved?: (count: number) => void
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

export default function BuffEntityEditor({
    initial,

    isAdmin,
    canEdit = true,
    locked = false,
    onEntityDeleted,
    onDirtyChange,
    onSaved
}: Props) {
    const router = useRouter()
    const [pending, startTransition] = useTransition()
    const [confirmDeleteEntity, setConfirmDeleteEntity] = useState(false)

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
    const isMobile = useIsMobile()
    const compact = useCompactViewport()
    const [entityToolsOpen, setEntityToolsOpen] = useState(false)

    const activeBuff = activeBuffIdx !== null ? buffs[activeBuffIdx] : null
    const activeZones = activeBuff?.zones ?? []

    const folderNames = [
        ...new Set(buffs.map((buff) => buffFolderName(buff.buffName)).filter(Boolean))
    ]

    const buffsInFolder = (folder: string) =>
        buffs.map((buff, index) => ({ buff, index })).filter((item) => buffFolderName(item.buff.buffName) === folder)

    const rootBuffs = buffs
        .map((buff, index) => ({ buff, index }))
        .filter((item) => !buffFolderName(item.buff.buffName))

    function renderBuffRow(buff: BuffRow, idx: number) {
        const active = idx === activeBuffIdx
        return (
            <div
                key={idx}
                className={`flex items-center gap-1 rounded-sm px-1.5 py-1 transition-colors ${
                    active ? 'bg-(--wk-accent) text-(--wk-accent-fg)' : 'text-(--wk-fg) hover:bg-(--wk-s2)'
                }`}
            >
                <button
                    onClick={() => {
                        setActiveBuffIdx(idx)
                        setExpandedZoneIdx(null)
                    }}
                    className="min-w-0 flex-1 text-left"
                >
                    <span className="block truncate text-xs font-medium">
                        {buffLeafName(buff.buffName).trim() || '（未命名）'}
                    </span>
                    <span
                        className={`block truncate text-[10px] ${
                            active ? 'text-(--wk-accent-fg) opacity-80' : 'text-(--wk-fg-3)'
                        }`}
                    >
                        {buff.zones
                            .map(
                                (z) =>
                                    `${BUFF_ZONE_MAP.get(z.zoneId)?.label ?? z.zoneId}+${
                                        z.ref ? '引用' : z.value
                                    }${zoneConditionBadge(z.condition) ? `[${zoneConditionBadge(z.condition)}]` : ''}`
                            )
                            .join(' · ') || '无乘区'}
                    </span>
                </button>
            </div>
        )
    }
    /** @desc 各乘区当前条目数（右栏「添加乘区」用；同一乘区可多条） */
    const zoneCounts = (() => {
        const map = new Map<string, number>()
        for (const z of activeZones) map.set(z.zoneId, (map.get(z.zoneId) ?? 0) + 1)
        return map
    })()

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
    function setBuffChain(min: number) {
        const cond = { ...(activeBuff?.condition ?? {}) }
        const clearing = chainMinOf(cond) === min
        const next: BuffCondition = { ...cond }
        delete next.chain
        if (clearing) delete next.chains
        else next.chains = [{ charIdx: LIBRARY_CHAR_IDX, min }]
        updateActiveBuff({ condition: isConditionEmpty(next) ? null : next })
    }

    /** @desc 设置实例级阶门槛（再次点击取消）；不动 chains（链阶可并存） */
    function setBuffRefinement(min: number) {
        const cond = { ...(activeBuff?.condition ?? {}) }
        const current = cond.refinements?.[0]?.min ?? cond.refinement
        const clearing = current === min
        const next: BuffCondition = { ...cond }
        delete next.refinement
        if (clearing) delete next.refinements
        else next.refinements = [{ charIdx: LIBRARY_CHAR_IDX, min }]
        updateActiveBuff({ condition: isConditionEmpty(next) ? null : next })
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
        // 小屏弹窗里点一条就关掉，方便回到编辑区看刚加的乘区；大屏抽屉保持打开便于连续添加
        if (isMobile) setZoneAddOpen(false)
    }

    /** @desc 「添加乘区」清单内容：大屏右侧抽屉与小屏二级弹窗共用，避免重复 */
    function zoneAddContent() {
        return (
            <div className="space-y-1.5">
                {BUFF_ZONE_SECTION_VIEWS.map((section) => (
                    <div key={section.title} className="min-w-0">
                        <div className="px-1 pb-0.5 text-[10px] font-black tracking-[0.1em] text-(--wk-fg-3)">
                            {section.title}
                        </div>
                        <div className="space-y-0.5">
                            {section.defs.map((def) => {
                                const count = zoneCounts.get(def.id) ?? 0
                                return (
                                    <button
                                        key={def.id}
                                        onClick={() => addZone(def.id)}
                                        title={`添加「${def.label}」${count > 0 ? `（已有 ${count} 条）` : ''}`}
                                        className={`flex w-full items-center gap-1 rounded-sm px-1.5 py-1 text-left text-[11px] transition-colors ${
                                            count > 0
                                                ? 'text-(--wk-accent-text) hover:bg-(--wk-s1)'
                                                : 'text-(--wk-fg-3) hover:bg-(--wk-s1) hover:text-(--wk-fg)'
                                        }`}
                                    >
                                        <Icon icon="mdi:plus" className="size-3 shrink-0" />
                                        <span className="min-w-0 flex-1 truncate">{def.label}</span>
                                        {count > 0 && <span className="shrink-0 text-[10px]">{count}</span>}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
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


    function onDeleteEntity() {
        if (!entityName) return
        run(() => deleteBuffEntity(entityType, entityName)).then((ok) => {
            if (ok) {
                wkToast('已删除该实体', 'success')
                onEntityDeleted?.()
                router.refresh()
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
    const entityHeader = (
            <div className="wk-buff-entity-head flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-(--wk-line) px-4 py-2.5">
                <span className="shrink-0 rounded-sm bg-(--wk-accent) px-2 py-0.5 text-xs font-medium text-(--wk-accent-fg)">
                    {BUFF_ENTITY_LABELS[entityType]}
                </span>
                <h2 className="wk-title min-w-0 truncate text-base">{entityName}</h2>
                <span className="shrink-0 text-xs text-(--wk-fg-3)">
                    <span className="wk-numeral">{buffs.length}</span> 条 Buff
                </span>
                <span className="min-w-0 flex-1" />
                <button
                    type="button"
                    onClick={() => { setEntityToolsOpen(false); setZoneAddOpen(true) }}
                    disabled={!activeBuff}
                    className="wk-btn wk-btn--ghost px-2 py-1 disabled:opacity-40"
                    title="打开添加乘区面板"
                >
                    <Icon icon="mdi:playlist-plus" className="size-3.5" />
                    添加乘区
                </button>
                {isAdmin && (
                    <WkIconButton
                        size="sm"
                        variant="quiet"
                        label={locked ? '解锁该实体（当前仅管理员可编辑）' : '锁定该实体（仅管理员可编辑）'}
                        aria-pressed={locked}
                        disabled={pending}
                        onClick={onToggleLock}
                    >
                        <Icon
                            icon={locked ? 'mdi:lock-outline' : 'mdi:lock-open-variant-outline'}
                            className="size-4"
                            style={locked ? { color: 'var(--wk-accent-text)' } : undefined}
                            aria-hidden="true"
                        />
                    </WkIconButton>
                )}
            </div>

    )

    const buffPickerBar = (
            <div className="wk-editor-picker-mobile shrink-0 items-center gap-1.5 border-b border-(--wk-line) px-2 py-1.5">
                <Icon icon="mdi:format-list-bulleted" className="size-3.5 shrink-0 text-(--wk-accent-text)" />
                <div className="min-w-0 flex-1">
                    <WkDropdown
                        size="sm"
                        value={activeBuffIdx === null ? '' : String(activeBuffIdx)}
                        ariaLabel="切换 Buff 条目"
                        placeholder={buffs.length === 0 ? '（暂无 Buff）' : '切换 Buff 条目'}
                        onChange={(next) => {
                            setActiveBuffIdx(Number(next))
                            setExpandedZoneIdx(null)
                        }}
                        options={buffs.map((buff, idx) => ({
                            value: String(idx),
                            label: buffLeafName(buff.buffName).trim() || '（未命名）'
                        }))}
                    />
                </div>
                <Button size="sm" variant="ghost" onClick={addBuff} leading={<Icon icon="mdi:plus" className="size-3.5" />}>
                    新增
                </Button>
            </div>

    )

    const entityToolsCompactBar = (
        <div className="wk-buff-entity-compact-bar">
            <button
                type="button"
                className="wk-editor-compact-trigger"
                onClick={() => setEntityToolsOpen(true)}
                title="实体工具"
                aria-label="实体工具"
            >
                <Icon icon="mdi:tune-variant" className="wk-nav-icon" aria-hidden="true" />
                <span>实体工具</span>
            </button>
        </div>
    )

    const entityToolsDialog = compact && entityToolsOpen ? (
        <WkDialog
            open
            onClose={() => setEntityToolsOpen(false)}
            title="实体工具"
            width={520}
            footer={
                <button
                    type="button"
                    className="wk-btn wk-btn--quiet wk-btn--sm"
                    onClick={() => setEntityToolsOpen(false)}
                >
                    关闭
                </button>
            }
        >
            <div className="wk-entity-tools-dialog">
                {entityHeader}
                {buffPickerBar}
            </div>
        </WkDialog>
    ) : null

    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {compact ? entityToolsCompactBar : entityHeader}
            {!compact && buffPickerBar}
            {entityToolsDialog}
            {/* 主体：左侧 Buff 列表（宽屏常驻）+ 右侧工作区（手工编辑 / AI 二选一） */}
            <div className="wk-editor-layout flex min-h-0 flex-1 overflow-hidden">

                {/* ① 左：Buff 列表 */}
                <div className="wk-editor-buff-list flex min-h-0 w-56 shrink-0 flex-col border-r border-(--wk-line)">
                    <div className="flex shrink-0 items-center justify-between border-b border-(--wk-line) px-3 py-2">
                        <span className="flex items-center gap-1.5">
                            <Icon icon="mdi:format-list-bulleted" className="size-3.5 shrink-0 text-(--wk-accent-text)" />
                            <span className="wk-title text-xs">Buff 条目</span>
                            <span className="wk-numeral text-xs text-(--wk-fg-3)">{buffs.length}</span>
                        </span>
                        <button onClick={addBuff} className="wk-btn wk-btn--ghost px-1.5 py-0.5">
                            <Icon icon="mdi:plus" className="size-3.5" />
                            新增
                        </button>
                    </div>
                    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-1.5">
                        {buffs.length === 0 ? (
                            <div className="py-6 text-center wk-note">暂无 Buff，点击上方新增</div>
                        ) : (
                            <>
                                {folderNames.map((folder) => (
                                    <div key={folder} className="space-y-0.5">
                                        <div className="flex items-center gap-1 px-1 py-0.5 text-[10px] font-bold text-(--wk-fg-3)">
                                            <Icon icon="mdi:folder-outline" className="size-3.5 shrink-0" />
                                            <span className="min-w-0 flex-1 truncate">{folder}</span>
                                            <span className="shrink-0">{buffsInFolder(folder).length}</span>
                                        </div>
                                        {buffsInFolder(folder).map((item) => renderBuffRow(item.buff, item.index))}
                                    </div>
                                ))}
                                {rootBuffs.length > 0 && (
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-1 px-1 py-0.5 text-[10px] font-bold text-(--wk-fg-3)">
                                            <Icon icon="mdi:format-list-bulleted" className="size-3.5 shrink-0" />
                                            <span className="min-w-0 flex-1 truncate">未归组</span>
                                            <span className="shrink-0">{rootBuffs.length}</span>
                                        </div>
                                        {rootBuffs.map((item) => renderBuffRow(item.buff, item.index))}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* 右侧工作区：手工编辑 / AI 工作区都保持挂载，切换只隐藏，避免丢失聊天与编辑状态 */}
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="wk-editor-main flex min-h-0 min-w-0 flex-1 flex-col" style={{ padding: 12, gap: 12 }}>
                    {activeBuff && activeBuffIdx !== null ? (
                        <>
                            {/* 名称区：组名 + Buff 名 两个单行框（组名决定左侧分组，Buff 名决定条目显示） */}
                            <section className="wk-card wk-card-pad" style={{ display: 'grid', gap: 10, flexShrink: 0 }}>
                                <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                                    <label className="wk-field">
                                        <span className="wk-field-label">组名</span>
                                        <Input
                                            value={buffFolderName(activeBuff.buffName)}
                                            placeholder="如 碎梦套（留空则不分组）"
                                            onChange={(e) =>
                                                updateActiveBuff({
                                                    buffName: joinBuffPath(
                                                        e.target.value,
                                                        buffLeafName(activeBuff.buffName) || '（未命名）'
                                                    )
                                                })
                                            }
                                        />
                                    </label>
                                    <label className="wk-field">
                                        <span className="wk-field-label">Buff 名</span>
                                        <Input
                                            value={buffLeafName(activeBuff.buffName)}
                                            placeholder="如 挂骇破 普攻/重击加成"
                                            onChange={(e) =>
                                                updateActiveBuff({
                                                    buffName: joinBuffPath(
                                                        buffFolderName(activeBuff.buffName),
                                                        e.target.value
                                                    )
                                                })
                                            }
                                        />
                                    </label>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Segmented
                                        ariaLabel="作用范围"
                                        value={activeBuff.scope ?? 'team'}
                                        onChange={(next) => setBuffScope(next)}
                                        options={SCOPE_TABS.map((t) => ({
                                            value: t.value,
                                            label: t.label,
                                            title: BUFF_SCOPE_LABELS[t.value]
                                        }))}
                                    />
                                    {/* 链 / 阶门槛：不折叠，直接排在作用范围右侧（两者可并存） */}
                                    {canChain ? (
                                        <div className="flex items-center gap-2 rounded-sm border border-(--wk-line) bg-(--wk-input) px-2 py-1">
                                            <span className="text-[11px] text-(--wk-fg)">共鸣链</span>
                                            <div className="flex overflow-hidden rounded-sm border border-(--wk-line)">
                                                {Array.from({ length: CHAIN_MAX + 1 }, (_, k) => k).map((n) => (
                                                    <button
                                                        key={n}
                                                        onClick={() => setBuffChain(n)}
                                                        title={n === 0 ? '本体（0链）' : `≥${n}链`}
                                                        className={`flex h-6 min-w-6 items-center justify-center px-1 text-[11px] transition-colors ${
                                                            chainMinOf(activeBuff.condition) === n
                                                                ? 'bg-(--wk-accent) text-(--wk-accent-fg)'
                                                                : 'text-(--wk-fg-3) hover:text-(--wk-fg)'
                                                        }`}
                                                    >
                                                        {n === 0 ? '本体' : n}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <span className="text-[10px] text-(--wk-fg-3)">
                                            {entityType === 'weapon' ? '链条件只用于角色实体' : '链/阶条件只用于角色 / 武器实体'}
                                        </span>
                                    )}
                                    {canRefinement && (
                                        <div className="flex items-center gap-2 rounded-sm border border-(--wk-line) bg-(--wk-input) px-2 py-1">
                                            <span className="text-[11px] text-(--wk-fg)">精炼</span>
                                            <div className="flex overflow-hidden rounded-sm border border-(--wk-line)">
                                                {Array.from({ length: REFINE_MAX }, (_, k) => k + 1).map((n) => (
                                                    <button
                                                        key={n}
                                                        onClick={() => setBuffRefinement(n)}
                                                        title={`≥${n}阶`}
                                                        className={`flex h-6 min-w-6 items-center justify-center px-1 text-[11px] transition-colors ${
                                                            (activeBuff.condition?.refinements?.[0]?.min ??
                                                                activeBuff.condition?.refinement) === n
                                                                ? 'bg-(--wk-accent) text-(--wk-accent-fg)'
                                                                : 'text-(--wk-fg-3) hover:text-(--wk-fg)'
                                                        }`}
                                                    >
                                                        {n}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    <button
                                        onClick={clearBuffCondition}
                                        title={conditionSummary ? `当前条件：${conditionSummary}` : '清除全部条件（含规则）'}
                                        className="flex h-6 items-center gap-1 rounded-sm border border-(--wk-line) px-2 text-[10px] text-(--wk-fg-3) transition-colors hover:border-(--wk-danger) hover:text-(--wk-danger)"
                                    >
                                        <Icon icon="mdi:close-circle-outline" className="size-3" />
                                        清除条件
                                    </button>
                                    <div className="flex-1" />
                                    <Button
                                        variant="danger"
                                        onClick={() => activeBuffIdx !== null && removeBuffAt(activeBuffIdx)}
                                    >
                                        删除该条
                                    </Button>
                                </div>

                                {/* Buff 级规则：伤害名 / 面板数值 / 敌人类型（一条一行，同类只能有一条） */}
                                <div className="mt-2 rounded-sm border border-(--wk-line) bg-(--wk-input) px-2 py-1.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] text-(--wk-fg)">规则</span>
                                        {availableRuleKinds.map((kind) => (
                                            <button
                                                key={kind}
                                                onClick={() => addRule(kind)}
                                                title={`添加${BUFF_RULE_KIND_LABELS[kind]}规则`}
                                                className="flex h-6 items-center gap-1 rounded-sm border border-(--wk-line) px-2 text-[10px] text-(--wk-fg-3) transition-colors hover:border-(--wk-accent) hover:text-(--wk-accent-text)"
                                            >
                                                <Icon icon="mdi:plus" className="size-3" />
                                                {BUFF_RULE_KIND_LABELS[kind]}
                                            </button>
                                        ))}
                                        {activeRules.length === 0 && (
                                            <span className="text-[10px] text-(--wk-fg-3)">
                                                无（链/阶用上面的快捷按钮，其余三类在这里加）
                                            </span>
                                        )}
                                        {activeRules.length > 0 && activeRules.length !== RULE_ADD_KINDS.length && (
                                            <span className="text-[10px] text-(--wk-fg-3)">同类只能有一条</span>
                                        )}
                                    </div>

                                    {activeRules.length > 0 && (
                                        <div className="mt-1.5 flex flex-col gap-1.5">
                                            {activeRules.map((rule, index) => (
                                                <div
                                                    key={`${rule.kind}-${index}`}
                                                    className="flex flex-wrap items-center gap-1.5"
                                                >
                                                    <span className="shrink-0 text-[11px] text-(--wk-fg-3)">
                                                        {BUFF_RULE_KIND_LABELS[rule.kind]}
                                                    </span>
                                                    {rule.kind === 'damageNameRegex' && (
                                                        <>
                                                            <Input
                                                                value={rule.pattern}
                                                                placeholder="正则，包含匹配；全等用 ^…$"
                                                                onChange={(e) =>
                                                                    patchRuleAt(index, { pattern: e.target.value })
                                                                }
                                                                className="min-w-0 flex-1"
                                                            />
                                                            {isRuleDraft(rule) && (
                                                                <span className="text-[10px] text-(--wk-warn-text, var(--wk-fg-3))">
                                                                    未填写
                                                                </span>
                                                            )}
                                                        </>
                                                    )}
                                                    {rule.kind === 'zoneCompare' && (
                                                        <>
                                                            <Segmented
                                                                options={RULE_OWNER_OPTIONS}
                                                                value={rule.charIdx < 0 ? '-1' : '0'}
                                                                onChange={(next) =>
                                                                    patchRuleAt(index, {
                                                                        charIdx: next === '-1' ? -1 : 0
                                                                    })
                                                                }
                                                                ariaLabel="规则归属"
                                                            />
                                                            <WkDropdown
                                                                value={rule.zone}
                                                                onChange={(value) =>
                                                                    patchRuleAt(index, {
                                                                        zone: value as BuffZoneCompareId
                                                                    })
                                                                }
                                                                width={150}
                                                                ariaLabel="面板属性"
                                                                options={BUFF_ZONE_COMPARE_OPTIONS.map((option) => ({
                                                                    value: option.value,
                                                                    label: option.label
                                                                }))}
                                                            />
                                                            <WkDropdown
                                                                value={rule.op}
                                                                onChange={(value) =>
                                                                    patchRuleAt(index, {
                                                                        op: value as BuffZoneCompareOp
                                                                    })
                                                                }
                                                                width={84}
                                                                ariaLabel="比较运算符"
                                                                options={BUFF_ZONE_COMPARE_OPS.map((option) => ({
                                                                    value: option.value,
                                                                    label: option.label
                                                                }))}
                                                            />
                                                            <Input
                                                                type="number"
                                                                value={rule.value}
                                                                onChange={(e) =>
                                                                    patchRuleAt(index, {
                                                                        value: Number(e.target.value) || 0
                                                                    })
                                                                }
                                                                className="w-20"
                                                                aria-label="比较数值"
                                                            />
                                                            <span className="text-[10px] text-(--wk-fg-3)">
                                                                {BUFF_ZONE_COMPARE_OPTIONS.find(
                                                                    (option) => option.value === rule.zone
                                                                )?.unit === '%'
                                                                    ? '%'
                                                                    : ''}
                                                            </span>
                                                        </>
                                                    )}
                                                    {rule.kind === 'enemyType' && (
                                                        <>
                                                            {BUFF_ENEMY_TYPES.map((option) => {
                                                                const on = rule.types.includes(option.value)
                                                                return (
                                                                    <button
                                                                        key={option.value}
                                                                        onClick={() =>
                                                                            toggleEnemyTypeAt(index, option.value)
                                                                        }
                                                                        aria-pressed={on}
                                                                        disabled={on && rule.types.length <= 1}
                                                                        className={`h-6 rounded-sm border px-2 text-[11px] transition-colors ${
                                                                            on
                                                                                ? 'border-(--wk-accent) text-(--wk-accent-text)'
                                                                                : 'border-(--wk-line) text-(--wk-fg-3)'
                                                                        }`}
                                                                    >
                                                                        {option.label}
                                                                    </button>
                                                                )
                                                            })}
                                                            <span className="text-[10px] text-(--wk-fg-3)">
                                                                可多选，命中任意一项即满足
                                                            </span>
                                                        </>
                                                    )}
                                                    <button
                                                        onClick={() => removeRuleAt(index)}
                                                        title="删除该规则"
                                                        className="rounded-sm p-1 text-(--wk-fg-3) transition-colors hover:text-(--wk-danger)"
                                                    >
                                                        <Icon icon="mdi:close" className="size-3.5" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </section>

                            {/* 乘区贡献条目卡片（「添加乘区」清单单独成卡，在整页最右一列） */}
                            <section className="wk-card" style={{ display: 'flex', minHeight: 0, flex: 1, flexDirection: 'column', overflow: 'hidden' }}>
                            {/* 乘区贡献条目列表（同一乘区可多条，各自带数值 / 引用 / 覆盖 / 乘区级条件） */}
                            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
                                {activeZones.length === 0 ? (
                                    <div className="py-6 text-center wk-note">
                                        暂无乘区，从右侧清单添加
                                    </div>
                                ) : (
                                    activeZones.map((z, idx) => {
                                        const def = BUFF_ZONE_MAP.get(z.zoneId)
                                        const noOverride = ZONE_NO_OVERRIDE_IDS.has(z.zoneId)
                                        const badge = zoneConditionBadge(z.condition)
                                        return (
                                            <div key={`${z.zoneId}-${idx}`} className="space-y-1">
                                                <div
                                                    className="flex items-center gap-1.5 rounded-sm px-2.5 py-1.5"
                                                    style={{ background: 'var(--wk-input)' }}
                                                >
                                                    <span className="shrink-0 truncate text-[11px]">
                                                        {def?.label ?? z.zoneId}
                                                    </span>
                                                    {badge && (
                                                        <span
                                                            className="shrink-0 max-w-32 truncate rounded-sm border border-transparent px-1.5 py-0.5 text-[10px]"
                                                            style={{
                                                                background: 'color-mix(in srgb, var(--wk-accent) 18%, transparent)',
                                                                color: 'var(--wk-accent-text)'
                                                            }}
                                                            title={`该乘区条件：${describeCondition(z.condition, slotNameFor(entityType))}`}
                                                        >
                                                            {badge}
                                                        </span>
                                                    )}
                                                    {z.override && (
                                                        <span
                                                            className="shrink-0 px-1 py-0.5 text-[10px] font-black"
                                                            style={{ background: 'var(--wk-accent)', color: 'var(--wk-accent-fg)' }}
                                                            title="覆盖优先于一切：该乘区的其它条目都不参与计算"
                                                        >
                                                            覆盖生效
                                                        </span>
                                                    )}
                                                    {z.ref ? (
                                                        (() => {
                                                            const refDef = BUFF_REF_ZONE_MAP.get(z.ref!.targetZoneId)
                                                            const th = Number(z.ref!.threshold ?? 0)
                                                            const refOp = th < 0 ? '+' : '-'
                                                            const refTh = Math.abs(th)
                                                            const refS = simplifyPct(Number(z.ref!.pct))
                                                            const hasThreshold = th !== 0
                                                            const hasLower = z.ref!.lower !== undefined
                                                            const hasUpper = z.ref!.upper !== undefined
                                                            return (
                                                                <span
                                                                    className="min-w-0 flex-1 truncate text-right text-[10px] text-(--wk-fg-3)"
                                                                    title={`引用: (${refDef?.label ?? '?'}${hasThreshold ? ` ${refOp} ${refTh}${refDef?.unit === '%' ? '%' : ''}` : ''}) ÷${refS.divisor}×${refS.multiplier}${hasLower || hasUpper ? ` clamp(${hasLower ? z.ref!.lower : ''} ~ ${hasUpper ? z.ref!.upper : ''})` : ''}`}
                                                                >
                                                                    引用: ({refDef?.label ?? '?'}
                                                                    {hasThreshold ? refOp + refTh + (refDef?.unit === '%' ? '%' : '') : ''}
                                                                    ) ÷<span className="wk-numeral">{refS.divisor}</span>×
                                                                    <span className="wk-numeral">{refS.multiplier}</span>
                                                                    {hasLower || hasUpper ? (
                                                                        <span className="text-(--wk-fg-3)">
                                                                            ({hasLower ? z.ref!.lower : ''}~{hasUpper ? z.ref!.upper : ''})
                                                                        </span>
                                                                    ) : null}
                                                                </span>
                                                            )
                                                        })()
                                                    ) : (
                                                        <>
                                                            <input
                                                                type="number"
                                                                value={z.value}
                                                                onChange={(e) => patchZoneAt(idx, { value: e.target.value })}
                                                                className="h-6 w-16 rounded-sm border border-(--wk-line) bg-(--wk-input) px-1.5 text-right text-xs outline-none focus:border-(--wk-accent) wk-numeral"
                                                            />
                                                            <span className="w-3 text-[10px] text-(--wk-fg-3)">
                                                                {def?.unit === '%' ? '%' : ''}
                                                            </span>
                                                        </>
                                                    )}
                                                    {!noOverride && (
                                                        <button
                                                            onClick={() => setZoneOverride(idx, !z.override)}
                                                            className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-[10px] leading-none transition-colors ${
                                                                z.override
                                                                    ? 'border-(--wk-accent) bg-(--wk-accent)/10 text-(--wk-accent-text)'
                                                                    : 'border-(--wk-ctrl-line) text-(--wk-fg-2) hover:border-(--wk-fg-3) hover:text-(--wk-fg)'
                                                            }`}
                                                            title={z.override ? '当前是「覆盖」：该乘区其它条目不参与计算' : '当前是「追加」：与其它条目相加'}
                                                        >
                                                            <Icon
                                                                icon={z.override ? 'mdi:check-circle-outline' : 'mdi:plus-circle-outline'}
                                                                className="size-3 shrink-0"
                                                            />
                                                            {z.override ? '覆盖' : '追加'}
                                                        </button>
                                                    )}
                                                    {true && (
                                                        <button
                                                            onClick={() => setRefTargetIdx(idx)}
                                                            className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-[10px] leading-none transition-colors ${
                                                                z.ref
                                                                    ? 'border-(--wk-accent) bg-(--wk-accent)/10 text-(--wk-accent-text)'
                                                                    : 'border-(--wk-ctrl-line) text-(--wk-fg-2) hover:border-(--wk-fg-3) hover:text-(--wk-fg)'
                                                            }`}
                                                            title={
                                                                z.ref
                                                                    ? `引${entityType === 'character' ? '自己' : '主人'} ${
                                                                          BUFF_REF_ZONE_MAP.get(z.ref.targetZoneId)?.label ??
                                                                          z.ref.targetZoneId
                                                                      } × ${z.ref.pct}%`
                                                                    : '引用某属性（如 当前攻击×N%）'
                                                            }
                                                        >
                                                            <Icon icon="mdi:link-variant" className="size-3 shrink-0" />
                                                            {z.ref ? '已引用' : '引用'}
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => toggleZoneCondition(idx)}
                                                        className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 text-[10px] leading-none transition-colors ${
                                                            z.condition
                                                                ? 'border-(--wk-accent) bg-(--wk-accent)/10 text-(--wk-accent-text)'
                                                                : 'border-(--wk-ctrl-line) text-(--wk-fg-2) hover:border-(--wk-fg-3) hover:text-(--wk-fg)'
                                                        }`}
                                                        title={
                                                            z.condition
                                                                ? `该乘区条件：${describeCondition(z.condition, slotNameFor(entityType))}`
                                                                : '为该乘区设置生效条件（伤害类型/属性）'
                                                        }
                                                    >
                                                        <Icon
                                                            icon={expandedZoneIdx === idx ? 'mdi:chevron-up' : 'mdi:filter-outline'}
                                                            className="size-3 shrink-0"
                                                        />
                                                        条件
                                                    </button>
                                                    <button
                                                        onClick={() => removeZoneAt(idx)}
                                                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-(--wk-fg-3) transition-colors hover:text-(--wk-danger)"
                                                        title="移除该乘区条目"
                                                    >
                                                        <Icon icon="mdi:close" className="size-3.5" />
                                                    </button>
                                                </div>

                                                {/* 乘区级生效条件（行内展开）：只允许伤害类型 / 伤害属性 */}
                                                {expandedZoneIdx === idx && (
                                                    <div className="space-y-1.5 border-t border-(--wk-line) bg-(--wk-s1) px-2.5 py-2">
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            <span className="w-14 shrink-0 text-[10px] text-(--wk-fg-3)">
                                                                伤害类型
                                                            </span>
                                                            {BUFF_DAMAGE_TYPES.map((dt) => {
                                                                const on = (z.condition?.damageTypes ?? []).includes(dt)
                                                                return (
                                                                    <button
                                                                        key={dt}
                                                                        onClick={() => toggleZoneConditionDamageType(idx, dt)}
                                                                        title={dt}
                                                                        className={`rounded-sm border px-1.5 py-0.5 text-[10px] transition-colors ${
                                                                            on
                                                                                ? 'border-(--wk-accent) bg-(--wk-accent) text-(--wk-accent-fg)'
                                                                                : 'border-(--wk-line) text-(--wk-fg-3) hover:text-(--wk-fg)'
                                                                        }`}
                                                                    >
                                                                        {BUFF_DAMAGE_TYPE_SHORT[dt] ?? dt}
                                                                    </button>
                                                                )
                                                            })}
                                                        </div>
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            <span className="w-14 shrink-0 text-[10px] text-(--wk-fg-3)">
                                                                伤害属性
                                                            </span>
                                                            {BUFF_ELEMENTS.map((el) => {
                                                                const on = (z.condition?.elements ?? []).includes(el)
                                                                return (
                                                                    <button
                                                                        key={el}
                                                                        onClick={() => toggleZoneConditionElement(idx, el)}
                                                                        className={`rounded-sm border px-1.5 py-0.5 text-[10px] transition-colors ${
                                                                            on
                                                                                ? 'border-(--wk-accent) bg-(--wk-accent) text-(--wk-accent-fg)'
                                                                                : 'border-(--wk-line) text-(--wk-fg-3) hover:text-(--wk-fg)'
                                                                        }`}
                                                                    >
                                                                        {el}
                                                                    </button>
                                                                )
                                                            })}
                                                        </div>
                                                        {!isConditionEmpty(z.condition) && (
                                                            <div className="flex justify-end">
                                                                <button
                                                                    onClick={() => patchZoneAt(idx, { condition: null })}
                                                                    className="text-[10px] text-(--wk-fg-3) transition-colors hover:text-(--wk-danger)"
                                                                >
                                                                    清空该乘区条件
                                                                </button>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })
                                )}
                            </div>

                            </section>
                        </>
                    ) : (
                        <div className="flex flex-1 items-center justify-center text-xs text-(--wk-fg-3)">
                            选择一条 Buff 开始编辑（或点「新增」）
                        </div>
                    )}
                </div>
                </div>

            </div>

            {/* 添加乘区：不再常驻右列挤压编辑区。大屏=右侧抽屉，小屏=二级弹窗。 */}
            {zoneAddOpen && !isMobile && (
                <div
                    className="wk-mask"
                    onPointerDown={(e) => {
                        if (e.target === e.currentTarget) setZoneAddOpen(false)
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="添加乘区"
                        className="wk-card"
                        style={{
                            position: 'fixed',
                            top: 0,
                            right: 0,
                            bottom: 0,
                            width: 'min(300px, 90vw)',
                            zIndex: 90,
                            margin: 0,
                            borderRadius: 'var(--wk-r-2) 0 0 var(--wk-r-2)',
                            overflowY: 'auto',
                            padding: 12,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6
                        }}
                    >
                        <div className="flex items-center gap-1.5 pb-1.5">
                            <Icon icon="mdi:playlist-plus" className="size-3.5 shrink-0 text-(--wk-accent-text)" />
                            <span className="wk-title text-[11px]">添加乘区</span>
                            <span className="min-w-0 flex-1" />
                            <WkIconButton size="sm" variant="quiet" label="关闭" onClick={() => setZoneAddOpen(false)}>
                                <Icon icon="mdi:close" className="size-4" />
                            </WkIconButton>
                        </div>
                        {zoneAddContent()}
                    </div>
                </div>
            )}
            {isMobile && (
                <WkDialog open={zoneAddOpen} onClose={() => setZoneAddOpen(false)} title="添加乘区" width={360}>
                    <div className="max-h-[60dvh] overflow-y-auto">{zoneAddContent()}</div>
                </WkDialog>
            )}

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

            {/* 底部操作条：左侧状态，右侧「删除实体」+「保存」。
                删除实体原来是藏在 ⋯ 菜单里的破坏性操作，这里改成常驻按钮 + 二次确认（不再有下拉菜单）。 */}
            <div className="shrink-0 border-t border-(--wk-line) px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] text-(--wk-fg-3)">
                        <Icon
                            icon={!canEdit ? 'mdi:lock-outline' : dirty ? 'mdi:circle-medium' : 'mdi:check-circle-outline'}
                            className={`size-3.5 ${dirty ? 'text-(--wk-accent-text)' : ''}`}
                        />
                        {!canEdit
                            ? '该实体已锁定，仅管理员能改。'
                            : dirty
                              ? '有未保存改动'
                              : canSave
                                ? '已保存'
                                : '请输入实体名'}
                    </span>
                    <div className="flex-1" />
                    {isAdmin && (
                        <Button
                            variant="ghost"
                            disabled={pending}
                            onClick={() => {
                                if (!confirmDeleteEntity) {
                                    setConfirmDeleteEntity(true)
                                    return
                                }
                                setConfirmDeleteEntity(false)
                                onDeleteEntity()
                            }}
                            title="删除这个实体的全部 Buff（不可恢复）"
                        >
                            <Icon
                                icon={confirmDeleteEntity ? 'mdi:alert-outline' : 'mdi:trash-can-outline'}
                                className="mr-1 inline size-4"
                            />
                            {confirmDeleteEntity ? '确认删除整个实体' : '删除实体'}
                        </Button>
                    )}
                    <button
                        onClick={onSave}
                        disabled={pending || !canSave || !canEdit}
                        title={!canEdit ? '该条目已被管理员锁定，仅管理员可保存' : undefined}
                        className="wk-btn wk-btn--primary"
                    >
                        <Icon
                            icon={pending ? 'mdi:loading' : 'mdi:check'}
                            className={pending ? 'size-4 animate-spin' : 'mr-1 inline size-4'}
                        />
                        {pending ? '保存中…' : canEdit ? '保存' : '保存（仅管理员）'}
                    </button>
                </div>
            </div>
        </div>
    )
}
