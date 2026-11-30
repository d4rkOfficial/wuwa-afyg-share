'use client'

// 工坊上传页与父窗口「椰果工具箱」的 postMessage 协议。
//
// 工坊 → 工具箱：`coconut:hello` 确认宿主、`coconut:request-projects` 要工程列表、
// `coconut:request-project`（带工程 id）要单个工程的导出文件。
// 工具箱 → 工坊：`coconut:toolbox` 确认身份、`coconut:projects` 给列表、
// `coconut:project` 给文件（或失败原因）。工具箱侧实现见 wuwa-afyg-tool 的 workshop-frame.utils.ts。
//
// 本页只接受 `window.parent` 发来的消息；不是 iframe 打开时不发 hello，也不显示入口。

import { useCallback, useEffect, useRef, useState } from 'react'

/** @desc 工坊 → 工具箱 */
const HELLO = 'coconut:hello'
const REQUEST_PROJECTS = 'coconut:request-projects'
const REQUEST_PROJECT = 'coconut:request-project'

/** @desc 工具箱 → 工坊 */
const TOOLBOX = 'coconut:toolbox'
const PROJECTS = 'coconut:projects'
const PROJECT = 'coconut:project'

/** @desc 等工具箱应答的上限（毫秒）；超时按「父窗口不是工具箱」处理 */
const REPLY_TIMEOUT_MS = 5000

/** @desc 工具箱工程列表项（够显示工程名与配队，不含整份工程） */
export interface ToolboxProject {
    id: string
    name: string
    createdAt: number
    team: string[]
}

interface ToolboxMessage {
    type?: string
    projects?: ToolboxProject[]
    id?: string
    payload?: { fileText?: string; name?: string } | null
    error?: string
}

export interface ToolboxBridge {
    /** @desc 父窗口已确认自己是工具箱（本页由工具箱 iframe 打开） */
    embedded: boolean
    /** @desc 工具箱工程列表；null = 还没点开 */
    projects: ToolboxProject[] | null
    /** @desc 正在等工具箱应答 */
    loading: boolean
    /** @desc 协议层错误（无响应 / 工程不存在） */
    error: string | null
    requestProjects: () => void
    requestProject: (id: string) => void
    /** @desc 收起列表并清掉协议层错误 */
    reset: () => void
}

/**
 * @desc 工具箱 iframe 桥接：确认宿主、拉工程列表、取选中工程的导出文件文本。
 * 取到的文本交给 `onFileText`（上传页用同一个解析器，与拖拽文件走同一条路径）。
 */
export function useToolboxBridge({ onFileText }: { onFileText: (text: string) => void }): ToolboxBridge {
    const [embedded, setEmbedded] = useState(false)
    const [projects, setProjects] = useState<ToolboxProject[] | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    /** @desc 最新回调：上传页每次渲染都会传新函数，消息监听只注册一次 */
    const onFile = useRef(onFileText)
    useEffect(() => {
        onFile.current = onFileText
    })

    const timer = useRef<number | null>(null)
    const clearTimer = useCallback(() => {
        if (timer.current !== null) {
            window.clearTimeout(timer.current)
            timer.current = null
        }
    }, [])

    /** @desc 发请求并起超时计时；清单里在 iframe 外请求属于程序设计错误，因此直接不动作 */
    const send = useCallback(
        (message: { type: string; id?: string }) => {
            window.parent.postMessage(message, '*')
            clearTimer()
            setError(null)
            setLoading(true)
            timer.current = window.setTimeout(() => {
                timer.current = null
                setLoading(false)
                setError('工具箱没有响应，请从工具箱里打开工坊上传页')
            }, REPLY_TIMEOUT_MS)
        },
        [clearTimer]
    )

    useEffect(() => {
        if (typeof window === 'undefined' || window.parent === window) return
        window.parent.postMessage({ type: HELLO }, '*')

        function onMessage(event: MessageEvent) {
            if (event.source !== window.parent) return
            const data = event.data as ToolboxMessage | null
            if (!data || typeof data.type !== 'string') return
            if (data.type === TOOLBOX) {
                setEmbedded(true)
                return
            }
            if (data.type === PROJECTS) {
                clearTimer()
                setLoading(false)
                setProjects(Array.isArray(data.projects) ? data.projects : [])
                return
            }
            if (data.type !== PROJECT) return
            clearTimer()
            setLoading(false)
            setProjects(null)
            const fileText = data.payload?.fileText
            if (!fileText) {
                setError(data.error ?? '工具箱没有返回工程')
                return
            }
            setError(null)
            onFile.current(fileText)
        }

        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [clearTimer])

    /** @desc 组件卸载时别把计时器留到下一次会话 */
    useEffect(() => clearTimer, [clearTimer])

    const requestProjects = useCallback(() => send({ type: REQUEST_PROJECTS }), [send])
    const requestProject = useCallback((id: string) => send({ type: REQUEST_PROJECT, id }), [send])
    const reset = useCallback(() => {
        clearTimer()
        setLoading(false)
        setProjects(null)
        setError(null)
    }, [clearTimer])

    return { embedded, projects, loading, error, requestProjects, requestProject, reset }
}
