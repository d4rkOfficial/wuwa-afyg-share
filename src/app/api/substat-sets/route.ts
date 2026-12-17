import { createClient, hasEnv } from '@/lib/supabase/server'
import { CORS_HEADERS, handleOptions } from '@/lib/api/cors'
import { respondWithSharedDataCache } from '@/lib/api/shared-data-cache'
import type { EchoPlan, StandardSubstatSetRow } from '@/lib/types/db'
import type { CharacterInfo } from '@/lib/upstream/types'
import { fetchEntityInfo } from '@/lib/upstream'
import { buildStandardPlan } from '@/lib/substat/standard-plan'

export { handleOptions as OPTIONS }

// 公开只读：工具箱（wuwa-afyg-tool）拉取「标准词条集」用于一键把角色声骸改成标准词条。
// 工坊只收录特殊角色的整份方案；其余角色由工具箱本地按角色数据生成。
// note 为工坊内部备注，不入公开响应。
export async function GET(req: Request) {
    if (!hasEnv()) return Response.json({ error: '服务未配置' }, { status: 503, headers: CORS_HEADERS })
    const supabase = await createClient()

    const url = new URL(req.url)
    const characterName = (url.searchParams.get('character_name') ?? '').trim()
    const q = (url.searchParams.get('q') ?? '').trim().replace(/[%_\\]/g, '\\$&')
    const hasFilter = Boolean(characterName || q)

    async function build() {
        let query = supabase
            .from('standard_substat_sets')
            .select('character_name, plan, updated_at')

        if (characterName) query = query.eq('character_name', characterName)
        if (q) query = query.ilike('character_name', `%${q}%`)

        const { data, error } = await query.order('character_name', { ascending: true })

        if (error) return Response.json({ error: error.message }, { status: 500, headers: CORS_HEADERS })

        const rows = (data ?? []) as Omit<StandardSubstatSetRow, 'id' | 'note'>[]

        // 数据库没有该角色时，按上游角色 info 即时生成（工坊是唯一生成入口）
        if (characterName && rows.length === 0) {
            try {
                const result = await fetchEntityInfo('character', characterName)
                const plan = buildStandardPlan(result.info as CharacterInfo)
                return Response.json(
                    {
                        substatSets: [
                            { character_name: characterName, plan, source: 'generated', updated_at: null }
                        ],
                        total: 1
                    },
                    { headers: CORS_HEADERS }
                )
            } catch {
                return Response.json(
                    { error: '角色数据上游暂不可用，且工坊没有该角色的标准词条' },
                    { status: 502, headers: CORS_HEADERS }
                )
            }
        }

        const substatSets = rows.map((row) => ({
            character_name: row.character_name,
            plan: (row.plan ?? { slots: [] }) as EchoPlan,
            source: 'workshop' as const,
            updated_at: row.updated_at
        }))
        return Response.json({ substatSets, total: substatSets.length }, { headers: CORS_HEADERS })
    }

    if (!hasFilter) {
        return respondWithSharedDataCache(req, {
            supabase,
            domain: 'substat_sets',
            cacheKey: `${url.origin}/api/substat-sets`,
            build
        })
    }
    return build()
}
