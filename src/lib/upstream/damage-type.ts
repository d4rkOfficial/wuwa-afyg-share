// ── 伤害类型推导（纯函数） ───────────────────────────────────────────────
// 迁移自 wuwa-afyg-tool 的 src/lib/calc/skill-infer.ts 与 src/lib/calc/utils.ts
// 的 inferDamageTypes：只读输入文案与倍率行名，不读网络、不读 store。
//
// 规则优先级（高 → 低）：
// | 序 | 规则 |
// | -- | ---- |
// | 1 | 技能富文本「视为 / 为 XX 伤害」；「同时视为 / 同时为」在原文案之外追加类型 |
// | 2 | 倍率名前缀（普攻· / 重击· / 空中攻击 / 闪避反击 / 共鸣技能·…） |
// | 3 | 技能类型兜底；常态攻击按命中名是否含「重击」分重击 / 普攻 |
// | 4 | 无法判断归「其它类型伤害」 |
//
// 角色推导的 siblings 取同一技能节点的全部倍率行名；声骸推导的 siblings 为空。

/** @desc 规则2 的「视为 / 视作 / 算作 / 计为 / 为 XX 伤害」句式 */
const VIEW_AS_SOURCE =
    '(视为|视作|算作|计为|为)【?((?:[^，。；、！？,.\\s【】]{1,4}效应)|普攻|重击|共鸣技能|共鸣解放|声骸技能|变奏技能|延奏技能|协同攻击)(?:】)?伤害'

/** @desc 句界：只用句号/分号/换行；感叹号与问号可能出现在技能名内 */
const SENTENCE_SEPARATORS = /[。；;\n]/
const CLAUSE_SEPARATORS = /[。；;，,、！!？?\n]/

/** @desc 规则1：倍率名里的类型前缀（空中攻击 / 闪避反击属普攻体系） */
const NAME_PREFIX_TYPES: Array<[string, string]> = [
    ['普攻·', '普攻伤害'],
    ['重击·', '重击伤害'],
    ['空中攻击', '普攻伤害'],
    ['闪避反击', '普攻伤害'],
    ['共鸣技能·', '共鸣技能伤害'],
    ['共鸣解放·', '共鸣解放伤害'],
    ['变奏技能·', '变奏技能伤害'],
    ['延奏技能·', '延奏技能伤害']
]

const CN_DIGITS: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9
}

/**
 * @desc 富文本标签词法：只认字母开头的标签名。
 * 上游正文里的 `<` 是数学符号（如「当前【流光】<50%」），按「`<` 到下一个 `>`」剥标签会把正文吃掉。
 */
const richTagRe = (): RegExp => /<(\/?)([a-zA-Z][\w-]*)([^<>]*)>/g

/** @desc 去标签纯文本：先剥标签，再压缩空白 */
export const stripRichTags = (text: string): string =>
    String(text ?? '')
        .replace(richTagRe(), '')
        .replace(/\s+/g, '')

const cnToNumber = (token: string): number | null => {
    if (token === '十') return 10
    if (token.startsWith('十')) {
        const rest = CN_DIGITS[token.slice(1)]
        return rest ? 10 + rest : null
    }
    if (token.endsWith('十')) {
        const head = CN_DIGITS[token.slice(0, 1)]
        return head ? head * 10 : null
    }
    if (token.length === 1) return CN_DIGITS[token] ?? null
    return null
}

/** @desc 段号统一成阿拉伯数字（游戏文案写「普攻第一段」、命中名写「普攻第1段」） */
export const normalizeNumerals = (text: string): string =>
    String(text ?? '').replace(/第([一二三四五六七八九十]{1,3})段/g, (whole, cn: string) => {
        const n = cnToNumber(cn)
        return n ? `第${n}段` : whole
    })

const typeWordToDamageType = (word: string): string => {
    if (word === '协同攻击') return '协同攻击伤害'
    if (word.endsWith('效应')) return '效应伤害'
    return `${word}伤害`
}

interface Phrase {
    type: string
    index: number
    sentenceStart: number
    sentenceEnd: number
    clause: string
    /** @desc 「同时视为 / 同时为」：在原有伤害类型之外追加该类型 */
    simultaneous: boolean
}

const boundsAt = (text: string, index: number, separators: RegExp): [number, number] => {
    let start = index
    while (start > 0 && !separators.test(text[start - 1]!)) start--
    let end = index
    while (end < text.length && !separators.test(text[end]!)) end++
    return [start, end]
}

/** @desc 收集文案里全部「XX 伤害为 / 视为 YY 伤害」（带句 / 子句范围；排除否定写法） */
const collectPhrases = (plain: string): Phrase[] => {
    const re = new RegExp(VIEW_AS_SOURCE, 'g')
    const out: Phrase[] = []
    let m: RegExpExecArray | null
    while ((m = re.exec(plain)) !== null) {
        const head = plain.slice(Math.max(0, m.index - 3), m.index + 1)
        if (/(不[作算视计]?为|非为|勿为|未为|不为)$/.test(head)) continue
        const [sentenceStart, sentenceEnd] = boundsAt(plain, m.index, SENTENCE_SEPARATORS)
        const [clauseStart, clauseEnd] = boundsAt(plain, m.index, CLAUSE_SEPARATORS)
        out.push({
            type: typeWordToDamageType(m[2]),
            index: m.index,
            sentenceStart,
            sentenceEnd,
            clause: plain.slice(clauseStart, clauseEnd),
            simultaneous: /同时$/.test(plain.slice(Math.max(0, m.index - 2), m.index))
        })
    }
    return out
}

/** @desc 「技能伤害」排在「伤害」之前：先去掉长后缀，才能把「诗中物技能伤害」还原成「诗中物」 */
const SIBLING_SUFFIXES = [
    '技能伤害',
    '耐力消耗（每秒）',
    '耐力消耗',
    '冷却时间',
    '回复协奏能量',
    '消耗共鸣能量',
    '伤害'
]

/** @desc 倍率行名 → 技能标识（去掉后缀并统一段号数字） */
const siblingToken = (rowName: string): string => {
    let name = normalizeNumerals(stripRichTags(rowName))
    let changed = true
    while (changed) {
        changed = false
        for (const suffix of SIBLING_SUFFIXES) {
            if (name.endsWith(suffix) && name.length > suffix.length) {
                name = name.slice(0, -suffix.length)
                changed = true
            }
        }
    }
    return name
}

interface NeedleGroups {
    /** @desc 含技能名的关键词（最具体，优先使用） */
    byName: string[]
    /** @desc 仅段号的关键词（次优先） */
    bySegment: string[]
}

/** @desc 裸动作词：作为关键词过于宽泛，会被别的小节「认领」 */
const GENERIC_ACTION_WORDS = ['普攻', '重击', '空中攻击', '闪避反击', '共鸣技能', '共鸣解放', '变奏技能', '延奏技能']

/** @desc 由命中名推导定位关键词：优先「技能名」粒度，其次「段号」粒度 */
const needlesForHit = (hitName: string, skillType?: string): NeedleGroups => {
    const byName: string[] = []
    const bySegment: string[] = []
    const pushName = (value: string) => {
        const t = value.trim()
        if (t.length >= 2 && !byName.includes(t)) byName.push(t)
    }
    const pushSegment = (value: string) => {
        const t = value.trim()
        if (t.length >= 2 && !bySegment.includes(t)) bySegment.push(t)
    }
    const name = normalizeNumerals(hitName)
    pushName(name)
    if (skillType && name.startsWith(skillType)) pushName(name.slice(skillType.length))
    pushName(siblingToken(name))
    const seg = /第(\d+)段/.exec(name)
    if (seg) {
        pushSegment(`第${seg[1]}段`)
        pushSegment(`第${seg[1]}`)
        const prefix = name.slice(0, seg.index)
        if (prefix.includes('·') || prefix.length >= 4) pushName(prefix)
    }
    const dot = name.indexOf('·')
    if (dot >= 0) {
        pushName(name.slice(dot + 1))
        const head = name.slice(0, dot)
        if (head.length >= 4 && !GENERIC_ACTION_WORDS.includes(head)) pushName(head)
    }
    return { byName, bySegment }
}

const segmentNumberIn = (text: string): number[] => [...text.matchAll(/第(\d+)段/g)].map((m) => Number(m[1]))

/** @desc 去掉段号，用于判断两个名字是否同一技能的同一小节 */
const stripSegments = (text: string): string => text.replace(/第\d+段?/g, '')

/** @desc 两个倍率行名是否指同一条：去掉段号后同名，且双方都带段号时段号必须一致 */
const isSameSibling = (candidate: string, own: string): boolean => {
    if (candidate === own) return true
    const candidateSegments = segmentNumberIn(candidate)
    const ownSegments = segmentNumberIn(own)
    if (
        candidateSegments.length > 0 &&
        ownSegments.length > 0 &&
        candidateSegments.join(',') !== ownSegments.join(',')
    ) {
        return false
    }
    return stripSegments(candidate) === stripSegments(own)
}

/** @desc 小节头名：为带段号的倍率行补一个去段号的名字，裸动作词不补 */
const sectionTokens = (tokens: string[]): string[] => {
    const out = new Set(tokens)
    for (const token of tokens) {
        const stripped = stripSegments(token)
        if (stripped !== token && stripped.includes('·')) out.add(stripped)
    }
    return [...out]
}

interface NameRange {
    at: number
    end: number
    token: string
}

/** @desc 这处出现其实是本行名字被更短的同族行名截断（本行「强光穿射每段」、兄弟「强光」） */
const isOwnTruncation = (plain: string, range: NameRange, ownSibling: string): boolean => {
    if (!ownSibling || range.token === ownSibling) return false
    if (!ownSibling.startsWith(range.token)) return false
    const limit = Math.min(ownSibling.length, plain.length - range.at)
    let shared = range.token.length
    while (shared < limit && plain[range.at + shared] === ownSibling[shared]) shared++
    return shared > range.token.length
}

/** @desc 收集「别的倍率行名」在文案里的出现区间；嵌套出现的短名只保留最长者 */
const nameRanges = (plain: string, tokens: string[], ownSibling = ''): NameRange[] => {
    const ranges: NameRange[] = []
    for (const token of tokens) {
        if (token.length < 2) continue
        for (let from = 0; ; ) {
            const at = plain.indexOf(token, from)
            if (at < 0) break
            ranges.push({ at, end: at + token.length, token })
            from = at + 1
        }
    }
    const keep = ranges.filter(
        (range) =>
            !isOwnTruncation(plain, range, ownSibling) &&
            !ranges.some(
                (other) =>
                    other !== range &&
                    other.at <= range.at &&
                    other.end >= range.end &&
                    other.end - other.at > range.end - range.at
            )
    )
    return keep.sort((a, b) => a.at - b.at)
}

interface AnchorOptions {
    /** @desc 定位关键词（技能名粒度或段号粒度） */
    needles: string[]
    /** @desc 使用段号关键词时，该句必须同时命中的技能名关键词 */
    support?: string[]
    /** @desc 本次命中自带的段号，用于排除「并列多段」的邻段结论 */
    ownSegment: number | null
    /** @desc 别的倍率行名占用的区间 */
    foreign: NameRange[]
}

/** @desc 段号锚定：在包含本次命中名 / 段号的同一句里找「为 XX 伤害」，取距离最近的一条 */
const anchoredType = (plain: string, phrases: Phrase[], options: AnchorOptions): string | null => {
    const { needles, ownSegment, foreign, support } = options
    const inForeign = (at: number, length: number) =>
        foreign.some((range) => at >= range.at && at + length <= range.end && length < range.token.length)
    let best: { type: string; dist: number } | null = null
    for (const needle of needles) {
        let from = 0
        for (;;) {
            const at = plain.indexOf(needle, from)
            if (at < 0) break
            const atEnd = at + needle.length
            if (inForeign(at, needle.length)) {
                from = at + 1
                continue
            }
            for (const phrase of phrases) {
                if (at < phrase.sentenceStart || at >= phrase.sentenceEnd) continue
                const sentence = plain.slice(phrase.sentenceStart, phrase.sentenceEnd)
                if (support && support.length > 0 && !support.some((need) => sentence.includes(need))) continue
                if (ownSegment !== null) {
                    const segs = segmentNumberIn(sentence)
                    if (segs.length > 0 && !segs.includes(ownSegment)) continue
                }
                const dist = phrase.index >= atEnd ? phrase.index - atEnd : Math.max(0, at - phrase.index)
                if (!best || dist < best.dist) best = { type: phrase.type, dist }
            }
            from = at + 1
        }
    }
    return best?.type ?? null
}

/** @desc 归属兜底（无锚点时的第二道判定）：结论归属于它前面最近出现的倍率行名 / 小节头 */
const ownedType = (
    plain: string,
    phrases: Phrase[],
    ownSibling: string,
    siblings: string[],
    ownSegment: number | null
): string | null => {
    const positions = nameRanges(plain, siblings, ownSibling)
        .map((range) => ({ token: range.token, at: range.at }))
        .sort((a, b) => a.at - b.at)
    const ownerAt = (index: number): string | null => {
        let owner: string | null = null
        for (const position of positions) {
            if (position.at >= index) break
            owner = position.token
        }
        return owner
    }

    const usable = phrases.filter((phrase) => {
        const owner = ownerAt(phrase.index)
        const isActionVariant =
            owner !== null && owner.length >= 3 && GENERIC_ACTION_WORDS.includes(owner) && ownSibling.startsWith(owner)
        const owned =
            owner === null ||
            isSameSibling(owner, ownSibling) ||
            (owner.includes('·') && ownSibling.startsWith(owner)) ||
            isActionVariant
        if (!owned) return false
        if (ownSegment === null) return true
        const [clauseStart, clauseEnd] = boundsAt(plain, phrase.index, CLAUSE_SEPARATORS)
        const segs = segmentNumberIn(plain.slice(clauseStart, clauseEnd))
        return segs.length === 0 || segs.includes(ownSegment)
    })
    const distinct = new Set(usable.map((p) => p.type))
    return distinct.size === 1 ? [...distinct][0]! : null
}

/** @desc 「A 替换为 B」：B 没有自己的结论时，继承被替换者 A 在小节里的明写结论 */
const REPLACEMENT_MARKERS = ['替换为', '替换成', '替换作']

const replacementSource = (plain: string, ownSibling: string, siblings: string[]): string | null => {
    if (!ownSibling) return null
    for (let from = 0; ; ) {
        const at = plain.indexOf(ownSibling, from)
        if (at < 0) return null
        const before = plain.slice(Math.max(0, at - 32), at)
        const marker = REPLACEMENT_MARKERS.find((candidate) => before.endsWith(candidate))
        if (marker) {
            const markerAt = at - marker.length
            let best: { token: string; at: number } | null = null
            for (const sibling of siblings) {
                if (sibling === ownSibling) continue
                const index = plain.lastIndexOf(sibling, markerAt - 1)
                if (index >= 0 && (!best || index > best.at)) best = { token: sibling, at: index }
            }
            if (best) return best.token
        }
        from = at + 1
    }
}

/** @desc 只认「归属就是指定行名」的结论（用于替换继承） */
const ownedByToken = (plain: string, phrases: Phrase[], token: string, siblings: string[]): string | null => {
    const positions = nameRanges(plain, siblings)
        .map((range) => ({ token: range.token, at: range.at }))
        .sort((a, b) => a.at - b.at)
    const ownerAt = (index: number): string | null => {
        let owner: string | null = null
        for (const position of positions) {
            if (position.at >= index) break
            owner = position.token
        }
        return owner
    }
    const types = new Set(phrases.filter((phrase) => ownerAt(phrase.index) === token).map((phrase) => phrase.type))
    return types.size === 1 ? [...types][0]! : null
}

/** @desc 名称徽标：倍率名紧贴在「XX 技能 / XX【」之后时，该前缀就是游戏给这条倍率标的伤害类型 */
const BADGE_TYPES: Array<[string, string]> = [
    ['空中攻击', '普攻伤害'],
    ['闪避反击', '普攻伤害'],
    ['共鸣技能', '共鸣技能伤害'],
    ['共鸣解放', '共鸣解放伤害'],
    ['声骸技能', '声骸技能伤害'],
    ['变奏技能', '变奏技能伤害'],
    ['延奏技能', '延奏技能伤害'],
    ['普攻', '普攻伤害'],
    ['重击', '重击伤害']
]
const BADGE_TYPE_MAP = new Map(BADGE_TYPES)
const ADJACENT_TYPE_RE = new RegExp(`(${BADGE_TYPES.map(([word]) => word).join('|')})【?$`)

const adjacentType = (plain: string, needles: string[], foreign: NameRange[], headings: NameRange[]): string | null => {
    const inHeading = (at: number, end: number) => headings.some((heading) => at < heading.end && end > heading.at)
    for (const needle of needles) {
        let from = 0
        for (;;) {
            const at = plain.indexOf(needle, from)
            if (at < 0) break
            const covered = foreign.some(
                (range) => at >= range.at && at + needle.length <= range.end && needle.length < range.token.length
            )
            if (!covered) {
                const match = ADJACENT_TYPE_RE.exec(plain.slice(Math.max(0, at - 8), at))
                const word = match?.[1]
                if (word) {
                    const wordEnd = at - (match[0].length - word.length)
                    if (!inHeading(wordEnd - word.length, wordEnd)) {
                        const type = BADGE_TYPE_MAP.get(word)
                        if (type) return type
                    }
                }
            }
            from = at + 1
        }
    }
    return null
}

export interface RowDamageTypeInput {
    /** @desc 技能类型（常态攻击 / 共鸣技能 / 声骸技能…） */
    skillType?: string
    /** @desc 倍率行名（声骸为「伤害1」这类合成名） */
    hitName: string
    /** @desc 所属技能节点的富文本描述 */
    desc: string
    /** @desc 同节点全部倍率行名（声骸为空） */
    siblings?: string[]
    /** @desc 声骸技能行：技能类型固定为声骸技能 */
    echo?: boolean
    /** @desc 该倍率行的伤害属性；空 = 不是伤害行，不推导类型 */
    element?: string
}

interface MatchContext {
    hitName: string
    skillType?: string
    /** @desc 同一技能节点下的其它倍率行名（用于判断某条结论是否被别的技能认领） */
    siblings?: string[]
    requireAnchor?: boolean
}

/** @desc 大标题标记：上游富文本用小节标题（如 `<size=40><color=Title>重击</color></size>`）分隔技能内部的小节 */
const HEADING_RE = /<color=Title>([\s\S]*?)<\/color>/gi

interface RichSection {
    /** @desc 小节标题（首个标题之前的引言段为 ''） */
    heading: string
    /** @desc 小节原文（含标题元素自身） */
    text: string
}

/** @desc 按大标题把原文切成小节；无大标题时返回空数组 */
const splitSections = (raw: string): RichSection[] => {
    const matches = [...raw.matchAll(HEADING_RE)]
    if (matches.length === 0) return []
    const sections: RichSection[] = []
    const preamble = raw.slice(0, matches[0].index ?? 0)
    if (stripRichTags(preamble).trim()) sections.push({ heading: '', text: preamble })
    matches.forEach((match, i) => {
        const start = match.index ?? 0
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? raw.length) : raw.length
        sections.push({ heading: stripRichTags(match[1] ?? '').trim(), text: raw.slice(start, end) })
    })
    return sections
}

/** @desc 纯文本 + 「大标题」占位区间：标题名会和小节正文粘在一起，名称徽标判定要能认出标题里的字 */
const plainTextWithHeadings = (raw: string): { plain: string; headings: NameRange[] } => {
    const parts: Array<{ text: string; heading: boolean }> = []
    let last = 0
    for (const match of raw.matchAll(HEADING_RE)) {
        const at = match.index ?? 0
        parts.push({ text: raw.slice(last, at), heading: false })
        parts.push({ text: match[1] ?? '', heading: true })
        last = at + match[0].length
    }
    parts.push({ text: raw.slice(last), heading: false })
    let plain = ''
    const headings: NameRange[] = []
    for (const part of parts) {
        const stripped = normalizeNumerals(stripRichTags(part.text))
        if (part.heading && stripped) {
            headings.push({ at: plain.length, end: plain.length + stripped.length, token: stripped })
        }
        plain += stripped
    }
    return { plain, headings }
}

/** @desc 小节正文里的【部件名】（【冰棘】【冰棱】【冰川】），用于把派生行名对到部件所在小节 */
const BRACKET_NAME_RE = /【([^】]{1,12})】/g

const bracketNamesOf = (text: string): string[] =>
    [...stripRichTags(text).matchAll(BRACKET_NAME_RE)].map((match) => match[1] ?? '').filter(Boolean)

/** @desc 行名按长度递减的短前缀（「冰川爆炸」→「冰川爆」「冰川」），用于在正文里找部件名 */
const COMPONENT_SEPARATOR_RE = /[·【（(\-—]/

const leadingCandidates = (token: string): string[] => {
    const out: string[] = []
    for (let length = token.length - 1; length >= 2; length--) {
        const candidate = token.slice(0, length)
        if (COMPONENT_SEPARATOR_RE.test(candidate) || COMPONENT_SEPARATOR_RE.test(token[length] ?? '')) continue
        out.push(candidate)
    }
    return out
}

/** @desc 行名在正文里的「部件名」锚点：本行是【部件名】的派生行 */
const componentNeedles = (plain: string, tokens: string[]): string[] => {
    const brackets = bracketNamesOf(plain)
    const out: string[] = []
    for (const token of tokens) {
        for (const candidate of leadingCandidates(token)) {
            if (brackets.includes(candidate) && !out.includes(candidate)) out.push(candidate)
        }
    }
    return out
}

/** @desc 把匹配范围收窄到本次倍率所属的大标题小节，按可信度返回候选小节文案 */
const sectionTextsForHit = (raw: string, hitName: string, skillType?: string): string[] => {
    const sections = splitSections(raw)
    if (sections.length === 0) return []
    const { byName } = needlesForHit(hitName, skillType)
    const needles = byName.slice().sort((a, b) => b.length - a.length)
    const byHeading = sections
        .filter(
            (section) =>
                section.heading &&
                needles.some((needle) => needle.includes(section.heading) || section.heading.includes(needle))
        )
        .sort((a, b) => b.heading.length - a.heading.length)
    const byBody = needles.flatMap((needle) =>
        sections.filter((section) => !byHeading.includes(section) && stripRichTags(section.text).includes(needle))
    )
    if (byHeading.length > 0 || byBody.length > 0) return [...byHeading, ...byBody].map((section) => section.text)
    const byCore = needles.flatMap((needle) =>
        sections.filter((section) => {
            const core = section.heading.split('·')[0] ?? ''
            const rest = needle.slice(core.length)
            return (
                core.length >= 3 &&
                core !== skillType &&
                rest.length > 0 &&
                !rest.startsWith('·') &&
                GENERIC_ACTION_WORDS.includes(core) &&
                needle.startsWith(core)
            )
        })
    )
    if (byCore.length > 0) return [...new Set(byCore)].map((section) => section.text)
    const componentCandidates = needles.flatMap((needle) =>
        leadingCandidates(needle).flatMap((candidate) =>
            sections.filter(
                (section) => section.heading && bracketNamesOf(section.text).some((bracket) => bracket === candidate)
            )
        )
    )
    return [...new Set(componentCandidates)].map((section) => section.text)
}

/** @desc 在单段文案里做规则2匹配：先按技能名锚定「为 XX 伤害」，再看名称徽标，最后受约束的归属兜底 */
const matchInText = (
    text: string,
    options: MatchContext,
    allowBadge = true,
    isSection = false,
    simultaneous = false
): string | null => {
    const { plain, headings } = plainTextWithHeadings(text)
    if (!plain) return null
    const phrases = collectPhrases(plain).filter((phrase) => phrase.simultaneous === simultaneous)

    const ownSibling = siblingToken(normalizeNumerals(options.hitName ?? ''))
    const ownTokens = sectionTokens(
        [...new Set((options.siblings ?? []).map((sibling) => siblingToken(normalizeNumerals(sibling))))].filter(
            (sibling) => sibling.length >= 2
        )
    )
    const foreign = nameRanges(plain, ownTokens, ownSibling)
    const { byName, bySegment } = needlesForHit(options.hitName ?? '', options.skillType)
    const nameNeedles = isSection ? [...byName, ...componentNeedles(plain, ownTokens)] : byName
    const ownSegment = (() => {
        const seg = /第(\d+)段/.exec(normalizeNumerals(options.hitName ?? ''))
        return seg ? Number(seg[1]) : null
    })()

    const anchored =
        phrases.length > 0
            ? (anchoredType(plain, phrases, { needles: nameNeedles, ownSegment, foreign }) ??
              anchoredType(plain, phrases, { needles: bySegment, support: byName, ownSegment, foreign }))
            : null
    if (anchored) return anchored
    if (allowBadge) {
        const adjacent = adjacentType(plain, nameNeedles, foreign, headings)
        if (adjacent) return adjacent
    }
    if (options.requireAnchor || phrases.length === 0) return null
    const owned = ownedType(plain, phrases, ownSibling, ownTokens, ownSegment)
    if (owned) return owned
    const source = isSection ? replacementSource(plain, ownSibling, ownTokens) : null
    if (source) {
        const inherited = ownedByToken(plain, phrases, source, ownTokens)
        if (inherited) return inherited
    }
    return null
}

/** @desc 规则2 的匹配结果：`type` 是主类型（null = 文案只给了「同时」类型），`simultaneous` 要追加 */
export interface SkillTextMatch {
    type: string | null
    simultaneous: string[]
}

/**
 * @desc 对单段文案做规则2匹配：先收窄到所属大标题小节，再分两轮——
 * 第一轮只认「XX 伤害为 YY 伤害」的明写结论，第二轮才认名称徽标。
 * 「同时视为 XX 伤害」是追加类型：主类型仍按普通结论 / 规则1 / 技能类型取。
 */
export const matchSkillTextOverride = (
    text: string,
    ctx?: MatchContext | string,
    skillType = ''
): SkillTextMatch | null => {
    const options: MatchContext = typeof ctx === 'string' ? { hitName: ctx, skillType } : (ctx ?? { hitName: '' })
    const candidates = sectionTextsForHit(text, options.hitName ?? '', options.skillType)
    const isSection = candidates.length > 0
    const texts = isSection ? candidates : [text]
    const findPrimary = (): { type: string; index: number } | null => {
        for (const allowBadge of [false, true]) {
            for (const [index, candidate] of texts.entries()) {
                const result = matchInText(candidate, options, allowBadge, isSection)
                if (result) return { type: result, index }
            }
        }
        return null
    }
    const primaryHit = findPrimary()
    const simultaneous = new Set<string>()
    const simTexts = primaryHit ? [texts[primaryHit.index]!] : texts
    for (const candidate of simTexts) {
        const result = matchInText(candidate, options, false, isSection, true)
        if (result) simultaneous.add(result)
    }
    if (!primaryHit && simultaneous.size === 0) return null
    return { type: primaryHit?.type ?? null, simultaneous: [...simultaneous] }
}

/** @desc 规则1：倍率名命中「普攻·/重击·/空中攻击/闪避反击/共鸣技能·/…」时返回对应伤害类型 */
export const matchHitNamePrefix = (hitName: string): string | null => {
    for (const [prefix, type] of NAME_PREFIX_TYPES) {
        if (hitName.includes(prefix)) return type
    }
    return null
}

/** @desc 规则3 / 4：按技能类型兜底；常态攻击按命中名含「重击」分重击 / 普攻 */
const fallbackDamageType = (skillType: string | undefined, hitName: string): string => {
    switch (skillType) {
        case '常态攻击':
            return hitName.includes('重击') ? '重击伤害' : '普攻伤害'
        case '共鸣技能':
            return '共鸣技能伤害'
        case '共鸣解放':
            return '共鸣解放伤害'
        case '声骸技能':
            return '声骸技能伤害'
        case '变奏技能':
            return '变奏技能伤害'
        case '延奏技能':
            return '延奏技能伤害'
        default:
            return '其它类型伤害'
    }
}

/**
 * @desc 推导单条倍率行的伤害类型（纯函数）。
 * 没有 element 的倍率行不是伤害，返回空数组；无法判断时返回 [`其它类型伤害`]。
 */
export const inferRowDamageTypes = (input: RowDamageTypeInput): string[] => {
    if (!input.element) return []
    const skillType = input.echo ? '声骸技能' : input.skillType
    const fromText = matchSkillTextOverride(input.desc ?? '', {
        hitName: input.hitName,
        skillType,
        siblings: input.siblings ?? []
    })
    const fromName = matchHitNamePrefix(input.hitName)
    if (fromText) {
        const primary = fromText.type ?? fromName ?? fallbackDamageType(skillType, input.hitName)
        return [...new Set([primary, ...fromText.simultaneous])]
    }
    if (fromName) return [fromName]
    return [fallbackDamageType(skillType, input.hitName)]
}

