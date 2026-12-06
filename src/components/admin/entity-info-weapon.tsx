'use client'

// 武器 info 可视化编辑器：头部 / 90 级攻击 / 副词条 / 效果。
import { WkBadge, WkField, WkInput, WkSelect, WkTextarea } from '@/design'
import { WEAPON_TYPES } from '@/lib/upstream/game-terms'
import type { WeaponInfo } from '@/lib/upstream/types'
import {
    EditorSection,
    EntityHead,
    FieldGrid,
    type EntityEditorCommonProps
} from './entity-info-shared'

export default function EntityInfoWeaponEditor({
    name,
    icon,
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: WeaponInfo
    onChange: (next: WeaponInfo) => void
}) {
    const patch = (next: Partial<WeaponInfo>) => onChange({ ...info, ...next })

    return (
        <div className="wk-ei-editor">
            <EntityHead
                name={name}
                icon={icon}
                badges={
                    <>
                        <WkBadge tone="accent">{info.rarity} 星</WkBadge>
                        <WkBadge>{info.type}</WkBadge>
                    </>
                }
            >
                <WkField label="稀有度">
                    <WkSelect
                        value={String(info.rarity)}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ rarity: Number(event.target.value) as WeaponInfo['rarity'] })
                        }
                    >
                        {[1, 2, 3, 4, 5].map((rarity) => (
                            <option key={rarity} value={rarity}>
                                {rarity} 星
                            </option>
                        ))}
                    </WkSelect>
                </WkField>
                <WkField label="武器类型">
                    <WkSelect
                        value={info.type}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ type: event.target.value as WeaponInfo['type'] })
                        }
                    >
                        {WEAPON_TYPES.map((weaponType) => (
                            <option key={weaponType} value={weaponType}>
                                {weaponType}
                            </option>
                        ))}
                    </WkSelect>
                </WkField>
            </EntityHead>

            <EditorSection title="90 级攻击">
                <FieldGrid>
                    <WkField label="基础攻击">
                        <WkInput
                            type="number"
                            value={info.lv90BaseAtk}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ lv90BaseAtk: Number(event.target.value) || 0 })
                            }
                        />
                    </WkField>
                </FieldGrid>
            </EditorSection>

            <EditorSection title="副词条">
                <FieldGrid>
                    <WkField label="名称">
                        <WkInput
                            value={info.substat.name}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ substat: { ...info.substat, name: event.target.value } })
                            }
                        />
                    </WkField>
                    <WkField label="数值">
                        <WkInput
                            value={info.substat.value}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ substat: { ...info.substat, value: event.target.value } })
                            }
                        />
                    </WkField>
                </FieldGrid>
            </EditorSection>

            <EditorSection title="效果">
                <WkField label="名称">
                    <WkInput
                        value={info.effect.name}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ effect: { ...info.effect, name: event.target.value } })
                        }
                    />
                </WkField>
                <WkField label="描述">
                    <WkTextarea
                        value={info.effect.desc}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ effect: { ...info.effect, desc: event.target.value } })
                        }
                    />
                </WkField>
            </EditorSection>
        </div>
    )
}
