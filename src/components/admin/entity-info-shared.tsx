'use client'

// 实体 info 编辑器共用件：区块标题、实体头部、行操作、伤害类型多选。
// 只做展示与交互，不引入新的字段：所有控件都只改已有 key 的值 / 数组项。
import type { ReactNode } from 'react'
import { Icon } from '@iconify/react'
import { WkIconButton } from '@/design'
import { DAMAGE_TYPES, DAMAGE_TYPE_SHORT } from '@/lib/upstream/game-terms'

/** @desc 四类编辑器共用的只读头部信息（图标来自 info 接口，不参与保存） */
export interface EntityEditorCommonProps {
    name: string
    icon: string
    disabled?: boolean
}

/** @desc 把数组中的一项从 from 移到 to（排序用，返回新数组） */
export function moveAt<T>(list: readonly T[], from: number, to: number): T[] {
    if (to < 0 || to >= list.length || from < 0 || from >= list.length || from === to) return [...list]
    const next = [...list]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    return next
}

/** @desc 替换数组中的一项（返回新数组） */
export function patchAt<T>(list: readonly T[], index: number, next: T): T[] {
    return list.map((item, i) => (i === index ? next : item))
}

/** @desc 实体头部：立绘（角色）、图标、名称、徽标与右侧字段区 */
export function EntityHead({
    name,
    icon,
    badges,
    children
}: {
    name: string
    icon: string
    badges?: ReactNode
    children?: ReactNode
}) {
    return (
        <div className="wk-ei-head">
            <div className="wk-ei-head-icon">
                {icon ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={icon} alt="" />
                ) : (
                    <Icon icon="mdi:cube-outline" width={22} height={22} aria-hidden="true" />
                )}
            </div>
            <div className="wk-ei-head-main">
                <div className="wk-ei-head-name">{name}</div>
                {badges ? <div className="wk-ei-head-badges">{badges}</div> : null}
            </div>
            {children ? <div className="wk-ei-head-fields">{children}</div> : null}
        </div>
    )
}

/** @desc 分区：一条细线 + 标题，不套第二层卡片 */
export function EditorSection({
    title,
    aside,
    children
}: {
    title: ReactNode
    aside?: ReactNode
    children: ReactNode
}) {
    return (
        <section className="wk-ei-section">
            <div className="wk-ei-section-head">
                <h3 className="wk-ei-section-title">{title}</h3>
                {aside}
            </div>
            {children}
        </section>
    )
}

/** @desc 字段网格：宽屏自动多列，窄屏自动单列 */
export function FieldGrid({ children }: { children: ReactNode }) {
    return <div className="wk-ei-grid">{children}</div>
}

/** @desc 数组行操作：上移 / 下移 / 删除（详情 summary 内点击不会顺手折叠） */
export function RowTools({
    index,
    length,
    onMove,
    onRemove,
    disabled,
    removeLabel = '删除'
}: {
    index: number
    length: number
    onMove: (index: number, offset: -1 | 1) => void
    onRemove: (index: number) => void
    disabled?: boolean
    removeLabel?: string
}) {
    return (
        <span
            className="wk-ei-row-tools"
            onClick={(event) => {
                // summary 里的按钮：既不能冒泡，也不能触发 details 的默认折叠
                event.stopPropagation()
                event.preventDefault()
            }}
        >
            <WkIconButton
                size="sm"
                variant="quiet"
                label="上移"
                disabled={disabled || index === 0}
                onClick={() => onMove(index, -1)}
            >
                <Icon icon="mdi:arrow-up" width={14} height={14} aria-hidden="true" />
            </WkIconButton>
            <WkIconButton
                size="sm"
                variant="quiet"
                label="下移"
                disabled={disabled || index === length - 1}
                onClick={() => onMove(index, 1)}
            >
                <Icon icon="mdi:arrow-down" width={14} height={14} aria-hidden="true" />
            </WkIconButton>
            <WkIconButton
                size="sm"
                variant="quiet"
                label={removeLabel}
                disabled={disabled}
                onClick={() => onRemove(index)}
            >
                <Icon icon="mdi:trash-can-outline" width={14} height={14} aria-hidden="true" />
            </WkIconButton>
        </span>
    )
}

/**
 * @desc 伤害类型多选：一行倍率一个。可以全部取消 = 该倍率不是伤害；
 *  白名单来自 spec/03，与 schema.ts 的 DAMAGE_TYPES 同源。
 */
export function DamageTypePicker({
    value,
    onChange,
    disabled,
    label
}: {
    value: readonly string[]
    onChange: (next: string[]) => void
    disabled?: boolean
    label: string
}) {
    const chips = value.length > 0 ? value : ['非伤害']
    return (
        <details className="wk-ei-damage">
            <summary
                className="wk-ei-damage-summary"
                aria-label={`${label}（可留空 = 非伤害）`}
                title={`${label}（可留空 = 非伤害）`}
            >
                {chips.map((damageType) => (
                    <span key={damageType} className="wk-ei-dtype-chip">
                        {damageType === '非伤害' ? '非伤害' : (DAMAGE_TYPE_SHORT[damageType] ?? damageType)}
                    </span>
                ))}
                <Icon icon="mdi:chevron-down" width={12} height={12} className="wk-ei-damage-chevron" aria-hidden="true" />
            </summary>
            <div className="wk-ei-damage-panel">
                <div className="wk-ei-damage-title">{label} · 可留空 = 非伤害</div>
                {DAMAGE_TYPES.map((damageType) => {
                    const on = value.includes(damageType)
                    return (
                        <label key={damageType} className="wk-ei-check">
                            <input
                                type="checkbox"
                                checked={on}
                                disabled={disabled}
                                onChange={() => {
                                    const next = on
                                        ? value.filter((item) => item !== damageType)
                                        : [...value, damageType]
                                    onChange(next)
                                }}
                            />
                            <span>{damageType}</span>
                        </label>
                    )
                })}
            </div>
        </details>
    )
}
