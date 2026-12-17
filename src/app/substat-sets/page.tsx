import '@/design/wk-display.css'
import '@/design/wk-stats.css'
import '@/design/wk-rows.css'
import '@/design/wk-data.css'
import type { Metadata } from 'next'
import SetupNotice from '@/components/setup-notice'
import SubstatSetsBrowser from '@/components/wk/substat-sets-browser'
import { WkContainer, WkPageHead, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { fetchEntityList, type ToolListEntry } from '@/lib/upstream'
import type { StandardSubstatSetRow } from '@/lib/types/db'

export const metadata: Metadata = {
    title: '标准词条集'
}

export const dynamic = 'force-dynamic'

export default async function SubstatSetsPage() {
    if (!hasEnv()) return <SetupNotice />

    const supabase = await createClient()
    const [{ data, error }, characterResult, icons] = await Promise.all([
        supabase
            .from('standard_substat_sets')
            .select('id, character_name, plan, note, updated_at')
            .order('character_name', { ascending: true }),
        fetchEntityList('character').catch((): { items: ToolListEntry[] } => ({ items: [] })),
        getEntityIcons().then((map) => map.character)
    ])
    const rows = (data ?? []) as StandardSubstatSetRow[]
    const characters = characterResult.items

    const {
        data: { user }
    } = await supabase.auth.getUser()
    const viewer = await getViewerLocks()
    const editable = !viewer.locks.substatSetsLocked
    const canEdit = editable || viewer.isAdmin

    return (
        <WkRoot>
            <WkContainer>
                <WkPageHead title="标准词条集" />
                {error && <p className="wk-meta">加载失败：{error.message}</p>}
                <SubstatSetsBrowser
                    rows={rows}
                    characters={characters}
                    icons={icons}
                    canEdit={canEdit}
                    signedIn={Boolean(user)}
                />
            </WkContainer>
        </WkRoot>
    )
}
