import { GAME_DATA_CACHE, gameError, gameJson, gameOptions } from '@/lib/api/game'
import { readEntityInfoOverride } from '@/lib/entity-info/read'
import { EntityNotFoundError, fetchEntityInfo, type EntityInfoResult } from '@/lib/upstream'
import { cachedGame, GAME_CACHE_TTL } from '@/lib/api/game-cache'
import { ENTITY_LABELS, isGameEntity } from '@/lib/upstream/types'

export { gameOptions as OPTIONS }

export const dynamic = 'force-dynamic'

/**
 * @desc 详情：GET /api/game/info/{entity}/{name}（一律中文，实体数据只向上游请求 zh）
 * 数据库有覆盖行 → source = workshop，info 整份取行内对象；否则实时计算默认 info → source = upstream。
 * 图标 / 立绘 / 推荐武器始终来自上游。
 * 覆盖行存在但上游已无该实体（「仅覆盖」行）时仍返回 200，图标与版本留空。
 */
export async function GET(req: Request, ctx: { params: Promise<{ entity: string; name: string }> }) {
    const { entity, name } = await ctx.params
    if (!isGameEntity(entity)) return gameError(404, `未知实体：${entity}`)

    const entityName = name.trim()
    if (!entityName) return gameError(400, '缺少实体名')
    const forceUpstream = new URL(req.url).searchParams.get('source') === 'upstream'

    // 覆盖读取自身吞掉异常：表未建 / 数据库不可用时返回 null，不影响上游默认路径
    const override = forceUpstream ? null : await readEntityInfoOverride(entity, entityName)

    let upstream: EntityInfoResult | null = null
    let upstreamError: unknown = null
    try {
        upstream = await cachedGame(`info:${entity}:${entityName}`, GAME_CACHE_TTL.info, () =>
            fetchEntityInfo(entity, entityName)
        )
    } catch (error) {
        upstreamError = error
    }

    if (!upstream && !override) {
        if (upstreamError instanceof EntityNotFoundError) {
            return gameError(404, `未找到${ENTITY_LABELS[entity]}：${entityName}`)
        }
        console.warn(
            `[game/info] ${entity}/${entityName} 拉取失败：${upstreamError instanceof Error ? upstreamError.message : String(upstreamError)}`
        )
        return gameError(502, '上游数据暂不可用')
    }

    if (!upstream && upstreamError) {
        console.warn(
            `[game/info] 上游不可用，返回覆盖行 ${entity}/${entityName}：${upstreamError instanceof Error ? upstreamError.message : String(upstreamError)}`
        )
    }

    const info = override ? override.info : upstream?.info
    if (!info) return gameError(502, '上游数据暂不可用')

    return gameJson(
        {
            entity,
            name: entityName,
            version: upstream?.version ?? '',
            source: override ? 'workshop' : 'upstream',
            info,
            icon: upstream?.icon ?? '',
            portrait: upstream?.portrait ?? '',
            ...(upstream?.recommendedWeapons ? { recommendedWeapons: upstream.recommendedWeapons } : {})
        },
        GAME_DATA_CACHE
    )
}
