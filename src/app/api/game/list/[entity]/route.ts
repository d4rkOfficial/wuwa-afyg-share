import { GAME_DATA_CACHE, gameError, gameJson, gameOptions } from '@/lib/api/game'
import { fetchEntityList } from '@/lib/upstream'
import { isGameEntity } from '@/lib/upstream/types'
import { cachedGame, GAME_CACHE_TTL } from '@/lib/api/game-cache'

export { gameOptions as OPTIONS }

export const dynamic = 'force-dynamic'

/** @desc 列表：GET /api/game/list/{entity}（一律中文，实体数据只向上游请求 zh） */
export async function GET(_req: Request, ctx: { params: Promise<{ entity: string }> }) {
    const { entity } = await ctx.params
    if (!isGameEntity(entity)) return gameError(404, `未知实体：${entity}`)

    try {
        const { version, items } = await cachedGame(`list:${entity}`, GAME_CACHE_TTL.list, () =>
            fetchEntityList(entity)
        )
        return gameJson({ entity, version, items }, GAME_DATA_CACHE)
    } catch (error) {
        console.warn(`[game/list] ${entity} 拉取失败：${error instanceof Error ? error.message : String(error)}`)
        return gameError(502, '上游数据暂不可用')
    }
}
