// ── 上游数据统一入口 ──────────────────────────────────────────────────────
// share 所有「读取上游游戏数据」的地方都经过这里，默认通过复合 provider 读取：
// 列表与详情以 nanoka 为主，仅在 404 或实体不存在时回退 encore；缺失图标由 encore 补齐。
//
// 对外入口：
// | 函数 | 用途 |
// | ---- | ---- |
// | fetchEntityList | 实体列表（含数据版本） |
// | fetchEntityInfo | 默认 info（含逐行 damageTypes）+ 图标 / 立绘 / 推荐武器 |
// | fetchImageMaps | 批量图片映射（四类实体 + tag + 角色立绘） |
// | fetchVersions | 最新与可用数据版本 |

import type { BuffEntityType } from '@/lib/types/db'
import { getProvider } from './provider/registry'
import { isGameEntity, type EntityInfo, type GameEntity, type ImageEntity } from './types'
import { isUpstreamNotFoundError } from './errors'

export interface ToolListEntry {
    name: string
    star?: number
    element?: string
    weaponType?: string
    sets?: string[]
    cost?: number
    pieces?: number[]
}

export interface EntityListResult {
    /** @desc 当前上游数据版本（manifest 的 ww.latest） */
    version: string
    items: ToolListEntry[]
}

export interface EntityInfoResult {
    version: string
    info: EntityInfo
    /** @desc 实体图标；找不到为空串 */
    icon: string
    /** @desc 角色立绘；非角色或找不到为空串 */
    portrait: string
    /** @desc 仅角色返回 */
    recommendedWeapons?: string[]
}

export interface ImageMapsResult {
    version: string
    images: Partial<Record<ImageEntity, Record<string, string>>>
}

export interface VersionsResult {
    latest: string
    available: string[]
}

/** @desc 实体不存在（上游列表里没有这个名字） */
export class EntityNotFoundError extends Error {
    constructor(entity: GameEntity, name: string) {
        super(`${entity} not found: ${name}`)
        this.name = 'EntityNotFoundError'
    }
}

export { getProvider } from './provider/registry'

/** @desc Buff 的 1set…5set 与游戏数据 API 的 echo-set 是同一实体 */
const normalizeEntity = (entity: GameEntity | BuffEntityType): GameEntity => {
    if (isGameEntity(entity)) return entity
    return 'echo-set'
}

const isNotFoundError = (error: unknown): boolean => isUpstreamNotFoundError(error)

// 工坊实体数据一律中文：无论上游 provider 是否支持多语言，这里固定请求 zh。
// 早期版本有 ?lang= 开关，现已收敛；保留常量便于以后一眼看出这里是刻意写死的。
const ENTITY_LANG = 'zh'

/** 拉取某类实体的列表（名称等基础字段）与当前数据版本（一律 zh）。 */
export async function fetchEntityList(entity: GameEntity | BuffEntityType): Promise<EntityListResult> {
    const provider = getProvider()
    const target = normalizeEntity(entity)
    const listPromise = (async (): Promise<ToolListEntry[]> => {
        switch (target) {
            case 'character':
                return provider.getCharacterList({ lang: ENTITY_LANG })
            case 'weapon':
                return provider.getWeaponList({ lang: ENTITY_LANG })
            case 'echo':
                return provider.getEchoList({ lang: ENTITY_LANG })
            default:
                return provider.getEchoSetList({ lang: ENTITY_LANG })
        }
    })()
    const [items, version] = await Promise.all([listPromise, provider.getLatestVersion()])
    return { version, items }
}

/** 拉取单个实体的默认 info（角色 / 声骸已含逐行 damageTypes）与图片（一律 zh）。 */
export async function fetchEntityInfo(
    entity: GameEntity | BuffEntityType,
    entityName: string
): Promise<EntityInfoResult> {
    const provider = getProvider()
    const target = normalizeEntity(entity)

    let info: EntityInfo
    try {
        switch (target) {
            case 'character':
                info = await provider.getCharacterInfo(entityName, { lang: ENTITY_LANG, rich: true })
                break
            case 'weapon':
                info = await provider.getWeaponInfo(entityName, { lang: ENTITY_LANG })
                break
            case 'echo':
                info = await provider.getEchoInfo(entityName, { lang: ENTITY_LANG })
                break
            default:
                info = await provider.getEchoSetInfo(entityName, { lang: ENTITY_LANG })
        }
    } catch (error) {
        if (isNotFoundError(error)) throw new EntityNotFoundError(target, entityName)
        throw error
    }

    const assetsPromise = provider.getEntityAssets(target, entityName, { lang: ENTITY_LANG })
    const versionPromise = provider.getLatestVersion()
    const weaponsPromise =
        target === 'character'
            ? provider.getRecommendedWeapons(entityName, { lang: ENTITY_LANG })
            : Promise.resolve<string[] | undefined>(undefined)
    const [assets, version, recommendedWeapons] = await Promise.all([
        assetsPromise,
        versionPromise,
        weaponsPromise
    ])

    return {
        version,
        info,
        icon: assets.icon,
        portrait: assets.portrait,
        ...(recommendedWeapons ? { recommendedWeapons } : {})
    }
}

/** 拉取图片映射；指定 entity 时只返回该键。 */
export async function fetchImageMaps(entity?: ImageEntity): Promise<ImageMapsResult> {
    const provider = getProvider()
    const [character, weapon, echo, echoSet, tags, characterPortrait, version] = await Promise.all([
        provider.getCharacterIcons(),
        provider.getWeaponIcons(),
        provider.getEchoIcons(),
        provider.getEchoSetIcons(),
        provider.getTagIcons(),
        provider.getCharacterPortraits(),
        provider.getLatestVersion()
    ])
    const images: Record<ImageEntity, Record<string, string>> = {
        character,
        weapon,
        echo,
        'echo-set': echoSet,
        tags,
        'character-portrait': characterPortrait
    }
    if (entity) return { version, images: { [entity]: images[entity] } }
    return { version, images }
}

/** 拉取最新与可用数据版本。 */
export async function fetchVersions(): Promise<VersionsResult> {
    const provider = getProvider()
    const [latest, available] = await Promise.all([provider.getLatestVersion(), provider.getAvailableVersions()])
    return { latest, available }
}
