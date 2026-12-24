// ── 库街区 wiki 图标映射 ─────────────────────────────────────────────────
// 目录卡片只提供封面图 contentUrl；按名称对齐到应用契约中的中文名。

import { KUROBBS_CATALOGUES } from './consts'
import { fetchKurobbsCatalogue } from './fetch'
import type { KurobbsCard } from './types'

const ECHO_ALIASES: Record<string, string> = {
    巡宵枪卫: '巡霄枪卫'
}

function normalizeEchoName(raw: string): string {
    const stripped = raw.replace(/[（(]\s*声骸\s*[）)]$/u, '').trim()
    return ECHO_ALIASES[stripped] ?? stripped
}

function normalizeCharacterName(raw: string): string {
    return raw.replace(/^漂泊者-[男女]-/u, '漂泊者·').trim()
}

function iconMapFromCards(
    cards: KurobbsCard[],
    normalize: (name: string) => string
): Record<string, string> {
    const map: Record<string, string> = {}
    for (const card of cards) {
        const name = normalize(card.name ?? card.content?.title ?? '')
        const icon = card.content?.contentUrl?.trim() ?? ''
        if (!name || !icon || map[name]) continue
        map[name] = icon
    }
    return map
}

export async function getKurobbsWeaponIcons(): Promise<Record<string, string>> {
    const cards = await fetchKurobbsCatalogue(KUROBBS_CATALOGUES.weapon)
    return iconMapFromCards(cards, (name) => name.trim())
}

export async function getKurobbsEchoIcons(): Promise<Record<string, string>> {
    const cards = await fetchKurobbsCatalogue(KUROBBS_CATALOGUES.echo)
    return iconMapFromCards(cards, normalizeEchoName)
}

export async function getKurobbsEchoSetIcons(): Promise<Record<string, string>> {
    const cards = await fetchKurobbsCatalogue(KUROBBS_CATALOGUES.echoSet)
    return iconMapFromCards(cards, (name) => name.trim())
}

export async function getKurobbsCharacterPortraits(): Promise<Record<string, string>> {
    const cards = await fetchKurobbsCatalogue(KUROBBS_CATALOGUES.character)
    return iconMapFromCards(cards, normalizeCharacterName)
}

export const kurobbsIconSource = {
    getWeaponIcons: getKurobbsWeaponIcons,
    getEchoIcons: getKurobbsEchoIcons,
    getEchoSetIcons: getKurobbsEchoSetIcons,
    getCharacterPortraits: getKurobbsCharacterPortraits
}
