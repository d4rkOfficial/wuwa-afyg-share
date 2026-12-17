// ── 公共数据接口的边缘缓存与版本校验 ──────────────────────────────────────
// Supabase 免费档 egress 有限；工具每次启动都会拉全量 Buff 集。
// 这里用 Cloudflare Cache API 按版本号复用完整响应：
//   · 每次请求只向数据库取一个 32 字节的数据版本（shared_data_revision RPC）；
//   · 版本未变直接返回边缘缓存，完整数据只在首次 / 数据变化后读库；
//   · 客户端带 If-None-Match 时返回 304；旧客户端不带也能拿到缓存正文。
// 缓存只在 Cloudflare 运行时生效，本地 Node / Next.js dev 自动退化为直接读库。

import { CORS_HEADERS } from '@/lib/api/cors'
import type { createClient } from '@/lib/supabase/server'

type ServerSupabase = Awaited<ReturnType<typeof createClient>>

interface EdgeCache {
    match(request: Request): Promise<Response | undefined>
    put(request: Request, response: Response): Promise<void>
}

export type SharedDataDomain = 'buff_sets' | 'substat_sets' | 'buff_export'

const REVISION_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60
const FALLBACK_CACHE_TTL_SECONDS = 5 * 60

let revisionUnavailableWarned = false

function getEdgeCache(): EdgeCache | null {
    const storage = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches
    return storage?.default ?? null
}

function cacheControl(ttlSeconds: number): string {
    // 浏览器每次校验；共享缓存（Cloudflare Cache API）按版本校验结果复用。
    return `public, max-age=0, s-maxage=${ttlSeconds}, must-revalidate`
}

function normalizeEtag(value: string): string {
    return value.trim().replace(/^W\//, '')
}

function etagMatches(header: string | null, etag: string): boolean {
    if (!header) return false
    const target = normalizeEtag(etag)
    return header.split(',').some((part) => {
        const value = part.trim()
        return value === '*' || normalizeEtag(value) === target
    })
}

function notModified(etag: string, ttlSeconds: number): Response {
    return new Response(null, {
        status: 304,
        headers: {
            ...CORS_HEADERS,
            ETag: etag,
            'Cache-Control': cacheControl(ttlSeconds)
        }
    })
}

/** @desc 读取共享数据版本（RPC 未部署时返回 null，由调用方退回短时缓存） */
export async function readSharedDataRevision(
    supabase: ServerSupabase,
    domain: SharedDataDomain
): Promise<string | null> {
    try {
        const { data, error } = await supabase.rpc('shared_data_revision', { p_domain: domain })
        if (error || typeof data !== 'string' || !data) {
            if (!revisionUnavailableWarned) {
                revisionUnavailableWarned = true
                console.warn(
                    `[shared-cache] 数据版本函数不可用，退回短时缓存：${error?.message ?? '无返回值'}`
                )
            }
            return null
        }
        return data
    } catch (error) {
        if (!revisionUnavailableWarned) {
            revisionUnavailableWarned = true
            console.warn(
                `[shared-cache] 数据版本函数异常，退回短时缓存：${error instanceof Error ? error.message : String(error)}`
            )
        }
        return null
    }
}

export interface SharedDataCacheOptions {
    supabase: ServerSupabase
    domain: SharedDataDomain
    /** @desc 不带筛选条件的规范 URL，作为缓存键 */
    cacheKey: string
    /** @desc 真正读库并构造响应；仅缓存成功响应 */
    build: () => Promise<Response>
}

/** @desc 带数据版本的公共响应缓存；适用于无用户态的全量公开接口 */
export async function respondWithSharedDataCache(
    req: Request,
    options: SharedDataCacheOptions
): Promise<Response> {
    const revision = await readSharedDataRevision(options.supabase, options.domain)
    const etag = revision ? `"${revision}"` : null
    const ttlSeconds = revision ? REVISION_CACHE_TTL_SECONDS : FALLBACK_CACHE_TTL_SECONDS
    const ifNoneMatch = req.headers.get('if-none-match')
    const url = new URL(req.url)
    const bypass =
        url.searchParams.get('fresh') === '1' ||
        /(?:^|,)\s*no-cache\b/i.test(req.headers.get('cache-control') ?? '')

    if (etag && etagMatches(ifNoneMatch, etag)) return notModified(etag, ttlSeconds)

    const cache = getEdgeCache()
    const cacheKey = new Request(options.cacheKey, { method: 'GET' })
    if (cache && !bypass) {
        const hit = await cache.match(cacheKey)
        if (hit && (!etag || hit.headers.get('etag') === etag)) {
            const hitEtag = hit.headers.get('etag')
            if (hitEtag && etagMatches(ifNoneMatch, hitEtag)) return notModified(hitEtag, ttlSeconds)
            return hit
        }
    }

    const built = await options.build()
    if (!built.ok) return built

    const headers = new Headers(built.headers)
    if (etag) headers.set('ETag', etag)
    headers.set('Cache-Control', cacheControl(ttlSeconds))
    const response = new Response(await built.arrayBuffer(), {
        status: built.status,
        headers
    })

    if (cache) {
        try {
            await cache.put(cacheKey, response.clone())
        } catch (error) {
            console.warn(
                `[shared-cache] 写入边缘缓存失败：${error instanceof Error ? error.message : String(error)}`
            )
        }
    }
    return response
}
