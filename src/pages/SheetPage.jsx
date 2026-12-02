import { useEffect, useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  ArrowLeft, FileSpreadsheet, Search, Download, AlertTriangle, RefreshCw,
  Table2, Columns3, Filter, Gauge,
} from 'lucide-react'
import { useStore, idbGet } from '../store'
import { SAMPLE_BASE, clamp, fmtNumber, downloadBlob, todayStamp } from '../lib/utils'
import { readBlobWithProgress } from '../lib/pdf'
import { navigate } from '../App'

const ROW_H = 38
const HEADER_H = 44
const OVERSCAN = 10

const PROJECT_COLORS = {
  据点争夺: { bg: '#e9f0fe', fg: '#1d4ed8' },
  攻坚夺旗: { bg: '#fdeee8', fg: '#c23a1a' },
  资源采集: { bg: '#e7f6ec', fg: '#15803d' },
  全域演练: { bg: '#f2ebfe', fg: '#6d28d9' },
}
const STATUS_COLORS = {
  已核验: { bg: '#e7f6ec', fg: '#15803d' },
  待核验: { bg: '#fdf3e2', fg: '#b45309' },
  材料缺失: { bg: '#fdecec', fg: '#dc2626' },
}

function defaultColWidth(header, i) {
  const s = String(header ?? '')
  if (/编号/.test(s)) return 128
  if (/姓名/.test(s)) return 96
  if (/队伍/.test(s)) return 108
  if (/项目/.test(s)) return 122
  if (/日期/.test(s)) return 122
  if (/备注/.test(s)) return 168
  if (/角色/.test(s)) return 96
  if (/电话/.test(s)) return 138
  if (/状态/.test(s)) return 100
  if (/排名|场次|击杀|死亡|助攻|积分/.test(s)) return 86
  return clamp(92 + s.length * 15, 96, 220)
}

/* ---------------- 虚拟表格 ---------------- */
function VirtualGrid({ headers, rows, onExport }) {
  const scrollRef = useRef(null)
  const [widths, setWidths] = useState(() => headers.map((h, i) => defaultColWidth(h, i)))
  const [project, setProject] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(600)
  const [viewW, setViewW] = useState(1200)
  const [draggingCol, setDraggingCol] = useState(null)
  const rafRef = useRef(0)

  const projectCol = useMemo(() => {
    const idx = headers.findIndex((h) => /项目/.test(String(h)))
    return idx >= 0 ? idx : 3
  }, [headers])

  const statusCol = useMemo(() => headers.findIndex((h) => /状态|核验/.test(String(h))), [headers])

  const projectOptions = useMemo(() => {
    const map = new Map()
    for (const r of rows) {
      const v = String(r[projectCol] ?? '').trim() || '未填写'
      map.set(v, (map.get(v) || 0) + 1)
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [rows, projectCol])

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return rows.filter((r) => {
      if (project !== 'all') {
        if (String(r[projectCol] ?? '').trim() !== project) return false
      }
      if (q) {
        const hit = r.some((c) => String(c ?? '').toLowerCase().includes(q))
        if (!hit) return false
      }
      return true
    })
  }, [rows, project, keyword, projectCol])

  const totalWidth = useMemo(() => widths.reduce((a, b) => a + b, 0), [widths])
  // 宽屏时最后追加一条弹性轨道吸收剩余宽度；窄屏时该轨道收缩为 0，照常横向滚动
  const gridCols = useMemo(() => [...widths.map((w) => `${w}px`), 'minmax(0,1fr)'].join(' '), [widths])
  const innerWidth = Math.max(totalWidth, viewW)
  const totalHeight = filtered.length * ROW_H

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      setViewH(el.clientHeight)
      setViewW(el.clientWidth)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const onScroll = () => {
    cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => setScrollTop(scrollRef.current?.scrollTop || 0))
  }

  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN)
  const endIdx = Math.min(filtered.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN)
  const visible = filtered.slice(startIdx, endIdx)

  const startResize = (e, i) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = widths[i]
    setDraggingCol(i)
    document.body.classList.add('col-resizing')
    // window 级监听：拖出细小的表头手柄也不丢事件
    const onMove = (ev) => {
      const w = clamp(startW + ev.clientX - startX, 72, 560)
      setWidths((ws) => {
        const next = ws.slice()
        next[i] = w
        return next
      })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDraggingCol(null)
      document.body.classList.remove('col-resizing')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const renderCell = (value, colIdx) => {
    if (value === null || value === undefined || value === '') return <span style={{ color: '#c3cad8' }}>—</span>
    if (colIdx === projectCol) {
      const tone = PROJECT_COLORS[String(value)] || { bg: '#f1f4f9', fg: '#465069' }
      return <span className="cell-pill" style={{ background: tone.bg, color: tone.fg }}>{value}</span>
    }
    if (colIdx === statusCol) {
      const tone = STATUS_COLORS[String(value)] || { bg: '#f1f4f9', fg: '#465069' }
      return <span className="cell-pill" style={{ background: tone.bg, color: tone.fg }}>{value}</span>
    }
    if (typeof value === 'number') return fmtNumber(value)
    return String(value)
  }

  return (
    <>
      <div className="sheet-toolbar">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('#/')}>
          <ArrowLeft size={15} /> 返回
        </button>
        <div className="sheet-title-block">
          <div className="sheet-title">
            <FileSpreadsheet size={19} style={{ color: 'var(--green)' }} />
            选手战绩明细表
          </div>
          <div className="sheet-sub">SheetJS 解析 · 前端虚拟滚动 · 列宽拖拽与项目筛选均在本地完成</div>
        </div>
        <div className="sheet-filters">
          <div className="sheet-search">
            <Search size={15} />
            <input
              className="input"
              placeholder="全表关键词搜索…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>
          <select className="select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="按项目筛选">
            <option value="all">全部项目（{fmtNumber(rows.length)}）</option>
            {projectOptions.map(([p, c]) => (
              <option key={p} value={p}>{p}（{fmtNumber(c)}）</option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onExport(filtered, headers)}>
            <Download size={15} /> 导出筛选结果
          </button>
        </div>
      </div>

      <div className="sheet-stats-bar">
        <span><Table2 size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />总行数 <b>{fmtNumber(rows.length)}</b></span>
        <span><Filter size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />筛选后 <b>{fmtNumber(filtered.length)}</b> 行</span>
        <span><Gauge size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />当前仅渲染 <b>{endIdx - startIdx}</b> 行（视口 {Math.round(viewH)}px）</span>
        <span className="hint"><Columns3 size={14} /> 拖动表头右边缘可调整列宽</span>
      </div>

      <div className="sheet-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="sheet-inner" style={{ width: innerWidth }}>
          <div className="sheet-head" style={{ gridTemplateColumns: gridCols }}>
            {headers.map((h, i) => (
              <div className="sheet-th" key={i}>
                <span className="th-label" title={String(h)}>{String(h)}</span>
                <div
                  className={`col-resize ${draggingCol === i ? 'dragging' : ''}`}
                  onPointerDown={(e) => startResize(e, i)}
                  title="拖动调整列宽"
                />
              </div>
            ))}
          </div>
          <div style={{ position: 'relative', height: totalHeight }}>
            {visible.map((row, vi) => {
              const absoluteIdx = startIdx + vi
              return (
                <div
                  key={absoluteIdx}
                  className={`sheet-row ${absoluteIdx % 2 ? 'zebra' : ''}`}
                  style={{ top: absoluteIdx * ROW_H, width: innerWidth, gridTemplateColumns: gridCols }}
                >
                  {headers.map((_, ci) => (
                    <div key={ci} className={`sheet-cell ${typeof row[ci] === 'number' ? 'num' : ''}`} title={String(row[ci] ?? '')}>
                      {renderCell(row[ci], ci)}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="sheet-footer">
        <span className="render-info">
          <span className="mini-spinner" style={{ borderColor: 'var(--green-line)', borderTopColor: 'var(--green)', animation: 'spin 1.1s linear infinite' }} />
          虚拟滚动已启用：滚动条位置 {Math.round(scrollTop)}px / 总高 {fmtNumber(totalHeight)}px
        </span>
        <span style={{ marginLeft: 'auto' }}>
          列宽 {widths.map((w) => Math.round(w)).join(' / ')} px
        </span>
      </div>
    </>
  )
}

/* ---------------- 路由页：读取并解析工作簿 ---------------- */
export default function SheetPage({ id }) {
  const { materials, updateMaterial } = useStore()
  const material = materials.find((m) => m.id === id)
  const [loadNonce, setLoadNonce] = useState(0)
  const [phase, setPhase] = useState('loading')
  const [progress, setProgress] = useState({ pct: 2, stage: '准备加载…', detail: '' })
  const [error, setError] = useState(null)
  const [dataset, setDataset] = useState(null)

  useEffect(() => {
    if (!material) return undefined
    let cancelled = false
    let tween = null
    setPhase('loading')
    setError(null)
    setDataset(null)
    setProgress({ pct: 3, stage: material.sample ? '正在下载表格文件…' : '正在读取本地文件…', detail: '' })

    async function load() {
      try {
        let buffer
        const isCsv = String(material.fileName).toLowerCase().endsWith('.csv')
        if (material.sample) {
          buffer = await readBlobWithProgress(`${SAMPLE_BASE}${material.sample}`, ({ loaded, total }) => {
            if (cancelled) return
            const pct = total ? Math.round(6 + (loaded / total) * 46) : 40
            setProgress({ pct, stage: '正在读取表格文件…', detail: `${(loaded / 1048576).toFixed(1)} MB / ${(total / 1048576).toFixed(1)} MB` })
          })
        } else {
          const blob = await idbGet(material.id)
          if (!blob) throw new Error('未找到该资料的本地文件数据，可能已被浏览器清理，请重新上传。')
          setProgress({ pct: 30, stage: '正在读取本地文件…', detail: `${(blob.size / 1048576).toFixed(1)} MB` })
          buffer = await blob.arrayBuffer()
        }
        if (cancelled) return

        setProgress({ pct: 58, stage: 'SheetJS 正在解析工作簿（数万行）…', detail: '' })
        tween = setInterval(() => setProgress((p) => ({ ...p, pct: Math.min(88, p.pct + Math.random() * 2) })), 120)
        // 让遮罩先绘制，再执行同步解析
        await new Promise((r) => setTimeout(r, 60))

        let wb
        if (isCsv) {
          const text = new TextDecoder('utf-8').decode(buffer)
          wb = XLSX.read(text, { type: 'string' })
        } else {
          wb = XLSX.read(buffer, { type: 'array', cellDates: false })
        }
        const firstSheetName = wb.SheetNames[0]
        if (!firstSheetName) throw new Error('工作簿中没有工作表')
        const ws = wb.Sheets[firstSheetName]
        const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
        if (!aoa.length) throw new Error('工作表为空')
        const headers = aoa[0].map((h, i) => (String(h ?? '').trim() || `列 ${i + 1}`))
        const rows = aoa.slice(1).filter((r) => r && r.some((c) => String(c ?? '').trim() !== ''))

        if (tween) clearInterval(tween)
        if (cancelled) return
        setProgress({ pct: 96, stage: '正在构建虚拟滚动表格…', detail: `${fmtNumber(rows.length)} 行 × ${headers.length} 列` })
        if (material.rows !== rows.length) updateMaterial(material.id, { rows: rows.length })
        await new Promise((r) => setTimeout(r, 220))
        if (!cancelled) {
          setDataset({ headers, rows, sheetName: firstSheetName })
          setPhase('ready')
        }
      } catch (e) {
        if (tween) clearInterval(tween)
        if (!cancelled) {
          setError(e)
          setPhase('error')
        }
      }
    }
    load()
    return () => {
      cancelled = true
      if (tween) clearInterval(tween)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loadNonce])

  const exportFiltered = (list, headers) => {
    const aoa = [headers, ...list]
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    ws['!cols'] = headers.map((h) => ({ wch: Math.max(10, String(h).length * 2 + 6) }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '筛选结果')
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
    downloadBlob(
      new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${material?.title || '战绩明细'}_筛选_${todayStamp()}.xlsx`,
    )
  }

  if (!material) {
    return (
      <div className="page-wrap">
        <div className="empty-state card">
          <AlertTriangle size={40} />
          <h2>未找到该资料</h2>
          <p>资料可能已被删除，或链接地址有误。</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('#/')}>返回资料列表</button>
        </div>
      </div>
    )
  }

  return (
    <div className="sheet-page">
      {phase !== 'ready' && (
        <div className="load-overlay">
          <div className="card load-card">
            {phase === 'error' ? (
              <>
                <span className="load-error-icon"><AlertTriangle size={26} /></span>
                <div className="load-title">表格解析失败</div>
                <p className="load-error-msg">{String(error?.message || error || '未知错误')}</p>
                <div className="load-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => navigate('#/')}>
                    <ArrowLeft size={15} /> 返回列表
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setLoadNonce((x) => x + 1)}>
                    <RefreshCw size={15} /> 重新解析
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="spinner" />
                <div className="load-title">正在打开战绩明细表</div>
                <div className="load-stage">{progress.stage}</div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${progress.pct}%` }} /></div>
                <div className="progress-detail">{progress.detail} · {progress.pct}%</div>
              </>
            )}
          </div>
        </div>
      )}
      {phase === 'ready' && dataset && (
        <VirtualGrid key={`${material.id}-${loadNonce}`} headers={dataset.headers} rows={dataset.rows} onExport={exportFiltered} />
      )}
    </div>
  )
}
