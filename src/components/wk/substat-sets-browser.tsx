'use client'

// 标准词条集展示：搜索角色 + 星级分类小标题瀑布流；详情在弹窗中查看，再进入单角色编辑页。
import { useMemo, useState } from 'react'
import Link from 'next/link'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkButton, WkDialog, WkInput } from '@/design'
import { createDefaultEchoPlan, validateEchoPlan } from '@/lib/utils/echo-plan'
import type { EchoStatValue, StandardSubstatSetRow } from '@/lib/types/db'
import type { ToolListEntry } from '@/lib/upstream'

function statText(stat: EchoStatValue | null | undefined): string {
    if (!stat) return '—'
    return `${stat.type} ${stat.value}${stat.unit ?? ''}`
}

function starLabel(star?: number): string {
    return star ? `${star} 星角色` : '其他角色'
}

export default function SubstatSetsBrowser({
    rows,
    characters,
    icons = {},
    canEdit,
    signedIn
}: {
    rows: StandardSubstatSetRow[]
    characters: ToolListEntry[]
    icons?: Record<string, string>
    canEdit: boolean
    signedIn: boolean
}) {
    const [search, setSearch] = useState('')
    const [picked, setPicked] = useState<string | null>(null)
    const defaultPlan = useMemo(() => createDefaultEchoPlan(), [])

    const rowMap = useMemo(() => new Map(rows.map((row) => [row.character_name, row])), [rows])

    const entries = useMemo(() => {
        const map = new Map<string, ToolListEntry>()
        for (const entry of characters) {
            const name = entry.name?.trim()
            if (!name) continue
            map.set(name, entry)
        }
        return [...map.values()].sort((a, b) => {
            const diff = (b.star ?? 0) - (a.star ?? 0)
            return diff !== 0 ? diff : a.name.localeCompare(b.name, 'zh-Hans-CN')
        })
    }, [characters])

    const keyword = search.trim().toLowerCase()
    const visible = useMemo(
        () => entries.filter((entry) => !keyword || entry.name.toLowerCase().includes(keyword)),
        [entries, keyword]
    )

    const groups = useMemo(() => {
        const map = new Map<number, ToolListEntry[]>()
        for (const entry of visible) {
            const key = entry.star ?? 0
            const list = map.get(key) ?? []
            list.push(entry)
            map.set(key, list)
        }
        return [...map.entries()].sort((a, b) => b[0] - a[0])
    }, [visible])

    const pickedEntry = picked ? entries.find((entry) => entry.name === picked) ?? null : null
    const pickedRow = picked ? rowMap.get(picked) : undefined
    const pickedPlan = pickedRow?.plan ?? defaultPlan
    const pickedMeta = pickedEntry
        ? [pickedEntry.star ? `${pickedEntry.star} 星` : '', pickedEntry.element ?? '', pickedEntry.weaponType ?? '']
              .filter(Boolean)
              .join(' · ')
        : ''

    function editHref(name: string): string {
        const target = `/edit/substat-sets?name=${encodeURIComponent(name)}`
        return signedIn ? target : `/login?redirect=${encodeURIComponent(target)}`
    }

    function renderCard(entry: ToolListEntry) {
        const icon = icons[entry.name]
        return (
            <button
                key={entry.name}
                type="button"
                className="wk-waterfall-card"
                onClick={() => setPicked(entry.name)}
            >
                <span className="wk-wc-head">
                    <span className="wk-wc-avatar">
                        {icon ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={icon} alt="" loading="lazy" />
                        ) : (
                            entry.name.slice(0, 1)
                        )}
                    </span>
                    <span className="wk-wc-title">
                        <strong>{entry.name}</strong>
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
                        placeholder="搜索角色"
                        aria-label="搜索角色"
                    />
                </label>
            </div>

            {visible.length === 0 ? (
                <div className="wk-display-empty">没有匹配的角色</div>
            ) : (
                <div className="wk-display-groups">
                    {groups.map(([star, items]) => (
                        <section className="wk-display-group" key={star}>
                            <div className="wk-display-group-head">
                                <h2 className="wk-display-group-title">{starLabel(star || undefined)}</h2>
                            </div>
                            <div className="wk-masonry">{items.map(renderCard)}</div>
                        </section>
                    ))}
                </div>
            )}

            <WkDialog
                open={Boolean(pickedEntry)}
                onClose={() => setPicked(null)}
                width={760}
                title={pickedEntry ? `${pickedEntry.name} · 标准词条集` : ''}
                footer={
                    <>
                        {pickedEntry && canEdit && (
                            <Link
                                href={editHref(pickedEntry.name)}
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
                {pickedEntry && (
                    <div className="wk-detail-list">
                        {pickedMeta && <p className="wk-detail-line">{pickedMeta}</p>}
                        {!validateEchoPlan(pickedPlan).ok && <p className="wk-display-error">方案待补全</p>}
                        {pickedPlan.slots.map((slot, index) => (
                            <div className="wk-detail-slot" key={index}>
                                <div className="wk-detail-slot-head">
                                    <span className="wk-detail-slot-title">
                                        {index + 1} 号位 · Cost {slot.cost}
                                    </span>
                                </div>
                                <p className="wk-detail-line">
                                    主词条：{statText(slot.mainStat)}
                                    {slot.secondMainStat ? ` · 副主词条：${statText(slot.secondMainStat)}` : ''}
                                </p>
                                <div className="wk-detail-chips">
                                    {slot.substats.map((sub, subIndex) => (
                                        <span className="wk-detail-chip" key={`${sub.type}-${subIndex}`}>
                                            {sub.type} {sub.value}
                                            {sub.unit ?? ''}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </WkDialog>
        </>
    )
}
