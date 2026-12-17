import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import LoginForm from '@/components/wk/login-form'
import { WkContainer, WkRoot } from '@/design'
import { createClient, hasEnv } from '@/lib/supabase/server'

export const metadata: Metadata = { title: '登录' }

interface CorrectionGuide {
    kind: 'entity' | 'buff'
    title: string
    name: string
    detail: string
}

/** @desc 识别工具箱纠错深链：登录后要回到对应编辑页并打开该实体 */
function correctionFromRedirect(redirectTo: string): CorrectionGuide | null {
    if (!redirectTo.startsWith('/') || redirectTo.startsWith('//')) return null
    let url: URL
    try {
        url = new URL(redirectTo, 'http://workshop.local')
    } catch {
        return null
    }
    const isEntity = url.pathname === '/edit/entity-infos'
    const isBuff = url.pathname === '/edit/buff-sets'
    if (!isEntity && !isBuff) return null
    const name = (url.searchParams.get('name') ?? '').trim()
    const entity = (url.searchParams.get('entity') ?? '').trim()
    const entityLabel =
        entity === 'character'
            ? '角色'
            : entity === 'weapon'
              ? '武器'
              : entity === 'echo'
                ? '声骸'
                : entity === 'echo-set' || entity === 'set'
                  ? '套装'
                  : ''
    const title = isEntity ? '实体信息纠错' : 'Buff 集纠错'
    const detail = name
        ? `登录后会回到${title}页并打开「${name}」${entityLabel ? `（${entityLabel}）` : ''}。`
        : `登录后会回到${title}页。`
    return { kind: isEntity ? 'entity' : 'buff', title, name, detail }
}

export default async function LoginPage({
    searchParams
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const sp = await searchParams
    const error = typeof sp.error === 'string' ? sp.error : ''
    const redirectTo = typeof sp.redirect === 'string' ? sp.redirect : '/'
    const guide = correctionFromRedirect(redirectTo)

    if (hasEnv()) {
        const supabase = await createClient()
        const {
            data: { user }
        } = await supabase.auth.getUser()
        if (user) redirect(redirectTo.startsWith('/') && !redirectTo.startsWith('//') ? redirectTo : '/')
    }

    return (
        <WkRoot>
            <WkContainer>
                <div className="wk-login-wrap">
                    <header className="wk-login-head">
                        <span className="wk-login-logo" aria-hidden="true">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/favicon.svg" alt="" />
                        </span>
                        <h1 style={{ fontSize: 'var(--wk-t-page)' }}>{guide ? guide.title : '登录椰果工坊'}</h1>
                        {guide ? (
                            <p className="wk-login-guide">{guide.detail}</p>
                        ) : (
                            <p className="wk-meta">登录后上传、分享与管理工程</p>
                        )}
                    </header>

                    {guide && (
                        <div className="wk-correction-card" role="note">
                            <svg viewBox="0 0 24 24" className="wk-nav-icon" aria-hidden="true">
                                <path
                                    fill="currentColor"
                                    d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4.5a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8ZM10.8 10h2.4v7h-2.4v-7Z"
                                />
                            </svg>
                            <span>
                                来自椰果工具箱的纠错引导。登录成功后会自动重定向到对应的编辑页。
                            </span>
                        </div>
                    )}

                    <div className="wk-card wk-card-pad">
                        <LoginForm redirect={redirectTo} error={error} />
                    </div>
                    <p className="wk-meta wk-login-hint">登录后，可上传工程或对工坊数据进行纠错</p>
                </div>
            </WkContainer>
        </WkRoot>
    )
}
