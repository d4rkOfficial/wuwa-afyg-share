import '@/design/wk-overlay.css'
import '@/design/wk-plaza.css'
import Link from 'next/link'
import ProjectCard from '@/components/wk/project-card'
import ProjectFilters from '@/components/wk/project-filters'
import Pagination from '@/components/wk/pagination'
import SetupNotice from '@/components/setup-notice'
import AnnouncementBar from '@/components/wk/announcement-bar'
import { WkContainer, WkEmpty, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'
import { getLatestCharElements } from '@/lib/data/char-elements-latest'
import { getAvatarIcons, getCharacterPortraits } from '@/lib/data/avatar-icons'
import { LIST_COLUMNS } from '@/lib/project/query'
import { isExpiredProject } from '@/lib/utils/expiry'
import { formatCount } from '@/lib/utils/format'
import { getViewerLocks } from '@/lib/edit-locks'
import type { ProjectListItem, AnnouncementRow } from '@/lib/types/db'

export const dynamic = 'force-dynamic'

const PER_PAGE = 12

/** @desc 落地页入口图标用内联 SVG，避免图标库不可用时留下空白方块 */
function HeroIcon({ path }: { path: string }) {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d={path} />
        </svg>
    )
}

const HERO_ICONS = {
    upload: 'M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2v2h14v-2H5z',
    buff: 'M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm9 0h7v7h-7v-7z',
    substat: 'M4 5h3v3H4V5zm5 0h11v2H9V5zM4 10h3v3H4v-3zm5 0h11v2H9v-2zM4 15h3v3H4v-3zm5 0h11v2H9v-2z',
    entity: 'M6 3h12a2 2 0 0 1 2 2v16H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v14h12V5H6zm2 2h8v2H8V7zm0 4h8v2H8v-2z'
} as const


export default async function HomePage({
    searchParams
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const sp = await searchParams
    const q = typeof sp.q === 'string' ? sp.q.trim() : ''
    const sort = typeof sp.sort === 'string' && sp.sort === 'hot' ? 'hot' : 'latest'
    const characterParam = typeof sp.character === 'string' ? sp.character.trim() : ''
    // 角色属性表只取一次：既用于校验筛选参数，也直接传给卡片与筛选条（客户端不再自己取）
    const { elements: characterElements } = await getLatestCharElements()
    const character = Object.hasOwn(characterElements, characterParam) ? characterParam : ''
    const page = Math.max(1, parseInt(typeof sp.page === 'string' ? sp.page : '1', 10) || 1)

    if (!hasEnv()) return <SetupNotice />

    const supabase = await createClient()

    const from = (page - 1) * PER_PAGE
    let result
    if (q) {
        result = await supabase
            .rpc('search_projects', { p_q: q, p_character: character, p_sort: sort }, { count: 'exact' })
            .select(LIST_COLUMNS)
            .range(from, from + PER_PAGE - 1)
    } else {
        let query = supabase
            .from('projects')
            .select(LIST_COLUMNS, { count: 'exact' })
            .eq('published', true)
            .not('author_id', 'is', null)
        if (character) query = query.contains('team_preview', { names: [character] })
        query = query.order(sort === 'hot' ? 'clone_count' : 'created_at', { ascending: false })
        result = await query.range(from, from + PER_PAGE - 1)
    }
    const { data, count, error } = result
    const items = ((data ?? []) as ProjectListItem[]).filter((project) => !isExpiredProject(project.expires_at, project.author_name))
    const totalPages = Math.max(1, Math.ceil((count ?? 0) / PER_PAGE))

    const [{ data: announcementRows }, charIcons, viewer, portraitMaps] = await Promise.all([
        supabase.from('announcements').select('id, title, content, created_at').order('created_at', { ascending: false }),
        getAvatarIcons(),
        getViewerLocks(),
        getCharacterPortraits()
    ])
    const portraits = portraitMaps ?? {}
    const preferredPortraits = ['守岸人', '今汐', '长离', '椿', '散华', '吟霖', '珂莱塔', '菲比', '布兰特', '赞妮']
        .map((name) => ({ name, url: portraits[name] }))
        .filter((item): item is { name: string; url: string } => Boolean(item.url))
    const remainingPortraits = Object.entries(portraits)
        .filter(([name, url]) => !!url && !preferredPortraits.some((item) => item.name === name))
        .map(([name, url]) => ({ name, url }))
    const heroArt = [...preferredPortraits, ...remainingPortraits].slice(0, 2)
    const leftArt = heroArt[0]?.url ?? '/hero-left.svg'
    const rightArt = heroArt[1]?.url ?? '/hero-right.svg'
    const announcements = (announcementRows ?? []) as AnnouncementRow[]
    // 访客没必要看一个「暂无公告」的空卡片占据首屏；管理员需要它作为发布入口
    const showAnnouncements = announcements.length > 0 || viewer.isAdmin

    const hasFilter = Boolean(q || character) || sort !== 'latest'

    // 空态文案与操作：先算清楚再渲染，避免 JSX 里堆四层三元
    const emptyTitle = hasFilter
        ? q
            ? `没有找到包含「${q}」的工程`
            : `没有找到队伍包含「${character}」的工程`
        : page > 1
          ? '这一页没有工程了'
          : '还没有人分享工程'
    const emptyHint = hasFilter
        ? '换个关键词或清除筛选试试'
        : page > 1
          ? '返回第一页看看最新的工程'
          : '去工具箱导出工程 JSON，做第一个分享者'
    const emptyAction = hasFilter ? (
        <Link href="/" className="wk-btn wk-btn--sm">
            清除筛选
        </Link>
    ) : page > 1 ? (
        <Link href="/" className="wk-btn wk-btn--sm">
            回到第一页
        </Link>
    ) : (
        <Link href={viewer.signedIn ? '/upload' : '/login?redirect=/upload'} className="wk-btn wk-btn--sm wk-btn--primary">
            上传工程
        </Link>
    )

    return (
        <WkRoot>
            <section className="wk-home-hero" aria-label="椰果工坊">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="wk-hero-art wk-hero-art--left" src={leftArt} alt="" aria-hidden="true" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="wk-hero-art wk-hero-art--right" src={rightArt} alt="" aria-hidden="true" />
                <div className="wk-hero-fade" aria-hidden="true" />
                <div className="wk-hero-content">
                    <span className="wk-hero-kicker">《鸣潮》排轴拉表工程与共享数据</span>
                    <h1 className="wk-hero-title">椰果工坊</h1>
                    <p className="wk-hero-sub">分享、浏览和克隆拉表排轴工程，同步全站 Buff 与词条数据。</p>
                    <div className="wk-hero-actions">
                        <Link href={viewer.signedIn ? '/upload' : '/login?redirect=/upload'} className="wk-hero-action">
                            <span className="wk-hero-action-icon">
                                <HeroIcon path={HERO_ICONS.upload} />
                            </span>
                            上传工程
                        </Link>
                        <Link href="/buff-sets" className="wk-hero-action">
                            <span className="wk-hero-action-icon">
                                <HeroIcon path={HERO_ICONS.buff} />
                            </span>
                            Buff 集
                        </Link>
                        <Link href="/substat-sets" className="wk-hero-action">
                            <span className="wk-hero-action-icon">
                                <HeroIcon path={HERO_ICONS.substat} />
                            </span>
                            词条集
                        </Link>
                        <Link href="/entity-infos" className="wk-hero-action">
                            <span className="wk-hero-action-icon">
                                <HeroIcon path={HERO_ICONS.entity} />
                            </span>
                            实体信息
                        </Link>
                    </div>
                    <Link href="#plaza" className="wk-hero-plaza-link">
                        工程广场 · {formatCount(count ?? 0)} 个工程
                        <HeroIcon path="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6 1.4-1.4z" />
                    </Link>
                </div>
            </section>

            <WkContainer className="wk-plaza-section">
                <div id="plaza" style={{ display: 'grid', gap: 12 }}>
                    <header className="wk-section-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ fontSize: 'var(--wk-t-sec)' }}>工程广场</h2>
                        <span className="wk-meta">共 {formatCount(count ?? 0)} 个工程</span>
                    </header>
                </div>

                {showAnnouncements && (
                    <div style={{ marginTop: 16 }}>
                        <AnnouncementBar announcements={announcements} isAdmin={viewer.isAdmin} />
                    </div>
                )}

                <div style={{ marginTop: 16 }}>
                    <ProjectFilters q={q} sort={sort} character={character} elements={characterElements} />
                </div>

                {error ? (
                    <WkEmpty title="加载失败" hint={error.message} />
                ) : items.length === 0 ? (
                    <WkEmpty title={emptyTitle} hint={emptyHint} action={emptyAction} />
                ) : (
                    <>
                        <div className="wk-result-row">
                            <span>
                                共 {formatCount(count ?? 0)} 个结果
                                {q ? ` · 关键词「${q}」` : ''}
                                {character ? ` · 含角色「${character}」` : ''}
                                {sort === 'hot' ? ' · 按最热' : ''}
                            </span>
                        </div>
                        <div className="wk-grid-cards">
                            {items.map((project) => (
                                <ProjectCard key={project.id} project={project} icons={charIcons} elements={characterElements} />
                            ))}
                        </div>
                        <Pagination page={page} totalPages={totalPages} q={q} sort={sort} character={character} />
                    </>
                )}
            </WkContainer>
        </WkRoot>
    )
}
