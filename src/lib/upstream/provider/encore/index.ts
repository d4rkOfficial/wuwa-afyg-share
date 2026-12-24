// ── encore.moe 数据适配器 ────────────────────────────────────────────────
// 实现 DataProvider，封装 api-v2.encore.moe 的抓取与转换。
// 应用其它层通过 @/lib/upstream/provider/registry 的 getProvider() 获得本实例。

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
import { UpstreamNotFoundError } from '@/lib/upstream/errors'
import type { DataProvider, EntityAssets, InfoOptions, LangOptions } from '../types'
import { fetchEncore } from './fetch'
import type {
    EncoreCharacterDetail,
    EncoreCharacterListItem,
    EncoreEchoDetail,
    EncoreEchoListItem,
    EncoreWeaponDetail,
    EncoreWeaponListItem
} from './types'
import {
    characterIconMap,
    characterPortraitsFromDetails,
    echoIconMap,
    echoSetIconMap,
    tagIconsFromDetails,
    transformCharacterInfo,
    transformCharacterList,
    transformEchoInfo,
    transformEchoList,
    transformEchoSetInfo,
    transformEchoSetInfoFromDetail,
    transformEchoSetList,
    transformWeaponInfo,
    transformWeaponList,
    weaponIconMap
} from './utils'

const EMPTY_ASSETS: EntityAssets = { icon: '', portrait: '' }
const DETAIL_BATCH_SIZE = 16

async function getCharacterRaw(lang?: string): Promise<EncoreCharacterListItem[]> {
    const data = await fetchEncore<{ roleList?: EncoreCharacterListItem[] }>('/character', lang)
    return data.roleList ?? []
}

async function getWeaponRaw(lang?: string): Promise<EncoreWeaponListItem[]> {
    const data = await fetchEncore<{ weapons?: EncoreWeaponListItem[] }>('/weapon', lang)
    return data.weapons ?? []
}

async function getEchoRaw(lang?: string): Promise<EncoreEchoListItem[]> {
    const data = await fetchEncore<{ Echo?: EncoreEchoListItem[] }>('/echo', lang)
    return data.Echo ?? []
}

function findByName<T extends { Name?: string }>(list: T[], name: string): T | undefined {
    return list.find((item) => item.Name === name)
}

async function fetchCharacterDetails(list: EncoreCharacterListItem[], lang?: string) {
    const results: Array<EncoreCharacterDetail | null> = new Array(list.length).fill(null)
    for (let start = 0; start < list.length; start += DETAIL_BATCH_SIZE) {
        const batch = list.slice(start, start + DETAIL_BATCH_SIZE)
        await Promise.all(
            batch.map(async (item, offset) => {
                const index = start + offset
                try {
                    results[index] = await fetchEncore<EncoreCharacterDetail>(`/character/${item.Id}`, lang)
                } catch {
                    results[index] = null
                }
            })
        )
    }
    return results
}

let tagIconsPromise: Promise<Record<string, string>> | null = null

function getTagIconsCached(): Promise<Record<string, string>> {
    if (!tagIconsPromise) {
        tagIconsPromise = (async () => {
            const list = await getCharacterRaw()
            const details = await fetchCharacterDetails(list)
            return tagIconsFromDetails(details)
        })().catch((error: unknown) => {
            tagIconsPromise = null
            throw error
        })
    }
    return tagIconsPromise
}

let portraitsPromise: Promise<Record<string, string>> | null = null

function getPortraitsCached(): Promise<Record<string, string>> {
    if (!portraitsPromise) {
        portraitsPromise = (async () => {
            const list = await getCharacterRaw()
            const details = await fetchCharacterDetails(list)
            return characterPortraitsFromDetails(list, details)
        })().catch((error: unknown) => {
            portraitsPromise = null
            throw error
        })
    }
    return portraitsPromise
}

export const encoreProvider: DataProvider = {
    id: 'encore',
    label: 'Encore (encore.moe)',

    // ── 版本 ──
    getLatestVersion: async () => 'encore',
    getAvailableVersions: async () => ['encore'],

    // ── 列表 ──
    getCharacterList: async (opts?: LangOptions): Promise<Character[]> =>
        transformCharacterList(await getCharacterRaw(opts?.lang)),
    getWeaponList: async (opts?: LangOptions): Promise<Weapon[]> =>
        transformWeaponList(await getWeaponRaw(opts?.lang)),
    getEchoList: async (opts?: LangOptions): Promise<Echo[]> =>
        transformEchoList(await getEchoRaw(opts?.lang)),
    getEchoSetList: async (opts?: LangOptions): Promise<EchoSetItem[]> =>
        transformEchoSetList(await getEchoRaw(opts?.lang)),

    // ── 图标 ──
    getCharacterIcons: async () => characterIconMap(await getCharacterRaw()),
    getWeaponIcons: async () => weaponIconMap(await getWeaponRaw()),
    getEchoIcons: async () => echoIconMap(await getEchoRaw()),
    getEchoSetIcons: async () => echoSetIconMap(await getEchoRaw()),
    getTagIcons: getTagIconsCached,
    getCharacterPortraits: getPortraitsCached,

    // ── 详情 ──
    getCharacterInfo: async (name: string, opts?: InfoOptions): Promise<CharacterInfo> => {
        const list = await getCharacterRaw(opts?.lang)
        const found = findByName(list, name)
        if (!found) throw new UpstreamNotFoundError('Character not found')
        const detail = await fetchEncore<EncoreCharacterDetail>(`/character/${found.Id}`, opts?.lang)
        return transformCharacterInfo(detail)
    },
    getWeaponInfo: async (name: string, opts?: LangOptions): Promise<WeaponInfo> => {
        const list = await getWeaponRaw(opts?.lang)
        const found = findByName(list, name)
        if (!found) throw new UpstreamNotFoundError('Weapon not found')
        const detail = await fetchEncore<EncoreWeaponDetail>(`/weapon/${found.Id}`, opts?.lang)
        return transformWeaponInfo(detail)
    },
    getEchoInfo: async (name: string, opts?: LangOptions): Promise<EchoInfo> => {
        const list = await getEchoRaw(opts?.lang)
        const found = findByName(list, name)
        if (!found) throw new UpstreamNotFoundError('Echo not found')
        const detail = await fetchEncore<EncoreEchoDetail>(`/echo/${found.Id}`, opts?.lang)
        return transformEchoInfo(detail)
    },
    getEchoSetInfo: async (name: string, opts?: LangOptions): Promise<EchoSetInfo> => {
        const list = await getEchoRaw(opts?.lang)
        const echo = list.find((item) => (item.FetterGroups ?? []).some((group) => group.Name === name))
        if (!echo) throw new UpstreamNotFoundError('Set not found')
        try {
            const detail = await fetchEncore<EncoreEchoDetail>(`/echo/${echo.Id}`, opts?.lang)
            const info = transformEchoSetInfoFromDetail(detail, name)
            if (info) return info
        } catch {
            // 详情不可用时回退列表里的原始效果文案
        }
        const fallbackInfo = transformEchoSetInfo(list, name)
        if (!fallbackInfo) throw new UpstreamNotFoundError('Set not found')
        return fallbackInfo
    },

    // ── 单个实体的图片 ──
    getEntityAssets: async (entity: GameEntity, name: string, opts?: LangOptions): Promise<EntityAssets> => {
        const lang = opts?.lang
        if (entity === 'character') {
            const list = await getCharacterRaw(lang)
            const found = findByName(list, name)
            if (!found) return { ...EMPTY_ASSETS }
            let portrait = ''
            try {
                const detail = await fetchEncore<EncoreCharacterDetail>(`/character/${found.Id}`, lang)
                portrait = detail.RolePortrait ?? ''
            } catch {
                portrait = ''
            }
            return { icon: found.RoleHeadIcon ?? '', portrait }
        }
        if (entity === 'weapon') {
            const found = findByName(await getWeaponRaw(lang), name)
            if (!found) return { ...EMPTY_ASSETS }
            return { icon: found.Icon ?? '', portrait: '' }
        }
        if (entity === 'echo') {
            const found = findByName(await getEchoRaw(lang), name)
            if (!found) return { ...EMPTY_ASSETS }
            return { icon: found.Icon ?? '', portrait: '' }
        }
        const list = await getEchoRaw(lang)
        for (const echo of list) {
            for (const group of echo.FetterGroups ?? []) {
                if (group.Name === name && group.Icon) return { icon: group.Icon, portrait: '' }
            }
        }
        return { ...EMPTY_ASSETS }
    },

    // ── 推荐武器 ──
    getRecommendedWeapons: async () => []
}
