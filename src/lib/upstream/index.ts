// ── 上游数据统一入口 ──────────────────────────────────────────────────────
// share 所有「读取上游游戏数据」的地方都经过这里，直连上游（nanoka），
// 与 wuwa-afyg-tool 同源逻辑。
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

const normalizeLang = (lang?: string): string => (lang && lang.trim() ? lang.trim() : 'zh')

const isNotFoundError = (error: unknown): boolean =>
    error instanceof Error && /not found/i.test(error.message)

/** 拉取某类实体的列表（名称等基础字段）与当前数据版本。 */
export async function fetchEntityList(
    entity: GameEntity | BuffEntityType,
    lang = 'zh'
): Promise<EntityListResult> {
    const provider = getProvider()
    const target = normalizeEntity(entity)
    const requestedLang = normalizeLang(lang)
    const listPromise = (async (): Promise<ToolListEntry[]> => {
        switch (target) {
            case 'character':
                return provider.getCharacterList({ lang: requestedLang })
            case 'weapon':
                return provider.getWeaponList({ lang: requestedLang })
            case 'echo':
                return provider.getEchoList({ lang: requestedLang })
            default:
                return provider.getEchoSetList({ lang: requestedLang })
        }
    })()
    const [items, version] = await Promise.all([listPromise, provider.getLatestVersion()])
    return { version, items }
}

/** 拉取单个实体的默认 info（角色 / 声骸已含逐行 damageTypes）与图片。 */
export async function fetchEntityInfo(
    entity: GameEntity | BuffEntityType,
    entityName: string,
    lang = 'zh'
): Promise<EntityInfoResult> {
    const provider = getProvider()
    const target = normalizeEntity(entity)
    const requestedLang = normalizeLang(lang)

    let info: EntityInfo
    try {
        switch (target) {
            case 'character':
                info = await provider.getCharacterInfo(entityName, { lang: requestedLang, rich: true })
                break
            case 'weapon':
                info = await provider.getWeaponInfo(entityName, { lang: requestedLang })
                break
            case 'echo':
                info = await provider.getEchoInfo(entityName, { lang: requestedLang })
                break
            default:
                info = await provider.getEchoSetInfo(entityName, { lang: requestedLang })
        }
    } catch (error) {
        if (isNotFoundError(error)) throw new EntityNotFoundError(target, entityName)
        throw error
    }

    const assetsPromise = provider.getEntityAssets(target, entityName, { lang: requestedLang })
    const versionPromise = provider.getLatestVersion()
    const weaponsPromise =
        target === 'character'
            ? provider.getRecommendedWeapons(entityName, { lang: requestedLang })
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
