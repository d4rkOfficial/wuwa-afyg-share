'use server'

// ── 实体 info 覆盖写入 ──────────────────────────────────────────────────
// 覆盖行是完整对象（不是补丁），写入前按 schema 校验。
// 权限：管理员，或 entity_infos 全局锁关闭且该实体未被单独锁定时的登录用户（与 RLS 同口径）。

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/supabase/admin'
import { authorizeEntityInfoEdit } from '@/lib/edit-locks'
import { isGameEntity } from '@/lib/upstream/types'
import { validateEntityInfo } from '@/lib/entity-info/validate'

export interface ActionResult<T = undefined> {
    data?: T
    error?: string
}

const MAX_ENTITY_NAME_LEN = 60

async function withEditor(entityType?: string, entityName?: string) {
    const r = await requireUser()
    if (!r.ok || !r.supabase) return { supabase: null as never, user: null, error: r.error ?? '请先登录' }
    const perm = await authorizeEntityInfoEdit(r.supabase, r.user?.id, entityType, entityName)
    if (!perm.ok) return { supabase: null as never, user: null, error: perm.error }
    return { supabase: r.supabase, user: r.user, error: null as string | null }
}

export interface UpsertEntityInfoInput {
    entityType: string
    entityName: string
    /** @desc 完整 info；校验失败整体拒绝，不做部分写入 */
    info: unknown
}

/** @desc 保存（新增或覆盖）一个实体的 info 覆盖行 */
export async function upsertEntityInfo(input: UpsertEntityInfoInput): Promise<ActionResult> {
    const entityType = typeof input?.entityType === 'string' ? input.entityType.trim() : ''
    if (!isGameEntity(entityType)) return { error: '无效的实体类型' }

    const entityName = typeof input?.entityName === 'string' ? input.entityName.trim() : ''
    if (!entityName) return { error: '实体名不能为空' }
    if (entityName.length > MAX_ENTITY_NAME_LEN) {
        return { error: `实体名过长（最多 ${MAX_ENTITY_NAME_LEN} 字）` }
    }

    const checked = validateEntityInfo(entityType, input?.info)
    if (!checked.ok) return { error: checked.error }

    const auth = await withEditor(entityType, entityName)
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }

    const { error } = await auth.supabase.from('entity_infos').upsert(
        {
            entity_type: entityType,
            entity_name: entityName,
            info: checked.info,
            updated_by: auth.user?.id ?? null
        },
        { onConflict: 'entity_type,entity_name' }
    )
    if (error) return { error: error.message }

    revalidatePath('/edit/entity-infos')
    return {}
}

/** @desc 删除覆盖行（恢复默认）；不存在时同样返回成功，保持幂等 */
export async function deleteEntityInfo(entityType: string, entityName: string): Promise<ActionResult> {
    if (!isGameEntity(entityType)) return { error: '无效的实体类型' }
    const name = typeof entityName === 'string' ? entityName.trim() : ''
    if (!name) return { error: '实体名不能为空' }

    const auth = await withEditor(entityType, name)
    if (auth.error || !auth.supabase) return { error: auth.error ?? '无权限' }

    const { error } = await auth.supabase
        .from('entity_infos')
        .delete()
        .eq('entity_type', entityType)
        .eq('entity_name', name)
    if (error) return { error: error.message }

    revalidatePath('/edit/entity-infos')
    return {}
}
