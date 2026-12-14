// ── 游戏数据 API 的公共响应头 ─────────────────────────────────────────────
// 只给 /api/game 使用：CORS 只放开 GET / OPTIONS，缓存时长按规范固定。
// | 类型 | Cache-Control |
// | ---- | ------------- |
// | 列表 / info / 版本 | public, s-maxage=600, stale-while-revalidate=86400 |
// | 图片映射 | public, s-maxage=86400 |
// | 错误 | no-store |

export const GAME_CORS_HEADERS: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
}

export const GAME_DATA_CACHE = 'public, s-maxage=600, stale-while-revalidate=86400'
export const GAME_IMAGE_CACHE = 'public, s-maxage=86400'

// 工坊游戏数据一律中文：不再支持 ?lang=，实体数据统一向上游请求 zh。
// （早期版本支持过多语言，现已收敛；保留此说明避免有人误以为还有语言开关。）

export function gameJson(body: unknown, cache: string): Response {
    return Response.json(body, { headers: { ...GAME_CORS_HEADERS, 'Cache-Control': cache } })
}

export function gameError(status: number, message: string): Response {
    return Response.json(
        { error: message },
        { status, headers: { ...GAME_CORS_HEADERS, 'Cache-Control': 'no-store' } }
    )
}

export function gameOptions(): Response {
    return new Response(null, { status: 204, headers: GAME_CORS_HEADERS })
}
