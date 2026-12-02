import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DimensionBadge,
  DragPayload,
  DropTarget,
  GuideLine,
  NodeType,
  ReportNode,
} from '../../types'
import { useBuilder } from '../../store/builderStore'
import { COMPONENT_META, findNode, findParent, isDescendant } from '../../lib/tree'

export interface ActiveDnd {
  payload: DragPayload
  pointer: { x: number; y: number }
  target: DropTarget | null
  invalid: boolean
  line: { x1: number; x2: number; y: number } | null
  insideId: string | null
  guides: GuideLine[]
  dims: DimensionBadge[]
  snap: { dx: number; dy: number }
}

interface DragSession {
  payload: DragPayload
  startX: number
  startY: number
  active: boolean
  raf: number | null
  lastEvent: PointerEvent | null
  cleanupListeners: (() => void) | null
}

const SNAP_DIST = 10

function rectInPaper(el: HTMLElement, paperRect: DOMRect) {
  const r = el.getBoundingClientRect()
  return {
    left: r.left - paperRect.left,
    right: r.right - paperRect.left,
    top: r.top - paperRect.top,
    bottom: r.bottom - paperRect.top,
    width: r.width,
    height: r.height,
    clientLeft: r.left,
    clientTop: r.top,
    clientRight: r.right,
    clientBottom: r.bottom,
  }
}

function contentBounds(el: HTMLElement, paperRect: DOMRect) {
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  const pl = parseFloat(cs.paddingLeft) || 0
  const pr = parseFloat(cs.paddingRight) || 0
  const bl = parseFloat(cs.borderLeftWidth) || 0
  const br = parseFloat(cs.borderRightWidth) || 0
  return {
    x1: r.left - paperRect.left + bl + pl,
    x2: r.right - paperRect.left - br - pr,
  }
}

/**
 * 拖拽控制器：被 BuilderWorkspace 持有，
 * 左侧组件库 / 画布节点通过 arm* 发起，画布通过 dnd 渲染指示层。
 */
export function useBuilderDnd() {
  const [dnd, setDnd] = useState<ActiveDnd | null>(null)
  const paperRef = useRef<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const nodeEls = useRef(new Map<string, HTMLElement>())
  const sessionRef = useRef<DragSession | null>(null)
  const dndRef = useRef<ActiveDnd | null>(null)
  const suppressClickUntil = useRef(0)

  useEffect(() => { dndRef.current = dnd }, [dnd])

  const registerNode = useCallback((id: string, el: HTMLElement | null) => {
    if (el) nodeEls.current.set(id, el)
    else nodeEls.current.delete(id)
  }, [])

  const isClickSuppressed = useCallback(() => Date.now() < suppressClickUntil.current, [])
  const markDragClick = useCallback(() => {
    suppressClickUntil.current = Date.now() + 120
  }, [])

  /** 根据指针位置计算落位目标与全部指示几何 */
  const evaluate = useCallback((clientX: number, clientY: number, payload: DragPayload): ActiveDnd => {
    const st = useBuilder.getState()
    const tpl = st._activeTemplate()
    const nodes = tpl.nodes
    const paperEl = paperRef.current
    const empty: ActiveDnd = {
      payload,
      pointer: { x: clientX, y: clientY },
      target: null,
      invalid: false,
      line: null,
      insideId: null,
      guides: [],
      dims: [],
      snap: { dx: 0, dy: 0 },
    }
    if (!paperEl) return empty
    const paperRect = paperEl.getBoundingClientRect()

    // 指针离开画布滚动区 -> 取消落位
    const scrollEl = scrollRef.current
    if (scrollEl) {
      const sr = scrollEl.getBoundingClientRect()
      if (clientX < sr.left || clientX > sr.right || clientY < sr.top || clientY > sr.bottom) {
        return { ...empty, invalid: true }
      }
    }

    // 1) 命中最深的画布节点
    let hitId: string | null = null
    const stack = document.elementsFromPoint(clientX, clientY)
    for (const el of stack) {
      const c = (el as HTMLElement).closest?.('[data-cnode-id]') as HTMLElement | null
      const id = c?.dataset.cnodeId
      if (id && nodeEls.current.has(id)) {
        hitId = id
        break
      }
    }

    let target: DropTarget | null = null

    if (hitId) {
      const hitNode = findNode(nodes, hitId)
      const hitEl = nodeEls.current.get(hitId)!
      const hr = hitEl.getBoundingClientRect()
      if (hitNode) {
        const isContainer = hitNode.type === 'container'
        const zoneTop = hr.top + hr.height * (isContainer ? 0.24 : 0.5)
        const zoneBottom = hr.bottom - hr.height * (isContainer ? 0.24 : 0)
        if (isContainer && clientY > zoneTop && clientY < zoneBottom) {
          // 落入容器内部（追加到末尾）
          target = { parentId: hitId, index: hitNode.children?.length ?? 0, mode: 'inside', anchorId: hitId }
        } else {
          const after = clientY >= hr.top + hr.height / 2
          const parent = findParent(nodes, hitId)
          const parentId = parent?.id ?? 'root'
          const siblings = parent?.children ?? nodes
          const idx = siblings.findIndex((n) => n.id === hitId)
          target = { parentId, index: idx + (after ? 1 : 0), mode: after ? 'after' : 'before', anchorId: hitId }
        }
      }
    }

    // 2) 未命中节点：画布根末尾
    if (!target) {
      const last = nodes[nodes.length - 1]
      target = { parentId: 'root', index: nodes.length, mode: 'after', anchorId: last?.id ?? 'root' }
    }

    // 3) 合法性校验：不能拖入自身或自己的后代
    let invalid = false
    if (payload.kind === 'node') {
      const dragId = payload.id
      if (target.parentId !== 'root') {
        const parentNode = findNode(nodes, target.parentId)
        if (parentNode && (parentNode.id === dragId || isDescendant(parentNode, dragId))) invalid = true
      }
      if (target.mode === 'inside' && target.anchorId === dragId) invalid = true
    }

    // 4) 计算插入线几何
    let line: ActiveDnd['line'] = null
    let insideId: string | null = null
    const guides: GuideLine[] = []
    const dims: DimensionBadge[] = []

    const parentNode = target.parentId === 'root' ? null : findNode(nodes, target.parentId)
    const siblingList: ReportNode[] = target.parentId === 'root' ? nodes : parentNode?.children ?? []
    const parentEl = target.parentId === 'root' ? paperEl : nodeEls.current.get(target.parentId) ?? paperEl
    const bounds = contentBounds(parentEl, paperRect)

    if (target.mode === 'inside') {
      insideId = target.parentId
      const kids = siblingList.map((n) => nodeEls.current.get(n.id)).filter(Boolean) as HTMLElement[]
      let y: number
      if (kids.length > 0) {
        const last = kids[kids.length - 1].getBoundingClientRect()
        y = last.bottom - paperRect.top + 3
      } else {
        const pr = parentEl.getBoundingClientRect()
        const cs = getComputedStyle(parentEl)
        y = pr.top - paperRect.top + (parseFloat(cs.paddingTop) || 0) + 16
      }
      line = { x1: bounds.x1 + 2, x2: bounds.x2 - 2, y }
    } else {
      const anchorEl = target.anchorId === 'root' ? null : nodeEls.current.get(target.anchorId)
      if (anchorEl) {
        const ar = anchorEl.getBoundingClientRect()
        const y = (target.mode === 'before' ? ar.top : ar.bottom) - paperRect.top
        line = { x1: bounds.x1 + 2, x2: bounds.x2 - 2, y: y + (target.mode === 'before' ? -1 : 1) }
      } else {
        const pr = paperEl.getBoundingClientRect()
        line = { x1: bounds.x1, x2: bounds.x2, y: pr.height - 40 }
      }
    }

    // 5) 同层对齐参考线（同级节点共享的左/右/中、顶/底边）
    const sibRects = siblingList
      .map((n) => {
        const el = nodeEls.current.get(n.id)
        return el ? { id: n.id, ...rectInPaper(el, paperRect) } : null
      })
      .filter(Boolean) as { id: string; left: number; right: number; top: number; bottom: number; width: number; height: number }[]

    const pushEdgeGuides = (axis: 'v' | 'h') => {
      const groups = new Map<number, { pos: number; min: number; max: number; count: number }>()
      for (const r of sibRects) {
        const edges = axis === 'v'
          ? [r.left, r.right, (r.left + r.right) / 2]
          : [r.top, r.bottom, (r.top + r.bottom) / 2]
        for (const pos of edges) {
          const key = Math.round(pos)
          const g = groups.get(key) ?? { pos: key, min: Infinity, max: -Infinity, count: 0 }
          g.count += 1
          if (axis === 'v') {
            g.min = Math.min(g.min, r.top)
            g.max = Math.max(g.max, r.bottom)
          } else {
            g.min = Math.min(g.min, r.left)
            g.max = Math.max(g.max, r.right)
          }
          groups.set(key, g)
        }
      }
      for (const g of groups.values()) {
        if (g.count >= 2) {
          guides.push({
            orientation: axis,
            pos: g.pos,
            start: g.min - 6,
            end: g.max + 6,
            snapped: line ? Math.abs((axis === 'v' ? line.x1 : line.y) - g.pos) < 2 : false,
          })
        }
      }
    }
    pushEdgeGuides('v')
    pushEdgeGuides('h')

    // 6) 间距参考标注：插入位置与前后相邻节点的间隙
    const insertIdx = Math.max(0, Math.min(target.index, sibRects.length))
    const prev = sibRects[insertIdx - 1] ?? null
    const next = sibRects[insertIdx] ?? null
    if (line) {
      if (prev) {
        const gap = Math.round(line.y - prev.bottom)
        if (gap > 0 && gap < 120) {
          dims.push({ x: line.x2 - 46, y: (prev.bottom + line.y) / 2, text: `${gap}px`, orientation: 'v' })
        }
      }
      if (next) {
        const gap = Math.round(next.top - line.y)
        if (gap > 0 && gap < 120) {
          dims.push({ x: line.x2 - 46, y: (line.y + next.top) / 2, text: `${gap}px`, orientation: 'v' })
        }
      }
    }
    // 网格/多列容器：同行相邻列的水平间距
    const parentNodeForCols = parentNode
    const cols = (parentNodeForCols?.props.columns as number) ?? 1
    if (cols > 1 && sibRects.length > 1) {
      for (let i = 0; i < sibRects.length - 1; i++) {
        const a = sibRects[i]
        const b = sibRects[i + 1]
        if (Math.abs(a.top - b.top) < 6 && b.left - a.right > 0 && b.left - a.right < 80) {
          dims.push({ x: (a.right + b.left) / 2, y: a.top - 10, text: `${Math.round(b.left - a.right)}px`, orientation: 'h' })
        }
      }
    }

    // 7) 幽灵吸附：拖影中心/边缘靠近参考线时偏移吸附
    let snap = { dx: 0, dy: 0 }
    if (!invalid) {
      const clientGuideX = (g: GuideLine) => paperRect.left + g.pos
      const vGuide = guides.filter((g) => g.orientation === 'v').map((g) => ({ g, cx: clientGuideX(g) })).sort((a, b) => Math.abs(a.cx - clientX) - Math.abs(b.cx - clientX))[0]
      if (vGuide && Math.abs(vGuide.cx - clientX) < SNAP_DIST) {
        snap.dx = vGuide.cx - clientX
        vGuide.g.snapped = true
      }
      const hGuide = guides.filter((g) => g.orientation === 'h').map((g) => ({ g, cy: paperRect.top + g.pos })).sort((a, b) => Math.abs(a.cy - clientY) - Math.abs(b.cy - clientY))[0]
      if (hGuide && Math.abs(hGuide.cy - clientY) < SNAP_DIST) {
        snap.dy = hGuide.cy - clientY
        hGuide.g.snapped = true
      }
    }

    // 收敛参考线 / 间距标注：吸附中的优先，其余按距指针远近取少量，避免同层边缘分组过密
    const guideDist = (g: GuideLine) =>
      g.orientation === 'v' ? Math.abs(paperRect.left + g.pos - clientX) : Math.abs(paperRect.top + g.pos - clientY)
    const curatedGuides = [
      ...guides.filter((g) => g.snapped),
      ...guides.filter((g) => !g.snapped).sort((a, b) => guideDist(a) - guideDist(b)),
    ].slice(0, 8)
    const lineY = line?.y ?? 0
    const curatedDims = [...dims].sort((a, b) => Math.abs(a.y - lineY) - Math.abs(b.y - lineY)).slice(0, 4)

    return { ...empty, target, invalid, line, insideId, guides: curatedGuides, dims: curatedDims, snap }
  }, [])

  const finishSession = useCallback((commit: boolean) => {
    const session = sessionRef.current
    if (!session) return
    if (session.raf != null) cancelAnimationFrame(session.raf)
    session.cleanupListeners?.()
    document.body.classList.remove('is-dragging')
    const wasActive = session.active
    const payload = session.payload
    const finalDnd = dndRef.current
    if (commit && wasActive && finalDnd?.target && !finalDnd.invalid) {
      const st = useBuilder.getState()
      const t = finalDnd.target
      if (payload.kind === 'library') {
        st.addNode(payload.type, t.parentId, t.index)
      } else {
        const nodes = st._activeTemplate().nodes
        let { parentId, index } = t
        const sib = parentId === 'root' ? nodes : findNode(nodes, parentId)?.children ?? []
        const curIdx = sib.findIndex((n) => n.id === payload.id)
        if (curIdx >= 0 && curIdx < index) index -= 1
        st.moveNodeTo(payload.id, parentId, Math.max(0, index))
      }
      markDragClick()
    }
    if (wasActive) markDragClick()
    useBuilder.getState().setDraggingId(null)
    sessionRef.current = null
    dndRef.current = null
    setDnd(null)
  }, [markDragClick])

  const arm = useCallback((payload: DragPayload, e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if (sessionRef.current) return
    const session: DragSession = {
      payload,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      raf: null,
      lastEvent: null,
      cleanupListeners: null,
    }
    sessionRef.current = session

    const onMove = (ev: PointerEvent) => {
      session.lastEvent = ev
      if (session.raf != null) return
      session.raf = requestAnimationFrame(() => {
        session.raf = null
        const ev2 = session.lastEvent
        if (!ev2 || !sessionRef.current) return
        if (!session.active) {
          const dist = Math.hypot(ev2.clientX - session.startX, ev2.clientY - session.startY)
          if (dist < 6) return
          session.active = true
          document.body.classList.add('is-dragging')
          if (session.payload.kind === 'node') useBuilder.getState().setDraggingId(session.payload.id)
        }
        const next = evaluate(ev2.clientX, ev2.clientY, session.payload)
        dndRef.current = next
        setDnd(next)
      })
    }
    const onUp = () => finishSession(true)
    const onCancel = () => finishSession(false)
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') finishSession(false)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    session.cleanupListeners = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
    }
  }, [evaluate, finishSession])

  const armFromLibrary = useCallback((type: NodeType, e: React.PointerEvent) => {
    arm({ kind: 'library', type }, e)
  }, [arm])

  const armFromNode = useCallback((node: ReportNode, e: React.PointerEvent) => {
    if (node.locked) return
    arm({ kind: 'node', id: node.id }, e)
  }, [arm])

  // 卸载清理
  useEffect(() => () => {
    if (sessionRef.current) {
      sessionRef.current.cleanupListeners?.()
      document.body.classList.remove('is-dragging')
    }
  }, [])

  return {
    dnd,
    paperRef,
    scrollRef,
    registerNode,
    armFromLibrary,
    armFromNode,
    isClickSuppressed,
    dragging: dnd !== null,
    ghostLabel: dnd?.payload.kind === 'library' ? COMPONENT_META[dnd.payload.type].label : dnd?.payload.kind === 'node' ? '移动节点' : '',
  }
}

export type DndController = ReturnType<typeof useBuilderDnd>
