// ── 标准 14 词条生成 ─────────────────────────────────────────────────────
// 工坊是唯一生成入口：数据库没有该角色时，用上游角色 info 按固定规则生成一份只读方案。
// 工具箱不再本地推导。

import type { CharacterInfo } from '@/lib/upstream/types'
import type { EchoPlan, EchoPlanSlot, EchoStatValue } from '@/lib/types/db'
import {
    defaultStatUnit,
    ECHO_COST_MULTISET,
    mainStatMaxValue,
    midSubstatValue,
    secondMainStatFor,
    SUBSTAT_TOTAL_COUNT
} from '@/lib/consts/echo-stats'

type StatFamily = '攻击' | '生命' | '防御'

const STAT_FAMILIES: StatFamily[] = ['攻击', '生命', '防御']

const ELEMENT_MAIN_STATS = new Set(['冷凝', '热熔', '导电', '气动', '衍射', '湮灭'])

/** @desc 伤害类型标签 → 副词条「XX伤害加成」 */
const DAMAGE_TAG_SUBSTAT: Record<string, string> = {
    普攻伤害: '普攻伤害加成',
    重击伤害: '重击伤害加成',
    共鸣技能伤害: '共鸣技能伤害加成',
    共鸣解放伤害: '共鸣解放伤害加成'
}

function midSubstat(type: string): EchoStatValue {
    return { type, value: midSubstatValue(type), unit: defaultStatUnit(type) }
}

function mainStat(cost: number, type: string): EchoStatValue | null {
    const max = mainStatMaxValue(cost, type)
    return max === null ? null : { type, value: max, unit: '%' }
}

/** @desc 角色固有属性：是否含暴击率、主属性族（攻击/生命/防御） */
export function parseInherentStats(statNodes: CharacterInfo['statNodes']): {
    hasCritRate: boolean
    family: StatFamily
} {
    const nodes = statNodes ?? []
    const text = nodes.map((node) => `${node.name} ${node.desc}`).join(' ')
    const hasCritRate = nodes.some((node) => node.name.includes('暴击率')) || text.includes('暴击率')
    const byName = STAT_FAMILIES.find((family) => nodes.some((node) => node.name.includes(family)))
    const family = byName ?? STAT_FAMILIES.find((item) => text.includes(item)) ?? '攻击'
    return { hasCritRate, family }
}

/** @desc 角色属性 → 主词条「XX伤害加成」；池里没有时回退攻击% */
function elementMainStat(element: string): string {
    const label = `${element}伤害加成`
    return ELEMENT_MAIN_STATS.has(element) ? label : '攻击%'
}

/** @desc 从角色定位标签里挑出伤害加成词条（固定顺序，最多两条） */
function damageBonusLabels(tags: CharacterInfo['tags']): string[] {
    const names = new Set((tags ?? []).map((tag) => tag.name))
    return Object.entries(DAMAGE_TAG_SUBSTAT)
        .filter(([tag]) => names.has(tag))
        .map(([, label]) => label)
}

/**
 * @desc 生成标准 14 词条：
 * - 主词条 43311：4cost 暴击率（固有含暴击率）否则暴击伤害；两个 3cost 属性伤害；两个 1cost 对应百分比；
 * - 副词条：每槽 1 暴击率 + 1 暴击伤害；前两槽再加 1 百分比 + 1 固定值；
 * - 角色带伤害类型标签时，固定值换成对应伤害加成；
 * - 数值取中位档。
 */
export function buildStandardPlan(info: CharacterInfo): EchoPlan {
    const { hasCritRate, family } = parseInherentStats(info.statNodes)
    const elementLabel = elementMainStat(info.element)
    const mainLabels = [hasCritRate ? '暴击率' : '暴击伤害', elementLabel, elementLabel, `${family}%`, `${family}%`]
    const [firstBonus, secondBonus] = damageBonusLabels(info.tags)
    const secondSubstats = firstBonus
        ? [midSubstat(firstBonus), midSubstat(secondBonus ?? firstBonus)]
        : [midSubstat(family), midSubstat(family)]

    const slots: EchoPlanSlot[] = [...ECHO_COST_MULTISET].map((cost, index) => {
        const substats: EchoStatValue[] = [midSubstat('暴击率'), midSubstat('暴击伤害')]
        if (index < 2) substats.push(midSubstat(`${family}%`), secondSubstats[index]!)
        return {
            cost,
            mainStat: mainStat(cost, mainLabels[index]!) ?? mainStat(cost, '攻击%'),
            secondMainStat: secondMainStatFor(cost),
            substats
        }
    })

    // 生成结果必须满足「恰好 14 条」；不满足说明上游角色数据异常，直接报错而不是写脏方案
    const total = slots.reduce((sum, slot) => sum + slot.substats.length, 0)
    if (total !== SUBSTAT_TOTAL_COUNT) {
        throw new Error(`标准词条生成异常：副词条 ${total} 条，应为 ${SUBSTAT_TOTAL_COUNT} 条`)
    }
    return { slots }
}
