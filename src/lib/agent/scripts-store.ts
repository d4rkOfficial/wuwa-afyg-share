// Agent 脚本片段：临时片段按任务隔离，持久化片段写 IndexedDB。
import { kvGet, kvSet } from './kv'

export type ScriptScope = 'temp' | 'persist'

export interface ScriptSnippet {
    name: string
    code: string
    updatedAt: number
}

export interface ScriptStats {
    runs: number
    lastRunAt: number
    lastDurationMs: number
    lastOk: boolean
}

const PERSIST_KEY = 'agent-scripts'

let persistSnippets: Record<string, ScriptSnippet> = {}
let tempByTask: Record<string, Record<string, ScriptSnippet>> = {}
let loaded = false
let stats: ScriptStats = { runs: 0, lastRunAt: 0, lastDurationMs: 0, lastOk: true }

const deep = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export async function loadScripts(): Promise<void> {
    if (loaded || typeof indexedDB === 'undefined') return
    const stored = await kvGet<Record<string, ScriptSnippet>>(PERSIST_KEY)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        const next: Record<string, ScriptSnippet> = {}
        for (const [name, item] of Object.entries(stored)) {
            if (!item || typeof item !== 'object' || typeof item.code !== 'string') continue
            next[name] = { name, code: item.code, updatedAt: Number(item.updatedAt) || Date.now() }
        }
        persistSnippets = next
    }
    loaded = true
}

export const getTempScripts = (taskId: string): Record<string, ScriptSnippet> => tempByTask[taskId] ?? {}
export const getPersistScripts = (): Record<string, ScriptSnippet> => persistSnippets
export const getScriptStats = (): ScriptStats => stats

export const recordScriptRun = (ok: boolean, durationMs: number): void => {
    stats = { runs: stats.runs + 1, lastRunAt: Date.now(), lastDurationMs: durationMs, lastOk: ok }
}

export const snapshotScripts = (taskId: string): { temp: Record<string, ScriptSnippet>; persist: Record<string, ScriptSnippet> } => ({
    temp: deep(getTempScripts(taskId)),
    persist: deep(getPersistScripts())
})

export const getScriptPrelude = (taskId: string): string[] => {
    const merged = new Map<string, string>()
    for (const snippet of Object.values(persistSnippets)) merged.set(snippet.name, snippet.code)
    for (const snippet of Object.values(getTempScripts(taskId))) merged.set(snippet.name, snippet.code)
    return [...merged.values()]
}

export async function saveScript(scope: ScriptScope, taskId: string, name: string, code: string): Promise<ScriptSnippet> {
    const snippet: ScriptSnippet = { name, code, updatedAt: Date.now() }
    if (scope === 'persist') {
        persistSnippets = { ...persistSnippets, [name]: snippet }
        await kvSet(PERSIST_KEY, deep(persistSnippets))
        return snippet
    }
    const current = tempByTask[taskId] ?? {}
    tempByTask = { ...tempByTask, [taskId]: { ...current, [name]: snippet } }
    return snippet
}

export async function deleteScript(scope: ScriptScope, taskId: string, name: string): Promise<boolean> {
    if (scope === 'persist') {
        if (!(name in persistSnippets)) return false
        const next = { ...persistSnippets }
        delete next[name]
        persistSnippets = next
        await kvSet(PERSIST_KEY, deep(persistSnippets))
        return true
    }
    const current = tempByTask[taskId] ?? {}
    if (!(name in current)) return false
    const next = { ...current }
    delete next[name]
    tempByTask = { ...tempByTask, [taskId]: next }
    return true
}

export async function clearScripts(scope: ScriptScope, taskId: string): Promise<number> {
    if (scope === 'persist') {
        const count = Object.keys(persistSnippets).length
        persistSnippets = {}
        await kvSet(PERSIST_KEY, {})
        return count
    }
    const count = Object.keys(tempByTask[taskId] ?? {}).length
    tempByTask = { ...tempByTask, [taskId]: {} }
    return count
}
