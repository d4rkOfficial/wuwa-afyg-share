// ── 库街区 wiki 抓取与缓存 ───────────────────────────────────────────────
// 公开接口无需登录；按分类缓存成功读取的卡片列表，失败不缓存。

import { UpstreamHttpError } from '@/lib/upstream/errors'
import {
    KUROBBS_API_BASE,
    KUROBBS_DEVCODE,
    KUROBBS_MAX_PAGES,
    KUROBBS_PAGE_PATH,
    KUROBBS_PAGE_SIZE,
    KUROBBS_REQUEST_TIMEOUT_MS
} from './consts'
import type { KurobbsCard, KurobbsPageResponse } from './types'

const cache = new Map<number, Promise<KurobbsCard[]>>()

async function requestPage(catalogueId: number, pageNo: number): Promise<{
    records: KurobbsCard[]
    total: number
}> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), KUROBBS_REQUEST_TIMEOUT_MS)
    const body = new URLSearchParams({
        catalogueId: String(catalogueId),
        pageNo: String(pageNo),
        pageSize: String(KUROBBS_PAGE_SIZE)
    })
    try {
        const res = await fetch(`${KUROBBS_API_BASE}${KUROBBS_PAGE_PATH}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                'User-Agent': 'Mozilla/5.0',
                source: 'h5',
                wiki_type: '9',
                devcode: KUROBBS_DEVCODE,
                Referer: 'https://wiki.kurobbs.com/'
            },
            body,
            signal: controller.signal
        })
        if (!res.ok) throw new UpstreamHttpError(res.status, `${KUROBBS_API_BASE}${KUROBBS_PAGE_PATH}`)
        const json = (await res.json()) as KurobbsPageResponse
        if (json.code !== 200) throw new Error(`kurobbs wiki error: ${json.code ?? 'unknown'} ${json.msg ?? ''}`)
        const results = json.data?.results
        return {
            records: results?.records ?? [],
            total: typeof results?.total === 'number' ? results.total : 0
        }
    } finally {
        clearTimeout(timer)
    }
}

async function loadCatalogue(catalogueId: number): Promise<KurobbsCard[]> {
    const records: KurobbsCard[] = []
    let total = 0
    for (let pageNo = 1; pageNo <= KUROBBS_MAX_PAGES; pageNo++) {
        const page = await requestPage(catalogueId, pageNo)
        records.push(...page.records)
        total = page.total
        if (page.records.length < KUROBBS_PAGE_SIZE) break
        if (total > 0 && records.length >= total) break
    }
    return records
}

export function fetchKurobbsCatalogue(catalogueId: number): Promise<KurobbsCard[]> {
    const cached = cache.get(catalogueId)
    if (cached) return cached
    const pending = loadCatalogue(catalogueId).catch((error: unknown) => {
        cache.delete(catalogueId)
        throw error
    })
    cache.set(catalogueId, pending)
    return pending
}

export function resetKurobbsCaches(): void {
    cache.clear()
}
