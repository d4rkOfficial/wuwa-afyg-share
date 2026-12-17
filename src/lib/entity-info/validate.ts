// ── 实体 info 保存校验 ───────────────────────────────────────────────────
// 结构由 schema.ts 声明：不允许新增字段，对象字段的 key 必须与 schema 一致，
// 数组可增删 / 排序，但每一项都要符合项结构。
// 额外约束：skills[].damageTypes 与 values 等长，声骸 skill.damageTypes 与 skill.values 等长。

import { isGameEntity } from '@/lib/upstream/types'
import { ENTITY_INFO_SCHEMAS, type InfoField } from './schema'

export type EntityInfoValidation =
    | { ok: true; info: Record<string, unknown> }
    | { ok: false; error: string }

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const fail = (path: string, message: string): string => (path ? `${path} ${message}` : message)

const childPath = (path: string, key: string): string => (path ? `${path}.${key}` : key)

const itemPath = (path: string, index: number): string => `${path}[${index}]`

function validateValue(value: unknown, field: InfoField, path: string): string | null {
    switch (field.kind) {
        case 'string':
            return typeof value === 'string' ? null : fail(path, '必须是字符串')
        case 'number':
            return typeof value === 'number' && Number.isFinite(value) ? null : fail(path, '必须是数字')
        case 'enum':
            // 上游取值只作参考：用户填文本或有限数字都放行，不拦截
            return typeof value === 'string' ||
                (typeof value === 'number' && Number.isFinite(value))
                ? null
                : fail(path, '必须是文本或数字')
        case 'array': {
            if (!Array.isArray(value)) return fail(path, '必须是数组')
            const min = field.minLength ?? 0
            if (value.length < min) return fail(path, `至少需要 ${min} 项`)
            for (let i = 0; i < value.length; i++) {
                const error = validateValue(value[i], field.item, itemPath(path, i))
                if (error) return error
            }
            return null
        }
        case 'tuple': {
            if (!Array.isArray(value)) return fail(path, '必须是数组')
            const nullableTail = field.nullableTail ?? 0
            const min = field.items.length - nullableTail
            if (value.length < min || value.length > field.items.length) {
                return fail(path, `长度必须为 ${min}-${field.items.length}`)
            }
            for (let i = 0; i < value.length; i++) {
                if (value[i] === null && i >= min) continue
                const error = validateValue(value[i], field.items[i], itemPath(path, i))
                if (error) return error
            }
            return null
        }
        case 'object': {
            if (!isPlainObject(value)) return fail(path, '必须是对象')
            const optional = new Set(field.optional ?? [])
            for (const key of Object.keys(value)) {
                if (!Object.prototype.hasOwnProperty.call(field.fields, key)) {
                    return fail(childPath(path, key), '不是允许的字段')
                }
            }
            for (const [key, child] of Object.entries(field.fields)) {
                if (!Object.prototype.hasOwnProperty.call(value, key)) {
                    if (optional.has(key)) continue
                    return fail(childPath(path, key), '不能为空')
                }
                const error = validateValue(value[key], child, childPath(path, key))
                if (error) return error
            }
            return null
        }
        case 'record': {
            if (!isPlainObject(value)) return fail(path, '必须是对象')
            for (const [key, entry] of Object.entries(value)) {
                if (field.keyPattern && !field.keyPattern.test(key)) {
                    return fail(childPath(path, key), '键名不合法')
                }
                const error = validateValue(entry, field.value, childPath(path, key))
                if (error) return error
            }
            return null
        }
        case 'anyObject':
            return isPlainObject(value) ? null : fail(path, '必须是对象')
    }
}

/** @desc 倍率行与伤害类型逐行对齐 */
function checkRowAlignment(rows: unknown, path: string): string | null {
    if (!Array.isArray(rows)) return null
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        if (!isPlainObject(row)) continue
        const values = row.values
        const damageTypes = row.damageTypes
        if (!Array.isArray(values) || !Array.isArray(damageTypes)) continue
        if (values.length !== damageTypes.length) {
            return `${itemPath(path, i)}.damageTypes 长度 ${damageTypes.length} 与 values 长度 ${values.length} 不一致`
        }
    }
    return null
}

/** @desc 声骸技能的倍率行与伤害类型逐行对齐 */
function checkEchoSkill(skill: unknown): string | null {
    if (!isPlainObject(skill)) return null
    const values = skill.values
    const damageTypes = skill.damageTypes
    if (!Array.isArray(values) || !Array.isArray(damageTypes)) return null
    if (values.length !== damageTypes.length) {
        return `skill.damageTypes 长度 ${damageTypes.length} 与 skill.values 长度 ${values.length} 不一致`
    }
    return null
}

/**
 * @desc 校验一份完整的实体 info（覆盖行整体写入，不是补丁）。
 * 失败返回字段级错误信息；成功原样返回 info。
 */
export function validateEntityInfo(entityType: string, value: unknown): EntityInfoValidation {
    if (!isGameEntity(entityType)) return { ok: false, error: `未知实体类型：${entityType}` }
    if (!isPlainObject(value)) return { ok: false, error: 'info 必须是对象' }

    const schema = ENTITY_INFO_SCHEMAS[entityType]
    const structureError = validateValue(value, { kind: 'object', fields: schema.fields }, 'info')
    if (structureError) return { ok: false, error: structureError }

    const rowError =
        entityType === 'character'
            ? checkRowAlignment(value.skills, 'skills')
            : entityType === 'echo'
              ? checkEchoSkill(value.skill)
              : null
    if (rowError) return { ok: false, error: rowError }

    return { ok: true, info: value }
}
