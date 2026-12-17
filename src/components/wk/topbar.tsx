// 顶栏：左侧品牌回主页；右侧是「我的」、主题切换、启动器、管理员编辑锁等入口。
// 窄屏把文字入口收进居中弹窗菜单，不使用下拉面板或底部抽屉。
import Link from 'next/link'
import { Icon } from '@iconify/react'
import { getViewerLocks } from '@/lib/edit-locks'
import ToyHeaderAuth from '@/lib/bilibili-toy/components/toy-header-auth'
import WkLockPopover from './lock-popover'
import WkThemeToggle from './theme-toggle'
import WkTopbarMenu from './topbar-menu'

export default async function WkTopbar() {
    const viewer = await getViewerLocks()

    const adminItems = [
        { key: 'projects', label: '工程管理', href: '/admin/projects', icon: 'mdi:clipboard-text-outline' },
        { key: 'entity-infos', label: '实体数据管理', href: '/edit/entity-infos', icon: 'mdi:database-edit-outline' },
        { key: 'users', label: '管理员管理', href: '/admin/users', icon: 'mdi:account-cog-outline' },
        { key: 'agent', label: 'AI 控制台', href: '/agent/admin', icon: 'mdi:robot-outline' }
    ]

    const menuItems = [
        { key: 'my', label: '我的', href: viewer.signedIn ? '/me' : '/login?redirect=/me', icon: 'mdi:account-outline' },
        { key: 'plaza', label: '工程广场', href: '/', icon: 'mdi:compass-outline' },
        { key: 'upload', label: '上传工程', href: viewer.signedIn ? '/upload' : '/login?redirect=/upload', icon: 'mdi:upload-outline' },
        { key: 'buff', label: 'Buff 集', href: '/buff-sets', icon: 'mdi:view-dashboard-outline' },
        { key: 'substat', label: '标准词条集', href: '/substat-sets', icon: 'mdi:format-list-checks' },
        { key: 'entity', label: '实体信息', href: '/entity-infos', icon: 'mdi:book-open-variant' },
        { key: 'launcher', label: '椰果工具箱启动器', href: '/launcher', icon: 'mdi:rocket-launch-outline' },
        ...(viewer.signedIn
            ? [
                  {
                      key: 'agent',
                      label: 'AI 工作台',
                      href: viewer.isAdmin ? '/agent/admin' : '/agent/user',
                      icon: 'mdi:robot-outline'
                  }
              ]
            : []),
        ...(viewer.isAdmin ? adminItems : [])
    ]

    return (
        <header className="wk wk-topbar">
            <div className="wk-topbar-in wk-topbar-in--modern">
                <Link href="/" className="wk-brand" aria-label="椰果工坊，回主页">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/favicon.svg" alt="" className="wk-brand-logo" />
                    <span className="wk-brand-text">椰果工坊</span>
                </Link>

                <span className="wk-spacer" />

                <nav className="wk-topbar-nav" aria-label="快捷入口">
                    {viewer.signedIn ? (
                        <Link href="/me" className="wk-toplink">
                            <Icon icon="mdi:account-outline" className="wk-nav-icon" aria-hidden="true" />
                            <span>我的</span>
                        </Link>
                    ) : (
                        <ToyHeaderAuth />
                    )}
                    <Link href="/launcher" className="wk-toplink">
                        <Icon icon="mdi:rocket-launch-outline" className="wk-nav-icon" aria-hidden="true" />
                        <span>启动器</span>
                    </Link>
                    {viewer.isAdmin && (
                        <WkTopbarMenu
                            label="管理"
                            icon="mdi:cog-outline"
                            items={adminItems}
                            size="sm"
                            variant="quiet"
                        />
                    )}
                </nav>

                <div className="wk-topbar-actions">
                    <WkThemeToggle />
                    {viewer.isAdmin && (
                        <WkLockPopover
                            buffSetsLocked={viewer.locks.buffSetsLocked}
                            substatSetsLocked={viewer.locks.substatSetsLocked}
                            entityInfosLocked={viewer.locks.entityInfosLocked}
                        />
                    )}
                    <span className="wk-topbar-menu">
                        <WkTopbarMenu
                            label="菜单"
                            icon="mdi:menu"
                            items={menuItems}
                            size="sm"
                        />
                    </span>
                </div>
            </div>
        </header>
    )
}
