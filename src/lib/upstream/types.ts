// ── 规范化契约类型 ────────────────────────────────────────────────────────
// 应用对上游数据的统一契约。任何上游通过 DataProvider 适配器（见
// ./provider/types）把这些类型返回给应用，应用不感知具体上游结构。

// ── 实体 ──

/** @desc 游戏数据 API 与 info 覆盖支持的实体 */
export type GameEntity = 'character' | 'weapon' | 'echo' | 'echo-set'

export const GAME_ENTITIES: readonly GameEntity[] = ['character', 'weapon', 'echo', 'echo-set']

/** @desc 批量图片映射的键：四类实体 + tag 图标 + 角色立绘 */
export type ImageEntity = GameEntity | 'tags' | 'character-portrait'

export const IMAGE_ENTITIES: readonly ImageEntity[] = [
    'character',
    'weapon',
    'echo',
    'echo-set',
    'tags',
    'character-portrait'
]

export const isGameEntity = (value: string): value is GameEntity =>
    (GAME_ENTITIES as readonly string[]).includes(value)

export const isImageEntity = (value: string): value is ImageEntity =>
    (IMAGE_ENTITIES as readonly string[]).includes(value)

/** @desc 实体中文名（错误信息与后台展示用） */
export const ENTITY_LABELS: Record<GameEntity, string> = {
    character: '角色',
    weapon: '武器',
    echo: '声骸',
    'echo-set': '声骸套装'
}

// ── List types ──

export interface Character {
    name: string
    star: number
    element: string
    weaponType: string
}

export interface Weapon {
    name: string
    star: number
    weaponType: string
}

export interface Echo {
    name: string
    sets: string[]
    cost: number
}

export interface EchoSetItem {
    name: string
    pieces: number[]
}

// ── INFO types ──

export interface SkillEntry {
    name: string
    type: '常态攻击' | '共鸣技能' | '共鸣解放' | '共鸣回路' | '变奏技能' | '延奏技能' | '谐度破坏'
    desc: string
    // [name, value, element, energy, tune]：energy=共鸣能量；tune=偏谐值。
    // 段内多 hit 时以 'a+b' 连接（每个分量已 /100）
    values: [name: string, value: string, element: string, energy?: string, tune?: string][]
    /** @desc 与 values 逐行对齐的伤害类型；长度必须等于 values.length */
    damageTypes: string[][]
    // 上游伤害字典（rate_lv/energy/weakness_lvl 等）；延奏倍率推断只对非空字典生效
    damage?: Record<string, unknown>
}

export interface StatNode {
    name: string
    desc: string
}

export interface ResonanceChain {
    name: string
    desc: string
}

/** @desc 角色定位标签（上游 tag 字段，如「主力输出」「快速协奏」） */
export interface CharacterTag {
    /** @desc 上游标签 id（同一 id 在所有角色上语义固定） */
    id: string
    name: string
    desc: string
    /** @desc CSS 颜色（#RRGGBB；上游给的是不带 # 的 6 位 hex，缺失时为空串） */
    color: string
    /** @desc 图标短标识（如 SP_RoleLabelI8），完整 URL 由图片映射的 tags 键提供 */
    icon: string
}

export interface CharacterInfo {
    rarity: 4 | 5
    element: '冷凝' | '热熔' | '导电' | '气动' | '衍射' | '湮灭'
    weaponType: '长刃' | '迅刀' | '佩枪' | '臂铠' | '音感仪'
    /** @desc 定位标签（按上游 id 升序；无标签时为空数组） */
    tags: CharacterTag[]
    lv90BaseStats: {
        hp: number
        atk: number
        def: number
        tuneBreakBoost: number
    }
    skills: SkillEntry[]
    /** @desc 固有技能（上游 node_type=3 的「固有技能」，不是数值属性） */
    inherentSkills: StatNode[]
    /** @desc 固有属性（上游 node_type=4 的数值加成） */
    statNodes: StatNode[]
    chains: ResonanceChain[]
}

export interface WeaponInfo {
    rarity: 1 | 2 | 3 | 4 | 5
    type: '长刃' | '迅刀' | '佩枪' | '臂铠' | '音感仪'
    lv90BaseAtk: number
    substat: {
        name: string
        value: string
    }
    effect: {
        name: string
        desc: string
    }
}

export interface EchoInfo {
    cost: number
    skill: {
        desc: string
        values: [name: string, value: string, element: string][]
        /** @desc 与 values 逐行对齐的伤害类型 */
        damageTypes: string[][]
    }
    groups: string[]
}

export interface EchoSetInfo {
    bonuses: Record<string, string>
}

/** @desc 四类实体 info 的联合类型 */
export type EntityInfo = CharacterInfo | WeaponInfo | EchoInfo | EchoSetInfo
