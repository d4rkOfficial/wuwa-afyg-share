// AI 流式客户端（OpenAI 兼容的 chat/completions；浏览器直连，无 CORS 的端点自动走站点 /api/ai/stream 转发代理）
// 不绑定服务商：baseUrl / model 由「连接配置」决定，这里只提供默认值。
// 与椰果工具箱的 src/lib/ai/client.ts 同口径：支持取消、直连开关、单次输出上限、
// 思考字段兜底（reasoning_content / reasoning）、流尾残留解析与截断判定。
import type { GeneratedBuff, GeneratedZone, GeneratedZoneRef } from '@/lib/ai/types'
import {
    BUFF_ZONE_MAP,
    ZONE_NO_OVERRIDE_IDS,
    BUFF_REF_ZONE_MAP,
    BUFF_SCOPES,
    resolveBuffZoneId,
    sanitizeCondition,
    sanitizeZoneCondition
} from '@/lib/consts/buff-zones'
import type { BuffScope } from '@/lib/types/db'
import { joinBuffPath, sanitizeFolderName, sanitizeLeafName } from '@/lib/buff-names'

/** @desc 默认服务地址 / 模型（可在「连接配置」改成任意 OpenAI 兼容端点与模型） */
const DEFAULT_BASE = 'https://api.deepseek.com'
const DEFAULT_MODEL = 'deepseek-v4-flash'
const TIMEOUT_MS = 240000
const MAX_TOKENS = 65536
// 支持浏览器直连（已配置 CORS）的 host 白名单；其余走站点代理
const DIRECT_BASE_HOSTS = ['api.deepseek.com']

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool'
    content: string
    name?: string
    tool_call_id?: string
    tool_calls?: Array<{
        id: string
        type: 'function'
        function: { name: string; arguments: string }
    }>
}

export interface ChatDelta {
    content?: string
    reasoning?: string
}

export interface ChatToolCall {
    id: string
    name: string
    arguments: string
}

export interface ChatResult {
    content: string
    reasoning: string
    usage?: {
        prompt_tokens?: number
        completion_tokens?: number
        total_tokens?: number
        [k: string]: unknown
    }
    finishReason?: string
    toolCalls?: ChatToolCall[]
}

interface StreamChunk {
    choices?: Array<{
        delta?: {
            content?: string | null
            /** @desc DeepSeek / 通义 等用 `reasoning_content` */
            reasoning_content?: string | null
            /**
             * @desc 思考内容的另一种写法（Ollama、OpenRouter 等）。
             * 两种字段名在「OpenAI 兼容」阵营里并存，只认前一个会让本地模型的
             * 思考链永远不显示（表现为「有思考但界面空白」）。
             */
            reasoning?: string | null
            tool_calls?: Array<{
                index?: number
                id?: string
                type?: string
                function?: { name?: string | null; arguments?: string | null }
            }>
        }
        finish_reason?: string | null
    }>
    usage?: ChatResult['usage']
    error?: { message?: string }
}

/** @desc AI 客户端错误（原名 AiClientError；现已支持任意 OpenAI 兼容服务商，不再绑定服务商） */
export class AiClientError extends Error {
    debug: string

    constructor(message: string, debug: string) {
        super(message)
        this.name = 'AiClientError'
        this.debug = debug
    }
}

export interface StreamOptions {
    onDelta?: (delta: ChatDelta) => void
    maxTokens?: number
    tools?: unknown[]
    reasoningEffort?: 'low' | 'medium' | 'high'
    baseUrl?: string
    model?: string
    /** @desc 取消信号（用户按停止）；与超时信号合并成一次请求的 signal */
    signal?: AbortSignal
    /**
     * @desc 浏览器直连（`true` = 不经站点 /api/ai/stream 转发）。
     * 站点转发多一跳、且受平台请求体 / 时长限制；端点自己支持 CORS 时直连更稳。
     * 端点不支持 CORS 时浏览器会在预检阶段拦下 —— 这是用户可感知的选择，不静默回退到代理。
     */
    direct?: boolean
    /** @desc 单次请求的最大输出 token（缺省用内置默认值） */
    maxOutputTokens?: number
    /** @desc 自定义请求头（来自当前 AI 配置文件） */
    headers?: Record<string, string>
}

/** @desc 响应是否因输出 token 上限被截断（`length` = Chat Completions 的标准值） */
export const isOutputTruncated = (finishReason?: string): boolean => finishReason === 'length'

function needsProxy(base: string, direct = false): boolean {
    // 用户显式选择浏览器直连：无条件直连（本地 / 公网都走这条路）
    if (direct) return false
    try {
        const u = new URL(base)
        // 本地服务（Ollama/LM Studio/vLLM 等）默认开放 CORS，浏览器直连即可
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return false
        return !DIRECT_BASE_HOSTS.includes(u.host)
    } catch {
        return true
    }
}

export async function chatCompletionStream(
    apiKey: string,
    messages: ChatMessage[],
    options: StreamOptions = {}
): Promise<ChatResult> {
    if (!apiKey.trim()) throw new Error('未提供 API Key')

    const maxTokens = options.maxTokens ?? options.maxOutputTokens ?? MAX_TOKENS
    const body: Record<string, unknown> = {
        model: options.model?.trim() || DEFAULT_MODEL,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0.3,
        max_tokens: maxTokens
    }
    if (options.reasoningEffort) {
        body.reasoning_effort = options.reasoningEffort
    }
    if (options.tools && options.tools.length > 0) {
        body.tools = options.tools
        body.tool_choice = 'auto'
    }

    const base = (options.baseUrl ?? DEFAULT_BASE).trim().replace(/\/+$/, '')
    const signal = options.signal
        ? AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), options.signal])
        : AbortSignal.timeout(TIMEOUT_MS)

    let res: Response
    try {
        if (needsProxy(base, options.direct)) {
            // 无 CORS 的提供商：经站点 /api/ai/stream 转发（同源，绕过浏览器预检）
            res = await fetch('/api/ai/stream', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseUrl: base, apiKey, body, headers: options.headers ?? {} }),
                signal
            })
        } else {
            res = await fetch(`${base}/chat/completions`, {
                method: 'POST',
                headers: {
                    ...(options.headers ?? {}),
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`
                },
                body: JSON.stringify(body),
                signal
            })
        }
    } catch (e) {
        const err = e instanceof Error ? e.message : String(e)
        if (err.includes('AbortError') || err.includes('TimeoutError')) {
            if (options.signal?.aborted) {
                throw new AiClientError('已停止生成', 'aborted')
            }
            throw new AiClientError('AI 请求超时', '请求超时，请重试或换模型')
        }
        throw new AiClientError(`无法连接 AI 服务（${base}）：${err}`, err)
    }

    if (!res.ok) {
        let detail = ''
        try {
            const payload = (await res.json()) as { error?: { message?: string }; message?: string }
            detail = payload?.error?.message ?? payload?.message ?? ''
        } catch {
            /* ignore */
        }
        throw new AiClientError(`AI 接口错误（HTTP ${res.status}）：${detail || res.statusText}`, `HTTP ${res.status}`)
    }

    if (!res.body) throw new AiClientError('AI 响应无 body', '响应无 body')

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let content = ''
    let reasoning = ''
    let finishReason = ''
    let usage: ChatResult['usage'] | undefined
    // tool_calls：index → 累积片段
    const toolCalls = new Map<number, { id: string; name: string; args: string }>()

    /** @desc 处理一行 SSE（抽成函数是为了让「流结束后缓冲里剩下的最后一行」走同一条解析路径） */
    const handleLine = (line: string): void => {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) return
        const payload = trimmed.slice(5).trim()
        if (payload === '[DONE]') return
        let chunk: StreamChunk
        try {
            chunk = JSON.parse(payload)
        } catch {
            return
        }
        if (chunk.error?.message) throw new AiClientError(`AI 流错误：${chunk.error.message}`, payload)
        const delta = chunk.choices?.[0]?.delta
        if (delta?.content) {
            content += delta.content
            options.onDelta?.({ content: delta.content })
        }
        // 思考增量：字段名按 `reasoning_content` → `reasoning` 依次回退（见 StreamChunk 的说明）
        const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning
        if (reasoningDelta) {
            reasoning += reasoningDelta
            options.onDelta?.({ reasoning: reasoningDelta })
        }
        if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0
                const cur = toolCalls.get(idx) ?? { id: '', name: '', args: '' }
                if (tc.id) cur.id += tc.id
                if (tc.function?.name) cur.name += tc.function.name
                if (tc.function?.arguments) cur.args += tc.function.arguments
                toolCalls.set(idx, cur)
            }
        }
        if (chunk.choices?.[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason
        if (chunk.usage) usage = chunk.usage
    }

    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''
            for (const line of lines) handleLine(line)
        }
        // 少数实现最后一条 data 不带换行（甚至 `[DONE]` 也没有）：不 flush 就会静默丢掉最后一个 chunk，
        // 症状正是「回复 / 工具参数在结尾处莫名缺一截」。
        buffer += decoder.decode()
        if (buffer.trim()) handleLine(buffer)
    } catch (e) {
        if (e instanceof AiClientError) throw e
        const err = e instanceof Error ? e.message : String(e)
        if (options.signal?.aborted) throw new AiClientError('已停止生成', 'aborted')
        throw new AiClientError(`读取流失败：${err}`, err)
    }

    const calls: ChatToolCall[] = [...toolCalls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => ({ id: v.id, name: v.name, arguments: v.args }))

    return {
        content,
        reasoning,
        usage,
        finishReason: finishReason || undefined,
        toolCalls: calls.length ? calls : undefined
    }
}

/**
 * @desc 只保留白名单乘区、合法数值，避免脏数据。
 *
 * 命名：`folder`（游戏原文案，可选）+ `buffName`（效果短名）拼成工坊全名 `原文案 \ 效果`。
 * - `leafOnly`：AI 生成结果用。buffName 一律压成单段短名（模型误写 `\` 时转成 `/`），
 *   文件夹只能来自 `folder` 字段——不接受模型自己在 buffName 里塞路径。
 * - 草稿编辑工具保持默认（允许操作已有的全名路径），此时若同时给了 folder 也会拼上。
 */
export function sanitizeBuffs(buffs: GeneratedBuff[], options: { leafOnly?: boolean } = {}): GeneratedBuff[] {
    const out: GeneratedBuff[] = []
    const seen = new Set<string>()
    for (const b of buffs) {
        const leaf = options.leafOnly ? sanitizeLeafName(b.buffName ?? '') : String(b.buffName ?? '').trim()
        const folder = b.folder ? sanitizeFolderName(b.folder) : ''
        const name = folder ? joinBuffPath(folder, leaf) : leaf
        if (!name || seen.has(name)) continue
        const zones = sanitizeZones(b.zones)
        if (!zones.length) continue
        const scope: BuffScope =
            b.scope && BUFF_SCOPES.includes(b.scope as BuffScope) ? (b.scope as BuffScope) : 'team'
        const exclusive = scope === 'effect_only' || !!b.exclusive
        const condition = sanitizeCondition(b.condition, 'buff')
        seen.add(name)
        out.push({ buffName: name, scope, exclusive, ...(condition ? { condition } : {}), zones })
    }
    return out
}

/**
 * @desc 清洗乘区贡献条目列表（同工具箱口径）：
 * 旧 id 别名重映射 + 白名单校验；**同一乘区可保留多条**（各带自己的条件）；同名同覆盖同条件的重复条目剔除；
 * 同一乘区内只保留一个覆盖条目；百分比类 / 额外倍率不支持覆盖；层数类乘区丢弃引用。
 */
function sanitizeZones(zones: GeneratedBuff['zones'] | undefined): GeneratedZone[] {
    const out: GeneratedZone[] = []
    const seen = new Set<string>()
    for (const z of Array.isArray(zones) ? zones : []) {
        if (!z) continue
        const zoneId = resolveBuffZoneId(typeof z.zoneId === 'string' ? z.zoneId.trim() : '')
        if (!BUFF_ZONE_MAP.has(zoneId)) continue
        // 缺 value 时按 0 处理（转模条目 value 本来就是 0；与服务端 buff-sets.ts 一致，
        // 不能因为模型漏写 value 就把整条乘区（连同 ref）丢掉）
        const value = Number.isFinite(z.value) ? (z.value as number) : 0
        const ref = sanitizeRef(z.ref)
        const override = !!z.override && !ref && !ZONE_NO_OVERRIDE_IDS.has(zoneId)
        const condition = sanitizeZoneCondition(z.condition, zoneId)
        const key = `${zoneId}|${override ? 'o' : 'a'}|${condition ? JSON.stringify(condition) : ''}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({
            zoneId,
            value,
            ...(override ? { override: true } : {}),
            ...(ref ? { ref } : {}),
            ...(condition ? { condition } : {})
        })
    }
    const overrideKept = new Set<string>()
    const deduped: GeneratedZone[] = []
    for (let i = out.length - 1; i >= 0; i--) {
        const zone = out[i]
        if (zone.override) {
            if (overrideKept.has(zone.zoneId)) continue
            overrideKept.add(zone.zoneId)
        }
        deduped.unshift(zone)
    }
    return deduped
}

// 只保留白名单引用乘区、合法数值
function sanitizeRef(ref: GeneratedZoneRef | undefined): GeneratedZoneRef | undefined {
    if (!ref || !BUFF_REF_ZONE_MAP.has(ref.targetZoneId)) return undefined
    /**
     * @desc pct 只对「线性转模」有意义。离散转模（discrete + divisor + multiplier）按
     * 「每 divisor 转 multiplier」取整档，本来就**不该带 pct**——prompt 里的转模样例也不写 pct。
     * 这里曾要求 pct 必须是数字，于是「每 100 攻击转 5%」这类转模在 AI 写入 / 应用时被整条丢掉，
     * 表现为「编辑工具写不进 ref，只能把转模写成普通乘区」。缺省按 0 处理（与服务端
     * buff-sets.ts 的 sanitizeRef 口径一致）。
     */
    const pct = Number.isFinite(ref.pct) ? (ref.pct as number) : 0
    const clean: GeneratedZoneRef = {
        targetZoneId: ref.targetZoneId,
        pct
    }
    if (Number.isFinite(ref.threshold)) clean.threshold = ref.threshold
    if (Number.isFinite(ref.lower)) clean.lower = ref.lower
    if (Number.isFinite(ref.upper)) clean.upper = ref.upper
    if (ref.discrete) clean.discrete = true
    if (Number.isFinite(ref.divisor)) clean.divisor = ref.divisor
    if (Number.isFinite(ref.multiplier)) clean.multiplier = ref.multiplier
    if (ref.refOwner === 'self' || ref.refOwner === 'owner' || ref.refOwner === 'active') {
        clean.refOwner = ref.refOwner
    }
    return clean
}
