import '@/design/wk-overlay.css'
import '@/design/wk-editor.css'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Icon } from '@iconify/react'
// 旧内部组件（Buff 编辑器本体与弹窗）仍依赖这份样式，只在本路由加载
import BuffEditor from '@/components/wk/buff-editor'
import BuffSnapshotPanel from '@/components/admin/buff-snapshot-panel'
import { WkContainer, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import type { BuffFolderRow, BuffSetRow } from '@/lib/types/db'

export const metadata: Metadata = {
    title: 'Buff 集编辑'
}

export const dynamic = 'force-dynamic'

/** @desc query 里的初始选中实体（图鉴纠错深链带入）：entity=类型，name=实体名 */
function parseInitial(query: Record<string, string | string[] | undefined>): {
    entity?: string
    name?: string
} {
    const entity = typeof query.entity === 'string' ? query.entity.trim() : ''
    const name = typeof query.name === 'string' ? query.name.trim() : ''
    return { ...(entity ? { entity } : {}), ...(name ? { name } : {}) }
}

export default async function EditBuffSetsPage({
    searchParams
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    if (!hasEnv()) {
        return (
            <WkRoot>
                <WkContainer>
                    <p className="wk-meta">服务未配置</p>
                </WkContainer>
            </WkRoot>
        )
    }

    const query = await searchParams
    const initial = parseInitial(query)
    const supabase = await createClient()
    const {
        data: { user }
    } = await supabase.auth.getUser()
    // 未登录跳登录，并保留完整 query（纠错深链登录后要回到同一实体）
    if (!user) {
        const sp = new URLSearchParams()
        if (initial.entity) sp.set('entity', initial.entity)
        if (initial.name) sp.set('name', initial.name)
        const suffix = sp.toString()
        const target = `/edit/buff-sets${suffix ? `?${suffix}` : ''}`
        redirect(`/login?redirect=${encodeURIComponent(target)}`)
    }

    const { isAdmin, locks } = await getViewerLocks()
    const canEdit = isAdmin || !locks.buffSetsLocked
    if (!canEdit) {
        return (
            <WkRoot>
                <WkContainer>
                    <div className="wk-empty wk-empty--card" style={{ marginTop: 24 }}>
                        <p>Buff 集编辑当前处于锁定状态</p>
                        <p className="wk-meta">仅管理员可编辑，需要编辑请联系管理员。</p>
                        <Link href="/buff-sets" className="wk-btn wk-btn--sm">
                            返回 Buff 集
                        </Link>
                    </div>
                </WkContainer>
            </WkRoot>
        )
    }

    const [{ data }, { data: folderData }] = await Promise.all([
        supabase
            .from('buff_sets')
            .select('id, entity_type, entity_name, buff_name, scope, exclusive, condition, buff_set, sort_order')
            .order('entity_type', { ascending: true })
            .order('entity_name', { ascending: true })
            .order('sort_order', { ascending: true }),
        supabase
            .from('buff_folders')
            .select('id, entity_type, entity_name, name, sort_order')
            .order('sort_order', { ascending: true })
    ])
    const rows = (data ?? []) as BuffSetRow[]
    const folders = (folderData ?? []) as BuffFolderRow[]
    // 实体图标：打开实体弹窗每行左侧的头像（上游挂了会降级成通用图标，不影响编辑）
    const entityIcons = await getEntityIcons()

    return (
        /* 工作台整页不滚：高度锁在一屏内，只有编辑卡内部滚动（标签栏钉顶、保存条钉底）。
           页面不再有标题块：快照入口挂在标签栏右端，编辑区占满顶栏以下。 */
        <WkRoot className="wk-workbench">
            <WkContainer className="wk-workbench-in">
                <div className="wk-edit-top">
                    <Link href="/buff-sets" className="wk-edit-back">
                        <Icon icon="mdi:chevron-left" className="wk-nav-icon" aria-hidden="true" />
                        Buff 集
                    </Link>
                    <span className="wk-edit-top-title">{isAdmin ? 'Buff 集管理' : 'Buff 集编辑'}</span>
                    {(initial.name || initial.entity) && <span className="wk-badge wk-badge--accent">工具箱纠错</span>}
                </div>
                <div className="wk-workbench-body">
                    <BuffEditor
                        rows={rows}
                        folders={folders}
                        isAdmin={isAdmin}
                        buffLocks={locks.buffLocks}
                        entityIcons={entityIcons}
                        title={isAdmin ? 'Buff 集管理' : 'Buff 集编辑'}
                        action={isAdmin ? <BuffSnapshotPanel /> : undefined}
                        initialEntity={initial.entity}
                        initialName={initial.name}
                    />
                </div>
            </WkContainer>
        </WkRoot>
    )
}
