// AI 配置文件（提供商 profile）持久化：每个配置有独立的服务地址、API Key、自定义请求头、模型列表、
// 思考强度、上下文窗口、输出上限、工具轮次与直连开关；旧单配置自动迁移成默认配置。
// 数据只存放在本机浏览器 IndexedDB。

const AI_CONFIG_KEY = 'ai-config'

const LEGACY_KEYS = {
    baseUrl: 'wuwa-afyg:ai-base-url',
    model: 'wuwa-afyg:ai-model',
    apiKey: 'wuwa-afyg:deepseek-api-key',
    reasoningEffort: 'wuwa-afyg:deepseek-reasoning-effort'
} as const

export type ReasoningEffort = 'off' | 'low' | 'medium' | 'high'

export interface AiProfile {
    id: string
    label: string
    baseUrl: string
    apiKey: string
    /** @desc 自定义请求头（值为空时按请求自动生成会话编号可不填） */
    headers: Record<string, string>
    /** @desc 可用模型列表（扫描或手动添加） */
    models: string[]
    /** @desc 当前选中的模型 */
    model: string
    reasoningEffort: ReasoningEffort
    contextWindow: number
    maxOutputTokens: number
    maxToolRounds: number
    /** @desc 浏览器直连（不经站点代理） */
    directRequest: boolean
}

export interface AiConfig {
    activeProfileId: string
    profiles: AiProfile[]
}

export const DEFAULT_CONTEXT_WINDOW = 256_000
export const DEFAULT_MAX_OUTPUT_TOKENS = 65_536
export const DEFAULT_MAX_TOOL_ROUNDS = 48

export const coerceModels = (value: unknown): string[] => {
    const list = Array.isArray(value) ? value : typeof value === 'string' && value.trim() ? [value] : []
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of list) {
        if (typeof item !== 'string') continue
        const name = item.trim()
        if (!name || seen.has(name)) continue
        seen.add(name)
        out.push(name)
    }
    return out
}

export const normalizeHeaders = (value: unknown): Record<string, string> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const out: Record<string, string> = {}
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
        const name = key.trim()
        if (!name) continue
        out[name] = typeof raw === 'string' ? raw : String(raw ?? '')
    }
    return out
}

const coerceNumber = (value: unknown, fallback: number, min: number, max: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
    const rounded = Math.round(value)
    return rounded < min || rounded > max ? fallback : rounded
}

export const coerceEffort = (value: unknown): ReasoningEffort =>
    value === 'off' || value === 'low' || value === 'medium' || value === 'high' ? value : 'medium'

const DEFAULT_PROFILE: AiProfile = {
    id: 'default',
    label: '默认配置',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    apiKey: '',
    headers: {},
    models: ['deepseek-v4-flash'],
    model: 'deepseek-v4-flash',
    reasoningEffort: 'medium',
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    maxToolRounds: DEFAULT_MAX_TOOL_ROUNDS,
    directRequest: false
}

export const createBlankAiProfile = (): AiProfile => ({
    ...DEFAULT_PROFILE,
    id: '',
    label: '新配置',
    baseUrl: '',
    apiKey: '',
    headers: {},
    models: [],
    model: ''
})

export const DEFAULT_AI_CONFIG: AiConfig = {
    activeProfileId: DEFAULT_PROFILE.id,
    profiles: [DEFAULT_PROFILE]
}

const normalizeProfile = (raw: unknown, fallback?: AiProfile): AiProfile | null => {
    if (!raw || typeof raw !== 'object') return null
    const data = raw as Record<string, unknown>
    const label = String(data.label ?? fallback?.label ?? '').trim()
    if (!label) return null
    const models = coerceModels(data.models ?? fallback?.models)
    const model = String(data.model ?? fallback?.model ?? models[0] ?? '').trim()
    return {
        id: String(data.id ?? fallback?.id ?? '').trim() || `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        baseUrl: String(data.baseUrl ?? fallback?.baseUrl ?? '').trim(),
        apiKey: String(data.apiKey ?? fallback?.apiKey ?? ''),
        headers: normalizeHeaders(data.headers ?? fallback?.headers),
        models: models.length > 0 ? models : model ? [model] : [],
        model,
        reasoningEffort: coerceEffort(data.reasoningEffort ?? fallback?.reasoningEffort),
        contextWindow: coerceNumber(data.contextWindow, fallback?.contextWindow ?? DEFAULT_CONTEXT_WINDOW, 1_000, 10_000_000),
        maxOutputTokens: coerceNumber(
            data.maxOutputTokens,
            fallback?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
            256,
            1_000_000
        ),
        maxToolRounds: coerceNumber(data.maxToolRounds, fallback?.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS, 1, 200),
        directRequest: data.directRequest === undefined ? (fallback?.directRequest ?? false) : data.directRequest === true
    }
}

export const normalizeAiConfig = (raw: unknown): AiConfig => {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_AI_CONFIG, profiles: [{ ...DEFAULT_PROFILE }] }
    const data = raw as Record<string, unknown>
    // 旧版单配置：{ baseUrl, model, apiKey, reasoningEffort, direct }
    if (!Array.isArray(data.profiles)) {
        if (data.baseUrl || data.model || data.apiKey) {
            const migrated = normalizeProfile({
                id: 'default',
                label: '默认配置',
                baseUrl: data.baseUrl ?? DEFAULT_PROFILE.baseUrl,
                model: data.model ?? DEFAULT_PROFILE.model,
                apiKey: data.apiKey ?? '',
                reasoningEffort: data.reasoningEffort,
                directRequest: data.direct
            })
            if (migrated) return { activeProfileId: migrated.id, profiles: [migrated] }
        }
        return { ...DEFAULT_AI_CONFIG, profiles: [{ ...DEFAULT_PROFILE }] }
    }
    const profiles = data.profiles
        .map((item) => normalizeProfile(item))
        .filter((item): item is AiProfile => item !== null)
    if (profiles.length === 0) return { ...DEFAULT_AI_CONFIG, profiles: [{ ...DEFAULT_PROFILE }] }
    const active = String(data.activeProfileId ?? '')
    return {
        activeProfileId: profiles.some((profile) => profile.id === active) ? active : profiles[0].id,
        profiles
    }
}

export const activeProfileOf = (config: AiConfig): AiProfile =>
    config.profiles.find((profile) => profile.id === config.activeProfileId) ?? config.profiles[0]

let _config: AiConfig = { ...DEFAULT_AI_CONFIG, profiles: [{ ...DEFAULT_PROFILE }] }
let _loaded = false
let _dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('indexedDB unavailable'))
    if (_dbPromise) return _dbPromise
    _dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('wuwa-share-v1', 1)
        req.onupgradeneeded = (e) => {
            const db = (e.target as IDBOpenDBRequest).result
            if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' })
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
    })
    return _dbPromise
}

async function idbGet<T>(key: string): Promise<T | null> {
    try {
        const db = await openDb()
        return await new Promise<T | null>((resolve, reject) => {
            const tx = db.transaction('kv', 'readonly')
            const req = tx.objectStore('kv').get(key)
            req.onsuccess = () => resolve((req.result as { data: T } | undefined)?.data ?? null)
            req.onerror = () => reject(req.error)
        })
    } catch {
        return null
    }
}

async function idbSet(key: string, data: unknown): Promise<void> {
    try {
        const db = await openDb()
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('kv', 'readwrite')
            tx.objectStore('kv').put({ key, data })
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
        })
    } catch {
        /* 隐私模式或配额不足时仅保留本次会话 */
    }
}

export async function loadAiConfig(): Promise<AiConfig> {
    if (typeof window === 'undefined' || _loaded) return _config
    const stored = await idbGet<unknown>(AI_CONFIG_KEY)
    if (stored) {
        _config = normalizeAiConfig(stored)
    } else {
        const legacyBase = localStorage.getItem(LEGACY_KEYS.baseUrl)
        const legacyModel = localStorage.getItem(LEGACY_KEYS.model)
        const legacyKey = localStorage.getItem(LEGACY_KEYS.apiKey)
        const legacyEffort = localStorage.getItem(LEGACY_KEYS.reasoningEffort)
        if (legacyBase || legacyModel || legacyKey || legacyEffort) {
            _config = normalizeAiConfig({
                baseUrl: legacyBase || DEFAULT_PROFILE.baseUrl,
                model: legacyModel || DEFAULT_PROFILE.model,
                apiKey: legacyKey ?? '',
                reasoningEffort: legacyEffort
            })
            await idbSet(AI_CONFIG_KEY, _config)
        }
    }
    _loaded = true
    return _config
}

export function getAiConfig(): AiConfig {
    return _config
}

export async function saveAiConfig(config: AiConfig): Promise<AiConfig> {
    _config = normalizeAiConfig(config)
    await idbSet(AI_CONFIG_KEY, _config)
    return _config
}

export async function saveAiProfile(profile: AiProfile): Promise<AiConfig> {
    const id = profile.id || `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const saved = { ...profile, id }
    const exists = _config.profiles.some((item) => item.id === id)
    const profiles = exists
        ? _config.profiles.map((item) => (item.id === id ? saved : item))
        : [..._config.profiles, saved]
    return saveAiConfig({ ..._config, profiles, activeProfileId: id })
}

export async function deleteAiProfile(id: string): Promise<AiConfig> {
    if (_config.profiles.length <= 1) return _config
    const index = _config.profiles.findIndex((item) => item.id === id)
    const profiles = _config.profiles.filter((item) => item.id !== id)
    const activeProfileId =
        _config.activeProfileId === id ? (profiles[Math.max(0, index - 1)]?.id ?? profiles[0].id) : _config.activeProfileId
    return saveAiConfig({ activeProfileId, profiles })
}

export async function setActiveAiProfile(id: string): Promise<AiConfig> {
    if (!_config.profiles.some((item) => item.id === id)) return _config
    return saveAiConfig({ ..._config, activeProfileId: id })
}
