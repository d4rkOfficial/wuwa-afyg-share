// ── 实体 info 字段结构 ───────────────────────────────────────────────────
// 每类实体允许的顶层字段、对象字段与数组项结构。保存校验据此判定，
// 不在结构内的字段一律拒绝（不允许新增字段）。
//
// 字段种类：
// | kind | 取值 |
// | ---- | ---- |
// | string | 字符串（允许空串） |
// | number | 有限数字 |
// | enum | 枚举值 |
// | object | 固定 key 的对象；optional 列出的 key 可省略 |
// | record | 键名自由的映射（套装加成：件数 → 描述） |
// | array | 数组；minLength 限定最少项数 |
// | tuple | 定长元组；nullableTail 列出的末尾项允许 null |
// | anyObject | 上游不透明字典（技能的 damage 原始数据） |

import { DAMAGE_TYPES, ELEMENT_ORDER, WEAPON_TYPES } from '@/lib/upstream/game-terms'
import type { GameEntity } from '@/lib/upstream/types'

export type InfoField =
    | { kind: 'string' }
    | { kind: 'number' }
    | { kind: 'enum'; values: readonly (string | number)[] }
    | { kind: 'object'; fields: Record<string, InfoField>; optional?: readonly string[] }
    | { kind: 'record'; value: InfoField; keyPattern?: RegExp }
    | { kind: 'array'; item: InfoField; minLength?: number }
    | { kind: 'tuple'; items: readonly InfoField[]; nullableTail?: number }
    | { kind: 'anyObject' }

export interface EntityInfoSchema {
    /** @desc 顶层字段；默认 info 的顶层 key 集合必须与之一致 */
    fields: Record<string, InfoField>
}

const STRING: InfoField = { kind: 'string' }
const NUMBER: InfoField = { kind: 'number' }

const WEAPON_TYPE_FIELD: InfoField = { kind: 'enum', values: WEAPON_TYPES }
const ELEMENT_FIELD: InfoField = { kind: 'enum', values: ELEMENT_ORDER }
const DAMAGE_TYPE_ROW: InfoField = { kind: 'array', item: { kind: 'enum', values: DAMAGE_TYPES } }

/** @desc 角色技能倍率行：[name, value, element, energy?, tune?]；energy / tune 可为 null */
const SKILL_VALUE_ROW: InfoField = {
    kind: 'tuple',
    items: [STRING, STRING, STRING, STRING, STRING],
    nullableTail: 2
}

const SKILL_FIELD: InfoField = {
    kind: 'object',
    fields: {
        name: STRING,
        type: {
            kind: 'enum',
            values: ['常态攻击', '共鸣技能', '共鸣解放', '共鸣回路', '变奏技能', '延奏技能', '谐度破坏']
        },
        desc: STRING,
        values: { kind: 'array', item: SKILL_VALUE_ROW },
        damageTypes: { kind: 'array', item: DAMAGE_TYPE_ROW },
        damage: { kind: 'anyObject' }
    },
    optional: ['damage']
}

const CHARACTER_SCHEMA: EntityInfoSchema = {
    fields: {
        rarity: { kind: 'enum', values: [4, 5] },
        element: ELEMENT_FIELD,
        weaponType: WEAPON_TYPE_FIELD,
        tags: {
            kind: 'array',
            item: {
                kind: 'object',
                fields: { id: STRING, name: STRING, desc: STRING, color: STRING, icon: STRING }
            }
        },
        lv90BaseStats: {
            kind: 'object',
            fields: { hp: NUMBER, atk: NUMBER, def: NUMBER, tuneBreakBoost: NUMBER }
        },
        skills: { kind: 'array', item: SKILL_FIELD },
        inherentSkills: { kind: 'array', item: { kind: 'object', fields: { name: STRING, desc: STRING } } },
        statNodes: { kind: 'array', item: { kind: 'object', fields: { name: STRING, desc: STRING } } },
        chains: { kind: 'array', item: { kind: 'object', fields: { name: STRING, desc: STRING } } }
    }
}

const WEAPON_SCHEMA: EntityInfoSchema = {
    fields: {
        rarity: { kind: 'enum', values: [1, 2, 3, 4, 5] },
        type: WEAPON_TYPE_FIELD,
        lv90BaseAtk: NUMBER,
        substat: { kind: 'object', fields: { name: STRING, value: STRING } },
        effect: { kind: 'object', fields: { name: STRING, desc: STRING } }
    }
}

const ECHO_SCHEMA: EntityInfoSchema = {
    fields: {
        cost: NUMBER,
        skill: {
            kind: 'object',
            fields: {
                desc: STRING,
                values: { kind: 'array', item: { kind: 'tuple', items: [STRING, STRING, STRING] } },
                damageTypes: { kind: 'array', item: DAMAGE_TYPE_ROW }
            }
        },
        groups: { kind: 'array', item: STRING }
    }
}

const ECHO_SET_SCHEMA: EntityInfoSchema = {
    fields: {
        // 件数只读：键必须是数字串，描述可改
        bonuses: { kind: 'record', value: STRING, keyPattern: /^\d+$/ }
    }
}

export const ENTITY_INFO_SCHEMAS: Record<GameEntity, EntityInfoSchema> = {
    character: CHARACTER_SCHEMA,
    weapon: WEAPON_SCHEMA,
    echo: ECHO_SCHEMA,
    'echo-set': ECHO_SET_SCHEMA
}
