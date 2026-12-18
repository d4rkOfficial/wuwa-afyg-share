// 恢复默认确认弹窗的变化清单：按分组列出每一项旧值 → 新值。
// 管理员确认前能完整看到将被删除、新增或修改的内容。

export interface RestoreChangeRow {
    label: string
    before?: string
    after?: string
    /** @desc 删除 / 新增 / 修改，用于行首标记 */
    kind?: 'add' | 'remove' | 'change'
}

export interface RestoreChangeGroup {
    title: string
    rows: RestoreChangeRow[]
    empty?: string
}

const KIND_LABELS: Record<NonNullable<RestoreChangeRow['kind']>, string> = {
    add: '新增',
    remove: '删除',
    change: '修改'
}

export default function RestoreChanges({
    summary,
    groups
}: {
    summary?: string
    groups: RestoreChangeGroup[]
}) {
    const total = groups.reduce((sum, group) => sum + group.rows.length, 0)
    return (
        <div className="wk-restore-changes">
            <div className="wk-restore-head">
                <span className="wk-restore-summary">
                    {summary ?? `共 ${total} 项变化`}
                </span>
                <span className="wk-restore-count">共 {total} 项</span>
            </div>
            {groups.map((group) => (
                <section className="wk-restore-group" key={group.title}>
                    <h3 className="wk-restore-group-title">
                        {group.title}
                        <span>{group.rows.length}</span>
                    </h3>
                    {group.rows.length === 0 ? (
                        <p className="wk-restore-empty">{group.empty ?? '无变化'}</p>
                    ) : (
                        <ul className="wk-restore-list">
                            {group.rows.map((row, index) => (
                                <li
                                    className="wk-restore-row"
                                    data-kind={row.kind ?? 'change'}
                                    key={`${row.label}-${index}`}
                                >
                                    <div className="wk-restore-row-head">
                                        {row.kind && (
                                            <span className="wk-restore-tag" data-kind={row.kind}>
                                                {KIND_LABELS[row.kind]}
                                            </span>
                                        )}
                                        <span className="wk-restore-path">{row.label}</span>
                                    </div>
                                    {(row.before !== undefined || row.after !== undefined) && (
                                        <div className="wk-restore-values">
                                            {row.before !== undefined && (
                                                <span className="wk-restore-before">{row.before}</span>
                                            )}
                                            {row.after !== undefined && (
                                                <>
                                                    {row.before !== undefined && (
                                                        <span className="wk-restore-arrow" aria-hidden="true">
                                                            →
                                                        </span>
                                                    )}
                                                    <span className="wk-restore-after">{row.after}</span>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            ))}
        </div>
    )
}
