// ── encore.moe → 规范化契约转换 ──────────────────────────────────────────
// 把 Encore API 原始数据转换为 @/lib/upstream/types 的规范化类型。
// 伤害类型推导复用共享的 inferRowDamageTypes。

import { inferRowDamageTypes } from '@/lib/upstream/damage-type'
import { COST_MAP, ELEMENT_MAP, WEAPON_SUBSTAT_NAME_MAP, WEAPON_TYPE_MAP } from '@/lib/upstream/game-terms'
import type {
    Character,
    CharacterInfo,
    Echo,
    EchoInfo,
    EchoSetInfo,
    EchoSetItem,
    ResonanceChain,
    SkillEntry,
    CharacterTag,
    StatNode,
    Weapon,
    WeaponInfo
} from '@/lib/upstream/types'
import { encoreAssetUrl, encoreIconKey } from './consts'
import type {
    EncoreCharacterDetail,
    EncoreCharacterListItem,
    EncoreEchoDetail,
    EncoreEchoListItem,
    EncoreFetterDetail,
    EncoreFetterGroup,
    EncoreProperty,
    EncoreSkill,
    EncoreWeaponDetail,
    EncoreWeaponListItem
} from './types'

const KNOWN_SKILL_TYPES = new Set<string>([
    '常态攻击',
    '共鸣技能',
    '共鸣解放',
    '共鸣回路',
    '变奏技能',
    '延奏技能',
    '谐度破坏'
])

const TUNE_RESPONSE_TAG_NAMES = new Set(['震谐响应', '集谐响应', '骇破响应', '恒谐响应'])

const CN_DIGITS: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9
}

function cnToNumber(token: string): number | null {
    if (/^\d+$/.test(token)) return Number(token)
    if (token === '十') return 10
    if (token.startsWith('十')) {
        const rest = CN_DIGITS[token.slice(1)]
        return rest ? 10 + rest : null
    }
    if (token.endsWith('十')) {
        const head = CN_DIGITS[token.slice(0, 1)]
        return head ? head * 10 : null
    }
    if (token.length === 1) return CN_DIGITS[token] ?? null
    return null
}

/** @desc 富文本转纯文本：换行标签保留行分隔，其余 HTML 标签剥除 */
export function plainText(text: string | undefined): string {
    return String(text ?? '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

function elementName(id?: number): string {
    return ELEMENT_MAP[id ?? 0] ?? ''
}

function weaponTypeName(id?: number, fallback?: string): string {
    return WEAPON_TYPE_MAP[id ?? 0] ?? fallback ?? ''
}

function hexColor(raw?: string): string {
    return /^[0-9a-f]{6}$/i.test(raw ?? '') ? `#${raw}` : raw && /^#[0-9a-f]{6}$/i.test(raw) ? raw : ''
}

function propertyLevelEntry(property: EncoreProperty | undefined, level = 90) {
    if (!property?.GrowthValues) return undefined
    return property.GrowthValues.find((entry) => entry.level === level || entry.Level === level)
}

function propertyRawAtLevel(property: EncoreProperty | undefined, level = 90): string {
    const entry = propertyLevelEntry(property, level)
    const raw = entry?.value ?? entry?.Value ?? property?.BaseValue ?? ''
    return raw === undefined || raw === null ? '' : String(raw)
}

function propertyNumberAtLevel(property: EncoreProperty | undefined, level = 90): number {
    const value = Number(propertyRawAtLevel(property, level).replace('%', ''))
    return Number.isFinite(value) ? value : 0
}

function findProperty(properties: EncoreProperty[] | undefined, name: string): EncoreProperty | undefined {
    return (properties ?? []).find((property) => property.Name === name)
}

export function transformCharacterList(data: EncoreCharacterListItem[]): Character[] {
    const seen = new Set<string>()
    return data
        .filter((item) => item.Name && !seen.has(item.Name) && seen.add(item.Name))
        .map((item) => ({
            name: item.Name,
            star: item.QualityId,
            element: elementName(item.Element?.Id),
            weaponType: weaponTypeName(item.WeaponType?.Id, item.WeaponType?.Name)
        }))
}

export function transformWeaponList(data: EncoreWeaponListItem[]): Weapon[] {
    const seen = new Set<string>()
    return data
        .filter((item) => item.Name && !seen.has(item.Name) && seen.add(item.Name))
        .map((item) => ({
            name: item.Name,
            star: item.QualityId,
            weaponType: weaponTypeName(item.Type, item.TypeName)
        }))
}

export function transformEchoList(data: EncoreEchoListItem[]): Echo[] {
    const seen = new Set<string>()
    return data
        .filter((item) => item.Name && !seen.has(item.Name) && seen.add(item.Name))
        .map((item) => ({
            name: item.Name,
            sets: (item.FetterGroups ?? []).map((group) => group.Name ?? '').filter(Boolean),
            cost: COST_MAP[item.Rarity] ?? 1
        }))
}

interface EchoSetAggregate {
    name: string
    pieces: Set<number>
    icon: string
}

function aggregateEchoSets(data: EncoreEchoListItem[]): EchoSetAggregate[] {
    const order: string[] = []
    const map = new Map<string, EchoSetAggregate>()
    for (const echo of data) {
        for (const group of echo.FetterGroups ?? []) {
            const name = group.Name?.trim()
            if (!name) continue
            let current = map.get(name)
            if (!current) {
                current = { name, pieces: new Set(), icon: group.Icon ?? '' }
                map.set(name, current)
                order.push(name)
            }
            if (!current.icon && group.Icon) current.icon = group.Icon
            for (const fetter of group.Fetters ?? []) {
                if (typeof fetter.Key === 'number') current.pieces.add(fetter.Key)
            }
        }
    }
    return order.map((name) => map.get(name) as EchoSetAggregate)
}

export function transformEchoSetList(data: EncoreEchoListItem[]): EchoSetItem[] {
    return aggregateEchoSets(data)
        .map((set) => ({
            name: set.name,
            pieces: [...set.pieces].sort((a, b) => a - b)
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
}

export function transformEchoSetIcons(data: EncoreEchoListItem[]): Record<string, string> {
    const map: Record<string, string> = {}
    for (const set of aggregateEchoSets(data)) {
        if (set.icon) map[set.name] = set.icon
    }
    return map
}

export function transformEchoSetInfo(data: EncoreEchoListItem[], name: string): EchoSetInfo | null {
    for (const echo of data) {
        for (const group of echo.FetterGroups ?? []) {
            if (group.Name !== name) continue
            return buildEchoSetInfo(group)
        }
    }
    return null
}

export function transformEchoSetInfoFromDetail(detail: EncoreEchoDetail, name: string): EchoSetInfo | null {
    const entry: EncoreFetterDetail | undefined = detail.FetterDetails?.[name]
    if (!entry?.EffectKeys?.length || !entry.EffectDescriptions?.length) return null
    const bonuses: Record<string, string> = {}
    entry.EffectKeys.forEach((key, index) => {
        const desc = entry.EffectDescriptions?.[index]
        if (typeof key === 'number' && desc) bonuses[String(key)] = desc
    })
    return Object.keys(bonuses).length > 0 ? { bonuses } : null
}

function buildEchoSetInfo(group: EncoreFetterGroup): EchoSetInfo | null {
    const bonuses: Record<string, string> = {}
    for (const fetter of group.Fetters ?? []) {
        if (typeof fetter.Key !== 'number' || !fetter.EffectDescription) continue
        bonuses[String(fetter.Key)] = fetter.EffectDescription
    }
    return Object.keys(bonuses).length > 0 ? { bonuses } : null
}

export function transformCharacterTags(tags: EncoreCharacterDetail['Tags']): CharacterTag[] {
    return (tags ?? [])
        .filter((tag) => (tag.TagName ?? '').trim() !== '')
        .map((tag, index) => {
            const icon = encoreIconKey(tag.TagIcon)
            return {
                id: icon || `tag-${index}`,
                name: (tag.TagName ?? '').trim(),
                desc: (tag.TagDesc ?? '').trim(),
                color: hexColor(tag.TagNameColor),
                icon
            }
        })
}

function normalizeSkillAttributeName(skillType: string, rawName: string): string {
    if (skillType === '共鸣技能' && rawName === '技能伤害') return '共鸣技能伤害'
    if (skillType === '变奏技能' && rawName === '技能伤害') return '变奏技能伤害'
    if (skillType === '共鸣解放' && rawName === '技能伤害') return '共鸣解放伤害'
    if (skillType === '延奏技能' && rawName === '技能伤害') return '延奏技能伤害'
    if (skillType === '常态攻击') {
        const m = rawName.match(/^第([一二三四五六七八九十\d]+)段(伤害)?$/)
        if (m) {
            const index = cnToNumber(m[1]) ?? m[1]
            return `常态攻击第${index}段伤害`
        }
    }
    return rawName
}

function buildSkillValues(
    skillType: string,
    skill: EncoreSkill,
    charElement: string
): [string, string, string][] {
    const rows: [string, string, string][] = []
    for (const attr of skill.SkillAttributes ?? []) {
        const rawName = attr.attributeName?.trim()
        const values = attr.values ?? []
        if (!rawName || values.length === 0) continue
        const rawValue = values[Math.min(values.length - 1, 9)] ?? ''
        if (!rawValue) continue
        const name = normalizeSkillAttributeName(skillType, rawName)
        const isDamage = rawName.endsWith('伤害') && rawValue.includes('%')
        rows.push([name, rawValue, isDamage ? charElement : ''])
    }
    if (skillType === '延奏技能' && rows.length === 0) {
        const desc = plainText(skill.SkillDescribe)
        const causeIdx = desc.indexOf('造成')
        const dmgIdx = desc.indexOf('伤害', causeIdx + 1)
        if (causeIdx >= 0 && dmgIdx > causeIdx) {
            const between = desc.slice(causeIdx + 2, dmgIdx)
            const ratio = between.match(/([\d.]+%)(?:\*\d+)?/)
            if (ratio) {
                const after = between.slice(ratio.index! + ratio[0].length)
                const unit = after.match(/^(攻击|生命|防御|偏谐系数)/)?.[1] ?? ''
                const value = ratio[1] + (unit === '攻击' ? '' : unit)
                const found = between.match(/物理|冷凝|热熔|导电|气动|衍射|湮灭/)
                rows.push(['延奏技能伤害', value, found?.[0] ?? charElement])
            }
        }
    }
    return rows
}

export function transformCharacterInfo(detail: EncoreCharacterDetail): CharacterInfo {
    const charElement = elementName(detail.ElementId)
    const tags = transformCharacterTags(detail.Tags)
    const skills: SkillEntry[] = []
    const rawDescs: string[] = []
    const inherentSkills: StatNode[] = []

    for (const rawSkill of detail.Skills ?? []) {
        const type = rawSkill.SkillType ?? ''
        if (type === '固有技能') {
            inherentSkills.push({
                name: rawSkill.SkillName ?? '',
                desc: plainText(rawSkill.SkillDescribe)
            })
            continue
        }
        if (!KNOWN_SKILL_TYPES.has(type)) continue
        const rawDesc = rawSkill.SkillDescribe ?? ''
        const values = buildSkillValues(type, rawSkill, charElement)
        skills.push({
            name: rawSkill.SkillName ?? '',
            type: type as SkillEntry['type'],
            desc: plainText(rawDesc),
            values,
            damageTypes: []
        })
        rawDescs.push(rawDesc)
    }

    for (const [index, skill] of skills.entries()) {
        const siblings = skill.values.map((row) => row[0])
        const desc = plainText(rawDescs[index])
        skill.damageTypes = skill.values.map((row) =>
            inferRowDamageTypes({
                skillType: skill.type,
                hitName: row[0],
                desc,
                siblings,
                element: row[2]
            })
        )
    }

    const statNodes: StatNode[] = (detail.SkillTree ?? []).map((node) => ({
        name: node.PropertyNodeTitle ?? '',
        desc: node.PropertyNodeDescribe ?? ''
    }))

    const chains: ResonanceChain[] = (detail.ResonantChain ?? [])
        .slice()
        .sort((a, b) => (a.GroupIndex ?? 0) - (b.GroupIndex ?? 0))
        .map((chain) => ({
            name: chain.NodeName ?? '',
            desc: plainText(chain.AttributesDescription)
        }))

    const tuneProp = propertyNumberAtLevel(findProperty(detail.Properties, '谐度破坏增幅'), 90)
    const hasTuneTag = tags.some((tag) => TUNE_RESPONSE_TAG_NAMES.has(tag.name))

    return {
        rarity: detail.QualityId as 4 | 5,
        element: charElement as CharacterInfo['element'],
        weaponType: weaponTypeName(detail.WeaponType, detail.WeaponTypeName) as CharacterInfo['weaponType'],
        tags,
        lv90BaseStats: {
            hp: propertyNumberAtLevel(findProperty(detail.Properties, '生命'), 90),
            atk: propertyNumberAtLevel(findProperty(detail.Properties, '攻击'), 90),
            def: propertyNumberAtLevel(findProperty(detail.Properties, '防御'), 90),
            tuneBreakBoost: hasTuneTag ? 10 : tuneProp
        },
        skills,
        inherentSkills,
        statNodes,
        chains
    }
}

export function transformWeaponInfo(detail: EncoreWeaponDetail): WeaponInfo {
    const properties = detail.Properties ?? []
    const atkProp = findProperty(properties, '攻击')
    const subProp = properties.find((property) => property.Name && property.Name !== '攻击') ?? properties[1]
    const subNameRaw = subProp?.Name ?? ''
    const subName = WEAPON_SUBSTAT_NAME_MAP[subNameRaw] ?? subNameRaw
    const subValue = propertyRawAtLevel(subProp, 90)
    return {
        rarity: detail.QualityId as 1 | 2 | 3 | 4 | 5,
        type: weaponTypeName(detail.WeaponType, detail.WeaponTypeName) as WeaponInfo['type'],
        lv90BaseAtk: propertyNumberAtLevel(atkProp, 90),
        substat: {
            name: subName,
            value: subValue
        },
        effect: {
            name: detail.ResonName ?? '',
            desc: detail.Desc ?? ''
        }
    }
}

export function transformEchoInfo(detail: EncoreEchoDetail): EchoInfo {
    const element = elementName(detail.Element?.Id)
    const desc = plainText(detail.Skill?.DescriptionEx)
    const values: [string, string, string][] = (detail.Skill?.DamageList ?? []).map((damage, index) => {
        const rates = damage.RateLv ?? []
        const value = rates.length > 0 ? rates[rates.length - 1] : ''
        return [`伤害${index + 1}`, value, element]
    })
    return {
        cost: COST_MAP[detail.Rarity ?? 0] ?? 1,
        skill: {
            desc,
            values,
            damageTypes: values.map((row) =>
                inferRowDamageTypes({
                    hitName: row[0],
                    desc,
                    echo: true,
                    element: row[2]
                })
            )
        },
        groups: (detail.FetterGroupDetails ?? [])
            .map((item) => item.Group?.FetterGroupName ?? '')
            .filter(Boolean)
    }
}

export function characterIconMap(list: EncoreCharacterListItem[]): Record<string, string> {
    const map: Record<string, string> = {}
    const seen = new Set<string>()
    for (const item of list) {
        if (!item.Name || seen.has(item.Name)) continue
        seen.add(item.Name)
        if (item.RoleHeadIcon) map[item.Name] = item.RoleHeadIcon
    }
    return map
}

export function weaponIconMap(list: EncoreWeaponListItem[]): Record<string, string> {
    const map: Record<string, string> = {}
    const seen = new Set<string>()
    for (const item of list) {
        if (!item.Name || seen.has(item.Name)) continue
        seen.add(item.Name)
        const icon = item.Icon ? encoreAssetUrl(item.Icon) : ''
        if (icon) map[item.Name] = icon
    }
    return map
}

export function echoIconMap(list: EncoreEchoListItem[]): Record<string, string> {
    const map: Record<string, string> = {}
    const seen = new Set<string>()
    for (const item of list) {
        if (!item.Name || seen.has(item.Name)) continue
        seen.add(item.Name)
        const icon = item.Icon ? encoreAssetUrl(item.Icon) : ''
        if (icon) map[item.Name] = icon
    }
    return map
}

export function echoSetIconMap(list: EncoreEchoListItem[]): Record<string, string> {
    return transformEchoSetIcons(list)
}

export function characterPortraitsFromDetails(
    list: EncoreCharacterListItem[],
    details: Array<EncoreCharacterDetail | null>
): Record<string, string> {
    const map: Record<string, string> = {}
    list.forEach((item, index) => {
        const detail = details[index]
        if (!item.Name || !detail?.RolePortrait) return
        map[item.Name] = detail.RolePortrait
    })
    return map
}

export function tagIconsFromDetails(details: Array<EncoreCharacterDetail | null>): Record<string, string> {
    const map: Record<string, string> = {}
    for (const detail of details) {
        for (const tag of detail?.Tags ?? []) {
            const key = encoreIconKey(tag.TagIcon)
            if (!key || map[key]) continue
            const url = encoreAssetUrl(tag.TagIcon)
            if (url) map[key] = url
        }
    }
    return map
}
