import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw, ArrowRight, Loader2, MousePointer2 } from 'lucide-react'
import { pdfjsLib } from '../lib/pdf'
import { splitByKeyword, clamp } from '../lib/utils'

/** 视口附近才挂载真正的页面画布；远离时回收为骨架占位，保证 240 页不一次性渲染 */
export function LazyPage({ rootRef, children }) {
  const sentinelRef = useRef(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const root = rootRef?.current || null
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setNear(entry.isIntersecting)
      },
      { root, rootMargin: '1500px 0px', threshold: 0 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [rootRef])

  return (
    <div ref={sentinelRef} style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
      {near ? (
        children
      ) : (
        <div className="page-canvas-wrap is-measuring" style={{ boxShadow: 'none' }}>
          <div className="thumb-skeleton" style={{ position: 'absolute', inset: 0 }} />
        </div>
      )}
    </div>
  )
}

function TextLayer({ items, textViewport, keyword, activeKey, pageNumber }) {
  if (!items || !textViewport) return null
  return (
    <div className="text-layer" style={{ width: textViewport.width, height: textViewport.height }}>
      {items.map((item, i) => {
        const tx = pdfjsLib.Util.transform(textViewport.transform, item.transform)
        const fontSize = Math.hypot(tx[0], tx[1]) || 10
        const angle = Math.atan2(tx[1], tx[0])
        const left = tx[4]
        const top = tx[5] - fontSize
        const segments = keyword ? splitByKeyword(item.str || '', keyword) : [{ text: item.str || '', match: false, occ: -1 }]
        return (
          <span
            key={i}
            className="t-item"
            style={{
              left,
              top,
              fontSize: `${fontSize}px`,
              transform: `rotate(${angle}rad)`,
            }}
          >
            {segments.map((seg, si) =>
              seg.match ? (
                <mark
                  key={si}
                  className={`hl ${`${pageNumber}-${i}-${seg.occ}` === activeKey ? 'hl-active' : ''}`}
                >
                  {seg.text}
                </mark>
              ) : (
                <span key={si}>{seg.text}</span>
              ),
            )}
          </span>
        )
      })}
    </div>
  )
}

export default function PageView({
  helper,
  pageNumber: n,
  totalPages,
  stageWidth,
  zoom,
  keyword,
  activeKey,
  annotations,
  annotateMode,
  readOnly,
  selectedAnnId,
  onSelectAnn,
  onCreateRect,
  onGoPage,
  onPageError,
}) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const renderTaskRef = useRef(null)
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [error, setError] = useState(null)
  const [layout, setLayout] = useState(null) // { w, h, textViewport }
  const [textItems, setTextItems] = useState(null)
  const [draft, setDraft] = useState(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const errorReportedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    errorReportedRef.current = false
    setStatus('loading')
    setError(null)
    setLayout(null)
    setTextItems(null)

    async function render() {
      try {
        const page = await helper.getPage(n)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const cssScale = (stageWidth / base.width) * zoom
        const cssW = base.width * cssScale
        const cssH = base.height * cssScale
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const renderViewport = page.getViewport({ scale: cssScale * dpr })
        const textViewport = page.getViewport({ scale: cssScale })

        const canvas = canvasRef.current
        if (!canvas) throw new Error('画布未就绪')
        canvas.width = Math.max(1, Math.round(renderViewport.width))
        canvas.height = Math.max(1, Math.round(renderViewport.height))
        canvas.style.width = `${cssW}px`
        canvas.style.height = `${cssH}px`
        const ctx = canvas.getContext('2d', { alpha: false })
        renderTaskRef.current = page.render({ canvasContext: ctx, viewport: renderViewport })
        await renderTaskRef.current.promise
        if (cancelled) return

        let items = []
        try {
          const tc = await helper.getTextContent(n)
          items = tc.items || []
        } catch (e) {
          // 文本层失败不阻断画布（损坏页通常在 render 阶段就失败）
          console.warn(`第 ${n} 页文本提取失败`, e)
        }
        if (cancelled) return
        setLayout({ w: cssW, h: cssH, textViewport })
        setTextItems(items)
        setStatus('ready')
      } catch (e) {
        if (cancelled) return
        // RenderingCancelled 是缩放/卸载导致的正常中断
        if (e?.name === 'RenderingCancelledException') return
        setError(e)
        setStatus('error')
        if (!errorReportedRef.current) {
          errorReportedRef.current = true
          onPageError?.(n, e)
        }
      }
    }
    render()

    return () => {
      cancelled = true
      try {
        renderTaskRef.current?.cancel()
      } catch {
        /* noop */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [helper, n, stageWidth, zoom, retryNonce])

  const normPoint = (e) => {
    const r = wrapRef.current.getBoundingClientRect()
    return {
      x: clamp((e.clientX - r.left) / r.width, 0, 1),
      y: clamp((e.clientY - r.top) / r.height, 0, 1),
    }
  }

  const handlePointerDown = (e) => {
    if (!annotateMode || readOnly || status === 'error') return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    try {
      wrapRef.current.setPointerCapture(e.pointerId)
    } catch {
      /* noop */
    }
    const p = normPoint(e)
    setDraft({ x1: p.x, y1: p.y, x2: p.x, y2: p.y })
  }
  const handlePointerMove = (e) => {
    if (!draft) return
    const p = normPoint(e)
    setDraft((d) => ({ ...d, x2: p.x, y2: p.y }))
  }
  const handlePointerUp = (e) => {
    if (!draft) return
    const p = normPoint(e)
    const rect = {
      x: Math.min(draft.x1, p.x),
      y: Math.min(draft.y1, p.y),
      w: Math.abs(p.x - draft.x1),
      h: Math.abs(p.y - draft.y1),
    }
    setDraft(null)
    if (rect.w > 0.008 && rect.h > 0.008) {
      onCreateRect?.(n, rect, { x: e.clientX, y: e.clientY })
    }
  }

  const retry = () => {
    helper.invalidatePage?.(n)
    setRetryNonce((x) => x + 1)
  }

  // 只渲染属于本页的批注（坐标是归一化的，绝不能串到其他页）
  const pageAnnotations = [...annotations.filter((a) => a.page === n)].sort((a, b) => a.createdAt - b.createdAt)

  return (
    <div
      ref={wrapRef}
      className={`page-canvas-wrap ${layout ? '' : 'is-measuring'} ${annotateMode && !readOnly ? 'annotating' : ''}`}
      style={layout ? { width: layout.w, height: layout.h } : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDraft(null)}
    >
      {status !== 'error' && <canvas ref={canvasRef} className="pdf-canvas" />}

      {status === 'ready' && (
        <TextLayer items={textItems} textViewport={layout?.textViewport} keyword={keyword} activeKey={activeKey} pageNumber={n} />
      )}

      {/* 已有批注区域 */}
      <div className="anno-layer">
        {pageAnnotations.map((a, i) => (
          <button
            key={a.id}
            type="button"
            className={`anno-rect ${selectedAnnId === a.id ? 'selected' : ''}`}
            style={{
              left: `${a.rect.x * 100}%`,
              top: `${a.rect.y * 100}%`,
              width: `${a.rect.w * 100}%`,
              height: `${a.rect.h * 100}%`,
            }}
            title={`批注 ${i + 1}：${a.text}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onSelectAnn?.(a.id)
            }}
          >
            <span className="anno-badge">{i + 1}</span>
          </button>
        ))}
        {draft && (
          <div
            className="draft-rect"
            style={{
              left: `${Math.min(draft.x1, draft.x2) * 100}%`,
              top: `${Math.min(draft.y1, draft.y2) * 100}%`,
              width: `${Math.abs(draft.x2 - draft.x1) * 100}%`,
              height: `${Math.abs(draft.y2 - draft.y1) * 100}%`,
            }}
          />
        )}
      </div>

      {status === 'loading' && (
        <div className="page-loading-mask">
          <Loader2 size={22} className="spin-icon" style={{ animation: 'spin 0.8s linear infinite', color: 'var(--brand)' }} />
          正在渲染第 {n} 页…
        </div>
      )}

      {status === 'error' && (
        <div className="page-error-card">
          <span className="page-error-icon"><AlertTriangle size={26} /></span>
          <h3>第 {n} 页数据损坏，无法解析</h3>
          <p className="err-detail">
            {String(error?.message || error || '页面内容流或页对象已损坏').slice(0, 180)}
          </p>
          <span className="err-tip"><MousePointer2 size={13} /> 已自动跳过该页，其余页面可正常浏览</span>
          <div className="page-error-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={retry}>
              <RefreshCw size={14} /> 重试本页
            </button>
            {n < totalPages && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onGoPage?.(n + 1)}>
                跳至第 {n + 1} 页 <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
