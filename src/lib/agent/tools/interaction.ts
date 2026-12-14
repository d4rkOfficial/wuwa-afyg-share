// AI 控制台的交互工具：ask_user（信息不足时先问人）+ ask_table（大批量内容交给用户填表确认）。
//
// 为什么需要：
// - ask_user：agent 一次可能改几十条数据，命名风格/范围/是否保留旧条目这类信息它无从判断；
//   与其猜（然后被拒、再重试），不如停下来问一句。回答会作为工具结果回喂给模型。
// - ask_table：当用户说「批量重命名」「把一大批的 X 改成 Y」时，逐条猜新值风险太高。
//   agent 给出一张可编辑表格（典型是 before / after 两列，before 只读、after 给用户填），
//   用户逐行填好后一次性提交；提交后表格锁定不可再编辑，整份回喂给模型，模型据此执行修改。
import type { ToolDefinition } from '@/lib/ai/tools'
import type { TableColumn, TableRow } from '@/lib/agent/types'

export interface AskUserRequest {
    question: string
    options?: string[]
}

export interface AskTableRequest {
    /** @desc 表格标题（一句话说明这张表要用户做什么） */
    title: string
    /** @desc 补充说明：填什么、注意什么（可选） */
    description?: string
    /** @desc 列定义；editable=false 的列只读展示（如 before），默认可编辑 */
    columns: TableColumn[]
    /** @desc 初始行；before 列填原值，after 列留空让用户填 */
    rows: TableRow[]
}

export interface InteractionContext {
    /** @desc 弹提问卡并等待回答；用户取消返回 null */
    askUser: (req: AskUserRequest) => Promise<string | null>
    /** @desc 弹可编辑表格并等待提交；用户取消返回 null */
    askTable: (req: AskTableRequest) => Promise<TableRow[] | null>
}

export const INTERACTION_TOOLS: ToolDefinition[] = [
    {
        type: 'function',
        function: {
            name: 'ask_user',
            description:
                '向用户提问并等待回答。当信息不足（命名风格、处理范围、是否保留旧条目、是否继续某批操作）时调用，**不要靠猜**。一次只问一个具体问题，可给 2-5 个快捷选项。',
            parameters: {
                type: 'object',
                properties: {
                    question: { type: 'string', description: '要问的具体问题（一句话）' },
                    options: {
                        type: 'array',
                        items: { type: 'string' },
                        description: '可选：2-5 个快捷选项，用户也可自由作答'
                    }
                },
                required: ['question']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'ask_table',
            description:
                '向用户发放一张可编辑表格并等待填写结果。当用户要求「批量重命名」「把一大批内容的某列改成某值」或任何需要用户逐条确认新值的场景时调用：你给出 before/after 等列与初始行，用户填好后一次性提交，提交后不能再编辑，整份表格会回给你，你据此执行修改。**不要替用户猜这些新值**。',
            parameters: {
                type: 'object',
                properties: {
                    title: { type: 'string', description: '表格标题，一句话说明要用户填什么' },
                    description: { type: 'string', description: '可选：填写说明与注意事项' },
                    columns: {
                        type: 'array',
                        description: '列定义。editable=false 的列只读展示（典型是 before 原值列）；其余列给用户填。',
                        items: {
                            type: 'object',
                            properties: {
                                key: { type: 'string', description: '列在每行对象里的键' },
                                label: { type: 'string', description: '列头文字' },
                                editable: { type: 'boolean', description: '默认 true；设为 false 则只读展示' },
                                placeholder: { type: 'string', description: '可选：空单元格的占位提示' }
                            },
                            required: ['key', 'label']
                        }
                    },
                    rows: {
                        type: 'array',
                        description: '初始行；每个对象是 { 列key: 单元格文本 }，before 列填原值、待填列留空。',
                        items: { type: 'object' }
                    }
                },
                required: ['title', 'columns', 'rows']
            }
        }
    }
]

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const asRecord = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** @desc 归一化列定义：过滤非法项、key/label 去空、editable 默认 true */
function normalizeColumns(raw: unknown): TableColumn[] {
    if (!Array.isArray(raw)) return []
    const seen = new Set<string>()
    const cols: TableColumn[] = []
    for (const item of raw) {
        const o = asRecord(item)
        const key = str(o.key)
        const label = str(o.label)
        if (!key || !label || seen.has(key)) continue
        seen.add(key)
        cols.push({
            key,
            label,
            editable: o.editable === undefined ? true : o.editable === true,
            ...(typeof o.placeholder === 'string' ? { placeholder: o.placeholder } : {})
        })
    }
    return cols
}

/** @desc 归一化行：只保留列里声明的键，值统一成字符串 */
function normalizeRows(raw: unknown, cols: TableColumn[]): TableRow[] {
    if (!Array.isArray(raw)) return []
    const keys = cols.map((c) => c.key)
    return raw.slice(0, 500).map((item) => {
        const o = asRecord(item)
        const row: TableRow = {}
        for (const key of keys) {
            const v = o[key]
            row[key] = v === undefined || v === null ? '' : typeof v === 'string' ? v : String(v)
        }
        return row
    })
}

export async function executeInteractionTool(
    ctx: InteractionContext,
    name: string,
    args: Record<string, unknown>
): Promise<{ text: string }> {
    switch (name) {
        case 'ask_user': {
            const question = str(args.question)
            if (!question) return { text: JSON.stringify({ error: 'question 不能为空' }) }
            const options = Array.isArray(args.options)
                ? args.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0).slice(0, 5)
                : undefined
            const answer = await ctx.askUser({ question, options })
            if (answer === null) return { text: JSON.stringify({ cancelled: true, message: '用户取消了回答' }) }
            return { text: JSON.stringify({ ok: true, question, answer }) }
        }
        case 'ask_table': {
            const title = str(args.title)
            if (!title) return { text: JSON.stringify({ error: 'title 不能为空' }) }
            const columns = normalizeColumns(args.columns)
            if (columns.length === 0) return { text: JSON.stringify({ error: 'columns 至少要有一列' }) }
            const rows = normalizeRows(args.rows, columns)
            if (rows.length === 0) return { text: JSON.stringify({ error: 'rows 至少要有一行' }) }
            const submitted = await ctx.askTable({
                title,
                description: str(args.description) || undefined,
                columns,
                rows
            })
            if (submitted === null) return { text: JSON.stringify({ cancelled: true, message: '用户取消了表格填写' }) }
            return {
                text: JSON.stringify({
                    ok: true,
                    title,
                    columns: columns.map((c) => ({ key: c.key, label: c.label })),
                    rows: submitted,
                    note: '用户已提交且锁定表格；按提交后的每一行值执行修改，不要改动未提交前的草稿。'
                })
            }
        }
        default:
            return { text: JSON.stringify({ error: `未知工具：${name}` }) }
    }
}

export const INTERACTION_TOOL_NAMES = new Set(INTERACTION_TOOLS.map((t) => t.function.name))
