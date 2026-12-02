import { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'

function ThumbCanvas({ helper, n }) {
  const canvasRef = useRef(null)
  const [state, setState] = useState('loading') // loading | ready | error

  useEffect(() => {
    let cancelled = false
    let task = null
    async function draw() {
      try {
        const page = await helper.getPage(n)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        // 缩略图位图按约 170px 宽渲染，CSS 缩放到栏宽
        const scale = 172 / base.width
        const vp = page.getViewport({ scale })
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = Math.round(vp.width)
        canvas.height = Math.round(vp.height)
        const ctx = canvas.getContext('2d')
        task = page.render({ canvasContext: ctx, viewport: vp })
        await task.promise
        if (!cancelled) setState('ready')
      } catch (e) {
        if (e?.name === 'RenderingCancelledException') return
        if (!cancelled) setState('error')
      }
    }
    draw()
    return () => {
      cancelled = true
      try { task?.cancel() } catch { /* noop */ }
    }
  }, [helper, n])

  if (state === 'error') {
    return (
      <div className="thumb-error">
        <AlertTriangle size={18} />
        第 {n} 页损坏
      </div>
    )
  }
  return (
    <>
      <canvas ref={canvasRef} style={{ visibility: state === 'ready' ? 'visible' : 'hidden' }} />
      {state === 'loading' && <div className="thumb-skeleton" />}
    </>
  )
}

function ThumbItem({ n, helper, hitCount, annoCount, active, onGoPage, itemRef }) {
  const wrapRef = useRef(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => setNear(e.isIntersecting)),
      { root: document.querySelector('.thumb-rail'), rootMargin: '500px 0px', threshold: 0 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <button
      type="button"
      ref={(el) => {
        wrapRef.current = el
        if (itemRef) itemRef.current.set(n, el)
      }}
      className={`thumb-item ${active ? 'active' : ''}`}
      onClick={() => onGoPage(n)}
      title={`跳转到第 ${n} 页`}
    >
      <span className="thumb-canvas-wrap">
        {near ? <ThumbCanvas helper={helper} n={n} /> : <span className="thumb-skeleton" />}
        <span className="thumb-badges">
          {annoCount > 0 && <span className="thumb-anno-badge" title={`${annoCount} 条批注`}>{annoCount}</span>}
          {hitCount > 0 && <span className="hit-dot" title={`本页 ${hitCount} 处关键词命中`}>{hitCount > 99 ? '99+' : hitCount}</span>}
        </span>
      </span>
      <span className="thumb-label">{n}</span>
    </button>
  )
}

export default function ThumbRail({ helper, numPages, hitMap, annoMap, currentPage, onGoPage }) {
  const itemRefs = useRef(new Map())
  const railRef = useRef(null)

  // 当前页变化时，把对应缩略图在栏内居中（直接设置滚动位置，稳定可靠）
  useEffect(() => {
    const rail = railRef.current
    const el = itemRefs.current.get(currentPage)
    if (!rail || !el) return
    const rr = rail.getBoundingClientRect()
    const er = el.getBoundingClientRect()
    const target = rail.scrollTop + (er.top - rr.top) - rail.clientHeight / 2 + er.height / 2
    rail.scrollTo({ top: Math.max(0, target), behavior: 'auto' })
  }, [currentPage])

  const pages = Array.from({ length: numPages }, (_, i) => i + 1)

  return (
    <aside className="thumb-rail" ref={railRef} aria-label="页面缩略图导航">
      <div className="rail-head">
        <span>页面导航</span>
        <span>{numPages} 页</span>
      </div>
      {pages.map((n) => (
        <ThumbItem
          key={n}
          n={n}
          helper={helper}
          hitCount={hitMap.get(n) || 0}
          annoCount={annoMap.get(n) || 0}
          active={n === currentPage}
          onGoPage={onGoPage}
          itemRef={itemRefs}
        />
      ))}
    </aside>
  )
}
