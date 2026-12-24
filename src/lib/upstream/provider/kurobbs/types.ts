// ── 库街区 wiki 目录卡片类型 ─────────────────────────────────────────────

export interface KurobbsCard {
    id?: string | number
    name?: string
    entryId?: string | number
    content?: {
        title?: string
        contentUrl?: string
        linkId?: string
        linkUrl?: string
    }
}

export interface KurobbsPageResponse {
    code?: number
    msg?: string
    data?: {
        results?: {
            total?: number
            records?: KurobbsCard[]
        }
    }
}
