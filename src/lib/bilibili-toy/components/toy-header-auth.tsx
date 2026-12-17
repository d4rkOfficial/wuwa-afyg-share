'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Icon } from '@iconify/react'
import { getToyIdentity, type ToyIdentity } from '@/lib/bilibili-toy/toy-auth'

/**
 * @desc header 认证区（B站 Toy 身份感知）：
 *   有 B站 身份 → 头像进入个人主页；无身份 → 登录入口。
 */
export default function ToyHeaderAuth() {
    const [identity, setIdentity] = useState<ToyIdentity | null>(null)

    useEffect(() => {
        const update = () => setIdentity(getToyIdentity())
        update()
        window.addEventListener('hashchange', update)
        return () => window.removeEventListener('hashchange', update)
    }, [])

    if (identity) {
        return (
            <Link href="/me" title={`B站 身份：${identity.nickname}（进入个人主页）`} aria-label="我的" className="wk-toplink">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={identity.avatar} alt="" referrerPolicy="no-referrer" className="wk-toplink-avatar" />
                <span className="wk-toplink-label">我的</span>
            </Link>
        )
    }

    return (
        <Link href="/login" className="wk-toplink" aria-label="登录" title="登录">
            <Icon icon="mdi:login-variant" className="wk-nav-icon" aria-hidden="true" />
            <span className="wk-toplink-label">登录</span>
        </Link>
    )
}
