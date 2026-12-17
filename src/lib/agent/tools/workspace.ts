// Agent 工作区工具：笔记、脚本、技能与子代理。
import type { ToolDefinition } from '@/lib/ai/tools'
import { runInSandbox } from '@/lib/agent/sandbox/runner'
import { RUN_JS_MAX_ERROR_CHARS, RUN_JS_MAX_OUTPUT_CHARS } from '@/lib/agent/sandbox/protocol'
import { truncateText } from '@/lib/agent/sandbox/format'
import {
    clearNotes,
    deleteNote,
    getNote,
    getPersistNotes,
    getTempNotes,
    loadNotes,
    setNote,
    type NoteScope,
    type NoteValue
} from '@/lib/agent/notes-store'
import {
    clearScripts,
    deleteScript,
    getPersistScripts,
    getScriptPrelude,
    getScriptStats,
    getTempScripts,
    loadScripts,
    recordScriptRun,
    saveScript,
    type ScriptScope
} from '@/lib/agent/scripts-store'
import {
    addSkill,
    deleteSkill,
    findSkillByName,
    getSkills,
    loadSkills,
    updateSkill,
    type AgentSkill
} from '@/lib/agent/skills'
import type { PersistKind } from '@/lib/agent/persist-consent'

export interface SubagentRequest {
    prompt: string
    context?: string
    allowTools?: string[]
    maxRounds?: number
    name?: string
}
export interface SubagentResult {
    ok: boolean
    text: string
    error?: string
    rounds?: number
    toolCalls?: number
}

export interface WorkspaceToolContext {
    taskId: string
    persistConsent: (kind: PersistKind, detail: string) => Promise<boolean>
    runSubagent: (request: SubagentRequest) => Promise<SubagentResult>
    listSubagents?: () => Array<{ id: string; name: string; status: string }>
    /** @desc 注入脚本的可用工具名（由宿主按当前上下文计算） */
    scriptToolNames: () => string[]
    /** @desc 脚本调用宿主工具，返回包装成 {ok,data,error} 的 JSON 字符串 */
    invokeScriptTool: (name: string, args: Record<string, unknown>) => Promise<string>
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const readScope = (value: unknown): NoteScope | ScriptScope => {
    const scope = str(value)
    if (!scope) return 'temp'
    if (scope !== 'temp' && scope !== 'persist') throw new Error('scope 须为 temp 或 persist')
    return scope
}

const ensurePersist = async (ctx: WorkspaceToolContext, kind: PersistKind, detail: string): Promise<void> => {
    const ok = await ctx.persistConsent(kind, detail)
    if (!ok) throw new Error(`用户拒绝持久化，本次请改用 scope="temp"${kind === 'note' ? '' : ' 或放弃保存'}`)
}

const formatNotes = (entries: Record<string, { key: string; value: NoteValue; updatedAt: number }>) =>
    Object.values(entries)
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((entry) => ({ key: entry.key, value: entry.value, updatedAt: entry.updatedAt }))

export const WORKSPACE_TOOLS: ToolDefinition[] = [
    {
        type: 'function',
        function: {
            name: 'note',
            description:
                '读写 Agent 笔记 KV。默认临时笔记（仅当前任务有效）；scope="persist" 才写入持久化笔记，首次持久化会请求用户同意。action=list 列出，get 读取（key），set 写入（key,value,scope），delete 删除，clear 清空。value 可为字符串或 JSON 值。',
            parameters: {
                type: 'object',
                properties: {
                    action: { type: 'string', enum: ['list', 'get', 'set', 'delete', 'clear'] },
                    key: { type: 'string' },
                    value: { description: 'set 时保存的值，可为字符串、数字、布尔、对象、数组或 null' },
                    scope: { type: 'string', enum: ['temp', 'persist'] }
                }
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'script',
            description:
                '在隔离 Worker 中运行 JS 脚本或保存复用片段。脚本内可调用当前工具（工具名直接作为全局函数，也可 tools.xxx），用 await 调用并直接拿 data，失败 throw；支持顶层 await 与 return，console.log 日志会回传；环境无 DOM、网络、存储与密钥。action=run 执行 code；save 保存片段（name,code,scope 默认 temp）；get 读取片段；list 查看片段与运行状态；delete 移除片段；clear 清空。批量计算、批量写入优先用脚本。',
            parameters: {
                type: 'object',
                properties: {
                    action: { type: 'string', enum: ['run', 'save', 'get', 'list', 'delete', 'clear'] },
                    code: { type: 'string' },
                    name: { type: 'string' },
                    scope: { type: 'string', enum: ['temp', 'persist'] }
                }
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'skill',
            description:
                '管理技能卡。内置技能不可删除但可禁用。action=list 列出；get 读取；create 新建（name,description?,body,mode="active",enabled?）；update 修改（name，可改 newName/description/body/mode/enabled）；delete 删除自定义技能；use 激活主动技能并返回正文。',
            parameters: {
                type: 'object',
                properties: {
                    action: {
                        type: 'string',
                        enum: ['list', 'get', 'create', 'update', 'delete', 'use']
                    },
                    name: { type: 'string' },
                    newName: { type: 'string' },
                    description: { type: 'string' },
                    body: { type: 'string' },
                    mode: { type: 'string', enum: ['active', 'passive'] },
                    enabled: { type: 'boolean' }
                },
                required: ['action']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'subagent',
            description:
                '把独立子任务交给子代理：子代理只看到你传入的 prompt 与 context，有独立消息上下文，只能使用只读/受限工具，不向用户提问，只把最终结果返回给你。适合独立的查证、批量计算、资料整理。action=run 同步运行并返回结果（prompt 必填；context 可补充项目状态/资料；allowTools 可限制工具名；maxRounds 限制轮次）；action=list 查看本任务子代理记录。',
            parameters: {
                type: 'object',
                properties: {
                    action: { type: 'string', enum: ['run', 'list'] },
                    prompt: { type: 'string' },
                    context: { type: 'string' },
                    allowTools: { type: 'array', items: { type: 'string' } },
                    maxRounds: { type: 'number' },
                    name: { type: 'string' }
                }
            }
        }
    }
]

export const WORKSPACE_TOOL_NAMES = new Set(WORKSPACE_TOOLS.map((tool) => tool.function.name))

export function availableScriptToolNames(ctx: WorkspaceToolContext): string[] {
    return ctx.scriptToolNames().filter((name) => !['script', 'ask_user', 'ask_table', 'subagent'].includes(name))
}

export async function executeWorkspaceTool(
    ctx: WorkspaceToolContext,
    name: string,
    args: Record<string, unknown>
): Promise<{ text: string }> {
    try {
        switch (name) {
            case 'note': {
                await loadNotes()
                const action = str(args.action) || 'list'
                const scopeRaw = args.scope === undefined || args.scope === '' ? null : readScope(args.scope)
                if (action === 'list') {
                    return {
                        text: JSON.stringify({
                            ...(scopeRaw === null || scopeRaw === 'temp' ? { temp: formatNotes(getTempNotes(ctx.taskId)) } : {}),
                            ...(scopeRaw === null || scopeRaw === 'persist' ? { persist: formatNotes(getPersistNotes()) } : {}),
                            hint: '临时笔记仅当前任务有效；持久化笔记跨任务保存'
                        })
                    }
                }
                const key = str(args.key)
                if (!key && action !== 'clear') return { text: JSON.stringify({ error: 'key 不能为空' }) }
                if (action === 'get') {
                    const scopes: NoteScope[] = scopeRaw ? [scopeRaw] : ['temp', 'persist']
                    for (const scope of scopes) {
                        const hit = getNote(scope, ctx.taskId, key)
                        if (hit) return { text: JSON.stringify({ scope, note: hit }) }
                    }
                    return { text: JSON.stringify({ found: false, key }) }
                }
                if (action === 'set') {
                    if (args.value === undefined) return { text: JSON.stringify({ error: '缺少 value' }) }
                    const scope = (scopeRaw ?? 'temp') as NoteScope
                    if (scope === 'persist') await ensurePersist(ctx, 'note', `保存持久化笔记「${key}」`)
                    const entry = await setNote(scope, ctx.taskId, key, args.value as NoteValue)
                    return { text: JSON.stringify({ ok: true, saved: true, scope, note: entry }) }
                }
                if (action === 'delete') {
                    const scope = (scopeRaw ?? 'temp') as NoteScope
                    if (scope === 'persist') await ensurePersist(ctx, 'note', `删除持久化笔记「${key}」`)
                    const removed = await deleteNote(scope, ctx.taskId, key)
                    return { text: JSON.stringify({ ok: true, removed, scope, key }) }
                }
                if (action === 'clear') {
                    const scope = (scopeRaw ?? 'temp') as NoteScope
                    if (scope === 'persist') await ensurePersist(ctx, 'note', '清空全部持久化笔记')
                    const cleared = await clearNotes(scope, ctx.taskId)
                    return { text: JSON.stringify({ ok: true, cleared, scope }) }
                }
                return { text: JSON.stringify({ error: 'action 须为 list、get、set、delete 或 clear' }) }
            }
            case 'script': {
                await loadScripts()
                const action = str(args.action) || 'run'
                const scopeRaw = args.scope === undefined || args.scope === '' ? null : readScope(args.scope)
                if (action === 'run') {
                    const source = str(args.code)
                    if (!source) return { text: JSON.stringify({ error: '缺少 code' }) }
                    const startedAt = Date.now()
                    const result = await runInSandbox({
                        source,
                        toolNames: availableScriptToolNames(ctx),
                        invoke: (toolName, toolArgs) => ctx.invokeScriptTool(toolName, toolArgs),
                        prelude: getScriptPrelude(ctx.taskId),
                        unlimitedToolCalls: false
                    })
                    recordScriptRun(result.ok, Date.now() - startedAt)
                    if (!result.ok) {
                        const logText = result.logs.length > 0 ? `\n--- 脚本日志 ---\n${result.logs.join('\n')}` : ''
                        return {
                            text: JSON.stringify({
                                error: truncateText(`${result.error ?? '脚本执行失败'}${logText}`, RUN_JS_MAX_ERROR_CHARS).text,
                                logs: result.logs
                            })
                        }
                    }
                    return {
                        text: JSON.stringify({
                            ok: true,
                            value: result.value,
                            logs: result.logs,
                            ...(result.truncated ? { truncated: true } : {}),
                            note: `返回与日志会截断到约 ${RUN_JS_MAX_OUTPUT_CHARS} 字符`
                        })
                    }
                }
                const nameValue = str(args.name)
                if (action === 'save') {
                    if (!nameValue) return { text: JSON.stringify({ error: '缺少 name' }) }
                    const code = typeof args.code === 'string' ? args.code : ''
                    if (!code.trim()) return { text: JSON.stringify({ error: '缺少 code' }) }
                    const scope = (scopeRaw ?? 'temp') as ScriptScope
                    if (scope === 'persist') await ensurePersist(ctx, 'script', `保存持久化脚本片段「${nameValue}」`)
                    const snippet = await saveScript(scope, ctx.taskId, nameValue, code)
                    return { text: JSON.stringify({ ok: true, saved: true, scope, snippet: { name: snippet.name, chars: snippet.code.length, updatedAt: snippet.updatedAt } }) }
                }
                if (action === 'get') {
                    if (!nameValue) return { text: JSON.stringify({ error: '缺少 name' }) }
                    const scopes: ScriptScope[] = scopeRaw ? [scopeRaw] : ['temp', 'persist']
                    for (const scope of scopes) {
                        const snippet = (scope === 'persist' ? getPersistScripts() : getTempScripts(ctx.taskId))[nameValue]
                        if (snippet) return { text: JSON.stringify({ scope, snippet }) }
                    }
                    return { text: JSON.stringify({ found: false, name: nameValue }) }
                }
                if (action === 'list') {
                    const view = (entries: Record<string, { name: string; code: string; updatedAt: number }>) =>
                        Object.values(entries)
                            .sort((a, b) => a.name.localeCompare(b.name))
                            .map((snippet) => ({ name: snippet.name, chars: snippet.code.length, updatedAt: snippet.updatedAt }))
                    return {
                        text: JSON.stringify({
                            ...(scopeRaw === null || scopeRaw === 'temp' ? { temp: view(getTempScripts(ctx.taskId)) } : {}),
                            ...(scopeRaw === null || scopeRaw === 'persist' ? { persist: view(getPersistScripts()) } : {}),
                            stats: getScriptStats()
                        })
                    }
                }
                if (action === 'delete') {
                    if (!nameValue) return { text: JSON.stringify({ error: '缺少 name' }) }
                    const scope = (scopeRaw ?? 'temp') as ScriptScope
                    if (scope === 'persist') await ensurePersist(ctx, 'script', `删除持久化脚本片段「${nameValue}」`)
                    const removed = await deleteScript(scope, ctx.taskId, nameValue)
                    return { text: JSON.stringify({ ok: true, removed, scope, name: nameValue }) }
                }
                if (action === 'clear') {
                    const scope = (scopeRaw ?? 'temp') as ScriptScope
                    if (scope === 'persist') await ensurePersist(ctx, 'script', '清空全部持久化脚本片段')
                    const cleared = await clearScripts(scope, ctx.taskId)
                    return { text: JSON.stringify({ ok: true, cleared, scope }) }
                }
                return { text: JSON.stringify({ error: 'action 须为 run、save、get、list、delete 或 clear' }) }
            }
            case 'skill': {
                await loadSkills()
                const action = str(args.action) || 'list'
                const nameValue = str(args.name)
                const view = (skill: AgentSkill) => ({
                    id: skill.id,
                    name: skill.name,
                    description: skill.description,
                    body: skill.body,
                    enabled: skill.enabled,
                    mode: skill.mode,
                    builtin: !!skill.builtin
                })
                if (action === 'list') return { text: JSON.stringify({ ok: true, skills: getSkills().map(view) }) }
                if (action === 'get' || action === 'use') {
                    const skill = findSkillByName(nameValue)
                    if (!skill) return { text: JSON.stringify({ error: `未找到技能「${nameValue}」` }) }
                    if (!skill.enabled) return { text: JSON.stringify({ error: `技能「${skill.name}」已被禁用` }) }
                    return { text: JSON.stringify({ ok: true, skill: view(skill), ...(action === 'use' ? { activated: true } : {}) }) }
                }
                if (action === 'create') {
                    if (!nameValue || !str(args.body)) return { text: JSON.stringify({ error: 'create 需要 name 与 body' }) }
                    const created = await addSkill({
                        name: nameValue,
                        description: str(args.description),
                        body: String(args.body ?? ''),
                        mode: args.mode === 'passive' ? 'passive' : 'active',
                        enabled: args.enabled !== false
                    })
                    return { text: JSON.stringify(created ? { ok: true, skill: view(created) } : { error: '技能名已存在或为空' }) }
                }
                if (action === 'update') {
                    const skill = findSkillByName(nameValue)
                    if (!skill) return { text: JSON.stringify({ error: `未找到技能「${nameValue}」` }) }
                    const ok = await updateSkill(skill.id, {
                        ...(str(args.newName) ? { name: str(args.newName) } : {}),
                        ...(args.description !== undefined ? { description: String(args.description) } : {}),
                        ...(args.body !== undefined ? { body: String(args.body) } : {}),
                        ...(args.mode === 'active' || args.mode === 'passive' ? { mode: args.mode } : {}),
                        ...(typeof args.enabled === 'boolean' ? { enabled: args.enabled } : {})
                    })
                    return { text: JSON.stringify(ok ? { ok: true, skill: view(findSkillByName(str(args.newName) || nameValue)!) } : { error: '更新失败：技能名冲突或内置技能不可改名' }) }
                }
                if (action === 'delete') {
                    const skill = findSkillByName(nameValue)
                    if (!skill) return { text: JSON.stringify({ error: `未找到技能「${nameValue}」` }) }
                    const ok = await deleteSkill(skill.id)
                    return { text: JSON.stringify(ok ? { ok: true, deleted: skill.name } : { error: '内置技能不可删除，可改用 update 禁用' }) }
                }
                return { text: JSON.stringify({ error: '未知 action' }) }
            }
            case 'subagent': {
                const action = str(args.action) || 'run'
                if (action === 'list') {
                    return { text: JSON.stringify({ ok: true, subagents: ctx.listSubagents?.() ?? [] }) }
                }
                const prompt = str(args.prompt)
                if (!prompt) return { text: JSON.stringify({ error: '缺少 prompt' }) }
                const result = await ctx.runSubagent({
                    prompt,
                    context: str(args.context) || undefined,
                    allowTools: Array.isArray(args.allowTools)
                        ? args.allowTools.filter((item): item is string => typeof item === 'string')
                        : undefined,
                    maxRounds: typeof args.maxRounds === 'number' && Number.isFinite(args.maxRounds) ? args.maxRounds : undefined,
                    name: str(args.name) || undefined
                })
                return {
                    text: JSON.stringify(
                        result.ok
                            ? { ok: true, result: result.text, rounds: result.rounds, toolCalls: result.toolCalls }
                            : { error: result.error ?? '子代理执行失败', partial: result.text }
                    )
                }
            }
            default:
                return { text: JSON.stringify({ error: `未知工具：${name}` }) }
        }
    } catch (e) {
        return { text: JSON.stringify({ error: e instanceof Error ? e.message : '工作区工具执行失败' }) }
    }
}
