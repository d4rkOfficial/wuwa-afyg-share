'use client'

// 从工具箱上传：列出工具箱里的工程，点一个就把它作为本次上传的工程。
// 只在工坊由工具箱 iframe 打开时出现（宿主确认见 useToolboxBridge）。

import { WkButton } from '@/design'
import type { ToolboxProject } from '@/lib/toolbox-bridge'

interface Props {
    projects: ToolboxProject[]
    loading: boolean
    onPick: (id: string) => void
    onClose: () => void
}

export default function ToolboxProjects({ projects, loading, onPick, onClose }: Props) {
    return (
        <div
            className="wk-card wk-card-pad"
            style={{ width: '100%', maxWidth: 560, display: 'grid', gap: 4, textAlign: 'left' }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, fontSize: 'var(--wk-t-body)' }}>工具箱里的工程（{projects.length}）</span>
                <WkButton size="sm" variant="quiet" onClick={onClose}>
                    收起
                </WkButton>
            </div>

            {projects.length === 0 && <p className="wk-meta">工具箱里还没有工程，先在工具箱新建或导入一个</p>}

            {projects.map((project) => (
                <button
                    key={project.id}
                    type="button"
                    disabled={loading}
                    onClick={() => onPick(project.id)}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 10px',
                        background: 'transparent',
                        border: 'none',
                        borderTop: '1px solid var(--wk-ctrl-line)',
                        color: 'inherit',
                        font: 'inherit',
                        textAlign: 'left',
                        cursor: loading ? 'default' : 'pointer'
                    }}
                >
                    <span
                        style={{
                            flex: 1,
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        {project.name}
                    </span>
                    <span className="wk-meta">{project.team.join(' / ') || '未配置配队'}</span>
                </button>
            ))}
        </div>
    )
}
