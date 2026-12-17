'use client'

// 角色 info 可视化编辑器：头部 / 定位标签 / 90 级白值 / 技能手风琴 / 固有属性 / 共鸣链。
// 所有变更都在完整 CharacterInfo 上做不可变更新，绝不新增顶层字段。
import WkGlyph from '@/components/wk/wk-glyph'
import { WkButton, WkField, WkInput, WkTextarea } from '@/design'
import type { CharacterInfo, CharacterTag, SkillEntry } from '@/lib/upstream/types'
import {
    DamageTypePicker,
    moveAt,
    patchAt,
    RowTools,
    type EntityEditorCommonProps
} from './entity-info-shared'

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
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: CharacterInfo
    onChange: (next: CharacterInfo) => void
}) {
    /** @desc 旧覆盖行可能没有 inherentSkills：编辑时按空数组处理 */
    const inherentSkills = info.inherentSkills ?? []

    const patch = (next: Partial<CharacterInfo>) => onChange({ ...info, ...next })

    function patchTag(index: number, next: CharacterTag) {
        patch({ tags: patchAt(info.tags, index, next) })
    }

    function addTag() {
        const id = `custom-${Date.now().toString(36)}-${info.tags.length}`
        patch({
            tags: [...info.tags, { id, name: '新标签', desc: '', color: '#0f766e', icon: '' }]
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
    }

    function removeSkill(index: number) {
        patch({ skills: info.skills.filter((_, i) => i !== index) })
    }

    function moveSkill(index: number, offset: -1 | 1) {
        patch({ skills: moveAt(info.skills, index, index + offset) })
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
        <div className="wk-fx-inner">
            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">基础</h2>
                <div className="wk-fx-grid wk-fx-grid--3">
                    <WkField label="稀有度">
                        <WkInput
                            type="number"
                            value={info.rarity}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ rarity: Number(event.target.value) as CharacterInfo['rarity'] })
                            }
                        />
                    </WkField>
                    <WkField label="属性">
                        <WkInput
                            value={info.element}
                            disabled={disabled}
                            onChange={(event) => patch({ element: event.target.value as CharacterInfo['element'] })}
                        />
                    </WkField>
                    <WkField label="武器类型">
                        <WkInput
                            value={info.weaponType}
                            disabled={disabled}
                            onChange={(event) =>
                                patch({ weaponType: event.target.value as CharacterInfo['weaponType'] })
                            }
                        />
                    </WkField>
                </div>
            </section>

            <section className="wk-fx-card">
                <h2 className="wk-fx-card-title">90 级基础属性</h2>
                <div className="wk-fx-grid">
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
                    <WkField label="谐度增幅">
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
                </div>
            </section>

            <section className="wk-fx-card">
                <div className="wk-fx-card-head">
                    <h2 className="wk-fx-card-title">定位标签</h2>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={addTag}
                        >
                            添加标签
                        </WkButton>
                    </div>
                </div>
                {info.tags.length > 0 && (
                    <div className="wk-fx-slots">
                        {info.tags.map((tag, index) => (
                            <div key={tag.id || index} className="wk-fx-item">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">
                                        {tag.name.trim() || '未命名标签'}
                                    </span>
                                    <div className="wk-fx-item-actions">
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
                                </div>
                                <div className="wk-fx-grid">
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
                                        <WkInput
                                            value={tag.color}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                patchTag(index, { ...tag, color: event.target.value })
                                            }
                                        />
                                    </WkField>
                                    <WkField label="图标标识">
                                        <WkInput
                                            value={tag.icon}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                patchTag(index, { ...tag, icon: event.target.value })
                                            }
                                        />
                                    </WkField>
                                    <WkField label="ID">
                                        <div className="wk-fx-readonly">{tag.id || '—'}</div>
                                    </WkField>
                                </div>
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
            </section>

            <section className="wk-fx-card">
                <div className="wk-fx-card-head">
                    <h2 className="wk-fx-card-title">技能</h2>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={addSkill}
                        >
                            添加技能
                        </WkButton>
                    </div>
                </div>
                {info.skills.length > 0 && (
                    <div className="wk-fx-slots">
                        {info.skills.map((skill, skillIndex) => (
                            <div key={skillIndex} className="wk-fx-item">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">
                                        {skill.name.trim() || '未命名技能'}
                                    </span>
                                    <div className="wk-fx-item-actions">
                                        <RowTools
                                            index={skillIndex}
                                            length={info.skills.length}
                                            disabled={disabled}
                                            removeLabel="删除技能"
                                            onMove={moveSkill}
                                            onRemove={removeSkill}
                                        />
                                    </div>
                                </div>
                                <div className="wk-fx-grid">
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
                                        <WkInput
                                            value={skill.type}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                patchSkill(skillIndex, {
                                                    type: event.target.value as SkillEntry['type']
                                                })
                                            }
                                        />
                                    </WkField>
                                </div>
                                <WkField label="描述">
                                    <WkTextarea
                                        value={skill.desc}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchSkill(skillIndex, { desc: event.target.value })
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
                                            onClick={() => addValueRow(skillIndex)}
                                        >
                                            添加倍率行
                                        </WkButton>
                                    </div>
                                </div>

                                {skill.values.length > 0 && (
                                    <div className="wk-fx-slots">
                                        {skill.values.map((row, rowIndex) => (
                                            <div key={rowIndex} className="wk-fx-rule">
                                                <div className="wk-fx-item-head">
                                                    <span className="wk-fx-item-title">
                                                        倍率 {rowIndex + 1}
                                                    </span>
                                                    <div className="wk-fx-item-actions">
                                                        <RowTools
                                                            index={rowIndex}
                                                            length={skill.values.length}
                                                            disabled={disabled}
                                                            removeLabel="删除倍率行"
                                                            onMove={(from, offset) =>
                                                                moveValueRow(skillIndex, from, offset)
                                                            }
                                                            onRemove={(from) =>
                                                                removeValueRow(skillIndex, from)
                                                            }
                                                        />
                                                    </div>
                                                </div>
                                                <div className="wk-fx-grid">
                                                    <WkField label="名称">
                                                        <WkInput
                                                            value={row[0]}
                                                            disabled={disabled}
                                                            onChange={(event) =>
                                                                setValueField(
                                                                    skillIndex,
                                                                    rowIndex,
                                                                    0,
                                                                    event.target.value
                                                                )
                                                            }
                                                        />
                                                    </WkField>
                                                    <WkField label="数值">
                                                        <WkInput
                                                            value={row[1]}
                                                            disabled={disabled}
                                                            onChange={(event) =>
                                                                setValueField(
                                                                    skillIndex,
                                                                    rowIndex,
                                                                    1,
                                                                    event.target.value
                                                                )
                                                            }
                                                        />
                                                    </WkField>
                                                    <WkField label="属性">
                                                        <WkInput
                                                            value={row[2]}
                                                            disabled={disabled}
                                                            onChange={(event) =>
                                                                setValueField(
                                                                    skillIndex,
                                                                    rowIndex,
                                                                    2,
                                                                    event.target.value
                                                                )
                                                            }
                                                        />
                                                    </WkField>
                                                    <WkField label="能量">
                                                        <WkInput
                                                            value={row[3] ?? ''}
                                                            disabled={disabled}
                                                            onChange={(event) =>
                                                                setValueField(
                                                                    skillIndex,
                                                                    rowIndex,
                                                                    3,
                                                                    event.target.value
                                                                )
                                                            }
                                                        />
                                                    </WkField>
                                                    <WkField label="偏谐">
                                                        <WkInput
                                                            value={row[4] ?? ''}
                                                            disabled={disabled}
                                                            onChange={(event) =>
                                                                setValueField(
                                                                    skillIndex,
                                                                    rowIndex,
                                                                    4,
                                                                    event.target.value
                                                                )
                                                            }
                                                        />
                                                    </WkField>
                                                    <WkField label="伤害类型">
                                                        <DamageTypePicker
                                                            label={`倍率行 ${rowIndex + 1} 伤害类型`}
                                                            value={
                                                                skill.damageTypes[rowIndex] ??
                                                                (row[2] ? ['其它类型伤害'] : [])
                                                            }
                                                            disabled={disabled}
                                                            onChange={(next) =>
                                                                setRowDamageTypes(
                                                                    skillIndex,
                                                                    rowIndex,
                                                                    next
                                                                )
                                                            }
                                                        />
                                                    </WkField>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <section className="wk-fx-card">
                <div className="wk-fx-card-head">
                    <h2 className="wk-fx-card-title">固有技能</h2>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={() =>
                                patch({ inherentSkills: [...inherentSkills, { name: '新固有技能', desc: '' }] })
                            }
                        >
                            添加固有技能
                        </WkButton>
                    </div>
                </div>
                {inherentSkills.length > 0 && (
                    <div className="wk-fx-slots">
                        {inherentSkills.map((item, index) => (
                            <div key={index} className="wk-fx-item">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">
                                        {item.name.trim() || '未命名固有技能'}
                                    </span>
                                    <div className="wk-fx-item-actions">
                                        <RowTools
                                            index={index}
                                            length={inherentSkills.length}
                                            disabled={disabled}
                                            removeLabel="删除固有技能"
                                            onMove={(from, offset) =>
                                                patch({
                                                    inherentSkills: moveAt(
                                                        inherentSkills,
                                                        from,
                                                        from + offset
                                                    )
                                                })
                                            }
                                            onRemove={(from) =>
                                                patch({
                                                    inherentSkills: inherentSkills.filter((_, i) => i !== from)
                                                })
                                            }
                                        />
                                    </div>
                                </div>
                                <WkField label="名称">
                                    <WkInput
                                        value={item.name}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchInherentSkill(index, 'name', event.target.value)
                                        }
                                    />
                                </WkField>
                                <WkField label="描述">
                                    <WkTextarea
                                        value={item.desc}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchInherentSkill(index, 'desc', event.target.value)
                                        }
                                    />
                                </WkField>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <section className="wk-fx-card">
                <div className="wk-fx-card-head">
                    <h2 className="wk-fx-card-title">固有属性</h2>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={() =>
                                patch({ statNodes: [...info.statNodes, { name: '新固有属性', desc: '' }] })
                            }
                        >
                            添加固有属性
                        </WkButton>
                    </div>
                </div>
                {info.statNodes.length > 0 && (
                    <div className="wk-fx-slots">
                        {info.statNodes.map((node, index) => (
                            <div key={index} className="wk-fx-item">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">
                                        {node.name.trim() || '未命名固有属性'}
                                    </span>
                                    <div className="wk-fx-item-actions">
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
                                </div>
                                <WkField label="名称">
                                    <WkInput
                                        value={node.name}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchStatNode(index, 'name', event.target.value)
                                        }
                                    />
                                </WkField>
                                <WkField label="描述">
                                    <WkTextarea
                                        value={node.desc}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchStatNode(index, 'desc', event.target.value)
                                        }
                                    />
                                </WkField>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            <section className="wk-fx-card">
                <div className="wk-fx-card-head">
                    <h2 className="wk-fx-card-title">共鸣链</h2>
                    <div className="wk-fx-card-actions">
                        <WkButton
                            size="sm"
                            disabled={disabled}
                            leading={<WkGlyph name="plus" className="wk-nav-icon" />}
                            onClick={() =>
                                patch({ chains: [...info.chains, { name: '新共鸣链', desc: '' }] })
                            }
                        >
                            添加共鸣链
                        </WkButton>
                    </div>
                </div>
                {info.chains.length > 0 && (
                    <div className="wk-fx-slots">
                        {info.chains.map((chain, index) => (
                            <div key={index} className="wk-fx-item">
                                <div className="wk-fx-item-head">
                                    <span className="wk-fx-item-title">
                                        {chain.name.trim() || '未命名共鸣链'}
                                    </span>
                                    <div className="wk-fx-item-actions">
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
                                </div>
                                <WkField label="名称">
                                    <WkInput
                                        value={chain.name}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchChain(index, 'name', event.target.value)
                                        }
                                    />
                                </WkField>
                                <WkField label="描述">
                                    <WkTextarea
                                        value={chain.desc}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            patchChain(index, 'desc', event.target.value)
                                        }
                                    />
                                </WkField>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    )
}
