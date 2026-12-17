// 首页主题与立绘：按小时哈希选两个角色，从立绘提取主题色并缓存到 localStorage。
// 服务端只用选择函数；颜色提取只在浏览器执行。
export interface HeroCharacter {
    name: string
    url: string
}

export interface VividColor {
    /** @desc 色相 0-360 */
    h: number
    /** @desc 饱和度 0-1 */
    s: number
    /** @desc 明度 0-1 */
    l: number
}

export interface HeroThemeCache {
    /** @desc 上次更换立绘时的时间戳（毫秒） */
    changedAt: number
    /** @desc 下次允许更换立绘的时间 = changedAt + 1 小时 */
    expiresAt: number
    /** @desc 选角时使用的当前小时桶，哈希里包含年月日 */
    hour: number
    picks: Array<HeroCharacter & { color: VividColor; flip: boolean }>
}

export interface HeroArtAnalysis {
    color: VividColor
    /** @desc 左侧立绘朝左或右侧立绘朝右时为 true，渲染时需要水平翻转 */
    flip: boolean
}

export const HERO_ROTATE_MS = 3_600_000
export const HERO_CACHE_KEY = 'wuwa-share:hero-theme:v3'
export const HERO_THEME_EVENT = 'wuwa:hero-theme'

const FALLBACK_CHARACTERS: HeroCharacter[] = [
    { name: 'hero-left', url: '/hero-left.svg' },
    { name: 'hero-right', url: '/hero-right.svg' }
]

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))
const normalizeHue = (hue: number): number => ((hue % 360) + 360) % 360

export const hourBucket = (now = Date.now()): number => Math.floor(now / 3_600_000)
export const hourExpiresAt = (hour: number): number => (hour + 1) * 3_600_000

/** @desc 时间哈希种子：年月日 + 小时（UTC，保证同一小时的服务端与浏览器结果一致） */
export const hourSeed = (hour: number): string => {
    const date = new Date(hour * 3_600_000)
    const pad = (value: number, length = 2): string => String(value).padStart(length, '0')
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}-${pad(date.getUTCHours())}`
}

export const hashString = (input: string): number => {
    let hash = 2166136261
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
    }
    return hash >>> 0
}

/** @desc 从立绘表得到稳定排序的角色列表（空表时退回本地占位立绘） */
export const listHeroCharacters = (portraits: Record<string, string>): HeroCharacter[] => {
    const list = Object.entries(portraits)
        .filter(([name, url]) => Boolean(name && url) && !/stay tuned/i.test(name))
        .map(([name, url]) => ({ name, url }))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    return list.length > 0 ? list : FALLBACK_CHARACTERS
}

/** @desc 时间哈希选两个不同角色：同一小时结果稳定，跨小时自动换人 */
export const pickHeroCharacters = (characters: HeroCharacter[], hour: number): HeroCharacter[] => {
    const list = characters.length > 0 ? characters : FALLBACK_CHARACTERS
    if (list.length === 1) return [list[0], { ...FALLBACK_CHARACTERS[1] }]
    const seed = hashString(`coconut-hero-${hourSeed(hour)}`)
    const first = seed % list.length
    const step = 1 + (hashString(`coconut-hero-step-${hourSeed(hour)}`) % (list.length - 1))
    const second = (first + step) % list.length
    return [list[first], list[second]]
}

export const clampVivid = (color: VividColor): VividColor => ({
    h: normalizeHue(Number.isFinite(color.h) ? color.h : 180),
    s: clamp(Number.isFinite(color.s) ? color.s : 0.7, 0.58, 0.84),
    l: clamp(Number.isFinite(color.l) ? color.l : 0.52, 0.44, 0.6)
})

export const fallbackVividColor = (name: string): VividColor => {
    const hash = hashString(name)
    return clampVivid({ h: hash % 360, s: 0.72, l: 0.52 })
}

const hsl = (color: VividColor, lightness: number, saturationScale = 1): string =>
    `hsl(${Math.round(color.h)} ${Math.round(clamp(color.s * saturationScale, 0.45, 0.88) * 100)}% ${Math.round(
        clamp(lightness, 0.18, 0.86) * 100
    )}%)`

const hslToRgb = (color: VividColor, lightness: number): [number, number, number] => {
    const h = normalizeHue(color.h) / 360
    const s = clamp(color.s, 0, 1)
    const l = clamp(lightness, 0, 1)
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    const channel = (t: number): number => {
        const v = ((t % 1) + 1) % 1
        if (v < 1 / 6) return p + (q - p) * 6 * v
        if (v < 1 / 2) return q
        if (v < 2 / 3) return p + (q - p) * (2 / 3 - v) * 6
        return p
    }
    return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)]
}

const relativeLuminance = (rgb: [number, number, number]): number => {
    const linear = (value: number): number =>
        value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
    return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2])
}

const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

const DARK_INK = '#0b1719'
const WHITE_INK = '#ffffff'

const solidForInk = (color: VividColor, ink: string): VividColor => {
    const inkLuminance = relativeLuminance(ink === WHITE_INK ? [1, 1, 1] : [0.043, 0.09, 0.098])
    for (let i = 0; i <= 40; i++) {
        const lightness = ink === WHITE_INK ? 0.5 - i * 0.01 : 0.46 + i * 0.01
        if (lightness < 0.16 || lightness > 0.86) break
        const luminance = relativeLuminance(hslToRgb(color, lightness))
        if (contrast(luminance, inkLuminance) >= 4.5) return { ...color, l: lightness }
    }
    return { ...color, l: ink === WHITE_INK ? 0.28 : 0.7 }
}

const luminanceOfInk = (ink: string): number =>
    relativeLuminance(ink === WHITE_INK ? [1, 1, 1] : [0.043, 0.09, 0.098])

const pickSolidPair = (primary: VividColor, secondary: VividColor): { ink: string; primary: VividColor; secondary: VividColor } => {
    for (const ink of [WHITE_INK, DARK_INK]) {
        const inkLuminance = luminanceOfInk(ink)
        const left = solidForInk(primary, ink)
        const right = solidForInk(secondary, ink)
        const fits =
            contrast(relativeLuminance(hslToRgb(left, left.l)), inkLuminance) >= 4.5 &&
            contrast(relativeLuminance(hslToRgb(right, right.l)), inkLuminance) >= 4.5
        if (fits) return { ink, primary: left, secondary: right }
    }
    return { ink: WHITE_INK, primary: solidForInk(primary, WHITE_INK), secondary: solidForInk(secondary, WHITE_INK) }
}

/** @desc 把提取出的主色和副色写到 :root 的主题变量（含亮色、暗色两套） */
export const applyHeroPalette = (primaryInput: VividColor, secondaryInput: VividColor): void => {
    if (typeof document === 'undefined') return
    const primary = clampVivid(primaryInput)
    const secondary = clampVivid(secondaryInput)
    const solid = pickSolidPair(primary, secondary)
    const root = document.documentElement.style
    root.setProperty('--spot-dark-accent', hsl(primary, 0.64))
    root.setProperty('--spot-dark-accent-text', hsl(primary, 0.78, 0.92))
    root.setProperty('--spot-dark-accent-solid', hsl(solid.primary, solid.primary.l))
    root.setProperty('--spot-dark-accent-2', hsl(solid.secondary, solid.secondary.l))
    root.setProperty('--spot-dark-accent-fg', solid.ink)
    root.setProperty('--spot-dark-focus', hsl(primary, 0.68))
    root.setProperty('--spot-dark-brand-1', hsl(primary, 0.72))
    root.setProperty('--spot-dark-brand-2', hsl(secondary, 0.56))

    root.setProperty('--spot-light-accent', hsl(primary, 0.42))
    root.setProperty('--spot-light-accent-text', hsl(primary, 0.32, 0.92))
    root.setProperty('--spot-light-accent-solid', hsl(solid.primary, solid.primary.l))
    root.setProperty('--spot-light-accent-2', hsl(solid.secondary, solid.secondary.l))
    root.setProperty('--spot-light-accent-fg', solid.ink)
    root.setProperty('--spot-light-focus', hsl(primary, 0.38))
    root.setProperty('--spot-light-brand-1', hsl(primary, 0.42))
    root.setProperty('--spot-light-brand-2', hsl(secondary, 0.32))
}

/** @desc 简化版主色提取：按色相分桶，用饱和度与明度加权后取最大桶 */
export const extractDominantColor = (image: HTMLImageElement): VividColor | null => {
    try {
        const width = 64
        const height = 64
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return null
        context.drawImage(image, 0, 0, width, height)
        const pixels = context.getImageData(0, 0, width, height).data
        const buckets = new Map<number, { weight: number; h: number; s: number; l: number }>()
        for (let i = 0; i < pixels.length; i += 4) {
            const alpha = pixels[i + 3] / 255
            if (alpha < 0.55) continue
            const r = pixels[i] / 255
            const g = pixels[i + 1] / 255
            const b = pixels[i + 2] / 255
            const max = Math.max(r, g, b)
            const min = Math.min(r, g, b)
            const l = (max + min) / 2
            if (l < 0.1 || l > 0.92) continue
            const delta = max - min
            if (delta < 0.06) continue
            const s = delta / (1 - Math.abs(2 * l - 1))
            if (s < 0.16) continue
            let h = 0
            if (max === r) h = ((g - b) / delta) % 6
            else if (max === g) h = (b - r) / delta + 2
            else h = (r - g) / delta + 4
            h = normalizeHue(h * 60)
            const weight = Math.pow(s, 1.25) * (0.45 + (1 - Math.abs(l - 0.52) * 2) * 0.55)
            const key = Math.floor(h / 12)
            const bucket = buckets.get(key) ?? { weight: 0, h: 0, s: 0, l: 0 }
            bucket.weight += weight
            bucket.h += h * weight
            bucket.s += s * weight
            bucket.l += l * weight
            buckets.set(key, bucket)
        }
        let best: { weight: number; h: number; s: number; l: number } | null = null
        for (const bucket of buckets.values()) {
            if (!best || bucket.weight > best.weight) best = bucket
        }
        if (!best || best.weight <= 0) return null
        return clampVivid({
            h: best.h / best.weight,
            s: best.s / best.weight,
            l: best.l / best.weight
        })
    } catch {
        // 画布被跨域图片污染时由调用方退回名字哈希色
        return null
    }
}

/** @desc 根据透明空白像素判断角色朝向：左侧立绘左边空白多则朝左，右侧同理 */
export const shouldMirrorHeroArt = (image: HTMLImageElement, side: 'left' | 'right'): boolean => {
    try {
        const width = 64
        const height = 64
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return false
        context.drawImage(image, 0, 0, width, height)
        const pixels = context.getImageData(0, 0, width, height).data
        let leftBlank = 0
        let rightBlank = 0
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const alpha = pixels[(y * width + x) * 4 + 3] / 255
                if (alpha >= 0.1) continue
                if (x < width / 2) leftBlank += 1
                else rightBlank += 1
            }
        }
        return side === 'left' ? leftBlank > rightBlank : rightBlank > leftBlank
    } catch {
        return false
    }
}

const loadHeroImage = async (url: string): Promise<HTMLImageElement> => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('image load failed'))
        image.src = url
    })
    return image
}

const FALLBACK_HERO_URLS = new Set(['/hero-left.svg', '/hero-right.svg'])

export const analyzeHeroArtFromUrl = async (
    url: string,
    fallbackName: string,
    side: 'left' | 'right'
): Promise<HeroArtAnalysis> => {
    if (typeof document === 'undefined') {
        return { color: fallbackVividColor(fallbackName), flip: false }
    }
    try {
        const image = await loadHeroImage(url)
        const color = extractDominantColor(image) ?? fallbackVividColor(fallbackName)
        const flip = FALLBACK_HERO_URLS.has(url) ? false : shouldMirrorHeroArt(image, side)
        return { color, flip }
    } catch {
        return { color: fallbackVividColor(fallbackName), flip: false }
    }
}

export const extractColorFromUrl = async (url: string, fallbackName: string): Promise<VividColor> => {
    if (typeof document === 'undefined') return fallbackVividColor(fallbackName)
    try {
        const image = new Image()
        image.crossOrigin = 'anonymous'
        image.decoding = 'async'
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve()
            image.onerror = () => reject(new Error('image load failed'))
            image.src = url
        })
        return extractDominantColor(image) ?? fallbackVividColor(fallbackName)
    } catch {
        return fallbackVividColor(fallbackName)
    }
}

const isVividColor = (value: unknown): value is VividColor => {
    if (!value || typeof value !== 'object') return false
    const color = value as Partial<VividColor>
    return (
        typeof color.h === 'number' &&
        Number.isFinite(color.h) &&
        typeof color.s === 'number' &&
        Number.isFinite(color.s) &&
        typeof color.l === 'number' &&
        Number.isFinite(color.l)
    )
}

export const readHeroCache = (): HeroThemeCache | null => {
    if (typeof window === 'undefined') return null
    try {
        const raw = window.localStorage.getItem(HERO_CACHE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw) as Partial<HeroThemeCache>
        if (
            typeof parsed.expiresAt !== 'number' ||
            typeof parsed.changedAt !== 'number' ||
            typeof parsed.hour !== 'number' ||
            !Array.isArray(parsed.picks) ||
            parsed.picks.length < 2
        ) {
            return null
        }
        const picks = parsed.picks
            .filter(
                (item): item is HeroCharacter & { color: VividColor; flip: boolean } =>
                    Boolean(item) &&
                    typeof item.name === 'string' &&
                    typeof item.url === 'string' &&
                    typeof item.flip === 'boolean' &&
                    isVividColor(item.color)
            )
            .slice(0, 2)
            .map((item) => ({ ...item, color: clampVivid(item.color) }))
        if (picks.length < 2) return null
        return { hour: parsed.hour, changedAt: parsed.changedAt, expiresAt: parsed.expiresAt, picks }
    } catch {
        return null
    }
}

export const writeHeroCache = (cache: HeroThemeCache): void => {
    if (typeof window === 'undefined') return
    try {
        window.localStorage.setItem(HERO_CACHE_KEY, JSON.stringify(cache))
    } catch {
        /* 隐私模式下忽略缓存失败 */
    }
}

export const notifyHeroTheme = (picks: HeroThemeCache['picks']): void => {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent(HERO_THEME_EVENT, { detail: { picks } }))
}
