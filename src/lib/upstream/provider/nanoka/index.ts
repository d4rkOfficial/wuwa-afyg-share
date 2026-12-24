// ── nanoka 数据适配器 ─────────────────────────────────────────────────────
// 实现 DataProvider，封装 nanoka.cc 上游的抓取与转换。应用其它层通过
// @/lib/upstream/provider/registry 的 getProvider() 获得本实例，而不直接接触 nanoka。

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
import type { DataProvider, EntityAssets, InfoOptions, LangOptions } from '../types'
import { UpstreamNotFoundError } from '@/lib/upstream/errors'
import { fetchData, fetchDetailPair, fetchZhData } from './fetch'
import {
    ASSET_BASE,
    getWWVersion,
    ensureVersion,
    fetchLatestVersion,
    fetchAvailableVersions,
    resetVersionPromise
} from './consts'
import {
    transformCharacterList,
    transformWeaponList,
    transformEchoList,
    transformEchoSetList,
    transformCharacterInfo,
    transformCharacterInfoRich,
    transformWeaponInfo,
    transformEchoInfo,
    transformEchoSetInfo,
    findEntryByName,
    findSonataListEntry,
    localizedText,
    ueToCdn,
    iconKey,
    ECHO_PLACEHOLDER_NAMES,
    extractEchoNameFromSkill,
    dedupePlaceholderNames
} from './utils'
import {
    localizeCharacterInfo,
    localizeCharacterList,
    localizeEchoInfo,
    localizeEchoSetInfo,
    localizeWeaponInfo,
    localizeWeaponList
} from './i18n'
import type {
    NanokaCharacter,
    NanokaWeapon,
    NanokaEcho,
    NanokaSonata,
    ZhCharacterDetail,
    ZhWeaponDetail,
    ZhEchoDetail,
    ZhSonataDetail
} from './types'

const EMPTY_ASSETS: EntityAssets = { icon: '', portrait: '' }

let sonataCache: NanokaSonata | null = null
let characterDataCache: Record<string, NanokaCharacter> | null = null
let weaponDataCache: Record<string, NanokaWeapon> | null = null
let echoDataCache: Record<string, NanokaEcho> | null = null
let echoSetIconsPromise: Promise<Record<string, string>> | null = null
let tagIconsCache: Record<string, string> | null = null
let tagIconsPromise: Promise<Record<string, string>> | null = null

async function getSonata(): Promise<NanokaSonata> {
    if (sonataCache) return sonataCache
    sonataCache = await fetchData<NanokaSonata>('/sonata.json')
    return sonataCache
}

async function getCharacterData(): Promise<Record<string, NanokaCharacter>> {
    if (characterDataCache) return characterDataCache
    characterDataCache = await fetchData<Record<string, NanokaCharacter>>('/character.json')
    return characterDataCache
}

async function getWeaponData(): Promise<Record<string, NanokaWeapon>> {
    if (weaponDataCache) return weaponDataCache
    weaponDataCache = await fetchData<Record<string, NanokaWeapon>>('/weapon.json')
    return weaponDataCache
}

async function getEchoData(): Promise<Record<string, NanokaEcho>> {
    if (echoDataCache) return echoDataCache
    echoDataCache = await fetchData<Record<string, NanokaEcho>>('/echo.json')
    return echoDataCache
}

/** @desc HEAD 探测：存在返回 true，404 / 410 返回 false，其余情况返回 null */
async function checkIconExists(url: string): Promise<boolean | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
        const res = await fetch(url, { method: 'HEAD', signal: controller.signal })
        if (res.ok) return true
        if (res.status === 404 || res.status === 410) return false
        return null
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

async function buildEchoSetIcons(): Promise<Record<string, string>> {
    const sonata = await getSonata()
    const entries = Object.entries(sonata).map(([key, set]) => ({
        id: Number.isFinite(set.id) ? set.id : Number(key),
        name: set.name?.zh ?? '',
        icon: set.icon ? ueToCdn(set.icon) : ''
    }))
    const map: Record<string, string> = {}
    for (const entry of entries) {
        if (entry.name && entry.icon) map[entry.name] = entry.icon
    }
    const tail = entries
        .filter((entry) => entry.name && entry.icon)
        .sort((a, b) => b.id - a.id)
        .slice(0, 8)
    for (const entry of tail) {
        const exists = await checkIconExists(entry.icon)
        if (exists === true) break
        if (exists === false) delete map[entry.name]
        else break
    }
    return map
}

function getEchoSetIconsCached(): Promise<Record<string, string>> {
    if (!echoSetIconsPromise) {
        echoSetIconsPromise = buildEchoSetIcons().catch((error: unknown) => {
            echoSetIconsPromise = null
            throw error
        })
    }
    return echoSetIconsPromise
}

/**
 * @desc 扫描全部角色详情，汇总 tag 短标识 → 图标 URL。
 * 上游没有独立 tag 索引文件；tag 图标只存在于角色详情的 `tag[].icon` 路径里。
 * 结果按实例缓存，并用同一个 in-flight Promise 合并并发请求，版本切换时由 resetCaches 清空。
 */
async function getTagIcons(): Promise<Record<string, string>> {
    if (tagIconsCache) return tagIconsCache
    if (!tagIconsPromise) {
        tagIconsPromise = scanTagIcons()
            .then((map) => {
                tagIconsCache = map
                return map
            })
            .finally(() => {
                tagIconsPromise = null
            })
    }
    return tagIconsPromise
}

async function scanTagIcons(): Promise<Record<string, string>> {
    const list = await getCharacterData()
    await ensureVersion()
    const version = getWWVersion()
    const ids = Object.keys(list)
    const map: Record<string, string> = {}
    const batchSize = 32
    for (let start = 0; start < ids.length; start += batchSize) {
        const details = await Promise.all(
            ids
                .slice(start, start + batchSize)
                .map((id) => fetchZhData<ZhCharacterDetail>(`/character/${id}.json`, version).catch(() => null))
        )
        for (const detail of details) {
            for (const tag of Object.values(detail?.tag ?? {})) {
                const key = iconKey(tag.icon ?? '')
                if (key && !map[key]) map[key] = `${ASSET_BASE}/UIResources/Common/Atlas/RoleLabel/${key}.webp`
            }
        }
    }
    return map
}

function resetCaches() {
    sonataCache = null
    characterDataCache = null
    weaponDataCache = null
    echoDataCache = null
    echoSetIconsPromise = null
    tagIconsCache = null
    tagIconsPromise = null
    resetVersionPromise()
}

async function buildIconMap<T extends { zh: string; icon: string }>(
    data: Record<string, T>
): Promise<Record<string, string>> {
    const map: Record<string, string> = {}
    for (const v of Object.values(data)) {
        if (v.zh && v.icon) map[v.zh] = ueToCdn(v.icon)
    }
    return map
}

/**
 * @desc 解析占位名声骸（「敬请期待」/「Stay tuned」）：拉取详情，从技能文案「召唤XXX」提取真实名称写回 zh。
 * 上游多个未实装声骸共用占位名，若不处理会被 transformEchoList 按名称合并成一条。
 * 提取不到时回退为「占位名·id」；解析后仍撞名（同名怪物变体）由 dedupePlaceholderNames 追加 ·id 保证唯一。
 * 名称解析依赖中文详情；其它语言无解析来源，各语言字段追加 ·id 保证唯一。
 */
async function withResolvedEchoNames(
    data: Record<string, NanokaEcho>,
    lang = 'zh'
): Promise<Record<string, NanokaEcho>> {
    const placeholders = Object.entries(data).filter(([, e]) => e.zh && ECHO_PLACEHOLDER_NAMES.has(e.zh))
    if (placeholders.length === 0) return data
    const patched = { ...data }
    for (const [id, e] of placeholders) {
        patched[id] = { ...e, en: `${e.en}·${id}`, ko: `${e.ko}·${id}`, ja: `${e.ja}·${id}` }
    }
    if (lang === 'zh') {
        await ensureVersion()
        await Promise.all(
            placeholders.map(async ([id]) => {
                let name: string | null = null
                try {
                    const detail = await fetchZhData<ZhEchoDetail>(`/echo/${id}.json`, getWWVersion())
                    name = extractEchoNameFromSkill(detail.skill?.desc)
                } catch {
                    // 拉取失败 → 回退为 id 区分
                }
                patched[id] = { ...patched[id], zh: name ?? `${patched[id].zh}·${id}` }
            })
        )
    } else {
        for (const [id, e] of placeholders) {
            patched[id] = { ...patched[id], zh: `${e.zh}·${id}` }
        }
    }
    return dedupePlaceholderNames(
        patched,
        placeholders.map(([id]) => id)
    )
}

export const nanokaProvider: DataProvider = {
    id: 'nanoka',
    label: 'Nanoka (nanoka.cc)',

    // ── 版本 ──
    getLatestVersion: async () => fetchLatestVersion(),
    getAvailableVersions: async () => fetchAvailableVersions(),

    // ── 列表 ──
    getCharacterList: async (opts?: LangOptions): Promise<Character[]> => {
        const data = await getCharacterData()
        return localizeCharacterList(transformCharacterList(data, opts?.lang), opts?.lang ?? 'zh')
    },
    getWeaponList: async (opts?: LangOptions): Promise<Weapon[]> => {
        const data = await getWeaponData()
        return localizeWeaponList(transformWeaponList(data, opts?.lang), opts?.lang ?? 'zh')
    },
    getEchoList: async (opts?: LangOptions): Promise<Echo[]> => {
        const [echoData, sonata] = await Promise.all([getEchoData(), getSonata()])
        return transformEchoList(await withResolvedEchoNames(echoData, opts?.lang), sonata, opts?.lang)
    },
    getEchoSetList: async (opts?: LangOptions): Promise<EchoSetItem[]> =>
        transformEchoSetList(await getSonata(), opts?.lang),

    // ── 图标 ──
    getCharacterIcons: async () => buildIconMap(await getCharacterData()),
    getWeaponIcons: async () => buildIconMap(await getWeaponData()),
    getEchoIcons: async () => buildIconMap(await withResolvedEchoNames(await getEchoData())),
    getEchoSetIcons: getEchoSetIconsCached,
    getTagIcons,
    getCharacterPortraits: async () => {
        const data = await getCharacterData()
        const map: Record<string, string> = {}
        for (const c of Object.values(data)) {
            if (c.zh && c.background) map[c.zh] = ueToCdn(c.background)
        }
        return map
    },

    // ── 详情 ──
    getCharacterInfo: async (name: string, opts?: InfoOptions): Promise<CharacterInfo> => {
        const list = await getCharacterData()
        const found = findEntryByName(list, name, opts?.lang)
        if (!found) throw new UpstreamNotFoundError('Character not found')
        // 中文详情负责计算，目标语言详情只覆盖展示文本
        const pair = await fetchDetailPair<ZhCharacterDetail>(`/character/${found[0]}.json`, opts?.lang)
        const info = opts?.rich ? transformCharacterInfoRich(pair.base) : transformCharacterInfo(pair.base)
        return localizeCharacterInfo(info, pair.base, pair.localized, pair.lang, opts?.rich ?? false)
    },
    getWeaponInfo: async (name: string, opts?: LangOptions): Promise<WeaponInfo> => {
        const list = await getWeaponData()
        const found = findEntryByName(list, name, opts?.lang)
        if (!found) throw new UpstreamNotFoundError('Weapon not found')
        const pair = await fetchDetailPair<ZhWeaponDetail>(`/weapon/${found[0]}.json`, opts?.lang)
        const info = transformWeaponInfo(pair.base)
        return localizeWeaponInfo(info, pair.localized, pair.lang)
    },
    getEchoInfo: async (name: string, opts?: LangOptions): Promise<EchoInfo> => {
        const list = await withResolvedEchoNames(await getEchoData(), opts?.lang)
        const found = findEntryByName(list, name, opts?.lang)
        if (!found) throw new UpstreamNotFoundError('Echo not found')
        const pair = await fetchDetailPair<ZhEchoDetail>(`/echo/${found[0]}.json`, opts?.lang)
        const info = transformEchoInfo(pair.base, found[1].intensity)
        return localizeEchoInfo(info, pair.base, pair.localized, pair.lang)
    },
    getEchoSetInfo: async (name: string, opts?: LangOptions): Promise<EchoSetInfo> => {
        // 列表包含全部语言名，先用它把任一种语言的名字定位到套装 id，
        // 再用中文详情计算、目标语言详情覆盖文案。
        const list = await getSonata()
        const found = findSonataListEntry(list, name, opts?.lang)
        if (!found) throw new UpstreamNotFoundError('Set not found')
        const pair = await fetchDetailPair<ZhSonataDetail>('/sonata.json', opts?.lang)
        const info = transformEchoSetInfo(pair.base, found[0])
        if (!info) throw new UpstreamNotFoundError('Set not found')
        return localizeEchoSetInfo(info, found[0], pair.base, pair.localized, pair.lang)
    },

    // ── 单个实体的图片 ──
    getEntityAssets: async (entity: GameEntity, name: string, opts?: LangOptions): Promise<EntityAssets> => {
        const lang = opts?.lang ?? 'zh'
        if (entity === 'character') {
            const list = await getCharacterData()
            const found = findEntryByName(list, name, lang)
            if (!found) return { ...EMPTY_ASSETS }
            return { icon: ueToCdn(found[1].icon ?? ''), portrait: ueToCdn(found[1].background ?? '') }
        }
        if (entity === 'weapon') {
            const list = await getWeaponData()
            const found = findEntryByName(list, name, lang)
            if (!found) return { ...EMPTY_ASSETS }
            return { icon: ueToCdn(found[1].icon ?? ''), portrait: '' }
        }
        if (entity === 'echo') {
            const list = await withResolvedEchoNames(await getEchoData(), lang)
            const found = findEntryByName(list, name, lang)
            if (!found) return { ...EMPTY_ASSETS }
            return { icon: ueToCdn(found[1].icon ?? ''), portrait: '' }
        }
        const sonata = await getSonata()
        const found = findSonataListEntry(sonata, name, lang)
        if (!found) return { ...EMPTY_ASSETS }
        const icons = await getEchoSetIconsCached()
        const zhName = found[1].name?.zh ?? ''
        return { icon: zhName ? (icons[zhName] ?? '') : '', portrait: '' }
    },

    // ── 推荐武器 ──
    getRecommendedWeapons: async (characterName: string, opts?: LangOptions): Promise<string[]> => {
        const lang = opts?.lang ?? 'zh'
        await ensureVersion()
        const version = getWWVersion()
        const charList = await getCharacterData()
        const found = findEntryByName(charList, characterName, lang)
        if (!found) throw new UpstreamNotFoundError('Character not found')
        const charData = await fetchZhData<ZhCharacterDetail>(`/character/${found[0]}.json`, version)

        const weaponData = await getWeaponData()
        const weaponIdToName: Record<number, string> = {}
        for (const [id, w] of Object.entries(weaponData)) {
            const name = localizedText(w, lang)
            if (name) weaponIdToName[Number(id)] = name
        }

        const recommendedWeapons: string[] = []
        if (charData.recommend?.weapon) {
            for (const wid of charData.recommend.weapon) {
                const name = weaponIdToName[wid]
                if (name) recommendedWeapons.push(name)
            }
        }
        return recommendedWeapons
    }
}

// 暴露 reset 便于测试 / 换版本时清理内部缓存（应用层一般不需要直接调用）。
export { resetCaches as resetNanokaCaches }
