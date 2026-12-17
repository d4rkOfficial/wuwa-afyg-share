'use client'

// 首页左右立绘：服务端给同一小时的初始选择；挂载后优先读 localStorage 缓存，
// 收到全站主题加载器的换人通知时同步更新。
import { useEffect, useState } from 'react'
import {
    HERO_CACHE_KEY,
    HERO_THEME_EVENT,
    readHeroCache,
    type HeroCharacter,
    type HeroThemeCache
} from '@/lib/utils/hero-theme'

export default function HeroArt({ initialPicks }: { initialPicks: HeroCharacter[] }) {
    const [picks, setPicks] = useState<HeroCharacter[]>(initialPicks)
    const [failed, setFailed] = useState<Record<string, boolean>>({})

    useEffect(() => {
        const applyPicks = (next: HeroThemeCache['picks']) => {
            if (next.length >= 2) setPicks(next.slice(0, 2).map(({ name, url }) => ({ name, url })))
        }
        const cached = readHeroCache()
        if (cached && cached.expiresAt > Date.now()) applyPicks(cached.picks)
        const onTheme = (event: Event) => {
            const detail = (event as CustomEvent<{ picks?: HeroThemeCache['picks'] }>).detail
            if (detail?.picks) applyPicks(detail.picks)
        }
        const onStorage = (event: StorageEvent) => {
            if (event.key !== HERO_CACHE_KEY) return
            const next = readHeroCache()
            if (next && next.expiresAt > Date.now()) applyPicks(next.picks)
        }
        window.addEventListener(HERO_THEME_EVENT, onTheme)
        window.addEventListener('storage', onStorage)
        return () => {
            window.removeEventListener(HERO_THEME_EVENT, onTheme)
            window.removeEventListener('storage', onStorage)
        }
    }, [])

    const left = picks[0]?.url ?? '/hero-left.svg'
    const right = picks[1]?.url ?? '/hero-right.svg'
    const leftSrc = failed[left] ? '/hero-left.svg' : left
    const rightSrc = failed[right] ? '/hero-right.svg' : right

    return (
        <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                className="wk-hero-art wk-hero-art--left"
                src={leftSrc}
                alt=""
                aria-hidden="true"
                onError={() => setFailed((prev) => ({ ...prev, [left]: true }))}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                className="wk-hero-art wk-hero-art--right"
                src={rightSrc}
                alt=""
                aria-hidden="true"
                onError={() => setFailed((prev) => ({ ...prev, [right]: true }))}
            />
        </>
    )
}
