'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import { isImeComposing } from '@/lib/keyboard'
import { useIsMobile } from '@/lib/use-mobile'

export interface SelectOption {
    value: string
    label: string
}

export interface SelectGroup {
    label: string
    options: SelectOption[]
    /** 分组标题图标路径（可选） */
    icon?: string
    /** 分组标题强调色（可选，作用于图标与标签） */
    accentColor?: string
}

interface Props {
    value: string
    onChange: (value: string) => void
    placeholder?: string
    options?: SelectOption[]
    groups?: SelectGroup[]
    icon?: string
    ariaLabel?: string
    // 顶部“全部”选项（value 为 ''），如“全部角色”
    allOption?: string
}

const PANEL_MAX_HEIGHT = 256

// 自定义下拉：Portal 到 body + fixed 定位（不被父容器裁剪、自动视口对齐，空间不足向上弹）
export default function SelectMenu({
    value,
    onChange,
    placeholder = '请选择',
    options,
    groups,
    icon,
    ariaLabel,
    allOption
}: Props) {
    const [open, setOpen] = useState(false)
    const isMobile = useIsMobile()
    const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const panelRef = useRef<HTMLDivElement>(null)

    const flatOptions: SelectOption[] = groups?.flatMap((g) => g.options) ?? options ?? []
    const current = flatOptions.find((o) => o.value === value)

    function toggleOpen() {
        if (open) {
            setOpen(false)
            return
        }
        const el = triggerRef.current
        if (!el) return
        const r = el.getBoundingClientRect()
        const vw = window.innerWidth
        const vh = window.innerHeight
        const width = Math.min(Math.max(r.width, 176), vw - 16)
        const left = Math.max(8, Math.min(r.left, vw - width - 8))
        const up = r.bottom + PANEL_MAX_HEIGHT > vh
        const top = up ? Math.max(8, r.top - PANEL_MAX_HEIGHT) : r.bottom
        setPos({ left, top, width, up })
        setOpen(true)
    }

    useEffect(() => {
        if (!open) return
        function onDocMouseDown(e: MouseEvent) {
            if (triggerRef.current?.contains(e.target as Node)) return
            if (panelRef.current?.contains(e.target as Node)) return
            setOpen(false)
        }
        function onDocKey(e: KeyboardEvent) {
            if (isImeComposing(e)) return
            if (e.key === 'Escape') setOpen(false)
        }
        function onScroll(e: Event) {
            // 面板自身滚动不关闭，仅页面/外部滚动关闭
            const target = e.target as Node
            if (panelRef.current?.contains(target)) return
            setOpen(false)
        }
        document.addEventListener('mousedown', onDocMouseDown)
        document.addEventListener('keydown', onDocKey)
        window.addEventListener('scroll', onScroll, true)
        return () => {
            document.removeEventListener('mousedown', onDocMouseDown)
            document.removeEventListener('keydown', onDocKey)
            window.removeEventListener('scroll', onScroll, true)
        }
    }, [open])

    function select(next: string) {
        onChange(next)
        setOpen(false)
    }

    const panel = (
        <div
            ref={panelRef}
            role="listbox"
            className="wk wk-sheet-panel overflow-y-auto rounded-sm border p-1"
            style={{
                position: 'fixed',
                left: pos?.left ?? 0,
                top: pos?.top ?? 0,
                width: pos?.width ?? 176,
                maxHeight: PANEL_MAX_HEIGHT,
                zIndex: 60,
                background: 'var(--bg)',
                borderColor: 'var(--wk-line)'
            }}
        >
            {allOption && (
                <SelectItem opt={{ value: '', label: allOption }} selected={value === ''} onSelect={select} />
            )}
            {groups?.map((group) => (
                <div key={group.label}>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-black tracking-tight uppercase tracking-widest" style={group.accentColor ? { color: group.accentColor } : undefined}>
                        {group.icon && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={group.icon} alt="" className="size-3.5 shrink-0 object-contain" />
                        )}
                        <span>{group.label}</span>
                    </div>
                    {group.options.map((opt) => (
                        <SelectItem key={opt.value} opt={opt} selected={opt.value === value} onSelect={select} />
                    ))}
                </div>
            ))}
            {!groups &&
                (options ?? []).map((opt) => (
                    <SelectItem key={opt.value} opt={opt} selected={opt.value === value} onSelect={select} />
                ))}
        </div>
    )

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={toggleOpen}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={ariaLabel}
                className="flex h-full w-full min-w-0 items-center gap-1.5 rounded-sm border border-(--wk-line) bg-(--wk-input) px-2.5 text-sm font-medium text-(--wk-fg) outline-none transition-[border-color,box-shadow] duration-200 focus:border-(--wk-accent) "
            >
                {icon && <Icon icon={icon} className="size-4 shrink-0 text-(--wk-fg-3)" />}
                <span className={`min-w-0 flex-1 truncate text-left ${current ? '' : 'text-(--wk-fg-3)'}`}>
                    {current?.label ?? placeholder}
                </span>
                <Icon
                    icon="mdi:chevron-down"
                    className={`size-4 shrink-0 text-(--wk-fg-3) transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
                />
            </button>

            {open && pos && typeof document !== 'undefined'
                ? createPortal(
                      <>
                          {/* 窄屏：底部弹窗 + 遮罩，宽屏遮罩由 CSS 隐藏 */}
                          {isMobile && (
                              <div className="wk-sheet-mask" onClick={() => setOpen(false)} />
                          )}
                          {panel}
                      </>,
                      document.body
                  )
                : null}
        </>
    )
}

function SelectItem({
    opt,
    selected,
    onSelect
}: {
    opt: SelectOption
    selected: boolean
    onSelect: (value: string) => void
}) {
    return (
        <button
            type="button"
            role="option"
            aria-selected={selected}
            onClick={() => onSelect(opt.value)}
            className={`flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs transition-colors ${
                selected ? 'bg-(--wk-accent) font-medium text-(--wk-accent-fg)' : 'text-(--wk-fg) hover:bg-(--wk-s2)'
            }`}
        >
            <span className="min-w-0 flex-1 truncate">{opt.label}</span>
            {selected && <Icon icon="mdi:check" className="size-3.5 shrink-0" />}
        </button>
    )
}
