'use server'

// 标准词条集 / 实体信息的独立全量快照（管理员数据总控用）。
// 两个域共用存储表，但按 domain 完全隔离：各自列表、创建、恢复、删除。

import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/supabase/admin'

export interface ActionResult<T = undefined> {
    data?: T
    error?: string
}

export type StateSnapshotDomain = 'substat_sets' | 'entity_infos'

export interface StateSnapshotView {
    id: string
    note: string
    createdAt: string
}

const DOMAINS: StateSnapshotDomain[] = ['substat_sets', 'entity_infos']
const MAX_NOTE_LEN = 100

function isDomain(value: string): value is StateSnapshotDomain {
    return (DOMAINS as string[]).includes(value)
}

async function withAdmin() {
    const r = await requireAdmin()
    if (!r.ok || !r.supabase || !r.user) return { supabase: null as never, userId: null as string | null, error: r.error ?? '无权限' }
    return { supabase: r.supabase, userId: r.user.id, error: null as string | null }
}

function revalidateDomain(domain: StateSnapshotDomain) {
    if (domain === 'substat_sets') {
        revalidatePath('/substat-sets')
        revalidatePath('/edit/substat-sets')
        return
    }
    revalidatePath('/entity-infos')
    revalidatePath('/edit/entity-infos')
}

/** @desc 读取某域当前编辑数据（快照存全量，恢复时整体替换） */
async function readDomainState(
    supabase: Awaited<ReturnType<typeof withAdmin>>['supabase'],
    domain: StateSnapshotDomain
): Promise<Record<string, unknown> | null> {
    if (domain === 'substat_sets') {
        const { data, error } = await supabase
            .from('standard_substat_sets')
            .select('character_name, plan, note')
            .order('character_name', { ascending: true })
        if (error) return null
        return { rows: data ?? [] }
    }
    const { data, error } = await supabase
        .from('entity_infos')
        .select('entity_type, entity_name, info, updated_by')
        .order('entity_type', { ascending: true })
        .order('entity_name', { ascending: true })
    if (error) return null
    return { rows: data ?? [] }
}

export async function listStateSnapshots(
    domain: StateSnapshotDomain
): Promise<ActionResult<{ snapshots: StateSnapshotView[] }>> {
    if (!isDomain(domain)) return { error: '未知快照域' }
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }

    const { data, error } = await auth.supabase
        .from('edit_state_snapshot')
        .select('id, note, created_at')
        .eq('domain', domain)
        .order('created_at', { ascending: false })
    if (error) return { error: error.message }

    const snapshots = ((data ?? []) as Array<{ id: string; note: string | null; created_at: string }>).map((row) => ({
        id: row.id,
        note: row.note ?? '',
        createdAt: row.created_at
    }))
    return { data: { snapshots } }
}

export async function saveStateSnapshot(
    domain: StateSnapshotDomain,
    noteRaw: string
): Promise<ActionResult<{ message: string }>> {
    if (!isDomain(domain)) return { error: '未知快照域' }
    const note = typeof noteRaw === 'string' ? noteRaw.trim().slice(0, MAX_NOTE_LEN) : ''
    if (!note) return { error: '请填写快照名称' }

    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }
    const state = await readDomainState(auth.supabase, domain)
    if (!state) return { error: '读取当前数据失败' }

    const { error } = await auth.supabase.from('edit_state_snapshot').insert({
        domain,
        note,
        state,
        created_by: auth.userId
    })
    if (error) return { error: error.message }

    revalidateDomain(domain)
    return { data: { message: '已创建快照' } }
}

export async function restoreStateSnapshot(
    domain: StateSnapshotDomain,
    id: string
): Promise<ActionResult<{ message: string }>> {
    if (!isDomain(domain)) return { error: '未知快照域' }
    const snapshotId = typeof id === 'string' ? id.trim() : ''
    if (!snapshotId) return { error: '缺少快照 ID' }

    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }

    const { data: snapshot, error: loadError } = await auth.supabase
        .from('edit_state_snapshot')
        .select('state')
        .eq('id', snapshotId)
        .eq('domain', domain)
        .maybeSingle()
    if (loadError || !snapshot) return { error: loadError?.message ?? '快照不存在' }

    const rawState = (snapshot as { state: unknown }).state
    const rows =
        rawState && typeof rawState === 'object' && Array.isArray((rawState as { rows?: unknown }).rows)
            ? ((rawState as { rows: Array<Record<string, unknown>> }).rows)
            : null
    if (!rows) return { error: '快照数据损坏' }

    const table = domain === 'substat_sets' ? 'standard_substat_sets' : 'entity_infos'
    const keyColumn = domain === 'substat_sets' ? 'character_name' : 'entity_name'
    const { error: clearError } = await auth.supabase.from(table).delete().neq(keyColumn, '')
    if (clearError) return { error: clearError.message }

    if (rows.length > 0) {
        if (domain === 'substat_sets') {
            const payload = rows.map((row) => ({
                character_name: row.character_name,
                plan: row.plan,
                note: row.note ?? null
            }))
            const { error: insertError } = await auth.supabase
                .from('standard_substat_sets')
                .insert(payload as never)
            if (insertError) return { error: insertError.message }
        } else {
            const payload = rows.map((row) => ({
                entity_type: row.entity_type,
                entity_name: row.entity_name,
                info: row.info,
                updated_by: row.updated_by ?? null
            }))
            const { error: insertError } = await auth.supabase
                .from('entity_infos')
                .insert(payload as never)
            if (insertError) return { error: insertError.message }
        }
    }

    revalidateDomain(domain)
    return { data: { message: '已恢复到该快照' } }
}

export async function deleteStateSnapshot(
    domain: StateSnapshotDomain,
    id: string
): Promise<ActionResult<{ message: string }>> {
    if (!isDomain(domain)) return { error: '未知快照域' }
    const snapshotId = typeof id === 'string' ? id.trim() : ''
    if (!snapshotId) return { error: '缺少快照 ID' }

    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }

    const { error } = await auth.supabase
        .from('edit_state_snapshot')
        .delete()
        .eq('id', snapshotId)
        .eq('domain', domain)
    if (error) return { error: error.message }

    revalidateDomain(domain)
    return { data: { message: '已删除快照' } }
}
