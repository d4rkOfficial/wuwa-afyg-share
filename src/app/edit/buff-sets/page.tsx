import '@/design/wk-overlay.css'
import '@/design/wk-editor.css'
import '@/design/wk-fx.css'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import BuffFocusEditor from '@/components/wk/buff-focus-editor'
import { WkContainer, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getViewerLocks } from '@/lib/edit-locks'
import { BUFF_ENTITY_TYPES } from '@/lib/consts/buff-zones'
import type { BuffEntityType, BuffFolderRow, BuffSetRow } from '@/lib/types/db'

export const metadata: Metadata = {
    title: 'Buff 集编辑'
}

export const dynamic = 'force-dynamic'

function isSetType(type: string): boolean {
    return /^[1-5]set$/.test(type)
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
    const entityParam = typeof query.entity === 'string' ? query.entity.trim() : ''
    const name = typeof query.name === 'string' ? query.name.trim() : ''
    if (!name) redirect('/buff-sets')

    const supabase = await createClient()
    const {
        data: { user }
    } = await supabase.auth.getUser()
    if (!user) {
        const target = `/edit/buff-sets?entity=${encodeURIComponent(entityParam)}&name=${encodeURIComponent(name)}`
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
                        <p className="wk-meta">仅管理员可编辑</p>
                        <Link href="/buff-sets" className="wk-btn wk-btn--sm">
                            返回 Buff 集
                        </Link>
                    </div>
                </WkContainer>
            </WkRoot>
        )
    }

    const isSetMode = entityParam === 'echo-set' || entityParam === 'set'
    const entityType = BUFF_ENTITY_TYPES.includes(entityParam as BuffEntityType) ? (entityParam as BuffEntityType) : null
    if (!isSetMode && !entityType) redirect('/buff-sets')

    const SET_TYPES: BuffEntityType[] = ['1set', '2set', '3set', '4set', '5set']
    let buffQuery = supabase
        .from('buff_sets')
        .select('id, entity_type, entity_name, buff_name, scope, exclusive, condition, buff_set, sort_order')
        .eq('entity_name', name)
    let folderQuery = supabase
        .from('buff_folders')
        .select('id, entity_type, entity_name, name, sort_order')
        .eq('entity_name', name)
    if (isSetMode) {
        buffQuery = buffQuery.in('entity_type', SET_TYPES)
        folderQuery = folderQuery.in('entity_type', SET_TYPES)
    } else {
        buffQuery = buffQuery.eq('entity_type', entityType!)
        folderQuery = folderQuery.eq('entity_type', entityType!)
    }

    const [{ data }, { data: folderData }] = await Promise.all([
        buffQuery
            .order('entity_type', { ascending: true })
            .order('entity_name', { ascending: true })
            .order('sort_order', { ascending: true }),
        folderQuery
            .order('sort_order', { ascending: true })
    ])
    const allRows = (data ?? []) as BuffSetRow[]
    const allFolders = (folderData ?? []) as BuffFolderRow[]
    const rows = isSetMode
        ? allRows.filter((row) => isSetType(row.entity_type) && row.entity_name === name)
        : allRows.filter((row) => row.entity_type === entityType && row.entity_name === name)
    const folders = isSetMode
        ? allFolders.filter((folder) => isSetType(folder.entity_type) && folder.entity_name === name)
        : allFolders.filter((folder) => folder.entity_type === entityType && folder.entity_name === name)

    return (
        <WkRoot className="wk-workbench">
            <WkContainer className="wk-workbench-in">
                <div className="wk-workbench-body">
                    <BuffFocusEditor
                        mode={isSetMode ? 'set' : 'entity'}
                        entityType={entityType ?? undefined}
                        entityName={name}
                        rows={rows}
                        folders={folders}
                        isAdmin={isAdmin}
                        buffLocks={locks.buffLocks}
                    />
                </div>
            </WkContainer>
        </WkRoot>
    )
}
