import '@/design/wk-overlay.css'
import '@/design/wk-editor.css'
// 实体 info 工作台自有样式（列表 / 编辑器 / 保存条），只在本路由加载
import '@/design/wk-entity-info.css'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Icon } from '@iconify/react'
import EntityInfoEditor, { type EntityInfoOverrideRow } from '@/components/admin/entity-info-editor'
import { WkContainer, WkRoot } from '@/design'
import { getViewerLocks, isScopeUnlocked } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { fetchEntityList, type ToolListEntry } from '@/lib/upstream'
import { GAME_ENTITIES, type GameEntity } from '@/lib/upstream/types'

export const metadata: Metadata = {
    title: '实体数据管理'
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

/** @desc 四类实体 info 的可视化管理工作台：登录 + 编辑锁判定，非管理员只读 */
export default async function EditEntityInfosPage({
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
        const target = `/edit/entity-infos${suffix ? `?${suffix}` : ''}`
        redirect(`/login?redirect=${encodeURIComponent(target)}`)
    }

    const { isAdmin, locks } = await getViewerLocks()
    // 编辑锁：管理员始终可写；entity_infos 全局锁关闭且该实体未被单独锁定时登录用户可写。
    // 条目级锁随实体在编辑器内逐条判定，这里只下发全局可写位与锁快照。
    const scopeUnlocked = isScopeUnlocked(locks, 'entity_infos')
    const canEdit = isAdmin || scopeUnlocked

    // 上游列表走与 /api/game/list 同一实现（fetchEntityList），拿四类全集与版本；
    // 任何一类拉取失败都不阻塞页面，空列表 + 错误提示降级。
    const [listResults, overrideRes, entityIcons] = await Promise.all([
        Promise.allSettled(GAME_ENTITIES.map((entity) => fetchEntityList(entity))),
        supabase
            .from('entity_infos')
            .select('entity_type, entity_name, updated_at')
            .order('updated_at', { ascending: false }),
        getEntityIcons()
    ])

    const lists: Record<GameEntity, ToolListEntry[]> = {
        character: [],
        weapon: [],
        echo: [],
        'echo-set': []
    }
    const versions: Partial<Record<GameEntity, string>> = {}
    const listErrors: Partial<Record<GameEntity, string>> = {}
    listResults.forEach((result, index) => {
        const entity = GAME_ENTITIES[index]
        if (result.status === 'fulfilled') {
            lists[entity] = result.value.items
            versions[entity] = result.value.version
            return
        }
        listErrors[entity] =
            result.reason instanceof Error ? result.reason.message : '上游数据暂不可用'
    })

    if (overrideRes.error) {
        // 表未建 / 数据库暂不可用时按无覆盖处理，页面仍可浏览上游默认信息
        console.warn(`[entity-infos] 读取覆盖行失败：${overrideRes.error.message}`)
    }
    const overrideRows = (overrideRes.data ?? []) as EntityInfoOverrideRow[]

    const icons: Record<GameEntity, Record<string, string>> = {
        character: entityIcons.character,
        weapon: entityIcons.weapon,
        echo: entityIcons.echo,
        'echo-set': entityIcons.set
    }

    return (
        /* 工作台整页不滚：只有左侧列表和右侧编辑区内部滚动 */
        <WkRoot className="wk-workbench">
            <WkContainer className="wk-workbench-in">
                <div className="wk-edit-top">
                    <Link href="/entity-infos" className="wk-edit-back">
                        <Icon icon="mdi:chevron-left" className="wk-nav-icon" aria-hidden="true" />
                        实体信息
                    </Link>
                    <span className="wk-edit-top-title">{isAdmin ? '实体信息管理' : '实体信息编辑'}</span>
                    {(initial.name || initial.entity) && <span className="wk-badge wk-badge--accent">工具箱纠错</span>}
                </div>
                <div className="wk-workbench-body">
                    <EntityInfoEditor
                        lists={lists}
                        versions={versions}
                        listErrors={listErrors}
                        overrideRows={overrideRows}
                        icons={icons}
                        isAdmin={isAdmin}
                        canEdit={canEdit}
                        locked={!scopeUnlocked}
                        entityInfoLocks={locks.entityInfoLocks}
                        title={isAdmin ? '实体数据管理' : '实体数据查看'}
                        initialEntity={initial.entity}
                        initialName={initial.name}
                    />
                </div>
            </WkContainer>
        </WkRoot>
    )
}
