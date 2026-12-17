'use client'

// 声骸 info 编辑器：基础 / 所属套装 / 技能与倍率。
import WkGlyph from '@/components/wk/wk-glyph'
import { WkButton, WkField, WkInput, WkTextarea } from '@/design'
import type { EchoInfo } from '@/lib/upstream/types'
import {
    DamageTypePicker,
    moveAt,
    patchAt,
    RowTools,
    type EntityEditorCommonProps
} from './entity-info-shared'

type EchoSkillValueRow = [string, string, string]

/** @desc 声骸倍率行固定 3 段；伤害类型按行对齐，坏数据在首次编辑时补默认值 */
function alignedDamageTypes(info: EchoInfo): string[][] {
    return info.skill.values.map((row, index) =>
        info.skill.damageTypes[index] ?? (row[2] ? ['其它类型伤害'] : [])
    )
}

export default function EntityInfoEchoEditor({
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: EchoInfo
    onChange: (next: EchoInfo) => void
}) {
    const patch = (next: Partial<EchoInfo>) => onChange({ ...info, ...next })

    function setValueField(rowIndex: number, field: 0 | 1 | 2, raw: string) {
        const values = info.skill.values.map((row, index) => {
            if (index !== rowIndex) return row
            const next: EchoSkillValueRow = [row[0], row[1], row[2]]
            next[field] = raw
            return next
        })
        patch({ skill: { ...info.skill, values } })
    }

    function addValueRow() {
        patch({
            skill: {
                ...info.skill,
                values: [...info.skill.values, ['新倍率', '0', '']],
                damageTypes: [...alignedDamageTypes(info), []]
            }
        })
    }

    function removeValueRow(rowIndex: number) {
        patch({
            skill: {
                ...info.skill,
                values: info.skill.values.filter((_, index) => index !== rowIndex),
                damageTypes: alignedDamageTypes(info).filter((_, index) => index !== rowIndex)
            }
        })
    }

    function moveValueRow(rowIndex: number, offset: -1 | 1) {
        const to = rowIndex + offset
        patch({
            skill: {
                ...info.skill,
                values: moveAt(info.skill.values, rowIndex, to),
                damageTypes: moveAt(alignedDamageTypes(info), rowIndex, to)
            }
        })
    }

    return (
        <div className="wk-fx-inner">
            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">基础</h2>
                <div className="wk-fx-grid">
                    <WkField label="COST">
                        <WkInput
                            type="number"
                            min={0}
                            value={info.cost}
                            disabled={disabled}
                            onChange={(event) => patch({ cost: Number(event.target.value) || 0 })}
                        />
                    </WkField>
                </div>
            </section>

            <section className="wk-fx-card">
                <div className="wk-fx-card-head">
                    <h2 className="wk-fx-card-title">所属套装</h2>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={() => patch({ groups: [...info.groups, ''] })}
                        >
                            添加套装
                        </WkButton>
                    </div>
                </div>
                {info.groups.length > 0 && (
                    <div className="wk-fx-slots">
                        {info.groups.map((group, index) => (
                            <div key={index} className="wk-fx-item">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">{group || '未命名套装'}</span>
                                    <div className="wk-fx-item-actions">
                                        <RowTools
                                            index={index}
                                            length={info.groups.length}
                                            disabled={disabled}
                                            removeLabel="删除套装"
                                            onMove={(from, offset) =>
                                                patch({
                                                    groups: moveAt(info.groups, from, from + offset)
                                                })
                                            }
                                            onRemove={(from) =>
                                                patch({
                                                    groups: info.groups.filter((_, i) => i !== from)
                                                })
                                            }
                                        />
                                    </div>
                                </div>
                                <WkField label="套装名称">
                                    <WkInput
                                        value={group}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patch({
                                                groups: patchAt(info.groups, index, event.target.value)
                                            })
                                        }
                                    />
                                </WkField>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">声骸技能</h2>
                <WkField label="技能描述">
                    <WkTextarea
                        value={info.skill.desc}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ skill: { ...info.skill, desc: event.target.value } })
                        }
                    />
                </WkField>

                <div className="wk-fx-card-head">
                    <h3 className="wk-fx-card-title">倍率</h3>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={addValueRow}
                        >
                            添加倍率行
                        </WkButton>
                    </div>
                </div>

                {info.skill.values.length > 0 && (
                    <div className="wk-fx-slots">
                        {info.skill.values.map((row, rowIndex) => (
                            <div key={rowIndex} className="wk-fx-rule">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">倍率 {rowIndex + 1}</span>
                                    <div className="wk-fx-item-actions">
                                        <RowTools
                                            index={rowIndex}
                                            length={info.skill.values.length}
                                            disabled={disabled}
                                            removeLabel="删除倍率行"
                                            onMove={moveValueRow}
                                            onRemove={removeValueRow}
                                        />
                                    </div>
                                </div>
                                <div className="wk-fx-grid">
                                    <WkField label="名称">
                                        <WkInput
                                            value={row[0]}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                setValueField(rowIndex, 0, event.target.value)
                                            }
                                        />
                                    </WkField>
                                    <WkField label="数值">
                                        <WkInput
                                            value={row[1]}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                setValueField(rowIndex, 1, event.target.value)
                                            }
                                        />
                                    </WkField>
                                    <WkField label="属性">
                                        <WkInput
                                            value={row[2]}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                setValueField(rowIndex, 2, event.target.value)
                                            }
                                        />
                                    </WkField>
                                    <WkField label="伤害类型">
                                        <DamageTypePicker
                                            label={`倍率行 ${rowIndex + 1} 伤害类型`}
                                            value={
                                                alignedDamageTypes(info)[rowIndex] ??
                                                (row[2] ? ['其它类型伤害'] : [])
                                            }
                                            disabled={disabled}
                                            onChange={(next) =>
                                                patch({
                                                    skill: {
                                                        ...info.skill,
                                                        damageTypes: patchAt(
                                                            alignedDamageTypes(info),
                                                            rowIndex,
                                                            next
                                                        )
                                                    }
                                                })
                                            }
                                        />
                                    </WkField>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    )
}
