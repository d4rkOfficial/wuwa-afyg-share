'use client'

// Buff 集展示：搜索实体 + 分类小标题瀑布流；详情在弹窗中查看，再进入单实体编辑页。
import { useMemo, useState } from 'react'
import Link from 'next/link'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkBadge, WkButton, WkDialog, WkInput } from '@/design'
import {
    BUFF_DAMAGE_TYPE_SHORT,
    BUFF_ENTITY_LABELS,
    BUFF_SCOPE_LABELS,
    describeRefLine,
    describeRule,
    formatZoneValue,
    zoneCardLabel
} from '@/lib/consts/buff-zones'
import { buffLeafName } from '@/lib/buff-names'
import { upgradeBuffSetRowV2 } from '@/lib/buff-snapshots/migrate-v2'
import type { BuffCondition, BuffEntityType, BuffScope, BuffSetRow } from '@/lib/types/db'
import type { EntityIconMaps } from '@/lib/data/avatar-icons'
import type { ToolListEntry } from '@/lib/upstream'

type BuffGroup = 'character' | 'weapon' | 'echo' | 'set'

const GROUP_ORDER: BuffGroup[] = ['character', 'weapon', 'echo', 'set']
const GROUP_LABELS: Record<BuffGroup, string> = {
    character: '角色',
    weapon: '武器',
    echo: '声骸',
    set: '套装'
}

interface EntityCard {
    key: string
    group: BuffGroup
    name: string
    entry?: ToolListEntry
}

/** @desc 适用范围：武器 / 首位声骸 / 套装没有「自己」，说「装备者」 */
function scopeLabel(scope: BuffScope, isCharacter: boolean): string {
    if (scope === 'self') return isCharacter ? '自己' : '装备者'
    if (scope === 'team') return '全队'
    if (scope === 'self_except') return '队友'
    if (scope === 'effect_only') return '效应'
    return BUFF_SCOPE_LABELS[scope] ?? scope
}

/** @desc 门槛徽标：链条件 `3链`、阶条件 `2阶`（两者可并存，用 `·` 连接） */
function gateLabel(condition: BuffCondition | null | undefined): string | null {
    if (!condition) return null
    const chainMin = Math.max(
        ...(condition.chains ?? []).map((clause) => clause.min),
        typeof condition.chain === 'number' ? condition.chain : 0
    )
    const refineMin = Math.max(
        ...(condition.refinements ?? []).map((clause) => clause.min),
        typeof condition.refinement === 'number' ? condition.refinement : 0
    )
    const parts: string[] = []
    if (chainMin > 0) parts.push(`${chainMin}链`)
    if (refineMin > 0) parts.push(`${refineMin}阶`)
    return parts.length > 0 ? parts.join('·') : null
}

function iconFor(group: BuffGroup, name: string, icons?: EntityIconMaps): string | undefined {
    if (!icons) return undefined
    if (group === 'character') return icons.character?.[name]
    if (group === 'weapon') return icons.weapon?.[name]
    if (group === 'echo') return icons.echo?.[name]
    return icons.set?.[name]
}

function entryMeta(group: BuffGroup, entry?: ToolListEntry): string {
    if (!entry) return ''
    const parts: string[] = []
    if (entry.star) parts.push(`${entry.star} 星`)
    if (group === 'character') {
        if (entry.element) parts.push(entry.element)
        if (entry.weaponType) parts.push(entry.weaponType)
    } else if (group === 'weapon') {
        if (entry.weaponType) parts.push(entry.weaponType)
    } else if (group === 'echo') {
        if (entry.cost) parts.push(`${entry.cost}C`)
        if (entry.sets?.length) parts.push(entry.sets.join(' / '))
    } else if (entry.pieces?.length) {
        parts.push(`${entry.pieces.join(' / ')} 件套`)
    }
    return parts.join(' · ')
}

export default function BuffSetsBrowser({
    entityLists,
    entityIcons,
    canEdit,
    signedIn
}: {
    entityLists: Record<BuffGroup, ToolListEntry[]>
    entityIcons?: EntityIconMaps
    canEdit: boolean
    signedIn: boolean
}) {
    const [search, setSearch] = useState('')
    const [picked, setPicked] = useState<string | null>(null)
    const [details, setDetails] = useState<Record<string, BuffSetRow[]>>({})
    const [loading, setLoading] = useState<Record<string, boolean>>({})
    const [errors, setErrors] = useState<Record<string, string>>({})

    const entities = useMemo<EntityCard[]>(() => {
        const map = new Map<string, EntityCard>()
        const addCatalog = (group: BuffGroup, entry: ToolListEntry) => {
            const name = entry.name?.trim()
            if (!name) return
            const key = `${group}/${name}`
            if (!map.has(key)) map.set(key, { key, group, name, entry })
            else if (!map.get(key)?.entry) map.get(key)!.entry = entry
        }
        for (const group of GROUP_ORDER) {
            for (const entry of entityLists[group] ?? []) addCatalog(group, entry)
        }
        return [...map.values()].sort((a, b) => {
            if (a.group !== b.group) return GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group)
            return a.name.localeCompare(b.name, 'zh-Hans-CN')
        })
    }, [entityLists])

    const keyword = search.trim().toLowerCase()
    const visible = useMemo(
        () => entities.filter((entity) => !keyword || entity.name.toLowerCase().includes(keyword)),
        [entities, keyword]
    )

    const pickedEntity = picked ? entities.find((entity) => entity.key === picked) ?? null : null
    const pickedIsCharacter = pickedEntity?.group === 'character'
    const pickedMeta = pickedEntity ? entryMeta(pickedEntity.group, pickedEntity.entry) : ''
    const pickedBuffs = picked ? details[picked] : undefined
    const pickedLoading = picked ? Boolean(loading[picked]) : false
    const pickedError = picked ? errors[picked] : undefined

    async function loadEntity(entity: EntityCard, force = false) {
        if (!force && (details[entity.key] || loading[entity.key])) return
        setLoading((prev) => ({ ...prev, [entity.key]: true }))
        setErrors((prev) => {
            const next = { ...prev }
            delete next[entity.key]
            return next
        })
        try {
            const type = entity.group === 'set' ? 'echo-set' : entity.group
            const response = await fetch(
                `/api/buff-sets?entity_type=${type}&entity_name=${encodeURIComponent(entity.name)}`,
                { cache: 'no-store' }
            )
            const body = (await response.json()) as { buffSets?: BuffSetRow[]; error?: string }
            if (!response.ok) throw new Error(body.error || `加载失败（HTTP ${response.status}）`)
            // 读取边界归一化：v1 形状（旧快照还原）按 v2 规则就地归一化后再渲染
            const rows = (body.buffSets ?? []).map((row) => upgradeBuffSetRowV2(row).row)
            setDetails((prev) => ({ ...prev, [entity.key]: rows }))
        } catch (error) {
            setErrors((prev) => ({
                ...prev,
                [entity.key]: error instanceof Error ? error.message : '加载失败'
            }))
        } finally {
            setLoading((prev) => ({ ...prev, [entity.key]: false }))
        }
    }

    function openEntity(entity: EntityCard) {
        setPicked(entity.key)
        void loadEntity(entity)
    }

    function editHref(group: BuffGroup, name: string): string {
        const target = `/edit/buff-sets?entity=${encodeURIComponent(group === 'set' ? 'echo-set' : group)}&name=${encodeURIComponent(name)}`
        return signedIn ? target : `/login?redirect=${encodeURIComponent(target)}`
    }

    function renderCard(entity: EntityCard) {
        const icon = iconFor(entity.group, entity.name, entityIcons)
        return (
            <button
                key={entity.key}
                type="button"
                className="wk-waterfall-card"
                onClick={() => openEntity(entity)}
            >
                <span className="wk-wc-head">
                    <span className="wk-wc-avatar">
                        {icon ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={icon} alt="" loading="lazy" />
                        ) : (
                            entity.name.slice(0, 1)
                        )}
                    </span>
                    <span className="wk-wc-title">
                        <strong>{entity.name}</strong>
                    </span>
                    <WkGlyph name="chevron-right" className="wk-wc-chevron" />
                </span>
            </button>
        )
    }

    return (
        <>
            <div className="wk-display-toolbar">
                <label className="wk-display-search">
                    <WkGlyph name="search" className="wk-display-search-icon" />
                    <WkInput
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="搜索实体"
                        aria-label="搜索实体"
                    />
                </label>
            </div>

            {visible.length === 0 ? (
                <div className="wk-display-empty">没有匹配的实体</div>
            ) : (
                <div className="wk-display-groups">
                    {GROUP_ORDER.map((group) => {
                        const items = visible.filter((entity) => entity.group === group)
                        if (items.length === 0) return null
                        return (
                            <section className="wk-display-group" key={group}>
                                <div className="wk-display-group-head">
                                    <h2 className="wk-display-group-title">{GROUP_LABELS[group]}</h2>
                                </div>
                                <div className="wk-masonry">{items.map(renderCard)}</div>
                            </section>
                        )
                    })}
                </div>
            )}

            <WkDialog
                open={Boolean(pickedEntity)}
                onClose={() => setPicked(null)}
                width={760}
                title={
                    pickedEntity
                        ? `${pickedEntity.name} · ${GROUP_LABELS[pickedEntity.group]}`
                        : ''
                }
                footer={
                    <>
                        {pickedEntity && canEdit && (
                            <Link
                                href={editHref(pickedEntity.group, pickedEntity.name)}
                                className="wk-btn wk-btn--primary wk-btn--sm"
                            >
                                编辑
                            </Link>
                        )}
                        <WkButton variant="quiet" size="sm" onClick={() => setPicked(null)}>
                            关闭
                        </WkButton>
                    </>
                }
            >
                {pickedEntity && (
                    <div className="wk-detail-list">
                        {pickedMeta && <p className="wk-detail-line">{pickedMeta}</p>}
                        {pickedLoading && <p className="wk-meta">加载中…</p>}
                        {!pickedLoading && pickedError && (
                            <div className="wk-detail-block">
                                <p className="wk-detail-line">{pickedError}</p>
                                <WkButton size="sm" onClick={() => void loadEntity(pickedEntity, true)}>
                                    重试
                                </WkButton>
                            </div>
                        )}
                        {!pickedLoading && !pickedError && pickedBuffs && pickedBuffs.length === 0 ? (
                            <div className="wk-detail-block">
                                <p className="wk-detail-line">暂无 Buff</p>
                            </div>
                        ) : !pickedLoading && !pickedError && pickedBuffs && pickedEntity.group === 'set' ? (
                            ([...new Set(pickedBuffs.map((buff) => buff.entity_type))] as BuffEntityType[]).map(
                                (type) => (
                                    <div className="wk-detail-block" key={type}>
                                        <div className="wk-detail-block-head">
                                            <h3 className="wk-detail-block-title">
                                                {BUFF_ENTITY_LABELS[type]}
                                            </h3>
                                        </div>
                                        <div className="wk-detail-buffs">
                                            {pickedBuffs
                                                .filter((buff) => buff.entity_type === type)
                                                .map((buff) => (
                                                    <BuffCard
                                                        key={buff.id ?? `${buff.entity_type}-${buff.buff_name}`}
                                                        buff={buff}
                                                        isCharacter={false}
                                                        entityName={pickedEntity.name}
                                                    />
                                                ))}
                                        </div>
                                    </div>
                                )
                            )
                        ) : !pickedLoading && !pickedError && pickedBuffs ? (
                            <div className="wk-detail-buffs">
                                {pickedBuffs.map((buff) => (
                                    <BuffCard
                                        key={buff.id ?? `${buff.entity_type}-${buff.buff_name}`}
                                        buff={buff}
                                        isCharacter={pickedIsCharacter}
                                        entityName={pickedEntity.name}
                                    />
                                ))}
                            </div>
                        ) : null}
                    </div>
                )}
            </WkDialog>
        </>
    )
}

/**
 * @desc Buff 小卡：四段信息各占一行。
 * - 标识：名称在左，范围 / 链阶徽标右对齐；
 * - 乘区：`乘区名(适用条件) …… +数值`，百分号与平值分开写；
 * - 转模：圆形图标 + 一整句（源 超过 N，每 X，目标 +Y，下限/上限）；
 * - 条件：非链/阶条件一条一行。
 */
export function BuffCard({
    buff,
    isCharacter,
    entityName
}: {
    buff: BuffSetRow
    isCharacter: boolean
    entityName: string
}) {
    const condition = buff.condition
    const gate = gateLabel(condition)
    /** @desc 面板条件的「本人」称呼：角色实体用角色名，其余说「装备者」 */
    const selfLabel = isCharacter ? entityName : '装备者'
    const zones = buff.buff_set ?? []
    const valueZones = zones.filter((zone) => !zone.ref)
    const refZones = zones.filter((zone) => zone.ref)
    const rules = condition?.rules ?? []

    return (
        <article className="wk-buff-card">
            <div className="wk-buff-head">
                <span className="wk-buff-name" title={buffLeafName(buff.buff_name)}>
                    {buffLeafName(buff.buff_name)}
                </span>
                <span className="wk-buff-tags">
                    <WkBadge>{scopeLabel(buff.scope, isCharacter)}</WkBadge>
                    {buff.exclusive && <WkBadge tone="warn">独占</WkBadge>}
                    {gate && <span className="wk-buff-gate">{gate}</span>}
                </span>
            </div>

            {valueZones.length > 0 && (
                <div className="wk-buff-values">
                    {valueZones.map((zone, index) => {
                        const elements = zone.condition?.elements ?? []
                        const types = [
                            ...new Set((zone.condition?.damageTypes ?? []).map((type) => BUFF_DAMAGE_TYPE_SHORT[type] ?? type))
                        ]
                        return (
                            <div className="wk-buff-value-line" key={`${zone.zoneId}-${index}`}>
                                <span className="wk-buff-zone">
                                    {zoneCardLabel(zone.zoneId)}
                                    {/* 先属性（带元素色，多个走渐变）后伤害类型，都写成括号 */}
                                    {elements.length > 0 && (
                                        <span
                                            className="wk-buff-cond wk-buff-cond--element"
                                            style={
                                                elements.length > 1
                                                    ? {
                                                          backgroundImage: `linear-gradient(90deg, ${elements
                                                              .map((element) => `var(--element-${element})`)
                                                              .join(', ')})`,
                                                          WebkitBackgroundClip: 'text',
                                                          backgroundClip: 'text',
                                                          color: 'transparent'
                                                      }
                                                    : { color: `var(--element-${elements[0]})` }
                                            }
                                        >
                                            ({elements.join('·')})
                                        </span>
                                    )}
                                    {types.length > 0 && <span className="wk-buff-cond">({types.join('·')})</span>}
                                </span>
                                <span className="wk-buff-num">{formatZoneValue(zone)}</span>
                            </div>
                        )
                    })}
                </div>
            )}

            {refZones.length > 0 && (
                <div className="wk-buff-refs">
                    {refZones.map((zone, index) => (
                        <p className="wk-buff-ref" key={`ref-${zone.zoneId}-${index}`}>
                            {describeRefLine(zone.ref, zone.zoneId)}
                        </p>
                    ))}
                </div>
            )}

            {rules.length > 0 && (
                <ul className="wk-buff-rules">
                    {rules.map((rule, index) => (
                        <li key={`${rule.kind}-${index}`}>{describeRule(rule, { selfLabel })}</li>
                    ))}
                </ul>
            )}
        </article>
    )
}
