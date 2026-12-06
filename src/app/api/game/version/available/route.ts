import { gameOptions } from '@/lib/api/game'
import { versionResponse } from '@/lib/api/game-version'

export { gameOptions as OPTIONS }

export const dynamic = 'force-dynamic'

/** @desc 版本：GET /api/game/version/available */
export async function GET() {
    return versionResponse()
}
