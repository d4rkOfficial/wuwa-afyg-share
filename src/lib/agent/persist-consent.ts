// 持久化授权：笔记与脚本首次写入持久层前需要用户明确同意；授权在本次页面会话内有效。
export type PersistKind = 'note' | 'script'

const KNOWN: PersistKind[] = ['note', 'script']
const KEY = 'wuwa-afyg:agent-persist-consent'

let granted: Set<PersistKind> | null = null

const load = (): Set<PersistKind> => {
    if (granted) return granted
    granted = new Set()
    try {
        const raw = window.sessionStorage.getItem(KEY)
        if (raw) {
            const parsed = JSON.parse(raw) as string[]
            for (const item of parsed) if (KNOWN.includes(item as PersistKind)) granted.add(item as PersistKind)
        }
    } catch {
        /* 忽略 */
    }
    return granted
}

export const hasPersistConsent = (kind: PersistKind): boolean => load().has(kind)

export const grantPersistConsent = (kind: PersistKind): void => {
    const set = load()
    set.add(kind)
    try {
        window.sessionStorage.setItem(KEY, JSON.stringify([...set]))
    } catch {
        /* 忽略 */
    }
}
