'use client'

// 实体 info 编辑器共用件：区块标题、实体头部、行操作、伤害类型多选。
// 只做展示与交互，不引入新的字段：所有控件都只改已有 key 的值 / 数组项。
import type { ReactNode } from 'react'
import { Icon } from '@iconify/react'
import WkGlyph from '@/components/wk/wk-glyph'
import { WkIconButton, WkInput } from '@/design'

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
                label="上移"
                disabled={disabled || index === 0}
                onClick={() => onMove(index, -1)}
            >
                <WkGlyph name="up" className="wk-nav-icon" />
            </WkIconButton>
            <WkIconButton
                size="sm"
                label="下移"
                disabled={disabled || index === length - 1}
                onClick={() => onMove(index, 1)}
            >
                <WkGlyph name="down" className="wk-nav-icon" />
            </WkIconButton>
            <WkIconButton
                size="sm"
                variant="danger"
                label={removeLabel}
                disabled={disabled}
                onClick={() => onRemove(index)}
            >
                <WkGlyph name="trash" className="wk-nav-icon" />
            </WkIconButton>
        </span>
    )
}

/**
 * @desc 伤害类型自由填写：多个值用逗号/顿号分隔；留空表示非伤害，不限制取值。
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
    return (
        <WkInput
            value={value.join('、')}
            aria-label={label}
            disabled={disabled}
            onChange={(event) =>
                onChange(
                    event.target.value
                        .split(/[，,、]/)
                        .map((item) => item.trim())
                        .filter(Boolean)
                )
            }
        />
    )
}
