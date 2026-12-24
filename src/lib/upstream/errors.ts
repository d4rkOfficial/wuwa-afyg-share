// ── 上游错误类型 ──────────────────────────────────────────────────────────
// 复合 provider 只对「不存在」类错误切换备用源，其余错误保持原样抛出。

export class UpstreamHttpError extends Error {
    readonly status: number

    constructor(status: number, url?: string) {
        super(url ? `HTTP ${status}: ${url}` : `HTTP ${status}`)
        this.name = 'UpstreamHttpError'
        this.status = status
    }
}

export class UpstreamNotFoundError extends Error {
    constructor(message = 'Upstream resource not found') {
        super(message)
        this.name = 'UpstreamNotFoundError'
    }
}

export const isUpstreamNotFoundError = (error: unknown): error is UpstreamNotFoundError =>
    error instanceof UpstreamNotFoundError
