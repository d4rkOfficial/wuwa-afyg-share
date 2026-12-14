'use client'

// 窄屏判定（≤767px）：自定义下拉在窄屏改成底部弹窗，避免浮层被裁切 / 点不到。
// SSR 首帧一律按桌面渲染（false），挂载后再按 matchMedia 校正，避免水合不一致。
import { useEffect, useState } from 'react'

const QUERY = '(max-width: 767px)'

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
