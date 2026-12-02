import { useMemo, useRef, useState } from 'react'
import {
  Upload, Download, Search, FileText, FileSpreadsheet, MessageSquareText, Trash2,
  Archive, ChevronRight, AlertTriangle, FolderOpen, ShieldCheck, Gavel,
  FileWarning, Inbox, X,
} from 'lucide-react'
import { useStore } from '../store'
import { PROJECTS, STATUS, fmtBytes, fmtNumber, fmtDateTime, timeAgo } from '../lib/utils'
import { navigate } from '../App'

const STATUS_TABS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审' },
  { key: 'annotated', label: '已标注' },
  { key: 'archived', label: '已归档' },
]

export default function ListPage() {
  const { materials, role, currentUser, addFiles, setStatus, removeMaterial, exportChecklist, pushToast } = useStore()
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [projectFilter, setProjectFilter] = useState('all')
  const [sort, setSort] = useState('updated')
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef(null)
  const dragDepth = useRef(0)

  const isDirector = role === 'director'

  const counts = useMemo(() => {
    const c = { all: materials.length, pending: 0, annotated: 0, archived: 0, annotations: 0 }
    for (const m of materials) {
      c[m.status] = (c[m.status] || 0) + 1
      c.annotations += m.annotations?.length || 0
    }
    return c
  }, [materials])

  const projects = useMemo(() => {
    const set = new Set(PROJECTS)
    materials.forEach((m) => m.project && set.add(m.project))
    return [...set]
  }, [materials])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = materials.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false
      if (projectFilter !== 'all' && m.project !== projectFilter) return false
      if (q) {
        const hay = [m.title, m.fileName, m.project, m.match, m.uploadedBy, m.lastModifier].join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.title.localeCompare(b.title, 'zh-CN')
      const ta = a.lastModifiedAt || a.uploadedAt || 0
      const tb = b.lastModifiedAt || b.uploadedAt || 0
      return tb - ta
    })
    return list
  }, [materials, query, statusFilter, projectFilter, sort])

  const openMaterial = (m) => {
    navigate(m.kind === 'pdf' ? `#/pdf/${m.id}` : `#/sheet/${m.id}`)
  }

  const onPickFiles = (e) => {
    addFiles(e.target.files)
    e.target.value = ''
  }

  const onDrop = (e) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files)
  }

  const onDelete = async (m, e) => {
    e.stopPropagation()
    const ok = window.confirm(`确定删除资料「${m.title}」吗？\n对应的本地文件与全部批注将一并移除，此操作不可撤销。`)
    if (!ok) return
    await removeMaterial(m.id)
  }

  const onStatusChange = (m, value, e) => {
    e.stopPropagation()
    if (!isDirector) {
      pushToast('状态与归档由赛事主管操作，可在顶栏切换身份', 'info')
      return
    }
    setStatus(m.id, value)
  }

  const handleExport = () => {
    if (!isDirector) {
      pushToast('导出审阅清单为赛事主管权限，请在顶栏切换到「赛事主管」身份', 'error', 4600)
      return
    }
    exportChecklist(filtered, `列表筛选：${STATUS[statusFilter]?.label || '全部状态'} / ${projectFilter === 'all' ? '全部项目' : projectFilter}`)
  }

  return (
    <div
      className="page-wrap"
      onDragEnter={(e) => { e.preventDefault(); dragDepth.current++; if (e.dataTransfer?.types?.includes('Files')) setDragging(true) }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => { e.preventDefault(); dragDepth.current--; if (dragDepth.current <= 0) setDragging(false) }}
      onDrop={onDrop}
    >
      {/* 页头 */}
      <div className="page-head">
        <div>
          <h1 className="page-title">
            对战资料审阅台
            <span className={`badge ${isDirector ? 'badge-blue' : 'badge-amber'}`}>
              {isDirector ? <ShieldCheck size={13} /> : <Gavel size={13} />}
              当前身份：{currentUser.title} · {currentUser.name}
            </span>
          </h1>
          <p className="page-sub">赛务上传每场比赛的对战手册 PDF 与战绩明细表格；裁判框选批注，主管筛选并导出审阅清单。</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-ghost" onClick={handleExport}>
            <Download size={16} />
            导出审阅清单
          </button>
          <button type="button" className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
            <Upload size={16} />
            上传资料
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            multiple
            hidden
            onChange={onPickFiles}
          />
        </div>
      </div>

      {/* 统计 */}
      <div className="stats-grid">
        <div className="card stat-card">
          <span className="stat-icon tone-navy"><FolderOpen size={21} /></span>
          <div><div className="stat-value">{fmtNumber(counts.all)}</div><div className="stat-label">资料总数</div></div>
        </div>
        <div className="card stat-card">
          <span className="stat-icon tone-amber"><Inbox size={21} /></span>
          <div><div className="stat-value">{fmtNumber(counts.pending)}</div><div className="stat-label">待审</div></div>
        </div>
        <div className="card stat-card">
          <span className="stat-icon tone-blue"><MessageSquareText size={21} /></span>
          <div><div className="stat-value">{fmtNumber(counts.annotated)}</div><div className="stat-label">已标注</div></div>
        </div>
        <div className="card stat-card">
          <span className="stat-icon tone-green"><Archive size={21} /></span>
          <div><div className="stat-value">{fmtNumber(counts.archived)}</div><div className="stat-label">已归档</div></div>
        </div>
        <div className="card stat-card">
          <span className="stat-icon tone-red"><FileWarning size={21} /></span>
          <div><div className="stat-value">{fmtNumber(counts.annotations)}</div><div className="stat-label">批注总数</div></div>
        </div>
      </div>

      {/* 筛选工具条 */}
      <div className="card toolbar-card">
        <div className="search-field">
          <Search size={15} />
          <input
            className="input"
            placeholder="搜索资料名、文件名、项目、场次、修改人…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="icon-btn search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
              <X size={15} />
            </button>
          )}
        </div>

        <div className="seg-tabs" role="tablist" aria-label="按状态筛选">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === t.key}
              className={`seg-tab ${statusFilter === t.key ? 'active' : ''}`}
              onClick={() => setStatusFilter(t.key)}
            >
              {t.label}
              <span className="tab-count">{t.key === 'all' ? counts.all : counts[t.key] || 0}</span>
            </button>
          ))}
        </div>

        <select className="select" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="按项目筛选">
          <option value="all">全部项目</option>
          {projects.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>

        <select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="排序">
          <option value="updated">按最近修改</option>
          <option value="name">按名称排序</option>
        </select>

        <span style={{ marginLeft: 'auto', fontSize: 12.5, color: 'var(--ink-3)' }}>
          共 {filtered.length} 份资料
          {!isDirector && <span style={{ marginLeft: 8 }}>（主管可导出清单/归档）</span>}
        </span>
      </div>

      {/* 资料表 */}
      <div className="card table-card">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 300 }}>资料</th>
                <th style={{ width: 110 }}>项目</th>
                <th style={{ width: 200 }}>赛事场次</th>
                <th style={{ width: 120 }}>规模</th>
                <th style={{ width: 100 }}>状态</th>
                <th style={{ width: 170 }}>批注 / 最后修改人</th>
                <th style={{ width: 130 }}>更新时间</th>
                <th style={{ width: 190, textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => {
                const st = STATUS[m.status]
                const annCount = m.annotations?.length || 0
                return (
                  <tr key={m.id} onClick={() => openMaterial(m)}>
                    <td>
                      <div className="material-cell">
                        <span className={`file-icon ${m.kind === 'pdf' ? 'fi-pdf' : 'fi-sheet'}`}>
                          {m.kind === 'pdf' ? <FileText size={21} /> : <FileSpreadsheet size={21} />}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="material-name" title={m.title}>{m.title}</div>
                          <div className="material-sub" title={m.fileName}>{m.fileName} · {fmtBytes(m.size)}</div>
                          {m.damagedPages?.length > 0 && (
                            <button
                              type="button"
                              className="damage-chip"
                              title="点击直接打开损坏页"
                              onClick={(e) => { e.stopPropagation(); navigate(`#/pdf/${m.id}?page=${m.damagedPages[0]}`) }}
                            >
                              <FileWarning size={12} />
                              损坏页 P{m.damagedPages.join('、P')}
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                    <td><span className="project-tag" data-project={m.project}>{m.project}</span></td>
                    <td><div className="meta-line" title={m.match}>{m.match}</div><div className="material-sub">上传：{m.uploadedBy}</div></td>
                    <td>
                      <div className="meta-line">{m.kind === 'pdf' ? `${fmtNumber(m.pages ?? '—')} 页` : `${fmtNumber(m.rows ?? '—')} 行`}</div>
                      <div className="material-sub">{m.kind === 'pdf' ? 'PDF 手册' : 'SheetJS 表格'}</div>
                    </td>
                    <td><span className={`badge badge-${st.tone}`}>{st.label}</span></td>
                    <td>
                      {annCount > 0 ? (
                        <div className="anno-cell">
                          <span className="anno-count"><MessageSquareText size={15} />{annCount} 条批注</span>
                          <div className="anno-meta" title={m.lastModifier || ''}>{m.lastModifier || '—'} · {timeAgo(m.lastModifiedAt)}</div>
                        </div>
                      ) : (
                        <span className="cell-muted">无批注</span>
                      )}
                    </td>
                    <td>
                      <div className="meta-line">{fmtDateTime(m.lastModifiedAt || m.uploadedAt)}</div>
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={(e) => { e.stopPropagation(); openMaterial(m) }}
                        >
                          {m.kind === 'pdf' ? '打开审阅' : '打开表格'}
                          <ChevronRight size={14} />
                        </button>
                        {isDirector && (
                          <select
                            className="select"
                            style={{ height: 30, width: 92, fontSize: 12, paddingLeft: 8 }}
                            value={m.status}
                            title="主管更新状态"
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => onStatusChange(m, e.target.value, e)}
                          >
                            <option value="pending">待审</option>
                            <option value="annotated">已标注</option>
                            <option value="archived">已归档</option>
                          </select>
                        )}
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="删除资料"
                          onClick={(e) => onDelete(m, e)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <div className="empty-state">
            <Inbox size={42} />
            <h2>没有符合条件的资料</h2>
            <p>试试调整关键词、状态或项目筛选，或上传新的对战资料。</p>
            <button type="button" className="btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={16} /> 上传资料
            </button>
          </div>
        )}
      </div>

      {/* 拖拽上传遮罩 */}
      <div className={`drop-overlay ${dragging ? 'show' : ''}`}>
        <div className="drop-box">
          <Upload size={52} strokeWidth={1.6} />
          <h2>松开鼠标，上传对战资料</h2>
          <p>支持 PDF 对战手册与 XLSX / XLS / CSV 战绩明细表，可一次选择多个文件</p>
        </div>
      </div>
    </div>
  )
}
