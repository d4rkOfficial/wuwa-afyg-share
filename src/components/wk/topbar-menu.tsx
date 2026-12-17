'use client'

// 顶栏菜单与链接弹窗：窄屏、管理入口都用居中弹窗，不用下拉与底部抽屉。
import { useState } from 'react'
import Link from 'next/link'
import { Icon } from '@iconify/react'
import { WkButton, WkDialog } from '@/design'

export interface WkTopbarMenuItem {
    key: string
    label: string
    href: string
    icon?: string
}

export default function WkTopbarMenu({
    label,
    items,
    icon,
    size = 'md',
    iconOnly = false,
    variant = 'quiet'
}: {
    label: string
    items: ReadonlyArray<WkTopbarMenuItem>
    icon?: string
    size?: 'md' | 'sm'
    /** 只显示图标（label 降为 aria-label / title） */
    iconOnly?: boolean
    variant?: 'outline' | 'quiet'
}) {
    const [open, setOpen] = useState(false)

    if (items.length === 0) return null

    return (
        <>
            {iconOnly ? (
                <WkButton
                    type="button"
                    size={size}
                    variant={variant}
                    iconOnly
                    aria-label={label}
                    title={label}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    onClick={() => setOpen(true)}
                >
                    {icon && <Icon icon={icon} className="wk-nav-icon" aria-hidden="true" />}
                </WkButton>
            ) : (
                <WkButton
                    type="button"
                    size={size}
                    variant={variant}
                    aria-label={label}
                    title={label}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    leading={icon ? <Icon icon={icon} className="wk-nav-icon" aria-hidden="true" /> : undefined}
                    onClick={() => setOpen(true)}
                >
                    <span className="wk-toplink-label">{label}</span>
                </WkButton>
            )}

            <WkDialog
                open={open}
                onClose={() => setOpen(false)}
                title={label}
                width={420}
                footer={
                    <WkButton variant="quiet" size="sm" onClick={() => setOpen(false)}>
                        关闭
                    </WkButton>
                }
            >
                <nav className="wk-menu-links" aria-label={label}>
                    {items.map((item) => (
                        <Link
                            key={item.key}
                            href={item.href}
                            className="wk-menu-link-row"
                            onClick={() => setOpen(false)}
                        >
                            {item.icon && <Icon icon={item.icon} className="wk-nav-icon" aria-hidden="true" />}
                            <span>{item.label}</span>
                            <Icon icon="mdi:chevron-right" className="wk-menu-link-arrow" aria-hidden="true" />
                        </Link>
                    ))}
                </nav>
            </WkDialog>
        </>
    )
}
