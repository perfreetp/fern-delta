import { useMemo, useState } from 'react'
import { Download, Search, MessageSquareText, FileText, FileSpreadsheet, ArrowRight, ListChecks, ShieldCheck, Gavel } from 'lucide-react'
import { useStore } from '../store'
import { PROJECTS, STATUS, fmtNumber, fmtDateTime, timeAgo } from '../lib/utils'
import { navigate } from '../App'

export default function ChecklistPage() {
  const { materials, role, exportChecklist, pushToast } = useStore()
  const isDirector = role === 'director'
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [projectFilter, setProjectFilter] = useState('all')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return materials.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false
      if (projectFilter !== 'all' && m.project !== projectFilter) return false
      if (q) {
        const hay = [m.title, m.fileName, m.project, m.match, m.lastModifier].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [materials, query, statusFilter, projectFilter])

  // 跨资料批注动态（按修改时间倒序）
  const feed = useMemo(() => {
    const items = []
    for (const m of materials) {
      for (const a of m.annotations || []) {
        items.push({ material: m, ann: a })
      }
    }
    return items.sort((a, b) => b.ann.updatedAt - a.ann.updatedAt).slice(0, 60)
  }, [materials])

  const totalAnnotations = materials.reduce((s, m) => s + (m.annotations?.length || 0), 0)

  const handleExport = () => {
    if (!isDirector) {
      pushToast('导出审阅清单为赛事主管权限，请在顶栏切换到「赛事主管」身份', 'error', 4600)
      return
    }
    exportChecklist(filtered, '审阅清单页筛选结果')
  }

  return (
    <div className="page-wrap">
      <div className="page-head">
        <div>
          <h1 className="page-title">
            <ListChecks size={24} style={{ color: 'var(--brand)' }} />
            审阅清单
          </h1>
          <p className="page-sub">
            共 {materials.length} 份资料、{totalAnnotations} 条批注；主管可按状态与项目筛选并导出 Excel 审阅清单。
          </p>
        </div>
        <div className="head-actions">
          <span className={`badge ${isDirector ? 'badge-blue' : 'badge-amber'}`}>
            {isDirector ? <ShieldCheck size={13} /> : <Gavel size={13} />}
            {isDirector ? '主管视角 · 可导出' : '裁判视角 · 仅查看'}
          </span>
          <button type="button" className="btn btn-primary" onClick={handleExport}>
            <Download size={16} />
            导出审阅清单（Excel）
          </button>
        </div>
      </div>

      <div className="checklist-grid">
        <div>
          <div className="card toolbar-card">
            <div className="search-field" style={{ maxWidth: 300 }}>
              <Search size={15} />
              <input className="input" placeholder="搜索清单条目…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="状态筛选">
              <option value="all">全部状态</option>
              {Object.values(STATUS).map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
            <select className="select" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="项目筛选">
              <option value="all">全部项目</option>
              {PROJECTS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <span style={{ marginLeft: 'auto', fontSize: 12.5, color: 'var(--ink-3)' }}>{filtered.length} 条记录</span>
          </div>

          <div className="card table-card">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 52 }}>序号</th>
                    <th>资料名称</th>
                    <th style={{ width: 104 }}>项目</th>
                    <th style={{ width: 92 }}>状态</th>
                    <th style={{ width: 90 }}>规模</th>
                    <th style={{ width: 80 }}>批注</th>
                    <th style={{ width: 150 }}>最后修改人</th>
                    <th style={{ width: 140 }}>更新时间</th>
                    <th style={{ width: 90, textAlign: 'right' }}>查阅</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m, i) => {
                    const st = STATUS[m.status]
                    return (
                      <tr key={m.id} onClick={() => navigate(m.kind === 'pdf' ? `#/pdf/${m.id}` : `#/sheet/${m.id}`)}>
                        <td className="cell-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>{String(i + 1).padStart(2, '0')}</td>
                        <td>
                          <div className="material-cell">
                            <span className={`file-icon ${m.kind === 'pdf' ? 'fi-pdf' : 'fi-sheet'}`} style={{ width: 34, height: 34, borderRadius: 9 }}>
                              {m.kind === 'pdf' ? <FileText size={17} /> : <FileSpreadsheet size={17} />}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div className="material-name" style={{ maxWidth: 360 }}>{m.title}</div>
                              <div className="material-sub">{m.match}</div>
                            </div>
                          </div>
                        </td>
                        <td><span className="project-tag" data-project={m.project}>{m.project}</span></td>
                        <td><span className={`badge badge-${st.tone}`}>{st.label}</span></td>
                        <td className="meta-line">{m.kind === 'pdf' ? `${fmtNumber(m.pages ?? '—')} 页` : `${fmtNumber(m.rows ?? '—')} 行`}</td>
                        <td>
                          {m.annotations?.length ? (
                            <span className="anno-count"><MessageSquareText size={14} />{m.annotations.length}</span>
                          ) : <span className="cell-muted">—</span>}
                        </td>
                        <td>
                          <div className="meta-line">{m.lastModifier || '—'}</div>
                          <div className="material-sub">{timeAgo(m.lastModifiedAt)}</div>
                        </td>
                        <td className="meta-line">{fmtDateTime(m.lastModifiedAt || m.uploadedAt)}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="icon-btn"
                            title="打开资料"
                            onClick={(e) => { e.stopPropagation(); navigate(m.kind === 'pdf' ? `#/pdf/${m.id}` : `#/sheet/${m.id}`) }}
                          >
                            <ArrowRight size={17} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {filtered.length === 0 && (
              <div className="empty-state">
                <ListChecks size={40} />
                <h2>当前筛选下没有清单条目</h2>
                <p>调整状态或项目筛选条件后重试。</p>
              </div>
            )}
          </div>
        </div>

        {/* 批注动态 */}
        <aside className="card feed-card">
          <div className="feed-head">
            <MessageSquareText size={18} style={{ color: 'var(--brand)' }} />
            <h3>最新批注动态</h3>
            <span className="panel-count" style={{ marginLeft: 'auto' }}>{feed.length}</span>
          </div>
          <div className="feed-list">
            {feed.map(({ material: m, ann }) => (
              <button
                key={ann.id}
                type="button"
                className="feed-item"
                onClick={() => navigate(`#/pdf/${m.id}?page=${ann.page}`)}
                title={`打开《${m.title}》第 ${ann.page} 页`}
              >
                <div className="feed-item-head">
                  <span className="page-pill">P{ann.page}</span>
                  <span className="feed-material">{m.title}</span>
                </div>
                <p className="feed-text">{ann.text}</p>
                <div className="feed-meta">
                  <span style={{ fontWeight: 700, color: 'var(--ink-2)' }}>{ann.author}</span>
                  <span>·</span>
                  <span>{timeAgo(ann.updatedAt)}</span>
                  <span style={{ marginLeft: 'auto', color: 'var(--brand)' }}>查看页 →</span>
                </div>
              </button>
            ))}
            {feed.length === 0 && (
              <div className="feed-empty">暂无批注动态。切换到裁判身份，在手册页面框选区域即可添加批注。</div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
