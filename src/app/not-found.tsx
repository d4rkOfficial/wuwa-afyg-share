import Link from 'next/link'
import { Icon } from '@iconify/react'
import { WkContainer, WkRoot } from '@/design'

export default function NotFound() {
    return (
        <WkRoot>
            <WkContainer>
                <div className="wk-empty wk-empty--card" style={{ marginTop: 24 }}>
                    <span className="wk-login-logo" aria-hidden="true">
                        <Icon icon="mdi:link-variant-off" />
                    </span>
                    <p style={{ color: 'var(--wk-fg)', fontSize: 'var(--wk-t-lead)' }}>分享已失效或不存在</p>
                    <p className="wk-meta">该分享链接可能已过期、被作者删除或从未存在。</p>
                    <Link href="/" className="wk-btn wk-btn--primary wk-btn--sm">
                        返回主页
                    </Link>
                </div>
            </WkContainer>
        </WkRoot>
    )
}
