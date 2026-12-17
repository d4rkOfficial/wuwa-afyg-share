'use client'

// 顶栏「数据总控」：居中弹窗内管理三个数据域的全局锁与各自的快照管理（快照为二级弹窗）。
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import WkGlyph from './wk-glyph'
import BuffSnapshotPanel from '@/components/admin/buff-snapshot-panel'
import StateSnapshotManager from '@/components/admin/state-snapshot-manager'
import { WkButton, WkDialog, wkToast } from '@/design'
import { setEditLock } from '@/lib/actions/edit-locks'
import type { EditScope } from '@/lib/types/db'

const ROWS: Array<{ scope: EditScope; label: string }> = [
    { scope: 'buff_sets', label: 'Buff集编辑' },
    { scope: 'substat_sets', label: '标准词条集编辑' },
    { scope: 'entity_infos', label: '实体信息编辑' }
]

type SnapshotTarget = EditScope

export default function WkLockPopover({
    buffSetsLocked,
    substatSetsLocked,
    entityInfosLocked
}: {
    buffSetsLocked: boolean
    substatSetsLocked: boolean
    entityInfosLocked: boolean
}) {
    const router = useRouter()
    const [open, setOpen] = useState(false)
    const [snapshot, setSnapshot] = useState<SnapshotTarget | null>(null)
    const [pending, startTransition] = useTransition()
    const [locks, setLocks] = useState<Record<EditScope, boolean>>({
        buff_sets: buffSetsLocked,
        substat_sets: substatSetsLocked,
        entity_infos: entityInfosLocked
    })

    const anyLocked = locks.buff_sets || locks.substat_sets || locks.entity_infos

    useEffect(() => {
        if (!snapshot) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopImmediatePropagation()
            setSnapshot(null)
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
    }, [snapshot])

    function setLock(scope: EditScope, next: boolean) {
        if (locks[scope] === next) return
        setLocks((prev) => ({ ...prev, [scope]: next }))
        startTransition(async () => {
            const result = await setEditLock(scope, next)
            if (result.error) {
                setLocks((prev) => ({ ...prev, [scope]: !next }))
                wkToast(result.error, 'error')
                return
            }
            wkToast(next ? '已闭锁：仅管理员可编辑' : '已开放：登录用户可编辑', 'ok')
            router.refresh()
        })
    }

    function closeSnapshot() {
        setSnapshot(null)
    }

    return (
        <>
            <WkButton
                type="button"
                variant="quiet"
                size="sm"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label="数据总控"
                title="数据总控"
                leading={
                    <span className="wk-lock-trigger">
                        <WkGlyph name="tune" className="wk-nav-icon" />
                        {anyLocked && <span className="wk-lockdot" aria-hidden="true" />}
                    </span>
                }
                onClick={() => setOpen(true)}
            >
                <span className="wk-toplink-label">数据总控</span>
            </WkButton>

            <WkDialog
                open={open}
                onClose={() => setOpen(false)}
                title="数据总控"
                width={520}
                footer={
                    <WkButton variant="quiet" size="sm" onClick={() => setOpen(false)}>
                        关闭
                    </WkButton>
                }
            >
                <div className="wk-lock-list">
                    {ROWS.map((row) => {
                        const locked = locks[row.scope]
                        return (
                            <div className="wk-control-card" key={row.scope}>
                                <span className="wk-control-title">{row.label}</span>
                                <WkButton
                                    size="sm"
                                    onClick={() => setSnapshot(row.scope)}
                                    leading={<WkGlyph name="camera" className="wk-nav-icon" />}
                                >
                                    快照
                                </WkButton>
                                <div
                                    className="wk-pill-tab"
                                    role="group"
                                    aria-label={`${row.label}锁状态`}
                                >
                                    <button
                                        type="button"
                                        className="wk-pill-option"
                                        aria-pressed={locked}
                                        disabled={pending}
                                        onClick={() => setLock(row.scope, true)}
                                    >
                                        闭锁
                                    </button>
                                    <button
                                        type="button"
                                        className="wk-pill-option"
                                        aria-pressed={!locked}
                                        disabled={pending}
                                        onClick={() => setLock(row.scope, false)}
                                    >
                                        开放
                                    </button>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </WkDialog>

            {snapshot === 'buff_sets' && <BuffSnapshotPanel open onClose={closeSnapshot} />}
            {snapshot === 'substat_sets' && (
                <StateSnapshotManager domain="substat_sets" open onClose={closeSnapshot} />
            )}
            {snapshot === 'entity_infos' && (
                <StateSnapshotManager domain="entity_infos" open onClose={closeSnapshot} />
            )}
        </>
    )
}
