'use client'

// 单实体 Buff 编辑：页面只绑定一个实体；套装实体在同一名称内切换件数，不切换到其他实体。
import { useMemo, useState } from 'react'
import BuffEntityEditor from '@/components/admin/buff-entity-editor'
import { WkDropdown } from '@/design'
import { BUFF_ENTITY_LABELS } from '@/lib/consts/buff-zones'
import type { BuffEntityType, BuffFolderRow, BuffSetRow } from '@/lib/types/db'

const SET_PIECES: BuffEntityType[] = ['1set', '2set', '3set', '4set', '5set']

export default function BuffFocusEditor({
    mode,
    entityType,
    entityName,
    rows,
    folders,
    isAdmin,
    buffLocks
}: {
    mode: 'entity' | 'set'
    entityType?: BuffEntityType
    entityName: string
    rows: BuffSetRow[]
    folders: BuffFolderRow[]
    isAdmin: boolean
    buffLocks: Record<string, boolean>
}) {
    const [piece, setPiece] = useState<BuffEntityType>(() => {
        if (mode !== 'set') return (entityType ?? 'character') as BuffEntityType
        const found = SET_PIECES.find(
            (type) =>
                rows.some((row) => row.entity_type === type && row.entity_name === entityName) ||
                folders.some((folder) => folder.entity_type === type && folder.entity_name === entityName)
        )
        return found ?? '5set'
    })

    const activeType: BuffEntityType = mode === 'set' ? piece : (entityType ?? 'character')
    const entityRows = useMemo(
        () => rows.filter((row) => row.entity_type === activeType && row.entity_name === entityName),
        [rows, activeType, entityName]
    )
    const entityFolders = useMemo(
        () => folders.filter((folder) => folder.entity_type === activeType && folder.entity_name === entityName),
        [folders, activeType, entityName]
    )
    const locked = Boolean(buffLocks[`${activeType}/${entityName}`])
    const canEdit = isAdmin || !locked

    return (
        <BuffEntityEditor
            key={`${activeType}/${entityName}`}
            initial={{
                entityType: activeType,
                entityName,
                buffs: entityRows,
                folders: entityFolders
            }}
            isAdmin={isAdmin}
            canEdit={canEdit}
            locked={locked}
            headerExtra={
                mode === 'set' ? (
                    <WkDropdown
                        size="sm"
                        width={96}
                        value={piece}
                        ariaLabel="选择套装件数"
                        onChange={(next) => setPiece(next as BuffEntityType)}
                        options={SET_PIECES.map((type) => ({
                            value: type,
                            label: BUFF_ENTITY_LABELS[type]
                        }))}
                    />
                ) : undefined
            }
        />
    )
}
