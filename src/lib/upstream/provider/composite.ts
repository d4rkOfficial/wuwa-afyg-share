// ── 复合上游 provider ────────────────────────────────────────────────────
// 列表与详情以主源为准，仅主源返回「不存在」时切换备用源；
// 图标依次由备用上游与可选图标源补齐。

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
import { isUpstreamNotFoundError } from '@/lib/upstream/errors'
import type { DataProvider, EntityAssets, InfoOptions, LangOptions } from './types'

interface CompositeMeta {
    id: string
    label: string
}

export interface IconFallbackSource {
    getCharacterIcons?(): Promise<Record<string, string>>
    getWeaponIcons?(): Promise<Record<string, string>>
    getEchoIcons?(): Promise<Record<string, string>>
    getEchoSetIcons?(): Promise<Record<string, string>>
    getTagIcons?(): Promise<Record<string, string>>
    getCharacterPortraits?(): Promise<Record<string, string>>
}

async function withNotFoundFallback<T>(run: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
    try {
        return await run()
    } catch (error) {
        if (isUpstreamNotFoundError(error)) return fallback()
        throw error
    }
}

async function expectedNames(
    ...loaders: Array<() => Promise<Array<{ name: string }>>>
): Promise<string[] | null> {
    for (const load of loaders) {
        try {
            return (await load()).map((item) => item.name)
        } catch {
            // 尝试下一个列表来源
        }
    }
    return null
}

function hasMissing(icons: Record<string, string>, names: string[] | null): boolean {
    for (const [name, value] of Object.entries(icons)) {
        if (name && !value) return true
    }
    if (!names) return false
    for (const name of names) {
        if (name && !icons[name]) return true
    }
    return false
}

async function fillMissing(
    primary: Record<string, string>,
    names: string[] | null,
    loaders: Array<() => Promise<Record<string, string>>>,
    options?: { mergeAllKeys?: boolean }
): Promise<Record<string, string>> {
    const merged = { ...primary }
    if (options?.mergeAllKeys) {
        for (const load of loaders) {
            let fallback: Record<string, string>
            try {
                fallback = await load()
            } catch {
                continue
            }
            for (const [name, value] of Object.entries(fallback)) {
                if (name && value && !merged[name]) merged[name] = value
            }
        }
        return merged
    }
    for (const load of loaders) {
        if (!hasMissing(merged, names)) break
        let fallback: Record<string, string>
        try {
            fallback = await load()
        } catch {
            continue
        }
        if (names) {
            for (const name of names) {
                if (!merged[name] && fallback[name]) merged[name] = fallback[name]
            }
        }
        for (const [name, value] of Object.entries(merged)) {
            if (!value && fallback[name]) merged[name] = fallback[name]
        }
    }
    return merged
}

async function resolveKurobbsAssets(
    source: IconFallbackSource | undefined,
    entity: GameEntity,
    name: string
): Promise<EntityAssets> {
    if (!source) return { icon: '', portrait: '' }
    try {
        if (entity === 'character') {
            const portraits = await source.getCharacterPortraits?.()
            return { icon: '', portrait: portraits?.[name] ?? '' }
        }
        const icons =
            entity === 'weapon'
                ? await source.getWeaponIcons?.()
                : entity === 'echo'
                  ? await source.getEchoIcons?.()
                  : await source.getEchoSetIcons?.()
        return { icon: icons?.[name] ?? '', portrait: '' }
    } catch {
        return { icon: '', portrait: '' }
    }
}

export function createCompositeProvider(
    primary: DataProvider,
    fallback: DataProvider,
    meta: CompositeMeta,
    iconSource?: IconFallbackSource
): DataProvider {
    const iconBase = async (
        loadPrimary: () => Promise<Record<string, string>>,
        loadFallback: () => Promise<Record<string, string>>
    ): Promise<Record<string, string>> => {
        try {
            return await loadPrimary()
        } catch (error) {
            if (!isUpstreamNotFoundError(error)) throw error
            try {
                return await loadFallback()
            } catch {
                return {}
            }
        }
    }

    const provider: DataProvider = {
        id: meta.id,
        label: meta.label,

        // ── 版本 ──
        getLatestVersion: () =>
            withNotFoundFallback(
                () => primary.getLatestVersion(),
                () => fallback.getLatestVersion()
            ),
        getAvailableVersions: () =>
            withNotFoundFallback(
                () => primary.getAvailableVersions(),
                () => fallback.getAvailableVersions()
            ),

        // ── 列表 ──
        getCharacterList: (opts?: LangOptions): Promise<Character[]> =>
            withNotFoundFallback(
                () => primary.getCharacterList(opts),
                () => fallback.getCharacterList(opts)
            ),
        getWeaponList: (opts?: LangOptions): Promise<Weapon[]> =>
            withNotFoundFallback(
                () => primary.getWeaponList(opts),
                () => fallback.getWeaponList(opts)
            ),
        getEchoList: (opts?: LangOptions): Promise<Echo[]> =>
            withNotFoundFallback(
                () => primary.getEchoList(opts),
                () => fallback.getEchoList(opts)
            ),
        getEchoSetList: (opts?: LangOptions): Promise<EchoSetItem[]> =>
            withNotFoundFallback(
                () => primary.getEchoSetList(opts),
                () => fallback.getEchoSetList(opts)
            ),

        // ── 图标 ──
        getCharacterIcons: async () => {
            const icons = await iconBase(
                () => primary.getCharacterIcons(),
                () => fallback.getCharacterIcons()
            )
            const names = await expectedNames(
                () => primary.getCharacterList({ lang: 'zh' }),
                () => fallback.getCharacterList({ lang: 'zh' })
            )
            const loaders: Array<() => Promise<Record<string, string>>> = [() => fallback.getCharacterIcons()]
            if (iconSource?.getCharacterIcons) loaders.push(() => iconSource.getCharacterIcons!())
            return fillMissing(icons, names, loaders)
        },
        getWeaponIcons: async () => {
            const icons = await iconBase(
                () => primary.getWeaponIcons(),
                () => fallback.getWeaponIcons()
            )
            const names = await expectedNames(
                () => primary.getWeaponList({ lang: 'zh' }),
                () => fallback.getWeaponList({ lang: 'zh' })
            )
            const loaders: Array<() => Promise<Record<string, string>>> = [() => fallback.getWeaponIcons()]
            if (iconSource?.getWeaponIcons) loaders.push(() => iconSource.getWeaponIcons!())
            return fillMissing(icons, names, loaders)
        },
        getEchoIcons: async () => {
            const icons = await iconBase(
                () => primary.getEchoIcons(),
                () => fallback.getEchoIcons()
            )
            const names = await expectedNames(
                () => primary.getEchoList({ lang: 'zh' }),
                () => fallback.getEchoList({ lang: 'zh' })
            )
            const loaders: Array<() => Promise<Record<string, string>>> = [() => fallback.getEchoIcons()]
            if (iconSource?.getEchoIcons) loaders.push(() => iconSource.getEchoIcons!())
            return fillMissing(icons, names, loaders)
        },
        getEchoSetIcons: async () => {
            const icons = await iconBase(
                () => primary.getEchoSetIcons(),
                () => fallback.getEchoSetIcons()
            )
            const names = await expectedNames(
                () => primary.getEchoSetList({ lang: 'zh' }),
                () => fallback.getEchoSetList({ lang: 'zh' })
            )
            const loaders: Array<() => Promise<Record<string, string>>> = [() => fallback.getEchoSetIcons()]
            if (iconSource?.getEchoSetIcons) loaders.push(() => iconSource.getEchoSetIcons!())
            return fillMissing(icons, names, loaders)
        },
        getTagIcons: async () => {
            let primaryIcons: Record<string, string>
            try {
                primaryIcons = await primary.getTagIcons()
            } catch (error) {
                if (!isUpstreamNotFoundError(error)) throw error
                try {
                    return await fallback.getTagIcons()
                } catch {
                    return {}
                }
            }
            return fillMissing(primaryIcons, null, [() => fallback.getTagIcons()], { mergeAllKeys: true })
        },
        getCharacterPortraits: async () => {
            const icons = await iconBase(
                () => primary.getCharacterPortraits(),
                () => fallback.getCharacterPortraits()
            )
            const names = await expectedNames(
                () => primary.getCharacterList({ lang: 'zh' }),
                () => fallback.getCharacterList({ lang: 'zh' })
            )
            const loaders: Array<() => Promise<Record<string, string>>> = [
                () => fallback.getCharacterPortraits()
            ]
            if (iconSource?.getCharacterPortraits) {
                loaders.push(() => iconSource.getCharacterPortraits!())
            }
            return fillMissing(icons, names, loaders)
        },

        // ── 详情 ──
        getCharacterInfo: (name: string, opts?: InfoOptions): Promise<CharacterInfo> =>
            withNotFoundFallback(
                () => primary.getCharacterInfo(name, opts),
                () => fallback.getCharacterInfo(name, opts)
            ),
        getWeaponInfo: (name: string, opts?: LangOptions): Promise<WeaponInfo> =>
            withNotFoundFallback(
                () => primary.getWeaponInfo(name, opts),
                () => fallback.getWeaponInfo(name, opts)
            ),
        getEchoInfo: (name: string, opts?: LangOptions): Promise<EchoInfo> =>
            withNotFoundFallback(
                () => primary.getEchoInfo(name, opts),
                () => fallback.getEchoInfo(name, opts)
            ),
        getEchoSetInfo: (name: string, opts?: LangOptions): Promise<EchoSetInfo> =>
            withNotFoundFallback(
                () => primary.getEchoSetInfo(name, opts),
                () => fallback.getEchoSetInfo(name, opts)
            ),

        // ── 单个实体的图片 ──
        getEntityAssets: async (
            entity: GameEntity,
            name: string,
            opts?: LangOptions
        ): Promise<EntityAssets> => {
            let primaryAssets: EntityAssets | null = null
            try {
                primaryAssets = await primary.getEntityAssets(entity, name, opts)
            } catch (error) {
                if (!isUpstreamNotFoundError(error)) throw error
            }
            const needIcon = !primaryAssets?.icon
            const needPortrait = !primaryAssets?.portrait
            if (!needIcon && !needPortrait) return primaryAssets as EntityAssets
            let fallbackAssets: EntityAssets = { icon: '', portrait: '' }
            try {
                fallbackAssets = await fallback.getEntityAssets(entity, name, opts)
            } catch (error) {
                if (!primaryAssets) throw error
            }
            const merged = {
                icon: primaryAssets?.icon || fallbackAssets.icon,
                portrait: primaryAssets?.portrait || fallbackAssets.portrait
            }
            if (merged.icon && merged.portrait) return merged
            const kurobbsAssets = await resolveKurobbsAssets(iconSource, entity, name)
            return {
                icon: merged.icon || kurobbsAssets.icon,
                portrait: merged.portrait || kurobbsAssets.portrait
            }
        },

        // ── 推荐武器 ──
        getRecommendedWeapons: (characterName: string, opts?: LangOptions): Promise<string[]> =>
            withNotFoundFallback(
                () => primary.getRecommendedWeapons(characterName, opts),
                () => fallback.getRecommendedWeapons(characterName, opts)
            )
    }

    return provider
}
