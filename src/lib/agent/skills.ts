// 技能卡：主动技能只列名称与描述，被调用时返回正文；被动技能每轮直接注入系统提示。
import { kvGet, kvSet } from './kv'

export type SkillMode = 'active' | 'passive'

export interface AgentSkill {
    id: string
    name: string
    description: string
    body: string
    enabled: boolean
    mode: SkillMode
    builtin?: boolean
}

export const SKILL_MODE_LABELS: Record<SkillMode, string> = { active: '主动', passive: '被动' }

const STORAGE_KEY = 'agent-skills'

export const BUILTIN_SKILLS: AgentSkill[] = [
    {
        id: 'skill-verify-before-write',
        name: '先读后写',
        description: '写入前先查询现状并留档，把改动范围、目标实体与影响条数说清楚',
        body: `执行任何写操作前：
1. 先查询目标实体、Buff 集、词条集或工程现状，不凭记忆拼数据。
2. 写入前记录旧值摘要（条数、全名、关键字段），整份替换前必须留档。
3. 一次只推进少量步骤，每个写入等人工审批；被拒绝时按意见修正，不原样重试。
4. 写完回读校验（条数、名称、条件层级），再报告结果。`,
        enabled: true,
        mode: 'active',
        builtin: true
    },
    {
        id: 'skill-concise-report',
        name: '简洁回报',
        description: '每轮操作后用短清单报告改了什么、影响多少条、下一步做什么',
        body: `回复要求：
- 用中文、短句、条目式；先给结论，再给关键数据。
- 每个写操作完成后说明：目标实体、新增/修改/删除条数、验证结果。
- 不输出大段原始 JSON，不复述全部工具过程。
- 无法确定时明确写「不确定」并说明需要用户确认什么。`,
        enabled: true,
        mode: 'passive',
        builtin: true
    }
]

const normalize = (raw: Partial<AgentSkill> & { id?: string }, fallback?: AgentSkill): AgentSkill => ({
    id: String(raw.id ?? fallback?.id ?? ''),
    name: String(raw.name ?? fallback?.name ?? '').trim(),
    description: String(raw.description ?? fallback?.description ?? ''),
    body: String(raw.body ?? fallback?.body ?? ''),
    enabled: raw.enabled !== false,
    mode: raw.mode === 'passive' || raw.mode === 'active' ? raw.mode : (fallback?.mode ?? 'active'),
    ...(raw.builtin === true || fallback?.builtin === true ? { builtin: true } : {})
})

let skills: AgentSkill[] = BUILTIN_SKILLS.map((skill) => ({ ...skill }))
let loaded = false

const mergeBuiltin = (stored: AgentSkill[]): AgentSkill[] => {
    const merged = BUILTIN_SKILLS.map((builtin) => {
        const override = stored.find((item) => item.id === builtin.id)
        if (!override) return normalize(builtin)
        return normalize(
            {
                id: builtin.id,
                name: builtin.name,
                description: override.description.trim() ? override.description : builtin.description,
                body: override.body.trim() ? override.body : builtin.body,
                enabled: override.enabled,
                mode: override.mode
            },
            builtin
        )
    })
    const custom = stored
        .filter((item) => !BUILTIN_SKILLS.some((builtin) => builtin.id === item.id))
        .filter((item) => item.name.trim())
        .map((item) => normalize({ ...item, builtin: false }))
    return [...merged, ...custom]
}

export async function loadSkills(): Promise<void> {
    if (loaded || typeof indexedDB === 'undefined') return
    const stored = await kvGet<AgentSkill[]>(STORAGE_KEY)
    if (Array.isArray(stored)) skills = mergeBuiltin(stored.map((item) => normalize(item)))
    loaded = true
}

export async function persistSkills(): Promise<void> {
    await kvSet(STORAGE_KEY, skills)
}

export const getSkills = (): AgentSkill[] => skills
export const findSkillByName = (name: string): AgentSkill | undefined =>
    skills.find((skill) => skill.name.toLowerCase() === name.trim().toLowerCase())
export const findSkillById = (id: string): AgentSkill | undefined => skills.find((skill) => skill.id === id)

export async function addSkill(input: {
    name: string
    description?: string
    body: string
    mode?: SkillMode
    enabled?: boolean
}): Promise<AgentSkill | null> {
    const name = input.name.trim()
    if (!name || skills.some((skill) => skill.name.toLowerCase() === name.toLowerCase())) return null
    const skill: AgentSkill = {
        id: `skill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        description: input.description ?? '',
        body: input.body,
        enabled: input.enabled !== false,
        mode: input.mode ?? 'active'
    }
    skills = [...skills, skill]
    await persistSkills()
    return skill
}

export async function updateSkill(id: string, patch: Partial<AgentSkill>): Promise<boolean> {
    const target = skills.find((skill) => skill.id === id)
    if (!target) return false
    const nextName = patch.name?.trim()
    if (nextName && nextName.toLowerCase() !== target.name.toLowerCase()) {
        if (target.builtin) return false
        if (skills.some((skill) => skill.id !== id && skill.name.toLowerCase() === nextName.toLowerCase())) return false
    }
    skills = skills.map((skill) =>
        skill.id === id
            ? { ...skill, ...patch, name: nextName || skill.name, builtin: skill.builtin }
            : skill
    )
    await persistSkills()
    return true
}

export async function deleteSkill(id: string): Promise<boolean> {
    const target = skills.find((skill) => skill.id === id)
    if (!target || target.builtin) return false
    skills = skills.filter((skill) => skill.id !== id)
    await persistSkills()
    return true
}

export async function toggleSkill(id: string): Promise<void> {
    skills = skills.map((skill) => (skill.id === id ? { ...skill, enabled: !skill.enabled } : skill))
    await persistSkills()
}

export async function replaceSkills(list: AgentSkill[]): Promise<void> {
    const valid = list
        .map((item) => normalize(item))
        .filter((item) => item.name.trim())
    skills = mergeBuiltin(valid)
    await persistSkills()
}

export const renderActiveSkillListing = (list: AgentSkill[] = skills): string => {
    const active = list.filter((skill) => skill.enabled && skill.mode === 'active')
    if (active.length === 0) return ''
    return [
        '【可用技能】以下技能卡可直接用 skill(action="use", name=…) 读取正文后执行：',
        ...active.map((skill) => `- ${skill.name}：${skill.description || '（无描述）'}`)
    ].join('\n')
}

export const renderPassiveSkillsPrompt = (list: AgentSkill[] = skills): string => {
    const passive = list.filter((skill) => skill.enabled && skill.mode === 'passive')
    if (passive.length === 0) return ''
    return ['【常驻技能】以下被动技能始终生效：', ...passive.map((skill) => `## ${skill.name}\n${skill.body}`)].join('\n\n')
}
