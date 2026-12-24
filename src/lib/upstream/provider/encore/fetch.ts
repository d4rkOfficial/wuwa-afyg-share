// ── encore.moe 抓取与缓存 ────────────────────────────────────────────────
// 按 URL 缓存成功读取的 JSON；失败不缓存，后续调用可重试。

import { UpstreamHttpError, UpstreamNotFoundError } from '@/lib/upstream/errors'
import { ENCORE_API_BASE, encoreLang } from './consts'

const REQUEST_TIMEOUT_MS = 10_000

const cache = new Map<string, Promise<unknown>>()

async function fetchJson<T>(url: string): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
        const res = await fetch(url, { signal: controller.signal })
        if (!res.ok) {
            if (res.status === 404) throw new UpstreamNotFoundError(`HTTP 404: ${url}`)
            throw new UpstreamHttpError(res.status, url)
        }
        return (await res.json()) as T
    } finally {
        clearTimeout(timer)
    }
}

export function fetchEncore<T>(path: string, lang?: string): Promise<T> {
    const url = `${ENCORE_API_BASE}/${encodeURIComponent(encoreLang(lang))}${path}`
    const cached = cache.get(url)
    if (cached) return cached as Promise<T>
    const pending = fetchJson<T>(url).catch((error: unknown) => {
        cache.delete(url)
        throw error
    })
    cache.set(url, pending)
    return pending
}

export function resetEncoreCaches(): void {
    cache.clear()
}
