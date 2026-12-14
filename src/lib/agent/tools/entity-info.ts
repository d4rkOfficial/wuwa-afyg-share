// AI 控制台的实体数据域工具（图鉴 info 覆盖：读 + 写）。
//
// 实体 info 是「工坊覆盖行」：有行 → 图鉴详情用行内完整 info（source=workshop）；
// 无行 → 上游实时计算默认 info。AI 的职责是按游戏原文修订这些 info，写入即建立/覆盖覆盖行。
//
// 约定与 buff / 词条工具一致：
// - **读**不需要审批；**写**每一步都 await 人工审批，并带字段级 diff。
// - 非管理员遇到「entity_infos 全局锁开」或「该实体被单独锁定」时写工具直接拒绝并说明原因。
// - 服务端 server action 仍会再判一次权限（双保险）；写入前客户端也按 schema 校验一次，
//   避免把不合法 structure 送进审批卡。
import { createClient } from '@/lib/supabase/client'
import { deleteEntityInfo, upsertEntityInfo } from '@/lib/actions/entity-infos'
import { fetchEntityInfo, fetchEntityList } from '@/lib/upstream'
import { validateEntityInfo } from '@/lib/entity-info/validate'
import { ENTITY_INFO_SCHEMAS, type InfoField } from '@/lib/entity-info/schema'
import { canNonAdminEditEntityInfo, entityInfoLockKey, type EditLocksSnapshot } from '@/lib/edit-locks.shared'
import { ENTITY_LABELS, isGameEntity, type GameEntity } from '@/lib/upstream/types'
import type { AgentRole, ApprovalDiffField, ApprovalRequest } from '@/lib/agent/types'
import type { ToolDefinition } from '@/lib/ai/tools'

export interface EntityInfoToolContext {
    role: AgentRole
    locks: EditLocksSnapshot
    requestApproval: (req: Omit<ApprovalRequest, 'id' | 'createdAt'>) => Promise<boolean | { approved: boolean; comment?: string }>
    skipApproval?: boolean
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const asRecord = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

const ENTITY_TYPES = ['character', 'weapon', 'echo', 'echo-set'] as const

function validateType(entityType: string): string | null {
    return isGameEntity(entityType) ? null : `无效的实体类型：${entityType}（只能是 character / weapon / echo / echo-set）`
}

/** @desc 该实体当前身份下是否可写（管理员恒可写） */
function assertWritable(ctx: EntityInfoToolContext, entityType: GameEntity, entityName: string): string | null {
    if (ctx.role === 'admin') return null
    if (!canNonAdminEditEntityInfo(ctx.locks, entityType, entityName)) {
        const locked = ctx.locks.entityInfoLocks[entityInfoLockKey(entityType, entityName)]
        return locked
            ? `「${entityName}」的实体数据已被管理员单独锁定，你无法修改（锁只有管理员能改）。`
            : '实体数据管理当前处于锁定状态（仅管理员可编辑），你无法修改。'
    }
    return null
}

async function approve(
    ctx: EntityInfoToolContext,
    req: Omit<ApprovalRequest, 'id' | 'createdAt'>
): Promise<{ ok: true } | { ok: false; text: string }> {
    if (ctx.skipApproval) return { ok: true }
    const decision = await ctx.requestApproval(req)
    const approved = typeof decision === 'boolean' ? decision : decision.approved
    const comment = typeof decision === 'boolean' ? '' : (decision.comment ?? '')
    if (!approved) {
        return { ok: false, text: `人工拒绝了该操作${comment ? `：${comment}` : ''}。请调整方案后重新提议，不要重复提交相同操作。` }
    }
    return { ok: true }
}

/** @desc 读覆盖行（公开读表，坏行按无覆盖处理） */
async function loadOverride(entityType: GameEntity, entityName: string): Promise<Record<string, unknown> | null> {
    const supabase = createClient()
    const { data } = await supabase
        .from('entity_infos')
        .select('info')
        .eq('entity_type', entityType)
        .eq('entity_name', entityName)
        .maybeSingle()
    if (!data?.info) return null
    const checked = validateEntityInfo(entityType, data.info)
    return checked.ok ? (checked.info as Record<string, unknown>) : null
}

/** @desc 字段预览：对象 / 数组压成单行摘要，供审批卡对照 */
const preview = (value: unknown): string => {
    if (value === undefined) return '（新增）'
    if (value === null) return 'null'
    if (typeof value === 'string') return value.length > 120 ? `${value.slice(0, 120)}…` : value
    if (Array.isArray(value)) return `[${value.length} 项] ${JSON.stringify(value).slice(0, 120)}`
    if (typeof value === 'object') return JSON.stringify(value).slice(0, 160)
    return String(value)
}

/** @desc info 顶层字段的新旧对照；只列出真正变化的字段 */
function infoDiffFields(oldInfo: Record<string, unknown> | null, newInfo: Record<string, unknown>): ApprovalDiffField[] {
    const fields: ApprovalDiffField[] = []
    const keys = Array.from(new Set([...Object.keys(oldInfo ?? {}), ...Object.keys(newInfo)]))
    for (const key of keys) {
        const from = oldInfo ? oldInfo[key] : undefined
        const to = newInfo[key]
        if (JSON.stringify(from) === JSON.stringify(to)) continue
        fields.push({ label: key, from: oldInfo ? preview(from) : undefined, to: preview(to) })
    }
    return fields
}

/** @desc 把 schema 压成给模型看的白名单说明（enum 列取值、对象列字段） */
function schemaText(entityType: GameEntity): string {
    const schema = ENTITY_INFO_SCHEMAS[entityType].fields
    const describe = (field: InfoField): string => {
        switch (field.kind) {
            case 'string':
                return '字符串'
            case 'number':
                return '数字'
            case 'enum':
                return `枚举（${field.values.join(' / ')}）`
            case 'array':
                return `数组<${describe(field.item)}>`
            case 'tuple':
                return `定长数组[${field.items.map(describe).join(', ')}]`
            case 'record':
                return `映射<${describe(field.value)}>`
            case 'anyObject':
                return '上游原始对象（照抄，不要改结构）'
            case 'object': {
                const optional = new Set(field.optional ?? [])
                const parts = Object.entries(field.fields).map(
                    ([key, child]) => `${key}${optional.has(key) ? '?' : ''}: ${describe(child)}`
                )
                return `{ ${parts.join('; ')} }`
            }
        }
    }
    return Object.entries(schema)
        .map(([key, field]) => `${key}: ${describe(field)}`)
        .join('\n')
}

// ── 工具 schema ────────────────────────────────────────────────

export const ENTITY_INFO_TOOLS: ToolDefinition[] = [
    {
        type: 'function',
        function: {
            name: 'get_entity_info_schema',
            description:
                '写入实体数据前必须先调用：返回该类实体 info 的完整字段白名单与结构（顶层字段、类型、枚举取值、对象字段）。不允许新增字段。',
            parameters: {
                type: 'object',
                properties: {
                    entityType: { type: 'string', enum: [...ENTITY_TYPES] }
                },
                required: ['entityType']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'get_entity_info_data',
            description:
                '读取某个实体当前生效的完整 info（有工坊覆盖行返回覆盖内容，否则返回上游默认），同时告知来源 source。写之前用它留档旧值。',
            parameters: {
                type: 'object',
                properties: {
                    entityType: { type: 'string', enum: [...ENTITY_TYPES] },
                    entityName: { type: 'string' }
                },
                required: ['entityType', 'entityName']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'list_entity_infos',
            description: '列出某类实体的名称（来自上游全集），并标注哪些已有工坊覆盖行，用于定位要编辑的实体。',
            parameters: {
                type: 'object',
                properties: {
                    entityType: { type: 'string', enum: [...ENTITY_TYPES] },
                    query: { type: 'string', description: '可选：名称包含的关键词' }
                },
                required: ['entityType']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'upsert_entity_info',
            description:
                '新增或整份覆盖某实体的 info（必须贴合 get_entity_info_schema 的结构，不允许新增字段）。弹人工审批，逐顶层字段列出新旧 diff。校验失败整体拒绝。',
            parameters: {
                type: 'object',
                properties: {
                    entityType: { type: 'string', enum: [...ENTITY_TYPES] },
                    entityName: { type: 'string' },
                    info: { type: 'object', description: '完整 info 对象，不要用补丁；不存在的字段不要填' }
                },
                required: ['entityType', 'entityName', 'info']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'delete_entity_info',
            description:
                '删除某实体的工坊覆盖行，恢复上游默认 info（不可撤销）。弹人工审批。仅已解锁实体可写。',
            parameters: {
                type: 'object',
                properties: {
                    entityType: { type: 'string', enum: [...ENTITY_TYPES] },
                    entityName: { type: 'string' }
                },
                required: ['entityType', 'entityName']
            }
        }
    }
]

export async function executeEntityInfoTool(
    ctx: EntityInfoToolContext,
    name: string,
    args: Record<string, unknown>
): Promise<{ text: string }> {
    switch (name) {
        case 'get_entity_info_schema': {
            const entityType = str(args.entityType)
            const err = validateType(entityType)
            if (err) return { text: JSON.stringify({ error: err }) }
            return {
                text: JSON.stringify({
                    entityType,
                    schema: schemaText(entityType as GameEntity),
                    note: 'info 是该实体的完整对象；数组可增删排序，对象字段的 key 必须与白名单一致。'
                })
            }
        }
        case 'list_entity_infos': {
            const entityType = str(args.entityType)
            const err = validateType(entityType)
            if (err) return { text: JSON.stringify({ error: err }) }
            const query = str(args.query).toLowerCase()
            const [listResult, overrideRes] = await Promise.all([
                fetchEntityList(entityType as GameEntity).catch(() => ({ items: [] as { name: string }[] })),
                createClient()
                    .from('entity_infos')
                    .select('entity_name')
                    .eq('entity_type', entityType)
                    .then((r) => r)
            ])
            const overridden = new Set((overrideRes.data ?? []).map((r: { entity_name: string }) => r.entity_name))
            const items = listResult.items
                .map((item) => ({ name: item.name, overridden: overridden.has(item.name) }))
                .filter((item) => !query || item.name.toLowerCase().includes(query))
            // 覆盖行里有、但上游列表已无的名字也列出来（仅覆盖行）
            const upstreamNames = new Set(listResult.items.map((i) => i.name))
            for (const name of overridden) {
                if (!upstreamNames.has(name) && (!query || name.toLowerCase().includes(query))) {
                    items.push({ name, overridden: true })
                }
            }
            return { text: JSON.stringify({ entityType, total: items.length, items }) }
        }
        case 'get_entity_info_data': {
            const entityType = str(args.entityType)
            const err = validateType(entityType)
            if (err) return { text: JSON.stringify({ error: err }) }
            const entityName = str(args.entityName)
            if (!entityName) return { text: JSON.stringify({ error: 'entityName 不能为空' }) }
            const override = await loadOverride(entityType as GameEntity, entityName)
            if (override) {
                return { text: JSON.stringify({ entityType, entityName, source: 'workshop', info: override }) }
            }
            try {
                const result = await fetchEntityInfo(entityType as GameEntity, entityName)
                return {
                    text: JSON.stringify({
                        entityType,
                        entityName,
                        source: 'upstream',
                        version: result.version,
                        info: result.info
                    })
                }
            } catch {
                return { text: JSON.stringify({ error: `未找到${ENTITY_LABELS[entityType as GameEntity]}：${entityName}` }) }
            }
        }
        case 'upsert_entity_info': {
            const entityType = str(args.entityType)
            const err = validateType(entityType)
            if (err) return { text: JSON.stringify({ error: err }) }
            const entityName = str(args.entityName)
            if (!entityName) return { text: JSON.stringify({ error: 'entityName 不能为空' }) }
            const writeErr = assertWritable(ctx, entityType as GameEntity, entityName)
            if (writeErr) return { text: JSON.stringify({ error: writeErr }) }
            const info = asRecord(args.info)
            const checked = validateEntityInfo(entityType as GameEntity, info)
            if (!checked.ok) return { text: JSON.stringify({ error: `info 校验失败：${checked.error}` }) }

            const oldInfo = await loadOverride(entityType as GameEntity, entityName)
            const fields = infoDiffFields(oldInfo, checked.info)
            const approved = await approve(ctx, {
                toolName: name,
                title: oldInfo ? `覆盖「${entityName}」的实体数据` : `为「${entityName}」建立实体数据覆盖`,
                target: `${ENTITY_LABELS[entityType as GameEntity]} / ${entityName}`,
                diff: [
                    {
                        kind: oldInfo ? 'update' : 'add',
                        name: entityName,
                        detail: oldInfo ? '整份替换覆盖行' : '新建覆盖行（图鉴将改用此 info）',
                        fields
                    }
                ],
                payload: { entityType, entityName, info: checked.info }
            })
            if (!approved.ok) return { text: JSON.stringify({ rejected: true, message: approved.text }) }

            const res = await upsertEntityInfo({ entityType, entityName, info: checked.info })
            if (res.error) return { text: JSON.stringify({ error: `写入失败：${res.error}` }) }
            return {
                text: JSON.stringify({
                    ok: true,
                    entityType,
                    entityName,
                    changedFields: fields.map((f) => f.label),
                    note: '已写入覆盖行，图鉴详情现在 source=workshop。'
                })
            }
        }
        case 'delete_entity_info': {
            const entityType = str(args.entityType)
            const err = validateType(entityType)
            if (err) return { text: JSON.stringify({ error: err }) }
            const entityName = str(args.entityName)
            if (!entityName) return { text: JSON.stringify({ error: 'entityName 不能为空' }) }
            const writeErr = assertWritable(ctx, entityType as GameEntity, entityName)
            if (writeErr) return { text: JSON.stringify({ error: writeErr }) }
            const oldInfo = await loadOverride(entityType as GameEntity, entityName)
            if (!oldInfo) return { text: JSON.stringify({ ok: true, note: '该实体本就没有覆盖行，无需删除。' }) }
            const approved = await approve(ctx, {
                toolName: name,
                title: `删除「${entityName}」的实体数据覆盖`,
                target: `${ENTITY_LABELS[entityType as GameEntity]} / ${entityName}`,
                diff: [{ kind: 'delete', name: entityName, detail: '删除整行，恢复上游默认 info（不可撤销）' }],
                payload: { entityType, entityName }
            })
            if (!approved.ok) return { text: JSON.stringify({ rejected: true, message: approved.text }) }
            const res = await deleteEntityInfo(entityType, entityName)
            if (res.error) return { text: JSON.stringify({ error: `删除失败：${res.error}` }) }
            return {
                text: JSON.stringify({ ok: true, entityType, entityName, note: '已删除覆盖行，恢复 source=upstream。' })
            }
        }
        default:
            return { text: JSON.stringify({ error: `未知工具：${name}` }) }
    }
}

export const ENTITY_INFO_TOOL_NAMES = new Set(ENTITY_INFO_TOOLS.map((t) => t.function.name))
