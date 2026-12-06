import { GAME_IMAGE_CACHE, gameError, gameJson, gameOptions } from '@/lib/api/game'
import { fetchImageMaps } from '@/lib/upstream'
import { isImageEntity, type ImageEntity } from '@/lib/upstream/types'
import { cachedGame, GAME_CACHE_TTL } from '@/lib/api/game-cache'

export { gameOptions as OPTIONS }

export const dynamic = 'force-dynamic'

/** @desc 批量图片：GET /api/game/batch-images[?entity=character] */
export async function GET(req: Request) {
    const raw = (new URL(req.url).searchParams.get('entity') ?? '').trim()
    let entity: ImageEntity | undefined
    if (raw) {
        if (!isImageEntity(raw)) return gameError(400, `未知图片实体：${raw}`)
        entity = raw
    }

    try {
        const { version, images } = await cachedGame(
            `images:${entity ?? 'all'}`,
            GAME_CACHE_TTL.images,
            () => fetchImageMaps(entity)
        )
        return gameJson({ version, images }, GAME_IMAGE_CACHE)
    } catch (error) {
        console.warn(`[game/batch-images] 拉取失败：${error instanceof Error ? error.message : String(error)}`)
        return gameError(502, '上游数据暂不可用')
    }
}
