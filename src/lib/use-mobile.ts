'use client'

// 窄屏判断：手机竖屏、手机横屏（高度不足）与平板窄窗口都按手机处理。
// 只看宽度会漏掉横屏手机与矮窗口，所以同时判断可见高度。
// SSR 首帧一律按桌面渲染（false），挂载后再按 matchMedia 校正，避免水合不一致。
import { useEffect, useState } from 'react'

const QUERY = '(max-width: 767px), (max-height: 620px)'

export function useIsMobile(): boolean {
    const [mobile, setMobile] = useState(false)
    useEffect(() => {
        const mq = window.matchMedia(QUERY)
        const update = () => setMobile(mq.matches)
        update()
        mq.addEventListener('change', update)
        return () => mq.removeEventListener('change', update)
    }, [])
    return mobile
}

// 编辑台工具栏：宽度 900 以下或可见高度 620 以下都收起为弹窗，避免顶部栏吃掉编辑区高度。
const COMPACT_QUERY = '(max-width: 900px), (max-height: 620px)'

export function useCompactViewport(): boolean {
    const [compact, setCompact] = useState(false)
    useEffect(() => {
        const mq = window.matchMedia(COMPACT_QUERY)
        const update = () => setCompact(mq.matches)
        update()
        mq.addEventListener('change', update)
        return () => mq.removeEventListener('change', update)
    }, [])
    return compact
}
