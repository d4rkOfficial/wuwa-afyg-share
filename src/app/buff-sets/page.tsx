import '@/design/wk-buffs.css'
import '@/design/wk-display.css'
import SetupNotice from '@/components/setup-notice'
import BuffSetsBrowser from '@/components/wk/buff-sets-browser'
import { WkContainer, WkPageHead, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { fetchEntityList, type ToolListEntry } from '@/lib/upstream'
import { upgradeBuffSetRowV2 } from '@/lib/buff-snapshots/migrate-v2'
import type { BuffSetRow } from '@/lib/types/db'

export const dynamic = 'force-dynamic'

export default async function BuffSetsPage() {
    if (!hasEnv()) return <SetupNotice />

    const supabase = await createClient()
    // 只读 buff_sets：分组名（folder）是"游戏原文案"级别的一长串，本页不再展示，也就不必再查
    const [{ data, error }, listResults, entityIcons] = await Promise.all([
        supabase
            .from('buff_sets')
            .select('id, entity_type, entity_name, buff_name, scope, exclusive, condition, buff_set, sort_order')
            .order('sort_order', { ascending: true }),
        Promise.allSettled([
            fetchEntityList('character'),
            fetchEntityList('weapon'),
            fetchEntityList('echo'),
            fetchEntityList('echo-set')
        ]),
        getEntityIcons()
    ])

    // 读取边界归一化：v1 形状仍可能出现在这里（刚用旧快照还原过），按 v2 规则就地归一化后再渲染
    const rows = ((data ?? []) as BuffSetRow[]).map((row) => upgradeBuffSetRowV2(row).row)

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

    const {
        data: { user }
    } = await supabase.auth.getUser()
    const viewer = await getViewerLocks()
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
                {error && <p className="wk-meta">加载失败：{error.message}</p>}
                <BuffSetsBrowser
                    rows={rows}
                    entityLists={entityLists}
                    entityIcons={entityIcons}
                    canEdit={canEdit}
                    signedIn={Boolean(user)}
                />
            </WkContainer>
        </WkRoot>
    )
}
