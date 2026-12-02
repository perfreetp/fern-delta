import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Search, ChevronUp, ChevronDown, X, ZoomIn, ZoomOut, Maximize,
  Highlighter, PanelRight, Gavel, MessageSquareText, ShieldCheck, Archive,
  RotateCcw, Trash2, AlertTriangle, RefreshCw, CornerDownLeft, Loader2,
} from 'lucide-react'
import { useStore, idbGet } from '../store'
import { SAMPLE_BASE, clamp, findOccurrences, yieldFrame, timeAgo } from '../lib/utils'
import { openPdfDocument, PdfDoc, readBlobWithProgress } from '../lib/pdf'
import ThumbRail from '../pdf/ThumbRail'
import PageView, { LazyPage } from '../pdf/PageView'
import { navigate } from '../App'

function mb(n) {
  return n ? `${(n / 1024 / 1024).toFixed(1)} MB` : '0 MB'
}

/* ---------------- 打开大文件的进度遮罩 ---------------- */
function LoadOverlay({ phase, progress, error, onRetry, onBack }) {
  if (phase === 'ready') return null
  return (
    <div className="load-overlay">
      <div className="card load-card">
        {phase === 'error' ? (
          <>
            <span className="load-error-icon"><AlertTriangle size={26} /></span>
            <div className="load-title">文档打开失败</div>
            <p className="load-error-msg">{String(error?.message || error || '未知错误')}</p>
            <div className="load-actions">
              <button type="button" className="btn btn-ghost" onClick={onBack}>
                <ArrowLeft size={15} /> 返回列表
              </button>
              <button type="button" className="btn btn-primary" onClick={onRetry}>
                <RefreshCw size={15} /> 重新加载
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="spinner" />
            <div className="load-title">正在打开对战手册</div>
            <div className="load-stage">{progress.stage || '准备中…'}</div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress.pct}%` }} />
            </div>
            <div className="progress-detail">
              {progress.detail ? `${progress.detail} · ` : ''}{progress.pct}%
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ---------------- 框选批注编辑弹层 ---------------- */
function AnnotationEditor({ page, position, onSave, onCancel }) {
  const [text, setText] = useState('')
  const taRef = useRef(null)
  useEffect(() => {
    const t = setTimeout(() => taRef.current?.focus(), 30)
    return () => clearTimeout(t)
  }, [])
  const style = {
    left: clamp(position.x + 14, 10, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 326),
    top: clamp(position.y + 14, 64, (typeof window !== 'undefined' ? window.innerHeight : 800) - 290),
  }
  return (
    <div className="anno-editor" style={style} onPointerDown={(e) => e.stopPropagation()}>
      <h4><Highlighter size={15} /> 第 {page} 页 · 区域批注</h4>
      <textarea
        ref={taRef}
        placeholder="记录问题、依据或修改建议…（Ctrl+Enter 保存，Esc 取消）"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(text) }
          if (e.key === 'Escape') { e.preventDefault(); onCancel() }
        }}
      />
      <div className="editor-meta">批注绑定页码与归一化坐标，缩放、翻页后位置保持不变</div>
      <div className="editor-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>取消</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!text.trim()} onClick={() => onSave(text)}>
          保存批注
        </button>
      </div>
    </div>
  )
}

/* ---------------- PDF 工作台主体 ---------------- */
function PdfViewer({ material, helper, initialPage }) {
  const { role, setRole, addAnnotation, deleteAnnotation, updateMaterial, setStatus, pushToast } = useStore()
  const numPages = helper.numPages
  const isReferee = role === 'referee'
  const isDirector = role === 'director'
  const archived = material.status === 'archived'
  const canAnnotate = isReferee && !archived

  const scrollRef = useRef(null)
  const pagesRef = useRef(null)
  const slotRefs = useRef(new Map())
  const searchRunId = useRef(0)
  const rafRef = useRef(0)
  const initScrolledRef = useRef(false)

  const [currentPage, setCurrentPage] = useState(clamp(initialPage || 1, 1, numPages))
  const [stageWidth, setStageWidth] = useState(900)
  const [zoom, setZoom] = useState(1)
  const [panelOpen, setPanelOpen] = useState(true)
  const [annotateMode, setAnnotateMode] = useState(false)
  const [selectedAnnId, setSelectedAnnId] = useState(null)

  const [queryInput, setQueryInput] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [scanPct, setScanPct] = useState(0)
  const [hitMap, setHitMap] = useState(new Map())
  const [matches, setMatches] = useState([])
  const [activeMatchIdx, setActiveMatchIdx] = useState(0)
  const [skippedPages, setSkippedPages] = useState([])

  const [jumpValue, setJumpValue] = useState('')
  const [editor, setEditor] = useState(null)

  const annoMap = useMemo(() => {
    const m = new Map()
    for (const a of material.annotations || []) m.set(a.page, (m.get(a.page) || 0) + 1)
    return m
  }, [material.annotations])

  const activeMatch = matches[activeMatchIdx] || null
  const activeKey = activeMatch?.key || null

  // 测量页面容器宽度（.pdf-pages 受 max-width 约束），作为每页适配宽度
  useEffect(() => {
    const el = pagesRef.current || scrollRef.current
    if (!el) return
    const measure = () => setStageWidth(el.clientWidth)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 带 ?page=n 进入时，挂载后直接定位到初始页
  useEffect(() => {
    if (initScrolledRef.current) return
    initScrolledRef.current = true
    const t = setTimeout(() => goToPage(initialPage, { smooth: false }), 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 搜索激活项变化后，把正文里的激活高亮词滚动到视口中央（等懒渲染/画布完成）
  useEffect(() => {
    if (!activeKey) return undefined
    let tries = 0
    const timer = setInterval(() => {
      const el = scrollRef.current?.querySelector('mark.hl-active')
      if (el) {
        clearInterval(timer)
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } else if (++tries > 50) {
        clearInterval(timer)
      }
    }, 120)
    return () => clearInterval(timer)
  }, [activeKey])

  // 从批注面板点击某条批注：定位页码后把对应批注框滚动到视口中央
  const scrollSelectedAnnIntoView = () => {
    let tries = 0
    const timer = setInterval(() => {
      const el = scrollRef.current?.querySelector('.anno-rect.selected')
      if (el) {
        clearInterval(timer)
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } else if (++tries > 50) {
        clearInterval(timer)
      }
    }, 120)
  }

  // 滚动位置 → 当前页（rAF 节流）
  useEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const onScroll = () => {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(() => {
        const cRect = container.getBoundingClientRect()
        let current = 1
        for (let n = 1; n <= numPages; n++) {
          const el = slotRefs.current.get(n)
          if (!el) continue
          const r = el.getBoundingClientRect()
          if (r.top - cRect.top <= 150) current = n
          else break
        }
        setCurrentPage((prev) => (prev === current ? prev : current))
      })
    }
    container.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      container.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(rafRef.current)
    }
  }, [numPages])

  // Esc：关闭编辑层 / 退出框选
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (editor) setEditor(null)
        else if (annotateMode) setAnnotateMode(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editor, annotateMode])

  // 输入防抖
  useEffect(() => {
    const t = setTimeout(() => setAppliedQuery(queryInput.trim()), 320)
    return () => clearTimeout(t)
  }, [queryInput])

  const goToPage = (n, { smooth = true, center = false } = {}) => {
    const nn = clamp(Math.round(Number(n) || 1), 1, numPages)
    setCurrentPage(nn)
    const container = scrollRef.current
    const el = slotRefs.current.get(nn)
    if (container && el) {
      const c = container.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const top = center
        ? container.scrollTop + (r.top - c.top) - container.clientHeight / 2 + r.height / 2
        : container.scrollTop + (r.top - c.top) - 16
      container.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
    }
  }

  // 文档内逐页检索（按需解析文本层，带进度，可被新检索作废）
  useEffect(() => {
    const q = appliedQuery
    const runId = ++searchRunId.current
    if (!q) {
      setSearching(false)
      setHitMap(new Map())
      setMatches([])
      setActiveMatchIdx(0)
      setSkippedPages([])
      setScanPct(0)
      return
    }
    let cancelled = false
    setSearching(true)
    setScanPct(0)
    setSkippedPages([])
    ;(async () => {
      const hits = new Map()
      const flat = []
      const skipped = []
      for (let n = 1; n <= numPages; n++) {
        if (cancelled || runId !== searchRunId.current) return
        try {
          const tc = await helper.getTextContent(n)
          tc.items.forEach((it, i) => {
            const occs = findOccurrences(it.str || '', q)
            occs.forEach((o, occ) => flat.push({ page: n, item: i, occ, key: `${n}-${i}-${occ}` }))
            if (occs.length) hits.set(n, (hits.get(n) || 0) + occs.length)
          })
        } catch {
          skipped.push(n)
        }
        setScanPct(Math.round((n / numPages) * 100))
        if (n % 3 === 0) await yieldFrame()
      }
      if (cancelled || runId !== searchRunId.current) return
      setHitMap(new Map(hits))
      setMatches(flat)
      setSkippedPages(skipped)
      setSearching(false)
      if (flat.length) {
        setActiveMatchIdx(0)
        goToPage(flat[0].page, { smooth: false })
      } else {
        pushToast(`未在《${material.title}》中找到「${q}」`, 'info')
      }
      if (skipped.length) {
        pushToast(`第 ${skipped.join('、')} 页损坏无法检索，已跳过`, 'error', 5200)
        const merged = [...new Set([...(material.damagedPages || []), ...skipped])].sort((a, b) => a - b)
        updateMaterial(material.id, { damagedPages: merged })
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedQuery, helper, numPages])

  const gotoMatch = (dir) => {
    if (!matches.length) return
    const idx = (activeMatchIdx + dir + matches.length) % matches.length
    setActiveMatchIdx(idx)
    goToPage(matches[idx].page)
  }

  const onSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const q = queryInput.trim()
      if (q && q !== appliedQuery) setAppliedQuery(q)
      else gotoMatch(e.shiftKey ? -1 : 1)
    }
  }

  const doJump = () => {
    const n = parseInt(jumpValue, 10)
    if (Number.isFinite(n)) goToPage(n)
    setJumpValue('')
  }

  const handleCreateRect = (page, rect, pos) => {
    if (!canAnnotate) {
      pushToast('框选批注仅裁判身份可用，可在顶栏切换身份', 'error')
      return
    }
    setEditor({ page, rect, x: pos.x, y: pos.y })
  }

  const saveEditor = (text) => {
    if (!editor) return
    const ann = addAnnotation(material.id, { page: editor.page, rect: editor.rect, text })
    setEditor(null)
    if (ann?.id) {
      setSelectedAnnId(ann.id)
      setPanelOpen(true)
    }
  }

  const handlePanelAnnClick = (a) => {
    setSelectedAnnId(a.id)
    goToPage(a.page)
    scrollSelectedAnnIntoView()
  }

  const handlePageError = (n) => {
    const list = material.damagedPages || []
    if (!list.includes(n)) updateMaterial(material.id, { damagedPages: [...list, n].sort((a, b) => a - b) })
  }

  const sortedAnnotations = useMemo(
    () => [...(material.annotations || [])].sort((a, b) => a.page - b.page || a.createdAt - b.createdAt),
    [material.annotations],
  )

  return (
    <div className="pdf-page">
      {/* 文档工具条 */}
      <div className="pdf-toolbar">
        <button type="button" className="btn btn-ghost btn-sm tb-back" onClick={() => navigate('#/')}>
          <ArrowLeft size={15} /> 返回
        </button>
        <div className="tb-title-block">
          <div className="tb-title" title={material.title}>{material.title}</div>
          <div className="tb-sub">{material.project} · 共 {numPages} 页{material.damagedPages?.length ? ` · ${material.damagedPages.length} 页损坏` : ''}</div>
        </div>

        <div className="tb-search">
          <div className="search-box">
            <Search size={15} className="search-icon" />
            <input
              className="input"
              placeholder="在当前手册内搜索关键词，回车跳下一条…"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              onKeyDown={onSearchKeyDown}
            />
            <div className="search-nav">
              {searching ? (
                <span className="search-count"><span className="mini-spinner" />{scanPct}%</span>
              ) : appliedQuery && matches.length > 0 ? (
                <span className="search-count">{activeMatchIdx + 1}/{matches.length} · {hitMap.size} 页</span>
              ) : appliedQuery ? (
                <span className="search-count">0 命中</span>
              ) : null}
              <button type="button" className="icon-btn" disabled={!matches.length} onClick={() => gotoMatch(-1)} title="上一条（Shift+Enter）">
                <ChevronUp size={17} />
              </button>
              <button type="button" className="icon-btn" disabled={!matches.length} onClick={() => gotoMatch(1)} title="下一条（Enter）">
                <ChevronDown size={17} />
              </button>
              {queryInput && (
                <button type="button" className="icon-btn" onClick={() => { setQueryInput(''); setAppliedQuery('') }} title="清空搜索">
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
          {searching && (
            <span className="search-scanning"><span className="mini-spinner" />正在逐页解析检索，命中页将在左侧缩略图打点…</span>
          )}
        </div>

        <div className="tb-group">
          <div className="page-jump">
            <span className="jump-label">第</span>
            <input
              className="input jump-input"
              value={jumpValue}
              placeholder={currentPage}
              onChange={(e) => setJumpValue(e.target.value.replace(/[^0-9]/g, ''))}
              onKeyDown={(e) => { if (e.key === 'Enter') doJump() }}
              aria-label="跳转页码"
            />
            <span>/ {numPages} 页</span>
            <button type="button" className="icon-btn" onClick={doJump} title="跳转到输入页"><CornerDownLeft size={15} /></button>
          </div>
          <span className="tb-divider" />
          <div className="tb-group">
            <button type="button" className="tool-btn" onClick={() => setZoom((z) => clamp(+(z / 1.25).toFixed(2), 0.5, 3))} title="缩小">
              <ZoomOut size={16} />
            </button>
            <span className="zoom-label">{Math.round(zoom * 100)}%</span>
            <button type="button" className="tool-btn" onClick={() => setZoom((z) => clamp(+(z * 1.25).toFixed(2), 0.5, 3))} title="放大">
              <ZoomIn size={16} />
            </button>
            <button type="button" className="tool-btn" onClick={() => setZoom(1)} title="适应页宽">
              <Maximize size={15} />
            </button>
          </div>
          <span className="tb-divider" />
          {canAnnotate ? (
            <button
              type="button"
              className={`tool-btn ${annotateMode ? 'active' : ''}`}
              onClick={() => setAnnotateMode((v) => !v)}
              title="在页面上框选区域并添加批注"
            >
              <Highlighter size={16} />
              <span className="tool-label">{annotateMode ? '退出框选' : '框选批注'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="tool-btn"
              onClick={() => { setRole('referee'); setAnnotateMode(true) }}
              title="切换到裁判身份后即可框选批注"
            >
              <Gavel size={16} />
              <span className="tool-label">裁判批注</span>
            </button>
          )}
          <button
            type="button"
            className={`tool-btn ${panelOpen ? 'active' : ''}`}
            onClick={() => setPanelOpen((v) => !v)}
            title="展开/收起批注面板"
          >
            <PanelRight size={16} />
            <span className="tool-label">批注 {material.annotations.length}</span>
          </button>
        </div>
      </div>

      {/* 工作区三栏 */}
      <div className={`pdf-body ${panelOpen ? '' : 'panel-closed'} ${panelOpen ? 'panel-open' : ''}`}>
        <ThumbRail
          helper={helper}
          numPages={numPages}
          hitMap={hitMap}
          annoMap={annoMap}
          currentPage={currentPage}
          onGoPage={(n) => goToPage(n)}
        />

        <div className="pdf-scroll" ref={scrollRef}>
          <div className="pdf-pages" ref={pagesRef}>
            {Array.from({ length: numPages }, (_, i) => {
              const n = i + 1
              return (
                <div
                  key={n}
                  className="page-slot"
                  data-page={n}
                  ref={(el) => {
                    if (el) slotRefs.current.set(n, el)
                    else slotRefs.current.delete(n)
                  }}
                >
                  <LazyPage rootRef={scrollRef}>
                    <PageView
                      helper={helper}
                      pageNumber={n}
                      totalPages={numPages}
                      stageWidth={stageWidth}
                      zoom={zoom}
                      keyword={appliedQuery}
                      activeKey={activeKey}
                      annotations={material.annotations || []}
                      annotateMode={annotateMode}
                      readOnly={!canAnnotate}
                      selectedAnnId={selectedAnnId}
                      onSelectAnn={setSelectedAnnId}
                      onCreateRect={handleCreateRect}
                      onGoPage={(nn) => goToPage(nn)}
                      onPageError={handlePageError}
                    />
                  </LazyPage>
                </div>
              )
            })}
          </div>
        </div>

        {panelOpen && (
          <aside className="anno-panel" aria-label="批注面板">
            <div className="panel-head">
              <MessageSquareText size={17} style={{ color: 'var(--brand)' }} />
              <h3>页面批注</h3>
              <span className="panel-count">{material.annotations.length}</span>
              <button type="button" className="icon-btn" onClick={() => setPanelOpen(false)} aria-label="收起面板">
                <X size={16} />
              </button>
            </div>

            {!isReferee ? (
              <div className="panel-role-hint director">
                <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  主管身份可查看全部批注与坐标；框选添加批注需切换裁判身份。
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    style={{ marginTop: 7 }}
                    onClick={() => { setRole('referee'); setAnnotateMode(true) }}
                  >
                    <Gavel size={13} /> 切换为裁判并开始批注
                  </button>
                </span>
              </div>
            ) : archived ? (
              <div className="panel-role-hint director">
                <Archive size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>该资料已归档，批注锁定为只读；如需修改请由主管取消归档。</span>
              </div>
            ) : (
              <div className="panel-role-hint referee">
                <Highlighter size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  {annotateMode
                    ? '框选模式已开启：在页面上按住鼠标拖出矩形区域，松开后填写批注；按 Esc 退出。'
                    : '点击顶栏「框选批注」，或直接在页面上拖选区域即可添加批注。'}
                </span>
              </div>
            )}

            <div className="anno-list">
              {sortedAnnotations.map((a, idx) => (
                <div
                  key={a.id}
                  className={`anno-card ${selectedAnnId === a.id ? 'selected' : ''}`}
                  onClick={() => handlePanelAnnClick(a)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') handlePanelAnnClick(a) }}
                >
                  <div className="anno-card-head">
                    <span className="anno-page-pill">P{a.page}</span>
                    <span className="anno-author">{a.author}</span>
                    <span className="anno-time">{timeAgo(a.updatedAt)}</span>
                  </div>
                  <p className="anno-text">{a.text}</p>
                  <div className="anno-card-foot">
                    {isReferee && !archived && (
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="删除该批注"
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteAnnotation(material.id, a.id)
                          if (selectedAnnId === a.id) setSelectedAnnId(null)
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                    <span style={{ fontSize: 11, color: 'var(--ink-3)', marginRight: 'auto', alignSelf: 'center' }}>
                      #{idx + 1} · 坐标 {Math.round(a.rect.x * 100)},{Math.round(a.rect.y * 100)}
                    </span>
                  </div>
                </div>
              ))}
              {sortedAnnotations.length === 0 && (
                <div className="anno-empty">
                  <MessageSquareText size={34} />
                  <h4>暂无批注</h4>
                  <p>切换到裁判身份，在手册某页框选区域，<br />即可添加带页码与坐标的批注。</p>
                </div>
              )}
            </div>

            <div className="panel-footer">
              {isDirector && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setStatus(material.id, archived ? 'annotated' : 'archived')}
                >
                  {archived ? <RotateCcw size={14} /> : <Archive size={14} />}
                  {archived ? '取消归档（回到已标注）' : '主管归档该资料'}
                </button>
              )}
              {isReferee && !archived && (
                <button type="button" className="btn btn-soft btn-sm" onClick={() => setAnnotateMode(true)}>
                  <Highlighter size={14} /> 开始框选批注
                </button>
              )}
            </div>
          </aside>
        )}
        {panelOpen && <button type="button" className="panel-backdrop" aria-label="关闭批注面板" onClick={() => setPanelOpen(false)} />}
      </div>

      {editor && (
        <AnnotationEditor
          page={editor.page}
          position={editor}
          onSave={saveEditor}
          onCancel={() => setEditor(null)}
        />
      )}
    </div>
  )
}

/* ---------------- 路由页：加载样例/本地文件并挂载工作台 ---------------- */
export default function PdfPage({ id, initialPage = 1 }) {
  const { materials, updateMaterial } = useStore()
  const material = materials.find((m) => m.id === id)
  const [loadNonce, setLoadNonce] = useState(0)
  const [phase, setPhase] = useState('loading')
  const [progress, setProgress] = useState({ pct: 2, stage: '准备加载…', detail: '' })
  const [error, setError] = useState(null)
  const [helper, setHelper] = useState(null)

  useEffect(() => {
    if (!material) return undefined
    let cancelled = false
    let tween = null
    setPhase('loading')
    setError(null)
    setHelper(null)
    setProgress({ pct: 3, stage: material.sample ? '正在下载手册样例…' : '正在读取本地文件…', detail: '' })

    async function load() {
      try {
        let buffer
        if (material.sample) {
          buffer = await readBlobWithProgress(`${SAMPLE_BASE}${material.sample}`, ({ loaded, total }) => {
            if (cancelled) return
            const pct = total ? Math.round(6 + (loaded / total) * 54) : 46
            setProgress({ pct, stage: '正在读取手册文件…', detail: `${mb(loaded)} / ${mb(total)}` })
          })
        } else {
          const blob = await idbGet(material.id)
          if (!blob) throw new Error('未找到该资料的本地文件数据，可能已被浏览器清理，请重新上传。')
          setProgress({ pct: 34, stage: '正在读取本地文件…', detail: mb(blob.size) })
          buffer = await blob.arrayBuffer()
        }
        if (cancelled) return
        setProgress({ pct: 64, stage: 'pdf.js 正在解析文档结构与页树…', detail: '' })
        tween = setInterval(() => {
          setProgress((p) => ({ ...p, pct: Math.min(91, p.pct + Math.random() * 2.5) }))
        }, 130)
        const doc = await openPdfDocument(buffer)
        if (tween) clearInterval(tween)
        if (cancelled) { await doc.destroy(); return }
        const pdfHelper = new PdfDoc(doc)
        setProgress({ pct: 100, stage: '文档解析完成', detail: `共 ${pdfHelper.numPages} 页` })
        if (material.pages !== pdfHelper.numPages) {
          updateMaterial(material.id, { pages: pdfHelper.numPages })
        }
        setTimeout(() => {
          if (!cancelled) {
            setHelper(pdfHelper)
            setPhase('ready')
          }
        }, 260)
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
    <div className="pdf-page">
      <LoadOverlay
        phase={phase}
        progress={progress}
        error={error}
        onRetry={() => setLoadNonce((x) => x + 1)}
        onBack={() => navigate('#/')}
      />
      {phase === 'ready' && helper && (
        <PdfViewer
          key={`${material.id}-${loadNonce}`}
          material={material}
          helper={helper}
          initialPage={initialPage}
        />
      )}
    </div>
  )
}
