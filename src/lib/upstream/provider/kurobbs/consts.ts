// ── 库街区 wiki 上游常量 ─────────────────────────────────────────────────

export const KUROBBS_API_BASE = 'https://api.kurobbs.com'
export const KUROBBS_PAGE_PATH = '/wiki/core/catalogue/item/getPage'
export const KUROBBS_PAGE_SIZE = 100
export const KUROBBS_MAX_PAGES = 10
export const KUROBBS_REQUEST_TIMEOUT_MS = 10_000

export const KUROBBS_CATALOGUES = {
    character: 1105,
    weapon: 1106,
    echo: 1107,
    echoSet: 1219
} as const

export const KUROBBS_DEVCODE = `${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`
