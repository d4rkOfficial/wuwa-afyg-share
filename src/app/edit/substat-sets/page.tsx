import '@/design/wk-overlay.css'
import '@/design/wk-editor.css'
import '@/design/wk-fx.css'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import SubstatFocusEditor from '@/components/wk/substat-focus-editor'
import { WkContainer, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { createDefaultEchoPlan } from '@/lib/utils/echo-plan'
import { fetchEntityList } from '@/lib/upstream'
import type { StandardSubstatSetRow } from '@/lib/types/db'

export const metadata: Metadata = {
    title: '标准词条集编辑'
}

export const dynamic = 'force-dynamic'

export default async function EditSubstatSetsPage({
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
    const name = typeof query.name === 'string' ? query.name.trim() : ''
    if (!name) redirect('/substat-sets')

    const supabase = await createClient()
    const {
        data: { user }
    } = await supabase.auth.getUser()
    if (!user) {
        const target = `/edit/substat-sets?name=${encodeURIComponent(name)}`
        redirect(`/login?redirect=${encodeURIComponent(target)}`)
    }

    const [{ data }, { isAdmin, locks }, characterResult] = await Promise.all([
        supabase
            .from('standard_substat_sets')
            .select('id, character_name, plan, note, updated_at')
            .eq('character_name', name)
            .maybeSingle(),
        getViewerLocks(),
        fetchEntityList('character').catch(() => ({ items: [] }))
    ])
    const row = (data as StandardSubstatSetRow | null) ?? undefined
    const validName = characterResult.items.some((item) => item.name === name)
    if (!validName) redirect('/substat-sets')

    return (
        <WkRoot className="wk-workbench">
            <WkContainer className="wk-workbench-in">
                <div className="wk-workbench-body">
                    <SubstatFocusEditor
                        characterName={name}
                        initialRow={row}
                        initialPlan={createDefaultEchoPlan()}
                        isAdmin={isAdmin}
                        locked={Boolean(locks.substatLocks[name])}
                        globalLocked={locks.substatSetsLocked}
                    />
                </div>
            </WkContainer>
        </WkRoot>
    )
}
