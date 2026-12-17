'use client'

// 数据总控 · 二级快照管理弹窗：标准词条集 / 实体信息各自独立。
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkButton, WkDialog, WkInput, wkToast } from '@/design'
import {
    deleteStateSnapshot,
    listStateSnapshots,
    restoreStateSnapshot,
    saveStateSnapshot,
    type StateSnapshotDomain,
    type StateSnapshotView
} from '@/lib/actions/state-snapshots'
import { timeAgo } from '@/lib/utils/format'

const TITLES: Record<StateSnapshotDomain, string> = {
    substat_sets: '标准词条集快照管理',
    entity_infos: '实体信息快照管理'
}

export default function StateSnapshotManager({
    domain,
    open,
    onClose
}: {
    domain: StateSnapshotDomain
    open: boolean
    onClose: () => void
}) {
    const router = useRouter()
    const [pending, startTransition] = useTransition()
    const [snapshots, setSnapshots] = useState<StateSnapshotView[] | null>(null)
    const [note, setNote] = useState('')
    const [confirmRestore, setConfirmRestore] = useState<string | null>(null)
    const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
    const loading = snapshots === null

    async function refreshList() {
        const res = await listStateSnapshots(domain)
        if (res.error) {
            wkToast(res.error, 'error')
            setSnapshots([])
            return
        }
        setSnapshots(res.data?.snapshots ?? [])
    }

    useEffect(() => {
        if (!open) return
        let alive = true
        void (async () => {
            const res = await listStateSnapshots(domain)
            if (!alive) return
            if (res.error) {
                wkToast(res.error, 'error')
                setSnapshots([])
                return
            }
            setSnapshots(res.data?.snapshots ?? [])
        })()
        return () => {
            alive = false
        }
    }, [open, domain])

    function createSnapshot() {
        startTransition(async () => {
            const res = await saveStateSnapshot(domain, note)
            if (res.error) {
                wkToast(res.error, 'error')
                return
            }
            setNote('')
            wkToast(res.data?.message ?? '已创建快照', 'ok')
            await refreshList()
            router.refresh()
        })
    }

    function restoreSnapshot(id: string) {
        startTransition(async () => {
            const res = await restoreStateSnapshot(domain, id)
            if (res.error) {
                wkToast(res.error, 'error')
                return
            }
            setConfirmRestore(null)
            wkToast(res.data?.message ?? '已恢复', 'ok')
            await refreshList()
            router.refresh()
        })
    }

    function removeSnapshot(id: string) {
        startTransition(async () => {
            const res = await deleteStateSnapshot(domain, id)
            if (res.error) {
                wkToast(res.error, 'error')
                return
            }
            setConfirmDelete(null)
            wkToast(res.data?.message ?? '已删除快照', 'ok')
            await refreshList()
            router.refresh()
        })
    }

    return (
        <WkDialog
            open={open}
            onClose={onClose}
            title={TITLES[domain]}
            width={540}
            footer={
                <WkButton variant="quiet" size="sm" onClick={onClose}>
                    关闭
                </WkButton>
            }
        >
            <div className="wk-snap-create">
                <WkInput
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={100}
                    placeholder="快照名称"
                    aria-label="快照名称"
                />
                <WkButton
                    size="sm"
                    variant="primary"
                    disabled={pending || !note.trim()}
                    onClick={createSnapshot}
                    leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                >
                    创建快照
                </WkButton>
            </div>

            {loading || !snapshots ? (
                <p className="wk-meta">加载中…</p>
            ) : snapshots.length === 0 ? (
                <p className="wk-meta">暂无快照</p>
            ) : (
                <div className="wk-snap-list">
                    {snapshots.map((snapshot) => (
                        <div key={snapshot.id} className="wk-snap-item">
                            <div className="wk-snap-main">
                                <strong>{snapshot.note || '（无备注）'}</strong>
                                <span>{timeAgo(snapshot.createdAt)}</span>
                            </div>
                            <div className="wk-snap-actions">
                                {confirmRestore === snapshot.id ? (
                                    <WkButton
                                        size="sm"
                                        variant="primary"
                                        disabled={pending}
                                        onClick={() => restoreSnapshot(snapshot.id)}
                                    >
                                        确认恢复
                                    </WkButton>
                                ) : (
                                    <WkButton
                                        size="sm"
                                        disabled={pending}
                                        onClick={() => {
                                            setConfirmDelete(null)
                                            setConfirmRestore(snapshot.id)
                                        }}
                                    >
                                        恢复
                                    </WkButton>
                                )}
                                {confirmDelete === snapshot.id ? (
                                    <WkButton
                                        size="sm"
                                        variant="danger"
                                        disabled={pending}
                                        onClick={() => removeSnapshot(snapshot.id)}
                                    >
                                        确认删除
                                    </WkButton>
                                ) : (
                                    <WkButton
                                        size="sm"
                                        variant="danger"
                                        disabled={pending}
                                        onClick={() => {
                                            setConfirmRestore(null)
                                            setConfirmDelete(snapshot.id)
                                        }}
                                    >
                                        删除
                                    </WkButton>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </WkDialog>
    )
}
