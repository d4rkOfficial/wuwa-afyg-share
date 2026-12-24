// ── nanoka 上游常量与版本管理 ───────────────────────────────────────────
// 仅由 nanoka 适配器使用；base URL 与版本解析都封装在此，不被应用其他层感知。
// 服务端没有 localStorage：版本缓存只写浏览器端，服务端保留进程内版本。

import type { NanokaManifest } from './types'
import { UpstreamHttpError, UpstreamNotFoundError } from '@/lib/upstream/errors'

export const NANOKA_BASE = 'https://static.nanoka.cc'
export const ZH_DATA_BASE = `${NANOKA_BASE}/ww`
export const ASSET_BASE = `${NANOKA_BASE}/assets/ww`

const VERSION_KEY = 'wuwa-afyg:ww-version'
const FALLBACK_WW_VERSION = '3.5'

const isBrowser = typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'

/** @desc 浏览器端读取上次使用的版本；服务端或隐私模式下返回 null */
function readCachedVersion(): string | null {
    if (!isBrowser) return null
    try {
        return window.localStorage.getItem(VERSION_KEY)
    } catch {
        return null
    }
}

/** @desc 浏览器端写回版本；失败（配额 / 安全限制）时只保留进程内版本 */
function writeCachedVersion(version: string): void {
    if (!isBrowser) return
    try {
        window.localStorage.setItem(VERSION_KEY, version)
    } catch {
        // 忽略存储失败
    }
}

let _wwVersion = readCachedVersion() ?? FALLBACK_WW_VERSION

export function getWWVersion() {
    return _wwVersion
}

export function getDataBase() {
    return `${NANOKA_BASE}/ww/${_wwVersion}`
}

let _versionPromise: Promise<void> | null = null

export function resetVersionPromise() {
    _versionPromise = null
}

/** @desc 拉一次 manifest 并把最新版本写进进程内缓存；失败时沿用当前版本 */
export async function ensureVersion() {
    if (!_versionPromise) {
        _versionPromise = (async () => {
            try {
                const ctrl = new AbortController()
                const timer = setTimeout(() => ctrl.abort(), 5000)
                const res = await fetch(`${NANOKA_BASE}/manifest.json`, { signal: ctrl.signal })
                clearTimeout(timer)
                const text = await res.text()
                if (text) {
                    const parsed: NanokaManifest | string = JSON.parse(text)
                    _wwVersion = typeof parsed === 'string' ? parsed : (parsed.ww?.latest ?? _wwVersion)
                    writeCachedVersion(_wwVersion)
                }
            } catch {
                // 保留当前版本
            }
        })()
    }
    return _versionPromise
}

// ── manifest ──

export async function fetchManifest(): Promise<NanokaManifest> {
    const res = await fetch(`${NANOKA_BASE}/manifest.json`)
    if (!res.ok) {
        if (res.status === 404) throw new UpstreamNotFoundError(`HTTP 404: ${NANOKA_BASE}/manifest.json`)
        throw new UpstreamHttpError(res.status, `${NANOKA_BASE}/manifest.json`)
    }
    return res.json()
}

export async function fetchLatestVersion(): Promise<string> {
    const manifest = await fetchManifest()
    return manifest.ww?.latest ?? _wwVersion
}

export async function fetchAvailableVersions(): Promise<string[]> {
    const manifest = await fetchManifest()
    return manifest.ww?.available ?? ['3.5']
}
