// ── Data provider contract ────────────────────────────────────────────────
// 应用对上游的唯一抽象：任何上游只需实现 DataProvider 接口，把各自原始数据
// 抓取并转换成语义一致的规范化契约类型（见 @/lib/upstream/types）。其余代码只依赖
// 该接口，不再感知具体上游。

import type {
    Character,
    CharacterInfo,
    Echo,
    EchoInfo,
    EchoSetInfo,
    EchoSetItem,
    GameEntity,
    Weapon,
    WeaponInfo
} from '@/lib/upstream/types'

/** @desc 语言参数：zh（缺省）/ en / ja / ko；上游没有该语言时由适配器回退中文 */
export interface LangOptions {
    lang?: string
}

/** @desc 角色详情选项：rich=true 保留富文本标签（工坊 API 固定返回富文本） */
export interface InfoOptions extends LangOptions {
    rich?: boolean
}

/** @desc 单个实体的图片地址；找不到时为空串 */
export interface EntityAssets {
    icon: string
    portrait: string
}

export interface DataProvider {
    /** @desc 唯一 id，用于持久化选择与日志标识 */
    readonly id: string
    /** @desc 人类可读名称，用于设置界面展示 */
    readonly label: string

    // ── 版本 ──
    getLatestVersion(): Promise<string>
    getAvailableVersions(): Promise<string[]>

    // ── 列表（规范化契约） ──
    getCharacterList(opts?: LangOptions): Promise<Character[]>
    getWeaponList(opts?: LangOptions): Promise<Weapon[]>
    getEchoList(opts?: LangOptions): Promise<Echo[]>
    getEchoSetList(opts?: LangOptions): Promise<EchoSetItem[]>

    // ── 图标（名称 → 可直接渲染的图片 URL；键为中文名） ──
    getCharacterIcons(): Promise<Record<string, string>>
    getWeaponIcons(): Promise<Record<string, string>>
    getEchoIcons(): Promise<Record<string, string>>
    getEchoSetIcons(): Promise<Record<string, string>>
    /** @desc 角色 tag 图标：短标识 → 图片 URL */
    getTagIcons(): Promise<Record<string, string>>
    /** @desc 角色立绘：中文名 → 图片 URL */
    getCharacterPortraits(): Promise<Record<string, string>>

    // ── 详情（规范化契约） ──
    // 中文详情负责数值计算，目标语言详情只覆盖展示文本。
    getCharacterInfo(name: string, opts?: InfoOptions): Promise<CharacterInfo>
    getWeaponInfo(name: string, opts?: LangOptions): Promise<WeaponInfo>
    getEchoInfo(name: string, opts?: LangOptions): Promise<EchoInfo>
    getEchoSetInfo(name: string, opts?: LangOptions): Promise<EchoSetInfo>

    // ── 单个实体的图片（按目标语言名解析；非角色或找不到时为空串） ──
    getEntityAssets(entity: GameEntity, name: string, opts?: LangOptions): Promise<EntityAssets>

    // ── 推荐武器 ──
    getRecommendedWeapons(characterName: string, opts?: LangOptions): Promise<string[]>
}
