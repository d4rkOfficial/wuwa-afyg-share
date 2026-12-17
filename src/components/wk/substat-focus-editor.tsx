'use client'

// 单角色标准词条集编辑：只编辑当前角色。
import SubstatCharacterEditor from '@/components/wk/substat-character-editor'
import type { EchoPlan, StandardSubstatSetRow } from '@/lib/types/db'

export default function SubstatFocusEditor({
    characterName,
    initialRow,
    initialPlan,
    isAdmin,
    locked,
    globalLocked
}: {
    characterName: string
    initialRow?: StandardSubstatSetRow
    initialPlan?: EchoPlan
    isAdmin: boolean
    locked: boolean
    globalLocked: boolean
}) {
    return (
        <SubstatCharacterEditor
            characterName={characterName}
            initialRow={initialRow}
            initialPlan={initialPlan}
            isAdmin={isAdmin}
            locked={locked}
            globalLocked={globalLocked}
        />
    )
}
