'use client'

// 顶栏「编辑锁」：居中弹窗内管理三个数据域的全局锁，窄屏同样可用。
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Icon } from '@iconify/react'
import { WkButton, WkDialog, WkSwitch, wkToast } from '@/design'
import { setEditLock } from '@/lib/actions/edit-locks'
import type { EditScope } from '@/lib/types/db'

const ROWS: Array<{ scope: EditScope; label: string; hint: string }> = [
    { scope: 'buff_sets', label: 'Buff 集', hint: '条目级锁在编辑页逐个实体设置' },
    { scope: 'substat_sets', label: '标准词条集', hint: '条目级锁在编辑页逐个角色设置' },
    { scope: 'entity_infos', label: '实体数据', hint: '角色、武器、声骸、套装的 info 覆盖' }
]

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
    const [pending, startTransition] = useTransition()
    const [locks, setLocks] = useState<Record<EditScope, boolean>>({
        buff_sets: buffSetsLocked,
        substat_sets: substatSetsLocked,
        entity_infos: entityInfosLocked
    })

    const anyLocked = locks.buff_sets || locks.substat_sets || locks.entity_infos

    function toggle(scope: EditScope) {
        const next = !locks[scope]
        setLocks((prev) => ({ ...prev, [scope]: next }))
        startTransition(async () => {
            const result = await setEditLock(scope, next)
            if (result.error) {
                setLocks((prev) => ({ ...prev, [scope]: !next }))
                wkToast(result.error, 'error')
                return
            }
            wkToast(next ? '已锁定：仅管理员可编辑' : '已开放：登录用户可编辑', 'ok')
            router.refresh()
        })
    }

    return (
        <>
            <WkButton
                type="button"
                variant="quiet"
                size="sm"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label="编辑锁"
                title="编辑锁"
                leading={
                    <span className="wk-lock-trigger">
                        <Icon
                            icon={anyLocked ? 'mdi:lock-outline' : 'mdi:lock-open-variant-outline'}
                            className="wk-nav-icon"
                            aria-hidden="true"
                        />
                        {anyLocked && <span className="wk-lockdot" aria-hidden="true" />}
                    </span>
                }
                onClick={() => setOpen(true)}
            >
                <span className="wk-toplink-label">编辑锁</span>
            </WkButton>

            <WkDialog
                open={open}
                onClose={() => setOpen(false)}
                title="编辑锁"
                width={460}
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
                            <div className="wk-lock-row" key={row.scope}>
                                <div className="wk-lock-row-main">
                                    <span className="wk-lock-row-title">{row.label}</span>
                                    <span className="wk-meta">
                                        {locked ? '仅管理员可编辑' : '登录用户可编辑'} · {row.hint}
                                    </span>
                                </div>
                                <WkSwitch
                                    checked={locked}
                                    onChange={() => toggle(row.scope)}
                                    label={`${row.label}锁定`}
                                    disabled={pending}
                                />
                            </div>
                        )
                    })}
                </div>
                <p className="wk-meta">锁状态对所有访客生效。</p>
            </WkDialog>
        </>
    )
}
