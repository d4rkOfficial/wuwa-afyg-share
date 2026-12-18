// 恢复默认确认弹窗用：把「当前值 → 默认值」展开成逐项变化，供管理员确认。
// 纯函数，服务端与客户端均可使用。

export type ChangeKind = 'add' | 'remove' | 'change'

export interface ValueChange {
    /** @desc 可读字段路径，例如 `技能[1] · 名称` */
    path: string
    before: unknown
    after: unknown
    kind: ChangeKind
}

export interface DiffOptions {
    /** @desc 字段键 → 中文标签 */
    labels?: Record<string, string>
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function labelOf(key: string, labels?: Record<string, string>): string {
    return labels?.[key] ?? key
}

function joinObjectPath(base: string, key: string, labels?: Record<string, string>): string {
    const label = labelOf(key, labels)
    return base ? `${base} · ${label}` : label
}

function joinIndexPath(base: string, index: number): string {
    return `${base || '列表'}[${index + 1}]`
}

function valueKind(value: unknown): ChangeKind {
    return value === undefined ? 'remove' : 'add'
}

/** @desc 递归比较两份 JSON 值；新增 / 删除子树按整份值列出，两边都存在的对象与数组继续展开 */
export function diffValues(before: unknown, after: unknown, options: DiffOptions = {}): ValueChange[] {
    const { labels } = options
    const changes: ValueChange[] = []

    function emit(path: string, kind: ChangeKind, oldValue: unknown, newValue: unknown) {
        changes.push({ path: path || '内容', before: oldValue, after: newValue, kind })
    }

    function walk(oldValue: unknown, newValue: unknown, path: string) {
        if (Object.is(oldValue, newValue)) return

        if (isPlainObject(oldValue) && isPlainObject(newValue)) {
            const keys = [...Object.keys(oldValue)]
            for (const key of Object.keys(newValue)) {
                if (!(key in oldValue)) keys.push(key)
            }
            for (const key of keys) {
                const nextPath = joinObjectPath(path, key, labels)
                if (!(key in oldValue)) {
                    emit(nextPath, valueKind(newValue[key]), undefined, newValue[key])
                } else if (!(key in newValue)) {
                    emit(nextPath, valueKind(undefined), oldValue[key], undefined)
                } else {
                    walk(oldValue[key], newValue[key], nextPath)
                }
            }
            return
        }

        if (Array.isArray(oldValue) && Array.isArray(newValue)) {
            const length = Math.max(oldValue.length, newValue.length)
            for (let index = 0; index < length; index++) {
                const nextPath = joinIndexPath(path, index)
                if (index >= oldValue.length) {
                    emit(nextPath, 'add', undefined, newValue[index])
                } else if (index >= newValue.length) {
                    emit(nextPath, 'remove', oldValue[index], undefined)
                } else {
                    walk(oldValue[index], newValue[index], nextPath)
                }
            }
            return
        }

        if (oldValue === undefined) emit(path, 'add', undefined, newValue)
        else if (newValue === undefined) emit(path, 'remove', oldValue, undefined)
        else emit(path, 'change', oldValue, newValue)
    }

    walk(before, after, '')
    return changes
}

/** @desc 变化值转成弹窗内的可读文本 */
export function formatDiffValue(value: unknown): string {
    if (value === undefined) return '（无）'
    if (value === null) return '（空）'
    if (typeof value === 'string') return value === '' ? '（空字符串）' : value
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    try {
        return JSON.stringify(value)
    } catch {
        return String(value)
    }
}
