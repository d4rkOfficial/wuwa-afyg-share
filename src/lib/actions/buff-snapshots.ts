'use server'

// Buff 集快照（根 + 版本链）：创建根/追加版本、列表、按目标对比、按目标恢复、删除最新版本。
// 快照只存基准与差异：根 = 全量（state），版本 = 相对前一状态的 diff，链式重建状态。

import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/supabase/admin'
import { diffBuffSets, rebuildSnapshotState, serializeSnapshotState, type SnapshotDiff } from '@/lib/buff-snapshots/diff'
import type { BuffFolderRow, BuffSetRow, BuffSnapshotState } from '@/lib/types/db'

export interface ActionResult<T = undefined> {
    data?: T
    error?: string
}

async function withAdmin() {
    const r = await requireAdmin()
    if (!r.ok || !r.supabase) return { supabase: null as never, error: r.error ?? '无权限' }
    return { supabase: r.supabase, error: null as string | null }
}

const BUFF_COLUMNS =
    'id, entity_type, entity_name, buff_name, scope, exclusive, condition, buff_set, sort_order'
const FOLDER_COLUMNS = 'id, entity_type, entity_name, name, sort_order'
const SNAPSHOT_COLUMNS = 'id, created_by, created_at, note, is_root, state, diff, prev_id'
const SNAPSHOT_META_COLUMNS = 'id, created_by, created_at, note, is_root'

async function fetchAllState(
    supabase: Awaited<ReturnType<typeof withAdmin>>['supabase']
): Promise<BuffSnapshotState> {
    const [{ data: buffData }, { data: folderData }] = await Promise.all([
        supabase
            .from('buff_sets')
            .select(BUFF_COLUMNS)
            .order('entity_type', { ascending: true })
            .order('entity_name', { ascending: true })
            .order('sort_order', { ascending: true }),
        supabase
            .from('buff_folders')
            .select(FOLDER_COLUMNS)
            .order('entity_type', { ascending: true })
            .order('entity_name', { ascending: true })
            .order('sort_order', { ascending: true })
    ])
    return {
        buffs: (buffData ?? []) as BuffSetRow[],
        folders: (folderData ?? []) as BuffFolderRow[]
    }
}

interface ChainSnapshot {
    id: string
    created_by: string | null
    created_at: string
    note: string
    is_root: boolean
    state: BuffSnapshotState | null
    diff: SnapshotDiff | null
}

interface ChainSnapshotMeta {
    id: string
    created_by: string | null
    created_at: string
    note: string
    is_root: boolean
}

// 读取快照链（按创建时间升序：根在前、版本依次在后）。
async function loadChain(supabase: Awaited<ReturnType<typeof withAdmin>>['supabase']): Promise<ChainSnapshot[]> {
    const { data } = await supabase
        .from('buff_set_snapshot')
        .select(SNAPSHOT_COLUMNS)
        .order('created_at', { ascending: true })
    return ((data ?? []) as ChainSnapshot[]).map((s) => ({
        ...s,
        state: s.state && !Array.isArray(s.state) ? s.state : null
    }))
}

// 列表只读元数据：不拉根快照的全量 state 与各版本 diff。
async function loadChainMeta(
    supabase: Awaited<ReturnType<typeof withAdmin>>['supabase']
): Promise<ChainSnapshotMeta[]> {
    const { data } = await supabase
        .from('buff_set_snapshot')
        .select(SNAPSHOT_META_COLUMNS)
        .order('created_at', { ascending: true })
    return (data ?? []) as ChainSnapshotMeta[]
}

export interface BuffSnapshotView {
    id: string
    isRoot: boolean
    note: string
    createdBy: string | null
    createdAt: string
    isLatest: boolean // 链尾（无后继）
    canDelete: boolean // 最新版本且非根
}

export async function listBuffSnapshots(): Promise<ActionResult<{ snapshots: BuffSnapshotView[] }>> {
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }
    const supabase = auth.supabase

    const chain = await loadChainMeta(supabase)
    const creatorIds = [...new Set(chain.map((s) => s.created_by).filter((v): v is string => !!v))]
    const nameById = new Map<string, string>()
    if (creatorIds.length > 0) {
        const { data: creators } = await supabase.from('profiles').select('id, username').in('id', creatorIds)
        for (const c of (creators ?? []) as Array<{ id: string; username: string }>) nameById.set(c.id, c.username)
    }

    const latestId = chain.length > 0 ? chain[chain.length - 1].id : null
    const snapshots = chain.map((s) => ({
        id: s.id,
        isRoot: s.is_root,
        note: s.note,
        createdBy: s.created_by ? (nameById.get(s.created_by) ?? null) : null,
        createdAt: s.created_at,
        isLatest: s.id === latestId,
        canDelete: !s.is_root && s.id === latestId
    }))

    return { data: { snapshots } }
}

// 创建 / 更新快照：无根 → 创建根（全量复制）；有根 → 追加版本（diff = 相对最新状态）
export async function saveBuffSnapshot(noteRaw: string): Promise<ActionResult<{ rows: number; mode: 'root' | 'version' }>> {
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }
    const supabase = auth.supabase

    const chain = await loadChain(supabase)
    const note = noteRaw.trim().slice(0, 100)
    const root = chain.find((s) => s.is_root)

    if (!root) {
        const state = await fetchAllState(supabase)
        const { error } = await supabase.rpc('save_buff_set_snapshot', {
            p_state: serializeSnapshotState(state),
            p_diff: null,
            p_note: note
        })
        if (error) return { error: error.message }
        revalidatePath('/edit/buff-sets')
        return { data: { rows: state.buffs.length + state.folders.length, mode: 'root' } }
    }

    const latestId = chain[chain.length - 1].id
    const prevState = rebuildSnapshotState(chain, latestId) ?? { buffs: [], folders: [] }
    const current = await fetchAllState(supabase)
    const diff = diffBuffSets(prevState, current)
    const diffCount =
        diff.added.length +
        diff.modified.length +
        diff.removed.length +
        diff.folders.added.length +
        diff.folders.modified.length +
        diff.folders.removed.length
    if (diffCount === 0) return { error: '当前 Buff 集与最新快照无差异，无需创建新版本' }

    const { error } = await supabase.rpc('save_buff_set_snapshot', {
        p_state: null,
        p_diff: diff,
        p_note: note
    })
    if (error) return { error: error.message }
    revalidatePath('/edit/buff-sets')
    return { data: { rows: diffCount, mode: 'version' } }
}

// 对比当前 Buff 集与指定快照（根或版本）的差异（现算）
export async function getBuffSnapshotDiff(
    targetId: string
): Promise<ActionResult<{ target: { isRoot: boolean; note: string; createdAt: string }; diff: SnapshotDiff; currentCount: number }>> {
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }
    const supabase = auth.supabase

    const chain = await loadChain(supabase)
    const target = chain.find((s) => s.id === targetId)
    if (!target) return { error: '快照不存在' }

    const targetState = rebuildSnapshotState(chain, targetId)
    if (!targetState) return { error: '暂无根快照' }

    const current = await fetchAllState(supabase)
    return {
        data: {
            target: { isRoot: target.is_root, note: target.note, createdAt: target.created_at },
            diff: diffBuffSets(targetState, current),
            currentCount: current.buffs.length
        }
    }
}

// 恢复到指定快照（目标状态由服务端重建；RPC 内级联删除比目标新的版本）
export async function restoreBuffSnapshot(targetId: string): Promise<ActionResult<{ restored: number }>> {
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }
    const supabase = auth.supabase

    const chain = await loadChain(supabase)
    const targetState = rebuildSnapshotState(chain, targetId)
    if (!targetState) return { error: '快照不存在或缺少根快照' }

    const { data, error } = await supabase.rpc('restore_buff_set_snapshot_v2', {
        p_target: targetId,
        p_state: serializeSnapshotState(targetState)
    })
    if (error) return { error: error.message }
    const restored = ((data as [{ restored?: number }] | null)?.[0]?.restored) ?? 0

    revalidatePath('/buff-sets')
    revalidatePath('/edit/buff-sets')
    return { data: { restored } }
}

// 删除版本快照（仅最新版本；根与中间版本由 RPC 拒绝）
export async function deleteBuffSnapshot(id: string): Promise<ActionResult<{ message: string }>> {
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }

    const { data, error } = await auth.supabase.rpc('delete_buff_set_snapshot', { p_id: id })
    if (error) return { error: error.message }
    revalidatePath('/edit/buff-sets')
    return { data: { message: String(data ?? '') } }
}

// 合并快照（squash 到根）：以链尾重建全量替换根 state，清空全部版本节点。
// 链压回单行（根）。用于版本过多、历史 diff 不再需要时重置基准；不碰 buff_sets。
export async function squashBuffSnapshot(noteRaw: string): Promise<ActionResult<{ message: string }>> {
    const auth = await withAdmin()
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }
    const supabase = auth.supabase

    const chain = await loadChain(supabase)
    const root = chain.find((s) => s.is_root)
    if (!root) return { error: '暂无根快照' }
    if (chain.length === 1) return { error: '仅根快照，无需合并' }

    const latestId = chain[chain.length - 1].id
    const state = rebuildSnapshotState(chain, latestId)
    if (!state) return { error: '无法重建链尾状态' }

    const note = noteRaw.trim().slice(0, 100)
    const { data, error } = await supabase.rpc('squash_buff_set_snapshot', {
        p_state: serializeSnapshotState(state),
        p_note: note || null
    })
    if (error) return { error: error.message }
    revalidatePath('/edit/buff-sets')
    return { data: { message: String(data ?? '') } }
}
