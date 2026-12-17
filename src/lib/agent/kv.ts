// Agent 本地数据库（与 AI 配置共用 IndexedDB）：只存浏览器端数据，不触碰服务端。
const DB_NAME = 'wuwa-share-v1'
let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('indexedDB unavailable'))
    if (dbPromise) return dbPromise
    dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1)
        request.onupgradeneeded = () => {
            const db = request.result
            if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' })
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
    return dbPromise
}

export async function kvGet<T>(key: string): Promise<T | null> {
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

export async function kvSet(key: string, data: unknown): Promise<void> {
    try {
        const db = await openDb()
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('kv', 'readwrite')
            tx.objectStore('kv').put({ key, data })
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
        })
    } catch {
        /* 隐私模式下只在本次会话保留 */
    }
}
