// 顶栏：左侧品牌回主页；右侧是「我的」、主题切换、启动器、管理员编辑锁等入口。
// 窄屏顶栏按钮收成纯图标；内容页入口收进居中弹窗菜单，不使用下拉面板或底部抽屉。
import Link from 'next/link'
import WkGlyph from './wk-glyph'
import { getViewerLocks } from '@/lib/edit-locks'
import ToyHeaderAuth from '@/lib/bilibili-toy/components/toy-header-auth'
import WkLockPopover from './lock-popover'
import WkThemeToggle from './theme-toggle'
import WkTopbarMenu from './topbar-menu'

export default async function WkTopbar() {
    const viewer = await getViewerLocks()

    const agentHref = viewer.isAdmin ? '/agent/admin' : '/agent/user'

    // 菜单保留完整导航；编辑入口只放在各自的展示页
    const menuItems = [
        { key: 'home', label: '工坊首页', href: '/', icon: 'mdi:home-outline' },
        { key: 'my', label: '我的工程', href: viewer.signedIn ? '/me' : '/login?redirect=/me', icon: 'mdi:folder-account-outline' },
        { key: 'upload', label: '上传工程', href: viewer.signedIn ? '/upload' : '/login?redirect=/upload', icon: 'mdi:upload-outline' },
        { key: 'buff', label: 'Buff 集', href: '/buff-sets', icon: 'mdi:view-dashboard-outline' },
        { key: 'substat', label: '标准词条集', href: '/substat-sets', icon: 'mdi:format-list-checks' },
        { key: 'entity', label: '实体信息', href: '/entity-infos', icon: 'mdi:book-open-variant' },
        { key: 'agent', label: 'AI 工作台', href: viewer.signedIn ? agentHref : '/login?redirect=/agent/user', icon: 'mdi:robot-outline' },
        ...(viewer.isAdmin
            ? [
                  { key: 'projects', label: '工程管理', href: '/admin/projects', icon: 'mdi:clipboard-text-outline' },
                  { key: 'users', label: '管理员管理', href: '/admin/users', icon: 'mdi:account-cog-outline' }
              ]
            : []),
        { key: 'launcher', label: '工具箱启动器', href: '/launcher', icon: 'mdi:rocket-launch-outline' }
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
                        <Link href="/me" className="wk-toplink" aria-label="我的" title="我的">
                            <WkGlyph name="account" className="wk-nav-icon" />
                            <span className="wk-toplink-label">我的</span>
                        </Link>
                    ) : (
                        <ToyHeaderAuth />
                    )}
                    <Link href="/launcher" className="wk-toplink" aria-label="椰果工具箱启动器" title="椰果工具箱启动器">
                        <WkGlyph name="rocket" className="wk-nav-icon" />
                        <span className="wk-toplink-label">启动器</span>
                    </Link>
                    {viewer.signedIn && (
                        <Link href={agentHref} className="wk-toplink" aria-label="AI 工作台" title="AI 工作台">
                            <WkGlyph name="robot" className="wk-nav-icon" />
                            <span className="wk-toplink-label">AI 工作台</span>
                        </Link>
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
