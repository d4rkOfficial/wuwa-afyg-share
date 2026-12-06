// ── 实体 info 覆盖读取 ───────────────────────────────────────────────────
// 语义：数据库有行且行合法 → 用行；无行 / 坏行 / 数据库不可用 / 表未建 → 返回 null，
// 调用方回退上游默认 info。这里不抛错，info 路由不会因为覆盖表出问题而 5xx。

import { createClient, hasEnv } from '@/lib/supabase/server'
import { isGameEntity } from '@/lib/upstream/types'
import { validateEntityInfo } from './validate'

export interface EntityInfoOverride {
    /** @desc 覆盖行内的完整 info（已通过结构校验） */
    info: Record<string, unknown>
    updatedAt: string
}

/** @desc 读实体覆盖行；任何异常都按「无覆盖」处理 */
export async function readEntityInfoOverride(
    entityType: string,
    entityName: string
): Promise<EntityInfoOverride | null> {
    if (!isGameEntity(entityType) || !entityName) return null
    if (!hasEnv()) return null

    try {
        const supabase = await createClient()
        const { data, error } = await supabase
            .from('entity_infos')
            .select('info, updated_at')
            .eq('entity_type', entityType)
            .eq('entity_name', entityName)
            .maybeSingle()

        if (error) {
            // 表还没建 / 网络异常：按无覆盖处理
            console.warn(`[entity-info] 读取覆盖失败：${error.message}`)
            return null
        }
        if (!data) return null

        const checked = validateEntityInfo(entityType, data.info)
        if (!checked.ok) {
            console.warn(`[entity-info] 覆盖行损坏（${entityType}/${entityName}）：${checked.error}`)
            return null
        }
        return { info: checked.info, updatedAt: String(data.updated_at ?? '') }
    } catch (error) {
        console.warn(`[entity-info] 读取覆盖异常：${error instanceof Error ? error.message : String(error)}`)
        return null
    }
}
