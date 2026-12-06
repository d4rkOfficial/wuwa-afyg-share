'use client'

// 角色 info 可视化编辑器：头部 / 定位标签 / 90 级白值 / 技能手风琴 / 固有属性 / 共鸣链。
// 所有变更都在完整 CharacterInfo 上做不可变更新，绝不新增顶层字段。
import { useState } from 'react'
import { Icon } from '@iconify/react'
import { WkBadge, WkButton, WkField, WkInput, WkSelect, WkTextarea } from '@/design'
import { ELEMENT_ORDER, WEAPON_TYPES } from '@/lib/upstream/game-terms'
import type { CharacterInfo, CharacterTag, SkillEntry } from '@/lib/upstream/types'
import {
    DamageTypePicker,
    EditorSection,
    EntityHead,
    FieldGrid,
    moveAt,
    patchAt,
    RowTools,
    type EntityEditorCommonProps
} from './entity-info-shared'

const SKILL_TYPES: SkillEntry['type'][] = [
    '常态攻击',
    '共鸣技能',
    '共鸣解放',
    '共鸣回路',
    '变奏技能',
    '延奏技能',
    '谐度破坏'
]

type SkillValueRow = [string, string, string, string | null, string | null]

/** @desc 上游倍率行可能只有 3 段；编辑时统一成 5 段（末两段空值写 null，schema 允许） */
function toValueRow(row: SkillEntry['values'][number]): SkillValueRow {
    return [row[0], row[1], row[2], row[3] ?? null, row[4] ?? null]
}

/** @desc 伤害类型与倍率行逐行对齐；无 element 的行是「非伤害」，保持空数组 */
function alignedDamageTypes(skill: SkillEntry): string[][] {
    return skill.values.map((row, index) => skill.damageTypes[index] ?? (row[2] ? ['其它类型伤害'] : []))
}

export default function EntityInfoCharacterEditor({
    name,
    icon,
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: CharacterInfo
    onChange: (next: CharacterInfo) => void
}) {
    const [openSkill, setOpenSkill] = useState<number | null>(0)
    /** @desc 旧覆盖行可能没有 inherentSkills：编辑时按空数组处理 */
    const inherentSkills = info.inherentSkills ?? []

    const patch = (next: Partial<CharacterInfo>) => onChange({ ...info, ...next })

    function patchTag(index: number, next: CharacterTag) {
        patch({ tags: patchAt(info.tags, index, next) })
    }

    function addTag() {
        const id = `custom-${Date.now().toString(36)}-${info.tags.length}`
        patch({
            tags: [...info.tags, { id, name: '新标签', desc: '', color: '#c95762', icon: '' }]
        })
    }

    function patchSkill(index: number, next: Partial<SkillEntry>) {
        patch({ skills: patchAt(info.skills, index, { ...info.skills[index], ...next }) })
    }

    function addSkill() {
        patch({
            skills: [
                ...info.skills,
                { name: '新技能', type: '常态攻击', desc: '', values: [], damageTypes: [] }
            ]
        })
        setOpenSkill(info.skills.length)
    }

    function removeSkill(index: number) {
        patch({ skills: info.skills.filter((_, i) => i !== index) })
        setOpenSkill((prev) => {
            if (prev === null) return null
            if (prev === index) return null
            return prev > index ? prev - 1 : prev
        })
    }

    function moveSkill(index: number, offset: -1 | 1) {
        patch({ skills: moveAt(info.skills, index, index + offset) })
        setOpenSkill((prev) => (prev === index ? index + offset : prev))
    }

    function setValueField(
        skillIndex: number,
        rowIndex: number,
        field: 0 | 1 | 2 | 3 | 4,
        raw: string
    ) {
        const skill = info.skills[skillIndex]
        const values = skill.values.map((row, index) => {
            if (index !== rowIndex) return row
            const next = toValueRow(row)
            if (field === 3 || field === 4) next[field] = raw ? raw : null
            else next[field] = raw
            return next as unknown as SkillEntry['values'][number]
        })
        patchSkill(skillIndex, { values })
    }

    function addValueRow(skillIndex: number) {
        const skill = info.skills[skillIndex]
        patchSkill(skillIndex, {
            values: [
                ...skill.values,
                ['新倍率', '0', '', null, null] as unknown as SkillEntry['values'][number]
            ],
            damageTypes: [...alignedDamageTypes(skill), []]
        })
    }

    function removeValueRow(skillIndex: number, rowIndex: number) {
        const skill = info.skills[skillIndex]
        patchSkill(skillIndex, {
            values: skill.values.filter((_, index) => index !== rowIndex),
            damageTypes: alignedDamageTypes(skill).filter((_, index) => index !== rowIndex)
        })
    }

    function moveValueRow(skillIndex: number, rowIndex: number, offset: -1 | 1) {
        const skill = info.skills[skillIndex]
        const to = rowIndex + offset
        patchSkill(skillIndex, {
            values: moveAt(skill.values, rowIndex, to),
            damageTypes: moveAt(alignedDamageTypes(skill), rowIndex, to)
        })
    }

    function setRowDamageTypes(skillIndex: number, rowIndex: number, next: string[]) {
        const skill = info.skills[skillIndex]
        patchSkill(skillIndex, { damageTypes: patchAt(alignedDamageTypes(skill), rowIndex, next) })
    }

    function patchInherentSkill(index: number, key: 'name' | 'desc', value: string) {
        patch({
            inherentSkills: patchAt(inherentSkills, index, { ...inherentSkills[index], [key]: value })
        })
    }

    function patchStatNode(index: number, key: 'name' | 'desc', value: string) {
        patch({
            statNodes: patchAt(info.statNodes, index, { ...info.statNodes[index], [key]: value })
        })
    }

    function patchChain(index: number, key: 'name' | 'desc', value: string) {
        patch({ chains: patchAt(info.chains, index, { ...info.chains[index], [key]: value }) })
    }

    return (
        <div className="wk-ei-editor">
            <EntityHead
                name={name}
                icon={icon}
                badges={
                    <>
                        <WkBadge tone="accent">{info.rarity} 星</WkBadge>
                        <WkBadge>{info.element}</WkBadge>
                        <WkBadge>{info.weaponType}</WkBadge>
                    </>
                }
            >
                <WkField label="稀有度">
                    <WkSelect
                        value={String(info.rarity)}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ rarity: Number(event.target.value) === 4 ? 4 : 5 })
                        }
                    >
                        <option value="4">4 星</option>
                        <option value="5">5 星</option>
                    </WkSelect>
                </WkField>
                <WkField label="属性">
                    <WkSelect
                        value={info.element}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ element: event.target.value as CharacterInfo['element'] })
                        }
                    >
                        {ELEMENT_ORDER.map((element) => (
                            <option key={element} value={element}>
                                {element}
                            </option>
                        ))}
                    </WkSelect>
                </WkField>
                <WkField label="武器类型">
                    <WkSelect
                        value={info.weaponType}
                        disabled={disabled}
                        onChange={(event) =>
                            patch({ weaponType: event.target.value as CharacterInfo['weaponType'] })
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

            <EditorSection
                title={`定位标签（${info.tags.length}）`}
                aside={
                    <WkButton size="sm" variant="quiet" disabled={disabled} onClick={addTag}>
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加标签
                    </WkButton>
                }
            >
                {info.tags.length === 0 ? (
                    <p className="wk-ei-empty-inline">暂无定位标签，可添加数组项。</p>
                ) : (
                    <div className="wk-ei-rows">
                        {info.tags.map((tag, index) => (
                            <div className="wk-ei-row" key={tag.id || index}>
                                <div className="wk-ei-row-head">
                                    <span className="wk-ei-row-title">标签 {index + 1}</span>
                                    <RowTools
                                        index={index}
                                        length={info.tags.length}
                                        disabled={disabled}
                                        removeLabel="删除标签"
                                        onMove={(from, offset) =>
                                            patch({ tags: moveAt(info.tags, from, from + offset) })
                                        }
                                        onRemove={(from) =>
                                            patch({ tags: info.tags.filter((_, i) => i !== from) })
                                        }
                                    />
                                </div>
                                <FieldGrid>
                                    <WkField label="名称">
                                        <WkInput
                                            value={tag.name}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                patchTag(index, { ...tag, name: event.target.value })
                                            }
                                        />
                                    </WkField>
                                    <WkField label="颜色">
                                        <div className="wk-ei-color">
                                            <span
                                                className="wk-ei-color-dot"
                                                style={{ background: tag.color || 'transparent' }}
                                                aria-hidden="true"
                                            />
                                            <WkInput
                                                value={tag.color}
                                                placeholder="#RRGGBB"
                                                disabled={disabled}
                                                onChange={(event) =>
                                                    patchTag(index, { ...tag, color: event.target.value })
                                                }
                                            />
                                        </div>
                                    </WkField>
                                    <WkField label="图标标识">
                                        <WkInput
                                            value={tag.icon}
                                            placeholder="如 SP_RoleLabelI8"
                                            disabled={disabled}
                                            onChange={(event) =>
                                                patchTag(index, { ...tag, icon: event.target.value })
                                            }
                                        />
                                    </WkField>
                                    <WkField label="ID（只读）">
                                        <WkInput value={tag.id} disabled readOnly />
                                    </WkField>
                                </FieldGrid>
                                <WkField label="描述">
                                    <WkTextarea
                                        value={tag.desc}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchTag(index, { ...tag, desc: event.target.value })
                                        }
                                    />
                                </WkField>
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>

            <EditorSection title="90 级白值">
                <FieldGrid>
                    <WkField label="生命">
                        <WkInput
                            type="number"
                            value={info.lv90BaseStats.hp}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({
                                    lv90BaseStats: {
                                        ...info.lv90BaseStats,
                                        hp: Number(event.target.value) || 0
                                    }
                                })
                            }
                        />
                    </WkField>
                    <WkField label="攻击">
                        <WkInput
                            type="number"
                            value={info.lv90BaseStats.atk}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({
                                    lv90BaseStats: {
                                        ...info.lv90BaseStats,
                                        atk: Number(event.target.value) || 0
                                    }
                                })
                            }
                        />
                    </WkField>
                    <WkField label="防御">
                        <WkInput
                            type="number"
                            value={info.lv90BaseStats.def}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({
                                    lv90BaseStats: {
                                        ...info.lv90BaseStats,
                                        def: Number(event.target.value) || 0
                                    }
                                })
                            }
                        />
                    </WkField>
                    <WkField label="谐度破坏">
                        <WkInput
                            type="number"
                            value={info.lv90BaseStats.tuneBreakBoost}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({
                                    lv90BaseStats: {
                                        ...info.lv90BaseStats,
                                        tuneBreakBoost: Number(event.target.value) || 0
                                    }
                                })
                            }
                        />
                    </WkField>
                </FieldGrid>
            </EditorSection>

            <EditorSection
                title={`技能（${info.skills.length}）`}
                aside={
                    <WkButton size="sm" variant="quiet" disabled={disabled} onClick={addSkill}>
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加技能
                    </WkButton>
                }
            >
                {info.skills.length === 0 ? (
                    <p className="wk-ei-empty-inline">暂无技能，可添加数组项。</p>
                ) : (
                    info.skills.map((skill, skillIndex) => {
                        const open = openSkill === skillIndex
                        const damageTypes = alignedDamageTypes(skill)
                        return (
                            <details
                                key={skillIndex}
                                className="wk-ei-acc"
                                open={open}
                                onToggle={(event) => {
                                    const isOpen = event.currentTarget.open
                                    setOpenSkill((prev) => {
                                        if (isOpen) return skillIndex
                                        return prev === skillIndex ? null : prev
                                    })
                                }}
                            >
                                <summary className="wk-ei-acc-summary">
                                    <span className="wk-ei-acc-index">{skillIndex + 1}</span>
                                    <span className="wk-ei-acc-title">
                                        {skill.name.trim() || '（未命名技能）'}
                                    </span>
                                    <WkBadge>{skill.type}</WkBadge>
                                    <span className="wk-ei-acc-meta">{skill.values.length} 行倍率</span>
                                    <span className="wk-ei-spacer" />
                                    <RowTools
                                        index={skillIndex}
                                        length={info.skills.length}
                                        disabled={disabled}
                                        removeLabel="删除技能"
                                        onMove={moveSkill}
                                        onRemove={removeSkill}
                                    />
                                </summary>
                                <div className="wk-ei-acc-body">
                                    <FieldGrid>
                                        <WkField label="名称">
                                            <WkInput
                                                value={skill.name}
                                                disabled={disabled}
                                                onChange={(event) =>
                                                    patchSkill(skillIndex, { name: event.target.value })
                                                }
                                            />
                                        </WkField>
                                        <WkField label="类型">
                                            <WkSelect
                                                value={skill.type}
                                                disabled={disabled}
                                                onChange={(event) =>
                                                    patchSkill(skillIndex, {
                                                        type: event.target.value as SkillEntry['type']
                                                    })
                                                }
                                            >
                                                {SKILL_TYPES.map((type) => (
                                                    <option key={type} value={type}>
                                                        {type}
                                                    </option>
                                                ))}
                                            </WkSelect>
                                        </WkField>
                                    </FieldGrid>
                                    <WkField label="描述">
                                        <WkTextarea
                                            value={skill.desc}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                patchSkill(skillIndex, { desc: event.target.value })
                                            }
                                        />
                                    </WkField>

                                    <div className="wk-ei-subhead">
                                        <span className="wk-ei-subtitle">倍率表</span>
                                        <span className="wk-ei-note">
                                            每行伤害类型必填，且数量与倍率行一致
                                        </span>
                                        <WkButton
                                            size="sm"
                                            variant="quiet"
                                            disabled={disabled}
                                            onClick={() => addValueRow(skillIndex)}
                                        >
                                            <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                                            添加倍率行
                                        </WkButton>
                                    </div>

                                    {skill.values.length === 0 ? (
                                        <p className="wk-ei-empty-inline">暂无倍率行。</p>
                                    ) : (
                                        <div className="wk-ei-values">
                                            <div className="wk-ei-value-row wk-ei-value-head">
                                                <span>#</span>
                                                <span>名称</span>
                                                <span>数值</span>
                                                <span>属性</span>
                                                <span>能量</span>
                                                <span>偏谐</span>
                                                <span>伤害类型</span>
                                                <span />
                                            </div>
                                            {skill.values.map((row, rowIndex) => (
                                                <div className="wk-ei-value-row" key={rowIndex}>
                                                    <span className="wk-ei-row-index">{rowIndex + 1}</span>
                                                    <WkInput
                                                        value={row[0]}
                                                        aria-label={`倍率行 ${rowIndex + 1} 名称`}
                                                        disabled={disabled}
                                                        onChange={(event) =>
                                                            setValueField(skillIndex, rowIndex, 0, event.target.value)
                                                        }
                                                    />
                                                    <WkInput
                                                        value={row[1]}
                                                        aria-label={`倍率行 ${rowIndex + 1} 数值`}
                                                        disabled={disabled}
                                                        onChange={(event) =>
                                                            setValueField(skillIndex, rowIndex, 1, event.target.value)
                                                        }
                                                    />
                                                    <WkInput
                                                        value={row[2]}
                                                        aria-label={`倍率行 ${rowIndex + 1} 属性`}
                                                        disabled={disabled}
                                                        onChange={(event) =>
                                                            setValueField(skillIndex, rowIndex, 2, event.target.value)
                                                        }
                                                    />
                                                    <WkInput
                                                        value={row[3] ?? ''}
                                                        placeholder="—"
                                                        aria-label={`倍率行 ${rowIndex + 1} 共鸣能量`}
                                                        disabled={disabled}
                                                        onChange={(event) =>
                                                            setValueField(skillIndex, rowIndex, 3, event.target.value)
                                                        }
                                                    />
                                                    <WkInput
                                                        value={row[4] ?? ''}
                                                        placeholder="—"
                                                        aria-label={`倍率行 ${rowIndex + 1} 偏谐值`}
                                                        disabled={disabled}
                                                        onChange={(event) =>
                                                            setValueField(skillIndex, rowIndex, 4, event.target.value)
                                                        }
                                                    />
                                                    <DamageTypePicker
                                                        label={`倍率行 ${rowIndex + 1} 伤害类型`}
                                                        value={
                                                            damageTypes[rowIndex] ??
                                                            (row[2] ? ['其它类型伤害'] : [])
                                                        }
                                                        disabled={disabled}
                                                        onChange={(next) =>
                                                            setRowDamageTypes(skillIndex, rowIndex, next)
                                                        }
                                                    />
                                                    <RowTools
                                                        index={rowIndex}
                                                        length={skill.values.length}
                                                        disabled={disabled}
                                                        removeLabel="删除倍率行"
                                                        onMove={(from, offset) =>
                                                            moveValueRow(skillIndex, from, offset)
                                                        }
                                                        onRemove={(from) => removeValueRow(skillIndex, from)}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </details>
                        )
                    })
                )}
            </EditorSection>

            <EditorSection
                title={`固有技能（${inherentSkills.length}）`}
                aside={
                    <WkButton
                        size="sm"
                        variant="quiet"
                        disabled={disabled}
                        onClick={() =>
                            patch({ inherentSkills: [...inherentSkills, { name: '新固有技能', desc: '' }] })
                        }
                    >
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加固有技能
                    </WkButton>
                }
            >
                {inherentSkills.length === 0 ? (
                    <p className="wk-ei-empty-inline">暂无固有技能。</p>
                ) : (
                    <div className="wk-ei-rows">
                        {inherentSkills.map((node, index) => (
                            <div className="wk-ei-row" key={index}>
                                <div className="wk-ei-row-head">
                                    <span className="wk-ei-row-title">固有技能 {index + 1}</span>
                                    <RowTools
                                        index={index}
                                        length={inherentSkills.length}
                                        disabled={disabled}
                                        removeLabel="删除固有技能"
                                        onMove={(from, offset) =>
                                            patch({ inherentSkills: moveAt(inherentSkills, from, from + offset) })
                                        }
                                        onRemove={(from) =>
                                            patch({ inherentSkills: inherentSkills.filter((_, i) => i !== from) })
                                        }
                                    />
                                </div>
                                <FieldGrid>
                                    <WkField label="名称">
                                        <WkInput
                                            value={node.name}
                                            disabled={disabled}
                                            onChange={(event) => patchInherentSkill(index, 'name', event.target.value)}
                                        />
                                    </WkField>
                                    <WkField label="描述">
                                        <WkTextarea
                                            value={node.desc}
                                            disabled={disabled}
                                            onChange={(event) => patchInherentSkill(index, 'desc', event.target.value)}
                                        />
                                    </WkField>
                                </FieldGrid>
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>

            <EditorSection
                title={`固有属性（${info.statNodes.length}）`}
                aside={
                    <WkButton
                        size="sm"
                        variant="quiet"
                        disabled={disabled}
                        onClick={() => patch({ statNodes: [...info.statNodes, { name: '新固有属性', desc: '' }] })}
                    >
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加固有属性
                    </WkButton>
                }
            >
                {info.statNodes.length === 0 ? (
                    <p className="wk-ei-empty-inline">暂无固有属性。</p>
                ) : (
                    <div className="wk-ei-rows">
                        {info.statNodes.map((node, index) => (
                            <div className="wk-ei-row" key={index}>
                                <div className="wk-ei-row-head">
                                    <span className="wk-ei-row-title">固有属性 {index + 1}</span>
                                    <RowTools
                                        index={index}
                                        length={info.statNodes.length}
                                        disabled={disabled}
                                        removeLabel="删除固有属性"
                                        onMove={(from, offset) =>
                                            patch({ statNodes: moveAt(info.statNodes, from, from + offset) })
                                        }
                                        onRemove={(from) =>
                                            patch({ statNodes: info.statNodes.filter((_, i) => i !== from) })
                                        }
                                    />
                                </div>
                                <FieldGrid>
                                    <WkField label="名称">
                                        <WkInput
                                            value={node.name}
                                            disabled={disabled}
                                            onChange={(event) => patchStatNode(index, 'name', event.target.value)}
                                        />
                                    </WkField>
                                    <WkField label="描述">
                                        <WkTextarea
                                            value={node.desc}
                                            disabled={disabled}
                                            onChange={(event) => patchStatNode(index, 'desc', event.target.value)}
                                        />
                                    </WkField>
                                </FieldGrid>
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>

            <EditorSection
                title={`共鸣链（${info.chains.length}）`}
                aside={
                    <WkButton
                        size="sm"
                        variant="quiet"
                        disabled={disabled}
                        onClick={() => patch({ chains: [...info.chains, { name: '新共鸣链', desc: '' }] })}
                    >
                        <Icon icon="mdi:plus" width={14} height={14} aria-hidden="true" />
                        添加共鸣链
                    </WkButton>
                }
            >
                {info.chains.length === 0 ? (
                    <p className="wk-ei-empty-inline">暂无共鸣链。</p>
                ) : (
                    <div className="wk-ei-rows">
                        {info.chains.map((chain, index) => (
                            <div className="wk-ei-row" key={index}>
                                <div className="wk-ei-row-head">
                                    <span className="wk-ei-row-title">共鸣链 {index + 1}</span>
                                    <RowTools
                                        index={index}
                                        length={info.chains.length}
                                        disabled={disabled}
                                        removeLabel="删除共鸣链"
                                        onMove={(from, offset) =>
                                            patch({ chains: moveAt(info.chains, from, from + offset) })
                                        }
                                        onRemove={(from) =>
                                            patch({ chains: info.chains.filter((_, i) => i !== from) })
                                        }
                                    />
                                </div>
                                <FieldGrid>
                                    <WkField label="名称">
                                        <WkInput
                                            value={chain.name}
                                            disabled={disabled}
                                            onChange={(event) => patchChain(index, 'name', event.target.value)}
                                        />
                                    </WkField>
                                    <WkField label="描述">
                                        <WkTextarea
                                            value={chain.desc}
                                            disabled={disabled}
                                            onChange={(event) => patchChain(index, 'desc', event.target.value)}
                                        />
                                    </WkField>
                                </FieldGrid>
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>
        </div>
    )
}
