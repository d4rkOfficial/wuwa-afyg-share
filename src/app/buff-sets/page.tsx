import '@/design/wk-buffs.css'
import '@/design/wk-display.css'
import SetupNotice from '@/components/setup-notice'
import BuffSetsBrowser from '@/components/wk/buff-sets-browser'
import { WkContainer, WkPageHead, WkRoot } from '@/design'
import { hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { fetchEntityList, type ToolListEntry } from '@/lib/upstream'

export const dynamic = 'force-dynamic'

export default async function BuffSetsPage() {
    if (!hasEnv()) return <SetupNotice />

    // 展示页只读实体列表；Buff 详情在弹窗打开时按实体单独读取，避免整表下发。
    const [listResults, entityIcons, viewer] = await Promise.all([
        Promise.allSettled([
            fetchEntityList('character'),
            fetchEntityList('weapon'),
            fetchEntityList('echo'),
            fetchEntityList('echo-set')
        ]),
        getEntityIcons(),
        getViewerLocks()
    ])

    const entityLists: Record<'character' | 'weapon' | 'echo' | 'set', ToolListEntry[]> = {
        character: [],
        weapon: [],
        echo: [],
        set: []
    }
    const listGroups = ['character', 'weapon', 'echo', 'set'] as const
    listResults.forEach((result, index) => {
        if (result.status === 'fulfilled') entityLists[listGroups[index]] = result.value.items
    })

    const editable = !viewer.locks.buffSetsLocked
    const canEdit = editable || viewer.isAdmin
    return (
        <WkRoot>
            <WkContainer>
                <WkPageHead
                    title="Buff 集"
                    actions={
                        <a href="/api/buff-sets/export" className="wk-btn wk-btn--sm">
                            导出 SQL
                        </a>
                    }
                />
                <BuffSetsBrowser
                    entityLists={entityLists}
                    entityIcons={entityIcons}
                    canEdit={canEdit}
                    signedIn={viewer.signedIn}
                />
            </WkContainer>
        </WkRoot>
    )
}
