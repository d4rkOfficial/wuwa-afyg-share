'use client'

// 声骸 info 可视化编辑器：头部 / 所属套装 / 技能描述 + 倍率表（含逐行伤害类型）。
import { Icon } from '@iconify/react'
import { WkBadge, WkButton, WkField, WkInput, WkTextarea } from '@/design'
import type { EchoInfo } from '@/lib/upstream/types'
import {
    DamageTypePicker,
    EditorSection,
    EntityHead,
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
    name,
    icon,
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
        <div className="wk-ei-editor">
            <EntityHead
                name={name}
                icon={icon}
                badges={
                    <>
                        <WkBadge tone="accent">COST {info.cost}</WkBadge>
                        {info.groups.length > 0 ? <WkBadge>{info.groups.length} 个套装</WkBadge> : null}
                    </>
                }
            >
                <WkField label="COST">
                    <WkInput
                        type="number"
                        min={0}
                        value={info.cost}
                        disabled={disabled}
                        onChange={(event) => patch({ cost: Number(event.target.value) || 0 })}
                    />
                </WkField>
            </EntityHead>

            <EditorSection
                title={`所属套装（${info.groups.length}）`}
                aside={
                    <WkButton
                        size="sm"
                        variant="quiet"
                        disabled={disabled}
                        onClick={() => patch({ groups: [...info.groups, ''] })}
                    >
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加套装
                    </WkButton>
                }
            >
                {info.groups.length === 0 ? (
                    <p className="wk-ei-empty-inline">该声骸没有所属套装。</p>
                ) : (
                    <div className="wk-ei-chip-list">
                        {info.groups.map((group, index) => (
                            <div className="wk-ei-chip" key={index}>
                                <WkInput
                                    value={group}
                                    placeholder="套装名称"
                                    aria-label={`套装 ${index + 1}`}
                                    disabled={disabled}
                                    onChange={(event) =>
                                        patch({
                                            groups: patchAt(info.groups, index, event.target.value)
                                        })
                                    }
                                />
                                <RowTools
                                    index={index}
                                    length={info.groups.length}
                                    disabled={disabled}
                                    removeLabel="删除套装"
                                    onMove={(from, offset) =>
                                        patch({ groups: moveAt(info.groups, from, from + offset) })
                                    }
                                    onRemove={(from) =>
                                        patch({ groups: info.groups.filter((_, i) => i !== from) })
                                    }
                                />
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>

            <EditorSection title="声骸技能">
                <WkField label="技能描述">
                    <WkTextarea
                        value={info.skill.desc}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ skill: { ...info.skill, desc: event.target.value } })
                        }
                    />
                </WkField>

                <div className="wk-ei-subhead">
                    <span className="wk-ei-subtitle">倍率表</span>
                    <span className="wk-ei-note">每行伤害类型必填，且数量与倍率行一致</span>
                    <WkButton size="sm" variant="quiet" disabled={disabled} onClick={addValueRow}>
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加倍率行
                    </WkButton>
                </div>

                {info.skill.values.length === 0 ? (
                    <p className="wk-ei-empty-inline">暂无倍率行。</p>
                ) : (
                    <div className="wk-ei-values">
                        <div className="wk-ei-value-row wk-ei-value-row--echo wk-ei-value-head">
                            <span>#</span>
                            <span>名称</span>
                            <span>数值</span>
                            <span>属性</span>
                            <span>伤害类型</span>
                            <span />
                        </div>
                        {info.skill.values.map((row, rowIndex) => (
                            <div
                                className="wk-ei-value-row wk-ei-value-row--echo"
                                key={rowIndex}
                            >
                                <span className="wk-ei-row-index">{rowIndex + 1}</span>
                                <WkInput
                                    value={row[0]}
                                    aria-label={`倍率行 ${rowIndex + 1} 名称`}
                                    disabled={disabled}
                                    onChange={(event) => setValueField(rowIndex, 0, event.target.value)}
                                />
                                <WkInput
                                    value={row[1]}
                                    aria-label={`倍率行 ${rowIndex + 1} 数值`}
                                    disabled={disabled}
                                    onChange={(event) => setValueField(rowIndex, 1, event.target.value)}
                                />
                                <WkInput
                                    value={row[2]}
                                    aria-label={`倍率行 ${rowIndex + 1} 属性`}
                                    disabled={disabled}
                                    onChange={(event) => setValueField(rowIndex, 2, event.target.value)}
                                />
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
                                <RowTools
                                    index={rowIndex}
                                    length={info.skill.values.length}
                                    disabled={disabled}
                                    removeLabel="删除倍率行"
                                    onMove={moveValueRow}
                                    onRemove={removeValueRow}
                                />
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>
        </div>
    )
}
