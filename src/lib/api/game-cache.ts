// ── 游戏数据 API 服务器侧二级缓存 ────────────────────────────────────────
// 一级是浏览器 / 工具箱本地缓存；这里是工坊进程内缓存，避免同一实例反复打上游。
// 只缓存上游结果（列表 / 默认 info / 图片映射 / 版本），不缓存数据库覆盖行：
// 覆盖行每次请求实时读取，管理页保存后立即生效。

/** @desc 各接口的服务器缓存时长 */
export const GAME_CACHE_TTL = {
    list: 10 * 60_000,
    info: 10 * 60_000,
    images: 60 * 60_000,
    version: 5 * 60_000
} as const

interface CacheEntry {
    value: unknown
    expires: number
}

const memory = new Map<string, CacheEntry>()
const inFlight = new Map<string, Promise<unknown>>()

/** @desc 读缓存或执行 loader；loader 抛错时不写缓存 */
export async function cachedGame<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
    const hit = memory.get(key)
    if (hit && hit.expires > Date.now()) return hit.value as T
    if (hit) memory.delete(key)

    const pending = inFlight.get(key)
    if (pending) return pending as Promise<T>

    const job = (async () => {
        try {
            const value = await loader()
            memory.set(key, { value, expires: Date.now() + ttlMs })
            return value
        } finally {
            inFlight.delete(key)
        }
    })()
    inFlight.set(key, job)
    return job
}

/** @desc 清掉全部或指定前缀的服务器缓存（管理端/测试用） */
export function clearGameCache(prefix?: string): void {
    if (!prefix) {
        memory.clear()
        return
    }
    for (const key of memory.keys()) {
        if (key.startsWith(prefix)) memory.delete(key)
    }
}
