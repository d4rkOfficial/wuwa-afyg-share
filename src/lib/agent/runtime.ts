// Agent 工具注册表：把各数据域工具、交互工具与工作区工具统一成一个执行入口。
import type { ToolDefinition } from '@/lib/ai/tools'
import type { EditLocksSnapshot } from '@/lib/edit-locks.shared'
import type { AgentRole, ApprovalRequest, TableRow } from '@/lib/agent/types'
import type { AskTableRequest, AskUserRequest } from '@/lib/agent/tools/interaction'
import { BUFF_TOOLS, executeBuffTool } from '@/lib/agent/tools/buff'
import { SUBSTAT_TOOLS, executeSubstatTool } from '@/lib/agent/tools/substat'
import { PROJECT_TOOLS, executeProjectTool } from '@/lib/agent/tools/project'
import { ENTITY_INFO_TOOLS, executeEntityInfoTool } from '@/lib/agent/tools/entity-info'
import { INTERACTION_TOOLS, executeInteractionTool } from '@/lib/agent/tools/interaction'
import {
    WORKSPACE_TOOLS,
    executeWorkspaceTool,
    type SubagentRequest,
    type SubagentResult
} from '@/lib/agent/tools/workspace'
import type { PersistKind } from '@/lib/agent/persist-consent'

export const AGENT_TOOLS: ToolDefinition[] = [
    ...BUFF_TOOLS,
    ...SUBSTAT_TOOLS,
    ...PROJECT_TOOLS,
    ...ENTITY_INFO_TOOLS,
    ...INTERACTION_TOOLS,
    ...WORKSPACE_TOOLS
]

export const AGENT_TOOL_NAMES = new Set(AGENT_TOOLS.map((tool) => tool.function.name))

export interface AgentToolContext {
    role: AgentRole
    locks: EditLocksSnapshot
    userId: string | null
    taskId: string
    requestApproval: (req: Omit<ApprovalRequest, 'id' | 'createdAt'>) => Promise<boolean | { approved: boolean; comment?: string }>
    askUser: (req: AskUserRequest) => Promise<string | null>
    askTable: (req: AskTableRequest) => Promise<TableRow[] | null>
    persistConsent: (kind: PersistKind, detail: string) => Promise<boolean>
    runSubagent: (request: SubagentRequest) => Promise<SubagentResult>
    listSubagents?: () => Array<{ id: string; name: string; status: string }>
}

const normalizeForSandbox = (text: string): string => {
    try {
        const parsed = JSON.parse(text) as Record<string, unknown>
        if (parsed && typeof parsed === 'object') {
            if (typeof parsed.error === 'string') return JSON.stringify({ ok: false, error: parsed.error })
            if (parsed.rejected === true) return JSON.stringify({ ok: false, error: String(parsed.message ?? '操作被拒绝') })
            if (parsed.cancelled === true) return JSON.stringify({ ok: false, error: '用户已取消' })
        }
        return JSON.stringify({ ok: true, data: parsed })
    } catch {
        return JSON.stringify({ ok: true, data: text })
    }
}

export async function executeAgentTool(
    ctx: AgentToolContext,
    name: string,
    args: Record<string, unknown>
): Promise<{ text: string }> {
    if (name === 'ask_user' || name === 'ask_table') {
        return executeInteractionTool({ askUser: ctx.askUser, askTable: ctx.askTable }, name, args)
    }
    if (WORKSPACE_TOOLS.some((tool) => tool.function.name === name)) {
        return executeWorkspaceTool(
            {
                taskId: ctx.taskId,
                persistConsent: ctx.persistConsent,
                runSubagent: ctx.runSubagent,
                listSubagents: ctx.listSubagents,
                scriptToolNames: () => [...AGENT_TOOL_NAMES],
                invokeScriptTool: async (toolName, toolArgs) => {
                    const result = await executeAgentTool(ctx, toolName, toolArgs)
                    return normalizeForSandbox(result.text)
                }
            },
            name,
            args
        )
    }
    if (ENTITY_INFO_TOOLS.some((tool) => tool.function.name === name)) {
        return executeEntityInfoTool(
            { role: ctx.role, locks: ctx.locks, requestApproval: ctx.requestApproval },
            name,
            args
        )
    }
    if (SUBSTAT_TOOLS.some((tool) => tool.function.name === name)) {
        return executeSubstatTool(
            { role: ctx.role, locks: ctx.locks, requestApproval: ctx.requestApproval },
            name,
            args
        )
    }
    if (PROJECT_TOOLS.some((tool) => tool.function.name === name)) {
        return executeProjectTool(
            { role: ctx.role, userId: ctx.userId, requestApproval: ctx.requestApproval },
            name,
            args
        )
    }
    return executeBuffTool(
        { role: ctx.role, locks: ctx.locks, requestApproval: ctx.requestApproval },
        name,
        args
    )
}

/** @desc 子代理可用工具：排除交互、脚本内再启动子代理与技能修改，保留查询与写工具（写操作仍走审批） */
export const SUBAGENT_DENY_TOOLS = new Set(['subagent', 'ask_user', 'ask_table', 'script'])
