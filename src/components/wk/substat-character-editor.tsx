'use client'

// 标准词条集 · 单个角色的编辑台（一个标签页 = 一个角色）。
// 结构对齐 Buff 编辑台：左侧是**五个声骸部位**的列表，右侧是选中部位的编辑框，
// 底部一条保存条。角色名来自「添加角色」，不再手输。
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import SubstatSlotEditor from '@/components/admin/substat-slot-editor'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkButton, WkDropdown, WkIconButton, wkToast } from '@/design'
import { upsertSubstatSet } from '@/lib/actions/substat-sets'
import { setSubstatSetLock } from '@/lib/actions/edit-locks'
import { mainStatShort } from '@/lib/consts/echo-stats'
import { createDefaultEchoPlan, createEmptyEchoPlan, validateEchoPlan } from '@/lib/utils/echo-plan'
import type { EchoPlan, EchoPlanSlot, StandardSubstatSetRow } from '@/lib/types/db'

function snapshot(plan: EchoPlan): string {
    return JSON.stringify(plan)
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

    const [plan, setPlan] = useState<EchoPlan>(() => initialRow?.plan ?? initialPlan ?? createDefaultEchoPlan())
    const [baseline, setBaseline] = useState(() =>
        snapshot(initialRow ? initialRow.plan : createEmptyEchoPlan())
    )
    const [activeSlot, setActiveSlot] = useState(0)

    const canWrite = isAdmin || (!locked && !globalLocked)
    const dirty = snapshot(plan) !== baseline
    const planCheck = useMemo(() => validateEchoPlan(plan), [plan])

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
            const result = await upsertSubstatSet({ characterName, plan, note: initialRow?.note ?? '' })
            if (result.error) {
                wkToast(result.error, 'error')
                return
            }
            setBaseline(snapshot(plan))
            onDirtyChange?.(false)
            wkToast(`已保存「${characterName}」的标准词条方案`, 'ok')
            router.refresh()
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
    )
}
