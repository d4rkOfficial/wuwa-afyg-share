'use client'

// 套装 info 可视化编辑器：头部 + 件数 → 描述表格。
// 件数是 bonuses 的 key（只读）；描述可改。界面不提供新增 / 删除件数的入口。
import { WkBadge, WkTextarea } from '@/design'
import type { EchoSetInfo } from '@/lib/upstream/types'
import { EditorSection, EntityHead, type EntityEditorCommonProps } from './entity-info-shared'

export default function EntityInfoEchoSetEditor({
    name,
    icon,
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: EchoSetInfo
    onChange: (next: EchoSetInfo) => void
}) {
    // 件数只读：按数字升序展示；更新时保留原有 key 顺序，不新增字段
    const entries = Object.entries(info.bonuses).sort((a, b) => Number(a[0]) - Number(b[0]))

    return (
        <div className="wk-ei-editor">
            <EntityHead
                name={name}
                icon={icon}
                badges={<WkBadge tone="accent">{entries.length} 档加成</WkBadge>}
            />

            <EditorSection title="套装加成（件数只读）">
                {entries.length === 0 ? (
                    <p className="wk-ei-empty-inline">该套装没有加成描述。</p>
                ) : (
                    <div className="wk-ei-bonuses">
                        {entries.map(([pieces, desc]) => (
                            <div className="wk-ei-bonus-row" key={pieces}>
                                <span className="wk-ei-bonus-key">{pieces} 件</span>
                                <WkTextarea
                                    value={desc}
                                    aria-label={`${pieces} 件套描述`}
                                    disabled={disabled}
                                    onChange={(event) =>
                                        onChange({
                                            ...info,
                                            bonuses: {
                                                ...info.bonuses,
                                                [pieces]: event.target.value
                                            }
                                        })
                                    }
                                />
                            </div>
                        ))}
                    </div>
                )}
            </EditorSection>
        </div>
    )
}
