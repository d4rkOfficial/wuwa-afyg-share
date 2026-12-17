import '@/design/wk-stats.css'
import '@/design/wk-rows.css'
import '@/design/wk-data.css'
import type { Metadata } from 'next'
import Link from 'next/link'
import SetupNotice from '@/components/setup-notice'
import SubstatSetsBrowser from '@/components/wk/substat-sets-browser'
import { WkContainer, WkPageHead, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { getCharElements } from '@/lib/data/char-elements-latest'
import type { StandardSubstatSetRow } from '@/lib/types/db'

export const metadata: Metadata = {
    title: '标准词条集'
}

export const dynamic = 'force-dynamic'

export default async function SubstatSetsPage() {
    if (!hasEnv()) return <SetupNotice />

    const supabase = await createClient()
    const { data, error } = await supabase
        .from('standard_substat_sets')
        .select('id, character_name, plan, note, updated_at')
        .order('character_name', { ascending: true })
    const rows = (data ?? []) as StandardSubstatSetRow[]

    const {
        data: { user }
    } = await supabase.auth.getUser()
    const viewer = await getViewerLocks()
    const editable = !viewer.locks.substatSetsLocked
    const canEdit = editable || viewer.isAdmin
    const [icons, charElements] = await Promise.all([getEntityIcons().then((map) => map.character), getCharElements()])

    return (
        <WkRoot>
            <WkContainer>
                <WkPageHead
                    title="标准词条集"
                    sub={`${rows.length} 个角色的声骸词条方案`}
                    actions={
                        canEdit ? (
                            <Link
                                href={user ? '/edit/substat-sets' : '/login?redirect=/edit/substat-sets'}
                                className="wk-btn wk-btn--primary"
                            >
                                {user ? '编辑' : '登录后编辑'}
                            </Link>
                        ) : (
                            <span className="wk-badge">全局锁定</span>
                        )
                    }
                />

                <div style={{ marginTop: 16 }}>
                    {error ? (
                        <p className="wk-meta">加载失败：{error.message}</p>
                    ) : rows.length === 0 ? (
                        <p className="wk-meta" style={{ padding: '24px 0' }}>
                            暂时还没有收录任何特殊角色的标准词条集
                        </p>
                    ) : (
                        <SubstatSetsBrowser
                            rows={rows}
                            icons={icons}
                            elements={charElements}
                        />
                    )}
                </div>
            </WkContainer>
        </WkRoot>
    )
}
