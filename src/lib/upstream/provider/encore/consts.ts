// ── encore.moe 上游常量 ──────────────────────────────────────────────────

export const ENCORE_API_BASE = 'https://api-v2.encore.moe/api'
export const ENCORE_RESOURCE_BASE = 'https://api-v2.encore.moe/resource/Data'

const ENCORE_LANG_MAP: Record<string, string> = {
    zh: 'zh-Hans',
    en: 'en',
    ja: 'ja',
    ko: 'ko'
}

/** @desc 把应用语言码转换为 Encore 语言目录；未知语言按中文处理 */
export function encoreLang(lang?: string): string {
    if (!lang || lang === 'zh') return 'zh-Hans'
    return ENCORE_LANG_MAP[lang] ?? lang
}

/** @desc 把 Encore 详情里的 UE 资源路径转换为可直接访问的图片地址 */
export function encoreAssetUrl(path?: string): string {
    if (!path) return ''
    if (/^https?:\/\//i.test(path)) return path
    if (!path.startsWith('/Game/')) return ''
    const base = path.split('.')[0]
    return `${ENCORE_RESOURCE_BASE}${base}.webp`
}

/** @desc 取 UE 资源路径的短标识 */
export function encoreIconKey(path?: string): string {
    if (!path) return ''
    const name = (path.split('/').pop() ?? '').split('.')[0] ?? ''
    return name.replace(/\.webp$/i, '')
}
