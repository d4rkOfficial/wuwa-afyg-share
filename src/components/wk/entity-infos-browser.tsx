'use client'

// 实体信息展示：四类实体网格 + 居中弹窗查看当前生效 info；可编辑用户可直接进编辑页。
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Icon } from '@iconify/react'
import { WkBadge, WkButton, WkDialog, WkInput, WkSegmented } from '@/design'
import RichText from '@/components/wk/rich-text'
import type { ToolListEntry } from '@/lib/upstream'
import type { GameEntity, CharacterInfo, WeaponInfo, EchoInfo, EchoSetInfo } from '@/lib/upstream/types'

const TYPES: Array<{ value: GameEntity; label: string }> = [
    { value: 'character', label: '角色' },
    { value: 'weapon', label: '武器' },
    { value: 'echo', label: '声骸' },
    { value: 'echo-set', label: '套装' }
]
const LABELS: Record<GameEntity, string> = { character: '角色', weapon: '武器', echo: '声骸', 'echo-set': '套装' }
type SourceFilter = 'all' | 'covered' | 'default'

interface OverrideRow {
    entity_type: GameEntity
    entity_name: string
    updated_at: string
}
interface InfoResponse {
    source: 'upstream' | 'workshop'
    info: unknown
    error?: string
}

const metaOf = (type: GameEntity, item: ToolListEntry): string => {
    if (type === 'character') return [item.star ? `${item.star} 星` : '', item.element, item.weaponType].filter(Boolean).join(' · ')
    if (type === 'weapon') return [item.star ? `${item.star} 星` : '', item.weaponType].filter(Boolean).join(' · ')
    if (type === 'echo') return [item.cost !== undefined ? `${item.cost}C` : '', (item.sets ?? []).join('、')].filter(Boolean).join(' · ')
    return (item.pieces ?? []).length > 0 ? `${(item.pieces ?? []).join('、')} 件套` : ''
}

export default function EntityInfosBrowser({
    lists,
    listErrors,
    icons,
    overrides,
    canEdit,
    signedIn
}: {
    lists: Record<GameEntity, ToolListEntry[]>
    listErrors: Partial<Record<GameEntity, string>>
    icons: Record<GameEntity, Record<string, string>>
    overrides: OverrideRow[]
    canEdit: boolean
    signedIn: boolean
}) {
    const [type, setType] = useState<GameEntity>('character')
    const [search, setSearch] = useState('')
    const [source, setSource] = useState<SourceFilter>('all')
    const [picked, setPicked] = useState<string | null>(null)
    const [detail, setDetail] = useState<InfoResponse | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const overrideMap = useMemo(() => {
        const map: Record<GameEntity, Record<string, string>> = { character: {}, weapon: {}, echo: {}, 'echo-set': {} }
        for (const row of overrides) if (map[row.entity_type]) map[row.entity_type][row.entity_name] = row.updated_at
        return map
    }, [overrides])

    const items = useMemo(() => {
        const seen = new Set<string>()
        const base = [...(lists[type] ?? [])]
        const extras = Object.keys(overrideMap[type])
            .filter((name) => !base.some((item) => item.name === name))
            .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
            .map((name) => ({ name }) as ToolListEntry)
        const keyword = search.trim().toLowerCase()
        return [...base, ...extras].filter((item) => {
            if (!item.name || seen.has(item.name)) return false
            seen.add(item.name)
            if (keyword && !item.name.toLowerCase().includes(keyword)) return false
            const covered = Boolean(overrideMap[type][item.name])
            if (source === 'covered') return covered
            if (source === 'default') return !covered
            return true
        })
    }, [lists, type, search, source, overrideMap])

    async function open(typeValue: GameEntity, name: string) {
        setPicked(name)
        setDetail(null)
        setError(null)
        setLoading(true)
        try {
            const response = await fetch(`/api/game/info/${typeValue}/${encodeURIComponent(name)}`, { cache: 'no-store' })
            const body = (await response.json()) as InfoResponse
            if (!response.ok) throw new Error(body.error || `加载失败（HTTP ${response.status}）`)
            setDetail(body)
        } catch (e) {
            setError(e instanceof Error ? e.message : '加载失败')
        } finally {
            setLoading(false)
        }
    }

    function editHref(typeValue: GameEntity, name: string): string {
        const target = `/edit/entity-infos?entity=${encodeURIComponent(typeValue)}&name=${encodeURIComponent(name)}`
        return signedIn ? target : `/login?redirect=${encodeURIComponent(target)}`
    }

    return (
        <div className="wk-ei-browser">
            <div className="wk-ei-browser-toolbar wk-toolbar-card">
                <WkSegmented value={type} onChange={(next) => { setType(next); setPicked(null) }} ariaLabel="实体类型" options={TYPES} />
                <WkInput
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索实体名称"
                    aria-label="搜索实体名称"
                    style={{ flex: 1, minWidth: 140, maxWidth: 280 }}
                />
                <WkSegmented
                    value={source}
                    onChange={setSource}
                    ariaLabel="来源筛选"
                    options={[
                        { value: 'all', label: '全部' },
                        { value: 'covered', label: '已覆盖' },
                        { value: 'default', label: '默认' }
                    ]}
                />
                <span className="wk-meta">{items.length} 个</span>
            </div>

            {listErrors[type] && <p className="wk-meta">上游数据暂不可用：{listErrors[type]}</p>}

            {items.length === 0 ? (
                <div className="wk-empty wk-empty--card">
                    <p>没有匹配的{LABELS[type]}</p>
                    <p className="wk-meta">换个关键词或清除筛选</p>
                </div>
            ) : (
                <div className="wk-entity-grid">
                    {items.map((item) => {
                        const icon = icons[type][item.name]
                        const covered = Boolean(overrideMap[type][item.name])
                        return (
                            <button
                                key={item.name}
                                type="button"
                                className="wk-entity-card"
                                data-active={picked === item.name}
                                onClick={() => void open(type, item.name)}
                            >
                                <span className="wk-pcard-avatar" style={{ width: 40, height: 40 }}>
                                    {icon ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={icon} alt="" loading="lazy" />
                                    ) : (
                                        <Icon icon="mdi:cube-outline" className="wk-nav-icon" aria-hidden="true" />
                                    )}
                                </span>
                                <span className="wk-entity-card-main">
                                    <span className="wk-entity-card-name">{item.name}</span>
                                    <span className="wk-entity-card-meta">{metaOf(type, item) || LABELS[type]}</span>
                                </span>
                                {covered && <WkBadge tone="accent">已覆盖</WkBadge>}
                                <Icon icon="mdi:chevron-right" className="wk-nav-icon" aria-hidden="true" />
                            </button>
                        )
                    })}
                </div>
            )}

            <WkDialog
                open={picked !== null}
                onClose={() => setPicked(null)}
                title={
                    <span className="wk-ei-dialog-title">
                        {picked ?? ''}
                        {detail && (
                            <WkBadge tone={detail.source === 'workshop' ? 'accent' : 'default'}>
                                {detail.source === 'workshop' ? '工坊覆盖' : '上游默认'}
                            </WkBadge>
                        )}
                    </span>
                }
                width={760}
                footer={
                    <>
                        {picked && canEdit && (
                            <Link href={editHref(type, picked)} className="wk-btn wk-btn--primary wk-btn--sm">
                                {signedIn ? '去编辑' : '登录后编辑'}
                            </Link>
                        )}
                        <WkButton variant="quiet" size="sm" onClick={() => setPicked(null)}>
                            关闭
                        </WkButton>
                    </>
                }
            >
                {loading && <p className="wk-meta">加载中…</p>}
                {error && (
                    <div className="wk-ei-detail-error">
                        <p>{error}</p>
                        {picked && (
                            <WkButton size="sm" onClick={() => void open(type, picked)}>
                                重试
                            </WkButton>
                        )}
                    </div>
                )}
                {detail && !loading && <InfoView type={type} info={detail.info} />}
            </WkDialog>
        </div>
    )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="wk-ei-detail-section">
            <h3>{title}</h3>
            {children}
        </section>
    )
}

function SkillValueTable({
    values,
    damageTypes
}: {
    values: Array<[string, string, string, string?, string?]>
    damageTypes?: string[][]
}) {
    if (values.length === 0) return null
    return (
        <div className="wk-ei-table-wrap">
            <table className="wk-ei-table">
                <thead>
                    <tr>
                        <th>倍率</th>
                        <th>数值</th>
                        <th>属性</th>
                        <th>伤害类型</th>
                        <th>能量 / 偏谐</th>
                    </tr>
                </thead>
                <tbody>
                    {values.map((row, index) => (
                        <tr key={`${row[0]}-${index}`}>
                            <td>{row[0]}</td>
                            <td>{row[1]}</td>
                            <td>{row[2] || '—'}</td>
                            <td>{(damageTypes?.[index] ?? []).join('、') || '—'}</td>
                            <td>{[row[3], row[4]].filter(Boolean).join(' / ') || '—'}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

function InfoView({ type, info }: { type: GameEntity; info: unknown }) {
    if (!info || typeof info !== 'object') return <p className="wk-meta">没有可展示的数据</p>
    if (type === 'character') {
        const c = info as CharacterInfo
        return (
            <div className="wk-ei-detail">
                <div className="wk-ei-detail-chips">
                    <WkBadge>{c.rarity} 星</WkBadge>
                    {c.element && <WkBadge>{c.element}</WkBadge>}
                    {c.weaponType && <WkBadge>{c.weaponType}</WkBadge>}
                    {(c.tags ?? []).map((tag) => (
                        <span
                            key={tag.id || tag.name}
                            className="wk-badge"
                            style={tag.color ? { color: tag.color, borderColor: `${tag.color}55` } : undefined}
                            title={tag.desc || tag.name}
                        >
                            {tag.name}
                        </span>
                    ))}
                </div>
                <Section title="90 级基础属性">
                    <div className="wk-ei-detail-grid">
                        <div><span>生命</span><strong>{c.lv90BaseStats?.hp ?? '—'}</strong></div>
                        <div><span>攻击</span><strong>{c.lv90BaseStats?.atk ?? '—'}</strong></div>
                        <div><span>防御</span><strong>{c.lv90BaseStats?.def ?? '—'}</strong></div>
                        <div><span>谐度增幅</span><strong>{c.lv90BaseStats?.tuneBreakBoost ?? '—'}</strong></div>
                    </div>
                </Section>
                {(c.inherentSkills ?? []).length > 0 && (
                    <Section title="固有技能">
                        {c.inherentSkills.map((skill, i) => (
                            <div key={i} className="wk-ei-rich-block">
                                <strong>{skill.name}</strong>
                                <RichText text={skill.desc} numbers />
                            </div>
                        ))}
                    </Section>
                )}
                {(c.statNodes ?? []).length > 0 && (
                    <Section title="固有属性">
                        {c.statNodes.map((node, i) => (
                            <div key={i} className="wk-ei-rich-block">
                                <strong>{node.name}</strong>
                                <RichText text={node.desc} numbers />
                            </div>
                        ))}
                    </Section>
                )}
                {(c.skills ?? []).length > 0 && (
                    <Section title="技能">
                        {c.skills.map((skill, i) => (
                            <article key={`${skill.name}-${i}`} className="wk-ei-skill-card">
                                <div className="wk-ei-skill-head">
                                    <strong>{skill.name || skill.type}</strong>
                                    <span className="wk-meta">{skill.type}</span>
                                </div>
                                {skill.desc && <RichText text={skill.desc} numbers />}
                                <SkillValueTable values={skill.values} damageTypes={skill.damageTypes} />
                            </article>
                        ))}
                    </Section>
                )}
                {(c.chains ?? []).length > 0 && (
                    <Section title="共鸣链">
                        {c.chains.map((chain, i) => (
                            <div key={i} className="wk-ei-rich-block">
                                <strong>{i + 1} 链 · {chain.name}</strong>
                                <RichText text={chain.desc} numbers />
                            </div>
                        ))}
                    </Section>
                )}
            </div>
        )
    }
    if (type === 'weapon') {
        const w = info as WeaponInfo
        return (
            <div className="wk-ei-detail">
                <div className="wk-ei-detail-chips">
                    <WkBadge>{w.rarity} 星</WkBadge>
                    <WkBadge>{w.type}</WkBadge>
                </div>
                <Section title="基础属性">
                    <div className="wk-ei-detail-grid">
                        <div><span>90 级攻击</span><strong>{w.lv90BaseAtk ?? '—'}</strong></div>
                        <div><span>副属性</span><strong>{w.substat?.name} {w.substat?.value}</strong></div>
                    </div>
                </Section>
                <Section title="武器效果">
                    <div className="wk-ei-rich-block">
                        <strong>{w.effect?.name}</strong>
                        <RichText text={w.effect?.desc} numbers />
                    </div>
                </Section>
            </div>
        )
    }
    if (type === 'echo') {
        const e = info as EchoInfo
        return (
            <div className="wk-ei-detail">
                <div className="wk-ei-detail-chips">
                    <WkBadge>{e.cost}C</WkBadge>
                    {(e.groups ?? []).map((group) => <WkBadge key={group}>{group}</WkBadge>)}
                </div>
                <Section title="声骸技能">
                    <RichText text={e.skill?.desc} numbers />
                    <SkillValueTable
                        values={(e.skill?.values ?? []).map((row) => [row[0], row[1], row[2] ?? ''])}
                        damageTypes={e.skill?.damageTypes}
                    />
                </Section>
            </div>
        )
    }
    const set = info as EchoSetInfo
    return (
        <div className="wk-ei-detail">
            <Section title="套装效果">
                {Object.entries(set.bonuses ?? {}).map(([count, desc]) => (
                    <div key={count} className="wk-ei-rich-block">
                        <strong>{count}</strong>
                        <RichText text={desc} numbers />
                    </div>
                ))}
            </Section>
        </div>
    )
}
