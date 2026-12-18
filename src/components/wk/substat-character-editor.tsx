'use client'

// 标准词条集 · 单个角色的编辑台（一个标签页 = 一个角色）。
// 结构对齐 Buff 编辑台：左侧是**五个声骸部位**的列表，右侧是选中部位的编辑框，
// 底部一条保存条。角色名来自「添加角色」，不再手输。
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import SubstatSlotEditor from '@/components/admin/substat-slot-editor'
import RestoreChanges, {
    type RestoreChangeGroup,
    type RestoreChangeRow
} from '@/components/admin/restore-changes'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkButton, WkConfirm, WkDropdown, WkIconButton, wkToast } from '@/design'
import { deleteSubstatSet, upsertSubstatSet } from '@/lib/actions/substat-sets'
import { setSubstatSetLock } from '@/lib/actions/edit-locks'
import { mainStatShort } from '@/lib/consts/echo-stats'
import {
    cloneEchoPlan,
    createDefaultEchoPlan,
    createEmptyEchoPlan,
    validateEchoPlan
} from '@/lib/utils/echo-plan'
import type { EchoPlan, EchoPlanSlot, EchoStatValue, StandardSubstatSetRow } from '@/lib/types/db'

function snapshot(plan: EchoPlan): string {
    return JSON.stringify(plan)
}

function statText(stat: EchoStatValue | null | undefined): string {
    if (!stat) return '未设置'
    return `${stat.type} ${stat.value}${stat.unit ?? ''}`
}

function statKey(stat: EchoStatValue | null | undefined): string {
    return stat ? `${stat.type}|${stat.value}|${stat.unit ?? ''}` : ''
}

/** @desc 当前方案 → 默认推导方案的完整变化清单（按部位分组，逐项列旧值 → 新值） */
function buildRestoreGroups(
    current: EchoPlan,
    target: EchoPlan,
    note: string,
    hasSaved: boolean
): RestoreChangeGroup[] {
    const groups: RestoreChangeGroup[] = []
    const slotCount = Math.max(current.slots.length, target.slots.length)
    for (let index = 0; index < slotCount; index++) {
        const from = current.slots[index]
        const to = target.slots[index]
        if (!from && !to) continue
        const rows: RestoreChangeRow[] = []
        if (!from && to) {
            rows.push({ label: '部位', before: '（无）', after: `默认部位 ${index + 1}`, kind: 'add' })
        } else if (from && !to) {
            rows.push({ label: '部位', before: `部位 ${index + 1}`, after: '（无）', kind: 'remove' })
        } else if (from && to) {
            if (from.cost !== to.cost) {
                rows.push({
                    label: 'Cost',
                    before: String(from.cost),
                    after: String(to.cost),
                    kind: 'change'
                })
            }
            if (statKey(from.mainStat) !== statKey(to.mainStat)) {
                rows.push({
                    label: '主词条',
                    before: statText(from.mainStat),
                    after: statText(to.mainStat),
                    kind: 'change'
                })
            }
            if (statKey(from.secondMainStat) !== statKey(to.secondMainStat)) {
                rows.push({
                    label: '副主词条',
                    before: statText(from.secondMainStat),
                    after: statText(to.secondMainStat),
                    kind: 'change'
                })
            }
            const fromSubs = new Map((from.substats ?? []).map((sub) => [sub.type, sub]))
            const toSubs = new Map((to.substats ?? []).map((sub) => [sub.type, sub]))
            const types = [...fromSubs.keys(), ...[...toSubs.keys()].filter((type) => !fromSubs.has(type))]
            for (const type of types) {
                const oldSub = fromSubs.get(type)
                const newSub = toSubs.get(type)
                if (!oldSub && newSub) {
                    rows.push({
                        label: `副词条「${type}」`,
                        before: '（无）',
                        after: statText(newSub),
                        kind: 'add'
                    })
                } else if (oldSub && !newSub) {
                    rows.push({
                        label: `副词条「${type}」`,
                        before: statText(oldSub),
                        after: '（无）',
                        kind: 'remove'
                    })
                } else if (oldSub && newSub && statKey(oldSub) !== statKey(newSub)) {
                    rows.push({
                        label: `副词条「${type}」`,
                        before: statText(oldSub),
                        after: statText(newSub),
                        kind: 'change'
                    })
                }
            }
        }
        if (rows.length > 0) groups.push({ title: `部位 ${index + 1}`, rows })
    }
    if (hasSaved) {
        const rows: RestoreChangeRow[] = []
        if (note.trim()) {
            rows.push({
                label: '方案备注',
                before: note,
                after: '（删除）',
                kind: 'remove'
            })
        }
        rows.push({
            label: '已保存方案',
            before: '已保存',
            after: '（删除，回到默认推导方案）',
            kind: 'remove'
        })
        groups.push({ title: '已保存记录', rows })
    }
    return groups
}

export default function SubstatCharacterEditor({
    characterName,
    initialRow,
    initialPlan,
    isAdmin,
    locked,
    globalLocked = false,
    onDirtyChange
}: {
    characterName: string
    /** @desc 已保存的方案；没有就是新建 */
    initialRow?: StandardSubstatSetRow
    /** @desc 未保存时用于初始化的默认方案（例如默认词条算法） */
    initialPlan?: EchoPlan
    isAdmin: boolean
    /** @desc 该角色是否被条目级编辑锁锁住 */
    locked: boolean
    /** @desc 管理员是否把整张标准词条表（scope 级）锁了 */
    globalLocked?: boolean
    onDirtyChange?: (dirty: boolean) => void
    /** @deprecated 方案不再整体删除；保留字段兼容旧调用 */
    onDeleted?: () => void
}) {
    const router = useRouter()
    const [pending, startTransition] = useTransition()
    const defaultPlan = useMemo(() => createDefaultEchoPlan(), [])

    const [plan, setPlan] = useState<EchoPlan>(() => initialRow?.plan ?? initialPlan ?? createDefaultEchoPlan())
    const [note, setNote] = useState(initialRow?.note ?? '')
    const [hasSaved, setHasSaved] = useState(Boolean(initialRow))
    const [baseline, setBaseline] = useState(() =>
        snapshot(initialRow ? initialRow.plan : createEmptyEchoPlan())
    )
    const [activeSlot, setActiveSlot] = useState(0)
    const [confirmRestore, setConfirmRestore] = useState(false)

    const canWrite = isAdmin || (!locked && !globalLocked)
    const dirty = snapshot(plan) !== baseline
    const planCheck = useMemo(() => validateEchoPlan(plan), [plan])
    const isDefaultPlan = snapshot(plan) === snapshot(defaultPlan)
    const canRestore = isAdmin && (hasSaved || !isDefaultPlan)
    const restorePreview = useMemo(
        () => (confirmRestore ? buildRestoreGroups(plan, defaultPlan, note, hasSaved) : []),
        [confirmRestore, plan, defaultPlan, note, hasSaved]
    )

    // 脏状态由「当前内容 vs 基线」推导，再同步给外层的标签栏（撤回到原样时也会回到干净态）
    const dirtyRef = useRef<boolean | null>(null)
    useEffect(() => {
        if (dirtyRef.current === dirty) return
        dirtyRef.current = dirty
        onDirtyChange?.(dirty)
    }, [dirty, onDirtyChange])

    function updateSlot(index: number, slot: EchoPlanSlot) {
        setPlan((prev) => ({ ...prev, slots: prev.slots.map((item, i) => (i === index ? slot : item)) }))
    }

    function onSave() {
        if (!canWrite) {
            wkToast(`「${characterName}」已被管理员锁定，仅管理员可修改`, 'error')
            return
        }
        if (!planCheck.ok) {
            wkToast(planCheck.error, 'error')
            return
        }
        startTransition(async () => {
            // 备注字段已下线：保存时沿用库里已有的值，不覆盖既有数据
            const result = await upsertSubstatSet({ characterName, plan, note })
            if (result.error) {
                wkToast(result.error, 'error')
                return
            }
            setBaseline(snapshot(plan))
            setHasSaved(true)
            onDirtyChange?.(false)
            wkToast(`已保存「${characterName}」的标准词条方案`, 'ok')
            router.refresh()
        })
    }

    function onRestoreDefault() {
        if (!isAdmin || !canRestore) return
        const hadSaved = hasSaved
        startTransition(async () => {
            if (hadSaved) {
                const result = await deleteSubstatSet(characterName)
                if (result.error) {
                    wkToast(result.error, 'error')
                    return
                }
            }
            const next = cloneEchoPlan(defaultPlan)
            setPlan(next)
            setBaseline(snapshot(next))
            setNote('')
            setHasSaved(false)
            setActiveSlot(0)
            setConfirmRestore(false)
            wkToast(hadSaved ? `已恢复「${characterName}」的默认词条方案` : '已恢复默认词条方案', 'ok')
            if (hadSaved) router.refresh()
        })
    }

    function onToggleLock() {
        startTransition(async () => {
            const result = await setSubstatSetLock(characterName, !locked)
            if (result.error) {
                wkToast(result.error, 'error')
                return
            }
            wkToast(!locked ? `已锁定「${characterName}」` : `已解锁「${characterName}」`, 'ok')
            router.refresh()
        })
    }

    return (
        <>
        <div className="wk-fx-shell">
                <header className="wk-fx-top">
                    <Link href="/substat-sets" className="wk-fx-back" aria-label="返回标准词条集" title="返回标准词条集">
                        <WkGlyph name="arrow-left" className="wk-nav-icon" />
                    </Link>
                    <div className="wk-fx-top-main">
                        <h1 className="wk-fx-title">{characterName}</h1>
                    </div>
                    <div className="wk-fx-actions">
                        {isAdmin && (
                            <WkIconButton
                                size="sm"
                                variant="quiet"
                                label={locked ? '解锁该角色' : '锁定该角色'}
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
                            disabled={pending || !dirty || !canWrite}
                            title={!canWrite ? '当前为只读' : undefined}
                        >
                            {pending ? '保存中…' : '保存'}
                        </WkButton>
                    </div>
                </header>

                <div className="wk-fx-scroll">
                    <div className="wk-fx-inner">
                        {!planCheck.ok && <p className="wk-fx-error">{planCheck.error}</p>}
                        <section className="wk-fx-card wk-substat-mobile">
                            <div className="wk-fx-card-head">
                                <h2 className="wk-fx-card-title">部位</h2>
                                <div className="wk-fx-card-actions">
                                    <WkDropdown
                                        size="sm"
                                        width={240}
                                        value={String(activeSlot)}
                                        ariaLabel="选择声骸部位"
                                        onChange={(next) => setActiveSlot(Number(next))}
                                        options={plan.slots.map((slot, index) => ({
                                            value: String(index),
                                            label: `${index + 1} 号位 · ${mainStatShort(slot.mainStat?.type) || '未选主词条'} · ${slot.cost}C`
                                        }))}
                                    />
                                </div>
                            </div>
                            <SubstatSlotEditor
                                index={activeSlot}
                                slot={plan.slots[activeSlot]}
                                onChange={(next) => updateSlot(activeSlot, next)}
                            />
                        </section>
                        <div className="wk-substat-pc">
                            {plan.slots.map((slot, index) => (
                                <section key={index} className="wk-fx-card">
                                    <div className="wk-fx-card-head">
                                        <h2 className="wk-fx-card-title">部位 {index + 1}</h2>
                                    </div>
                                    <SubstatSlotEditor
                                        index={index}
                                        slot={slot}
                                        onChange={(next) => updateSlot(index, next)}
                                    />
                                </section>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
            <WkConfirm
                open={confirmRestore}
                title={`恢复「${characterName}」的默认词条方案？`}
                description={
                    hasSaved
                        ? dirty
                            ? '将删除已保存方案，按默认推导方案恢复；当前未保存的改动也会丢弃。不可撤销。'
                            : '将删除已保存方案，按默认推导方案恢复。不可撤销。'
                        : '当前没有已保存方案；将丢弃未保存的改动，恢复默认推导方案。'
                }
                confirmLabel="恢复默认"
                busy={pending}
                onClose={() => setConfirmRestore(false)}
                onConfirm={onRestoreDefault}
            >
                <RestoreChanges
                    summary={
                        hasSaved
                            ? '恢复后该角色回到未保存默认方案状态。'
                            : '恢复后编辑区回到默认推导方案。'
                    }
                    groups={
                        restorePreview.length > 0
                            ? restorePreview
                            : [
                                  {
                                      title: '方案变化',
                                      rows: [],
                                      empty: '当前方案与默认推导方案一致。'
                                  }
                              ]
                    }
                />
            </WkConfirm>
        </>
    )
}
