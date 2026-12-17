// Agent 笔记 KV：临时笔记按任务隔离在内存；持久化笔记写 IndexedDB，首次需用户同意。
import { kvGet, kvSet } from './kv'

export type NoteScope = 'temp' | 'persist'
export type NoteValue = string | number | boolean | null | NoteValue[] | { [key: string]: NoteValue }

export interface NoteEntry {
    key: string
    value: NoteValue
    updatedAt: number
}

const PERSIST_KEY = 'agent-notes'

let persistNotes: Record<string, NoteEntry> = {}
let tempByTask: Record<string, Record<string, NoteEntry>> = {}
let loaded = false

const deep = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export async function loadNotes(): Promise<void> {
    if (loaded || typeof indexedDB === 'undefined') return
    const stored = await kvGet<Record<string, NoteEntry>>(PERSIST_KEY)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        const next: Record<string, NoteEntry> = {}
        for (const [key, entry] of Object.entries(stored)) {
            if (!entry || typeof entry !== 'object') continue
            next[key] = { key, value: entry.value as NoteValue, updatedAt: Number(entry.updatedAt) || Date.now() }
        }
        persistNotes = next
    }
    loaded = true
}

export const getTempNotes = (taskId: string): Record<string, NoteEntry> => tempByTask[taskId] ?? {}
export const getPersistNotes = (): Record<string, NoteEntry> => persistNotes
export const getNote = (scope: NoteScope, taskId: string, key: string): NoteEntry | undefined =>
    scope === 'persist' ? persistNotes[key] : getTempNotes(taskId)[key]

export const snapshotNotes = (taskId: string): { temp: Record<string, NoteEntry>; persist: Record<string, NoteEntry> } => ({
    temp: deep(getTempNotes(taskId)),
    persist: deep(getPersistNotes())
})

export async function setNote(scope: NoteScope, taskId: string, key: string, value: NoteValue): Promise<NoteEntry> {
    const entry: NoteEntry = { key, value, updatedAt: Date.now() }
    if (scope === 'persist') {
        persistNotes = { ...persistNotes, [key]: entry }
        await kvSet(PERSIST_KEY, deep(persistNotes))
        return entry
    }
    const current = tempByTask[taskId] ?? {}
    tempByTask = { ...tempByTask, [taskId]: { ...current, [key]: entry } }
    return entry
}

export async function deleteNote(scope: NoteScope, taskId: string, key: string): Promise<boolean> {
    if (scope === 'persist') {
        if (!(key in persistNotes)) return false
        const next = { ...persistNotes }
        delete next[key]
        persistNotes = next
        await kvSet(PERSIST_KEY, deep(persistNotes))
        return true
    }
    const current = tempByTask[taskId] ?? {}
    if (!(key in current)) return false
    const next = { ...current }
    delete next[key]
    tempByTask = { ...tempByTask, [taskId]: next }
    return true
}

export async function clearNotes(scope: NoteScope, taskId: string): Promise<number> {
    if (scope === 'persist') {
        const count = Object.keys(persistNotes).length
        persistNotes = {}
        await kvSet(PERSIST_KEY, {})
        return count
    }
    const count = Object.keys(tempByTask[taskId] ?? {}).length
    tempByTask = { ...tempByTask, [taskId]: {} }
    return count
}

export async function clearTempNotesForTask(taskId: string): Promise<void> {
    tempByTask = { ...tempByTask, [taskId]: {} }
}
