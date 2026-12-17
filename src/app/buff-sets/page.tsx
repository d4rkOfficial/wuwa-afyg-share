import '@/design/wk-buffs.css'
import Link from 'next/link'
import SetupNotice from '@/components/setup-notice'
import BuffSetsBrowser from '@/components/wk/buff-sets-browser'
import { WkContainer, WkPageHead, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { getEntityIcons } from '@/lib/data/avatar-icons'
import { upgradeBuffSetRowV2 } from '@/lib/buff-snapshots/migrate-v2'
import type { BuffSetRow } from '@/lib/types/db'

export const dynamic = 'force-dynamic'

export default async function BuffSetsPage() {
    if (!hasEnv()) return <SetupNotice />

    const supabase = await createClient()
    // 只读 buff_sets：分组名（folder）是"游戏原文案"级别的一长串，本页不再展示，也就不必再查
    const { data, error } = await supabase
        .from('buff_sets')
        .select('id, entity_type, entity_name, buff_name, scope, exclusive, condition, buff_set, sort_order')
        .order('sort_order', { ascending: true })

    // 读取边界归一化：v1 形状仍可能出现在这里（刚用旧快照还原过），按 v2 规则就地归一化后再渲染
    const rows = ((data ?? []) as BuffSetRow[]).map((row) => upgradeBuffSetRowV2(row).row)

    const {
        data: { user }
    } = await supabase.auth.getUser()
    const viewer = await getViewerLocks()
    const editable = !viewer.locks.buffSetsLocked
    const canEdit = editable || viewer.isAdmin
    const entityIcons = await getEntityIcons()
    const entityCount = new Set(rows.map((row) => `${row.entity_type}/${row.entity_name}`)).size

    return (
        <WkRoot>
            <WkContainer>
                <WkPageHead
                    title="Buff 集"
                    sub={`${entityCount} 个实体 · ${rows.length} 条 Buff`}
                    actions={
                        canEdit ? (
                            <Link
                                href={user ? '/edit/buff-sets' : '/login?redirect=/edit/buff-sets'}
                                className="wk-btn wk-btn--primary"
                            >
                                {user ? '编辑' : '登录后编辑'}
                            </Link>
                        ) : (
                            <span className="wk-badge">全局锁定</span>
                        )
                    }
                />
                <div className="wk-toolbar" style={{ marginTop: 4 }}>
                    <a
                        href="/api/buff-sets/export"
                        className="wk-clear"
                        title="下载最新快照（无快照时为当前数据）的全量 SQL，可在 PostgreSQL / Supabase 直接执行"
                    >
                        导出 SQL
                    </a>
                    <span className="wk-meta">供工具箱同步</span>
                </div>

                <div style={{ marginTop: 16 }}>
                    {error ? (
                        <p className="wk-meta">加载失败：{error.message}</p>
                    ) : rows.length === 0 ? (
                        <p className="wk-meta" style={{ padding: '24px 0' }}>
                            暂时还没有收录任何 Buff 集
                        </p>
                    ) : (
                        <BuffSetsBrowser rows={rows} entityIcons={entityIcons} />
                    )}
                </div>
            </WkContainer>
        </WkRoot>
    )
}
