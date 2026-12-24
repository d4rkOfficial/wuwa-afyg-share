// ── nanoka 抓取 ───────────────────────────────────────────────────────────
// fetchData：拉取随版本变化的 `ww/{version}/` 下文件（列表、sonata 等）。
// fetchZhData：拉取中文详情 `ww/{version}/zh/...`。
// fetchDetailPair：中文详情（计算基准）+ 目标语言详情（翻译数据），语言不存在时回退中文。

import { getDataBase, getWWVersion, ZH_DATA_BASE, ensureVersion } from './consts'
import { UpstreamHttpError, UpstreamNotFoundError } from '@/lib/upstream/errors'

const fetchJson = async <T>(url: string): Promise<T> => {
    const res = await fetch(url)
    if (!res.ok) {
        if (res.status === 404) throw new UpstreamNotFoundError(`HTTP 404: ${url}`)
        throw new UpstreamHttpError(res.status, url)
    }
    return res.json()
}

export const fetchData = async <T>(path: string): Promise<T> => {
    await ensureVersion()
    return fetchJson<T>(getDataBase() + path)
}

export const fetchZhData = async <T>(path: string, version: string): Promise<T> =>
    fetchJson<T>(`${ZH_DATA_BASE}/${version}/zh${path}`)

export interface DetailPair<T> {
    /** @desc 中文详情：所有数值与结构计算都以它为准 */
    base: T
    /** @desc 目标语言详情：仅用于覆盖展示文本；回退中文时与 base 相同 */
    localized: T
    /** @desc 实际生效的语言（目标语言不可用时为 zh） */
    lang: string
}

/** @desc 同时拉中文与目标语言详情；目标语言目录 / 文件 404 时回退中文 */
export const fetchDetailPair = async <T>(path: string, lang?: string): Promise<DetailPair<T>> => {
    await ensureVersion()
    const version = getWWVersion()
    const target = lang && lang !== 'zh' ? lang : 'zh'
    const [base, localized] = await Promise.all([
        fetchZhData<T>(path, version),
        target === 'zh'
            ? Promise.resolve<T | null>(null)
            : fetchJson<T>(`${ZH_DATA_BASE}/${version}/${target}${path}`).catch(() => null)
    ])
    return localized ? { base, localized, lang: target } : { base, localized: base, lang: 'zh' }
}
