// ── 数据适配器注册表与选择 ───────────────────────────────────────────────
// 应用可通过 getProvider() 获得当前选中的上游适配器，其余代码完全不必感知
// 具体上游。默认 auto 为 nanoka 主源、encore 回退的复合适配器，图标再由库街区 wiki 补齐；
// 注册新的上游只需在 REGISTRY 增加一个 factory 即可。
// 移植自 wuwa-afyg-tool/src/lib/api/provider/index.ts，去除对 $app/environment 的依赖。

import type { DataProvider } from './types'
import { nanokaProvider } from './nanoka'
import { encoreProvider } from './encore'
import { createCompositeProvider } from './composite'
import { kurobbsIconSource } from './kurobbs/icons'

const PROVIDER_KEY = 'wuwa-afyg:data-provider'

interface ProviderFactory {
    id: string
    label: string
    create: () => DataProvider
}

const autoProvider = createCompositeProvider(
    nanokaProvider,
    encoreProvider,
    {
        id: 'auto',
        label: 'Nanoka → Encore'
    },
    kurobbsIconSource
)

// 在此注册新的上游适配器：
export const REGISTRY: ProviderFactory[] = [
    {
        id: autoProvider.id,
        label: autoProvider.label,
        create: () => autoProvider
    },
    {
        id: nanokaProvider.id,
        label: nanokaProvider.label,
        create: () => nanokaProvider
    },
    {
        id: encoreProvider.id,
        label: encoreProvider.label,
        create: () => encoreProvider
    }
]

const DEFAULT_ID = 'auto'

let _forcedId: string | undefined

const isBrowser = typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'

function getStoredId(): string | undefined {
    if (!isBrowser) return undefined
    try {
        return window.localStorage.getItem(PROVIDER_KEY) ?? undefined
    } catch {
        return undefined
    }
}

/** 当前可用的上游（用于设置界面展示，不持久化）。 */
export function listProviders(): { id: string; label: string }[] {
    return REGISTRY.map((r) => ({ id: r.id, label: r.label }))
}

/** 获取当前选中的上游 id（浏览器优先取 localStorage 持久化值；无则默认）。 */
export function getCurrentProviderId(): string {
    return _forcedId ?? getStoredId() ?? DEFAULT_ID
}

/**
 * 从请求 URL 解析 ?provider= 查询参数。用于 server 端点把客户端选择传给适配器。
 * 无参数时返回 undefined（由 getProvider 取持久化/默认）。
 */
export function providerIdFromUrl(url: URL): string | undefined {
    const p = url.searchParams.get('provider')
    return p && REGISTRY.some((r) => r.id === p) ? p : undefined
}

/**
 * 生成附加在本地 API 路径上的 ?provider= 查询片段（客户端用）。
 * 默认复合上游返回空串（不附加），切换后才附加，保持兼容。
 */
export function providerQuery(): string {
    const id = getCurrentProviderId()
    return id === DEFAULT_ID ? '' : `?provider=${encodeURIComponent(id)}`
}

/**
 * 获取上游适配器实例。
 * @param id 可选显式指定；省略时取持久化选择（浏览器）或默认。server 端请显式传入
 *           由客户端 ?provider= 查询参数解析出的 id，否则无法感知客户端选择。
 */
export function getProvider(id?: string): DataProvider {
    const resolved = id || getCurrentProviderId()
    const factory =
        REGISTRY.find((r) => r.id === resolved) ?? (REGISTRY.find((r) => r.id === DEFAULT_ID) as ProviderFactory)
    return factory.create()
}

/** 切换上游并将选择持久化到 localStorage（仅浏览器端生效）。 */
export function setProvider(id: string): void {
    if (!REGISTRY.some((r) => r.id === id)) throw new Error(`Unknown data provider: ${id}`)
    _forcedId = id
    if (isBrowser) {
        try {
            window.localStorage.setItem(PROVIDER_KEY, id)
        } catch {
            /* ignore quota/security errors */
        }
    }
}

/** 清除选择，回到默认复合上游。 */
export function resetProvider(): void {
    _forcedId = undefined
    if (isBrowser) {
        try {
            window.localStorage.removeItem(PROVIDER_KEY)
        } catch {
            /* ignore */
        }
    }
}
