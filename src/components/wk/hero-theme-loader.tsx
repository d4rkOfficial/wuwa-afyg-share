'use client'

// 全站主题加载：进入网站先读 localStorage 的角色主题色；过期或缺省时按当前小时
// 哈希选两个角色、从立绘提取主题色，写入缓存并通知首页立绘组件换人。
import { useEffect } from 'react'
import {
    applyHeroPalette,
    clampVivid,
    extractColorFromUrl,
    HERO_ROTATE_MS,
    hourBucket,
    listHeroCharacters,
    notifyHeroTheme,
    pickHeroCharacters,
    readHeroCache,
    writeHeroCache
} from '@/lib/utils/hero-theme'

async function fetchCharacters() {
    try {
        const response = await fetch('/api/game/batch-images?entity=character-portrait', { cache: 'no-store' })
        if (!response.ok) return listHeroCharacters({})
        const data = (await response.json()) as { images?: { 'character-portrait'?: Record<string, string> } }
        return listHeroCharacters(data.images?.['character-portrait'] ?? {})
    } catch {
        return listHeroCharacters({})
    }
}

const FALLBACK_LEFT = clampVivid({ h: 180, s: 0.62, l: 0.52 })
const FALLBACK_RIGHT = clampVivid({ h: 220, s: 0.7, l: 0.55 })
// 与 CSS 隐藏左立绘的断点一致：只展示右立绘时，右立绘颜色为主色、左立绘为辅色
const SINGLE_ART_QUERY = '(max-width: 767px)'

const showsSingleArt = (): boolean =>
    typeof window !== 'undefined' && window.matchMedia(SINGLE_ART_QUERY).matches

export default function HeroThemeLoader() {
    useEffect(() => {
        let cancelled = false
        let timer: ReturnType<typeof setTimeout> | undefined

        let inFlight = false

        const schedule = (delay: number) => {
            if (timer) clearTimeout(timer)
            timer = setTimeout(() => void run(), Math.max(1000, delay))
        }

        const applyPicks = (picks: Array<{ name: string; url: string; color: Parameters<typeof applyHeroPalette>[0] }>) => {
            if (picks.length < 2) return
            if (showsSingleArt()) applyHeroPalette(picks[1].color, picks[0].color)
            else applyHeroPalette(picks[0].color, picks[1].color)
            notifyHeroTheme(picks)
        }

        const applyFallback = () => {
            if (showsSingleArt()) applyHeroPalette(FALLBACK_RIGHT, FALLBACK_LEFT)
            else applyHeroPalette(FALLBACK_LEFT, FALLBACK_RIGHT)
        }

        const run = async () => {
            if (inFlight) return
            inFlight = true
            try {
                const cached = readHeroCache()
                if (cached && cached.expiresAt > Date.now() && !cancelled) {
                    applyPicks(cached.picks)
                    schedule(cached.expiresAt - Date.now() + 1000)
                    return
                }
                // 距上次更换超过 1 小时才换人；加载期间先用旧配色或占位配色
                if (cached) applyPicks(cached.picks)
                else applyFallback()
                const characters = await fetchCharacters()
                if (cancelled) return
                const changedAt = Date.now()
                const hour = hourBucket(changedAt)
                const picks = pickHeroCharacters(characters, hour)
                const [first, second] = await Promise.all([
                    extractColorFromUrl(picks[0].url, picks[0].name),
                    extractColorFromUrl(picks[1].url, picks[1].name)
                ])
                if (cancelled) return
                const cache = {
                    hour,
                    changedAt,
                    expiresAt: changedAt + HERO_ROTATE_MS,
                    picks: [
                        { ...picks[0], color: first },
                        { ...picks[1], color: second }
                    ]
                }
                writeHeroCache(cache)
                applyPicks(cache.picks)
                schedule(cache.expiresAt - Date.now() + 1000)
            } finally {
                inFlight = false
            }
        }

        const onViewportChange = () => {
            const cached = readHeroCache()
            if (cached && cached.expiresAt > Date.now()) applyPicks(cached.picks)
            else applyFallback()
        }

        const onVisibility = () => {
            if (document.visibilityState !== 'visible') return
            const cached = readHeroCache()
            if (!cached || cached.expiresAt <= Date.now()) void run()
        }

        const mq = window.matchMedia(SINGLE_ART_QUERY)
        void run()
        mq.addEventListener('change', onViewportChange)
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
            cancelled = true
            if (timer) clearTimeout(timer)
            mq.removeEventListener('change', onViewportChange)
            document.removeEventListener('visibilitychange', onVisibility)
        }
    }, [])

    return null
}
