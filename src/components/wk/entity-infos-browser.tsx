'use client'

// 实体信息展示：搜索 + 类型分类小标题瀑布流；详情在弹窗中查看，再从弹窗进入单实体编辑页。
import { useMemo, useState } from 'react'
import Link from 'next/link'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkBadge, WkButton, WkDialog, WkInput } from '@/design'
import RichText from '@/components/wk/rich-text'
import type { ToolListEntry } from '@/lib/upstream'
import type { GameEntity, CharacterInfo, WeaponInfo, EchoInfo, EchoSetInfo } from '@/lib/upstream/types'

const TYPE_ORDER: GameEntity[] = ['character', 'weapon', 'echo', 'echo-set']
const LABELS: Record<GameEntity, string> = { character: '角色', weapon: '武器', echo: '声骸', 'echo-set': '声骸套装' }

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

export default function EntityInfosBrowser({
    lists,
    listErrors,
    icons,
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
    const [search, setSearch] = useState('')
    const [picked, setPicked] = useState<{ type: GameEntity; name: string } | null>(null)
    const [detail, setDetail] = useState<InfoResponse | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const groups = useMemo(() => {
        const keyword = search.trim().toLowerCase()
        return TYPE_ORDER.map((type) => {
            const seen = new Set<string>()
            const items: ToolListEntry[] = []
            for (const item of lists[type] ?? []) {
                if (!item.name || seen.has(item.name)) continue
                seen.add(item.name)
                items.push(item)
            }
            const visible = items
                .filter((item) => !keyword || item.name.toLowerCase().includes(keyword))
                .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
            return { type, items: visible }
        })
    }, [lists, search])

    const visibleCount = groups.reduce((total, group) => total + group.items.length, 0)

    async function open(typeValue: GameEntity, name: string) {
        setPicked({ type: typeValue, name })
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

    const listErrorText = TYPE_ORDER.map((type) => listErrors[type]).find(Boolean)

    return (
        <div className="wk-ei-browser">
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

            {listErrorText && <p className="wk-meta">上游列表加载失败：{listErrorText}</p>}

            {visibleCount === 0 ? (
                <div className="wk-display-empty">没有匹配的实体</div>
            ) : (
                <div className="wk-display-groups">
                    {groups.map(({ type, items }) => {
                        if (items.length === 0) return null
                        return (
                            <section className="wk-display-group" key={type}>
                                <div className="wk-display-group-head">
                                    <h2 className="wk-display-group-title">{LABELS[type]}</h2>
                                </div>
                                <div className="wk-masonry">
                                    {items.map((item) => {
                                        const icon = icons[type]?.[item.name]
                                        return (
                                            <button
                                                key={item.name}
                                                type="button"
                                                className="wk-waterfall-card"
                                                onClick={() => void open(type, item.name)}
                                            >
                                                <span className="wk-wc-head">
                                                    <span className="wk-wc-avatar">
                                                        {icon ? (
                                                            // eslint-disable-next-line @next/next/no-img-element
                                                            <img src={icon} alt="" loading="lazy" />
                                                        ) : (
                                                            item.name.slice(0, 1)
                                                        )}
                                                    </span>
                                                    <span className="wk-wc-title">
                                                        <strong>{item.name}</strong>
                                                    </span>
                                                    <WkGlyph name="chevron-right" className="wk-wc-chevron" />
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </section>
                        )
                    })}
                </div>
            )}

            <WkDialog
                open={picked !== null}
                onClose={() => setPicked(null)}
                title={picked ? `${picked.name} · ${LABELS[picked.type]}` : ''}
                width={760}
                footer={
                    <>
                        {picked && canEdit && (
                            <Link href={editHref(picked.type, picked.name)} className="wk-btn wk-btn--primary wk-btn--sm">
                                编辑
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
                            <WkButton size="sm" onClick={() => void open(picked.type, picked.name)}>
                                重试
                            </WkButton>
                        )}
                    </div>
                )}
                {detail && !loading && (
                    <InfoView type={picked?.type ?? 'character'} info={detail.info} />
                )}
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
