'use client'

// 武器 info 编辑器：基础 / 副词条 / 效果。
import { WkField, WkInput, WkTextarea } from '@/design'
import type { WeaponInfo } from '@/lib/upstream/types'
import type { EntityEditorCommonProps } from './entity-info-shared'

export default function EntityInfoWeaponEditor({
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: WeaponInfo
    onChange: (next: WeaponInfo) => void
}) {
    const patch = (next: Partial<WeaponInfo>) => onChange({ ...info, ...next })

    return (
        <div className="wk-fx-inner">
            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">基础</h2>
                <div className="wk-fx-grid">
                    <WkField label="稀有度">
                        <WkInput
                            type="number"
                            value={info.rarity}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ rarity: Number(event.target.value) as WeaponInfo['rarity'] })
                            }
                        />
                    </WkField>
                    <WkField label="武器类型">
                        <WkInput
                            value={info.type}
                            disabled={disabled}
                            onChange={(event) => patch({ type: event.target.value as WeaponInfo['type'] })}
                        />
                    </WkField>
                    <WkField label="90 级基础攻击">
                        <WkInput
                            type="number"
                            value={info.lv90BaseAtk}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ lv90BaseAtk: Number(event.target.value) || 0 })
                            }
                        />
                    </WkField>
                </div>
            </section>

            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">副词条</h2>
                <div className="wk-fx-grid">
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
                </div>
            </section>

            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">效果</h2>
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
            </section>
        </div>
    )
}
