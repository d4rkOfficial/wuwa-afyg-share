import '@/design/wk-entity-info.css'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon } from '@iconify/react'
import SetupNotice from '@/components/setup-notice'
import EntityInfosBrowser from '@/components/wk/entity-infos-browser'
import { WkContainer, WkPageHead, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { fetchEntityList, type ToolListEntry } from '@/lib/upstream'
import { GAME_ENTITIES, type GameEntity } from '@/lib/upstream/types'

export const metadata: Metadata = { title: '实体信息' }
export const dynamic = 'force-dynamic'

export default async function EntityInfosPage() {
    if (!hasEnv()) return <SetupNotice />

    const supabase = await createClient()
    const [listResults, overrideRes, entityIcons, viewer] = await Promise.all([
        Promise.allSettled(GAME_ENTITIES.map((entity) => fetchEntityList(entity))),
        supabase.from('entity_infos').select('entity_type, entity_name, updated_at').order('updated_at', { ascending: false }),
        getEntityIcons(),
        getViewerLocks()
    ])

    const lists: Record<GameEntity, ToolListEntry[]> = { character: [], weapon: [], echo: [], 'echo-set': [] }
    const listErrors: Partial<Record<GameEntity, string>> = {}
    listResults.forEach((result, index) => {
        const entity = GAME_ENTITIES[index]
        if (result.status === 'fulfilled') lists[entity] = result.value.items
        else listErrors[entity] = result.reason instanceof Error ? result.reason.message : '上游数据暂不可用'
    })
    if (overrideRes.error) console.warn(`[entity-infos] 读取覆盖行失败：${overrideRes.error.message}`)

    const icons: Record<GameEntity, Record<string, string>> = {
        character: entityIcons.character,
        weapon: entityIcons.weapon,
        echo: entityIcons.echo,
        'echo-set': entityIcons.set
    }
    const canEdit = viewer.isAdmin || !viewer.locks.entityInfosLocked
    const editHref = canEdit
        ? viewer.signedIn
            ? '/edit/entity-infos'
            : '/login?redirect=/edit/entity-infos'
        : null

    return (
        <WkRoot>
            <WkContainer>
                <WkPageHead
                    title="实体信息"
                    sub={viewer.isAdmin ? '角色、武器、声骸、套装的图鉴资料与工坊修订' : '查看图鉴资料与工坊修订'}
                    actions={
                        editHref ? (
                            <Link href={editHref} className="wk-btn wk-btn--primary">
                                <Icon icon="mdi:pencil-outline" className="wk-nav-icon" aria-hidden="true" />
                                {viewer.signedIn ? '编辑' : '登录后编辑'}
                            </Link>
                        ) : (
                            <span className="wk-badge">全局锁定</span>
                        )
                    }
                />
                <EntityInfosBrowser
                    lists={lists}
                    listErrors={listErrors}
                    icons={icons}
                    overrides={(overrideRes.data ?? []) as Array<{ entity_type: GameEntity; entity_name: string; updated_at: string }>}
                    canEdit={canEdit}
                    signedIn={viewer.signedIn}
                />
            </WkContainer>
        </WkRoot>
    )
}
