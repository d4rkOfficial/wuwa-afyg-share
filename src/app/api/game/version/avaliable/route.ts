import { gameOptions } from '@/lib/api/game'
import { versionResponse } from '@/lib/api/game-version'

export { gameOptions as OPTIONS }

export const dynamic = 'force-dynamic'

/** @desc 拼写别名：GET /api/game/version/avaliable，响应与 available 完全一致 */
export async function GET() {
    return versionResponse()
}
