'use client'

// 套装 info 编辑器：件数只读，描述可改。
import { WkField, WkTextarea } from '@/design'
import type { EchoSetInfo } from '@/lib/upstream/types'
import type { EntityEditorCommonProps } from './entity-info-shared'

export default function EntityInfoEchoSetEditor({
    info,
    onChange,
    disabled
}: EntityEditorCommonProps & {
    info: EchoSetInfo
    onChange: (next: EchoSetInfo) => void
}) {
    const entries = Object.entries(info.bonuses).sort((a, b) => Number(a[0]) - Number(b[0]))

    return (
        <div className="wk-fx-inner">
            {entries.map(([pieces, desc]) => (
                <section key={pieces} className="wk-fx-card">
                    <h2 className="wk-fx-card-title">{pieces} 件</h2>
                    <WkField label="描述">
                        <WkTextarea
                            value={desc}
                            disabled={disabled}
                            onChange={(event) =>
                                onChange({
                                    ...info,
                                    bonuses: { ...info.bonuses, [pieces]: event.target.value }
                                })
                            }
                        />
                    </WkField>
                </section>
            ))}
        </div>
    )
}
