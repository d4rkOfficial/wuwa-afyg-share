import { GAME_DATA_CACHE, gameError, gameJson } from './game'
import { fetchVersions } from '@/lib/upstream'
import { cachedGame, GAME_CACHE_TTL } from './game-cache'

/** @desc /api/game/version/available 的响应体（拼写别名 avaliable 共用） */
export async function versionResponse(): Promise<Response> {
    try {
        const { latest, available } = await cachedGame('versions', GAME_CACHE_TTL.version, () =>
            fetchVersions()
        )
        return gameJson({ latest, available }, GAME_DATA_CACHE)
    } catch (error) {
        console.warn(`[game/version] 拉取失败：${error instanceof Error ? error.message : String(error)}`)
        return gameError(502, '上游数据暂不可用')
    }
}
