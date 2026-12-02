import React, { useEffect, useMemo, useState } from 'react'
import type { NodeType, ReportNode } from '../../types'
import { useBuilder, componentLabel } from '../../store/builderStore'
import { COMPONENT_META, LIBRARY_ORDER } from '../../lib/tree'
import { Icon } from '../Icons'
import type { DndController } from './useDnd'

const CATEGORY_ORDER = ['布局', '内容', '医疗', '签署']

const LibraryTab: React.FC<{ dnd: DndController }> = ({ dnd }) => {
  const [query, setQuery] = useState('')
  const addNode = useBuilder((s) => s.addNode)

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const types = LIBRARY_ORDER.filter((t) => {
      const m = COMPONENT_META[t]
      return !q || m.label.toLowerCase().includes(q) || m.description.toLowerCase().includes(q)
    })
    return CATEGORY_ORDER.map((cat) => ({
      cat,
      items: types.filter((t) => COMPONENT_META[t].category === cat),
    })).filter((g) => g.items.length > 0)
  }, [query])

  return (
    <>
      <div className="lib-search">
        <div className="lib-search__box">
          <Icon.search size={14} />
          <input
            value={query}
            placeholder="搜索组件…"
            onChange={(e) => setQuery(e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
          />
        </div>
      </div>
      <div className="lib-hint">拖拽卡片到画布，或点击 ＋ 直接添加到选中容器 / 画布末尾</div>
      {groups.map((g) => (
        <div className="lib-group" key={g.cat}>
          <div className="lib-group__title">{g.cat}</div>
          <div className="lib-grid">
            {g.items.map((type) => {
              const meta = COMPONENT_META[type]
              const Cmp = Icon[meta.icon as keyof typeof Icon] as (p: { size?: number; className?: string }) => React.ReactElement
              return (
                <div
                  key={type}
                  className="lib-card"
                  data-type={type}
                  onPointerDown={(e) => dnd.armFromLibrary(type, e)}
                  onClick={() => {
                    if (dnd.isClickSuppressed()) return
                    addNode(type)
                  }}
                  title={`拖拽「${meta.label}」到画布`}
                >
                  <button
                    type="button"
                    className="lib-card__add"
                    title="添加到画布"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      addNode(type)
                    }}
                  >
                    <Icon.plus size={12} />
                  </button>
                  <span className="lib-card__icon"><Cmp size={20} /></span>
                  <span className="lib-card__label">{meta.label}</span>
                  <span className="lib-card__desc">{meta.description}</span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </>
  )
}

const TreeTab: React.FC<{ dnd: DndController }> = ({ dnd }) => {
  const nodes = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId)?.nodes ?? [])
  const selectedId = useBuilder((s) => s.selectedId)
  const expandedIds = useBuilder((s) => s.expandedIds)
  const select = useBuilder((s) => s.select)
  const toggleExpand = useBuilder((s) => s.toggleExpand)
  const expandAll = useBuilder((s) => s.expandAll)
  const collapseAll = useBuilder((s) => s.collapseAll)
  const toggleLock = useBuilder((s) => s.toggleLock)
  const deleteNode = useBuilder((s) => s.deleteNode)
  const duplicateNode = useBuilder((s) => s.duplicateNode)

  const rows: { node: ReportNode; depth: number }[] = []
  const walkVisible = (list: ReportNode[], depth: number) => {
    for (const n of list) {
      rows.push({ node: n, depth })
      if (n.children && expandedIds.includes(n.id)) walkVisible(n.children, depth + 1)
    }
  }
  walkVisible(nodes, 0)

  // 画布选中节点时，自动展开结构树中它的所有祖先（双向联动）
  useEffect(() => {
    if (!selectedId) return
    const st = useBuilder.getState()
    const trail: string[] = []
    const findTrail = (list: ReportNode[], path: string[]): boolean => {
      for (const n of list) {
        if (n.id === selectedId) { trail.push(...path); return true }
        if (n.children && findTrail(n.children, [...path, n.id])) return true
      }
      return false
    }
    if (findTrail(nodes, [])) {
      trail.forEach((pid) => {
        if (!st.expandedIds.includes(pid)) st.toggleExpand(pid)
      })
    }
  }, [selectedId, nodes])

  const locate = (id: string) => {
    select(id)
    // 确保所有祖先展开
    const ensure = (list: ReportNode[], trail: string[]): boolean => {
      for (const n of list) {
        if (n.id === id) {
          trail.forEach((pid) => {
            if (!expandedIds.includes(pid)) toggleExpand(pid)
          })
          return true
        }
        if (n.children && ensure(n.children, [...trail, n.id])) return true
      }
      return false
    }
    ensure(nodes, [])
    requestAnimationFrame(() => {
      const el = dnd.paperRef.current?.querySelector(`[data-cnode-id="${id}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  return (
    <>
      <div className="tree-toolbar">
        <button type="button" onClick={expandAll}><Icon.chevronDown size={13} /> 全部展开</button>
        <button type="button" onClick={collapseAll}><Icon.chevronRight size={13} /> 全部折叠</button>
      </div>
      <div className="tree">
        {rows.length === 0 ? (
          <div className="tree-empty">
            模板暂无节点。<br />从「组件库」拖入组件后，<br />这里会显示层级结构。
          </div>
        ) : (
          rows.map(({ node, depth }) => {
            const meta = COMPONENT_META[node.type]
            const Cmp = Icon[meta.icon as keyof typeof Icon] as (p: { size?: number }) => React.ReactElement
            const hasChildren = !!node.children?.length
            const expanded = expandedIds.includes(node.id)
            const active = selectedId === node.id
            const hasBinding = !!node.bindings && Object.keys(node.bindings).length > 0
            const hasCond = !!node.visibleWhen?.length
            return (
              <div
                key={node.id}
                className={`tree-node ${active ? 'is-selected' : ''}`}
                style={{ paddingLeft: `${6 + depth * 16}px` }}
                onClick={() => locate(node.id)}
              >
                <button
                  type="button"
                  className={`tree-node__caret ${hasChildren ? '' : 'is-leaf'}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (hasChildren) toggleExpand(node.id)
                  }}
                  title={expanded ? '折叠' : '展开'}
                >
                  {expanded ? <Icon.chevronDown size={13} /> : <Icon.chevronRight size={13} />}
                </button>
                <span className="tree-node__icon"><Cmp size={15} /></span>
                <span className="tree-node__label" title={componentLabel(node.type)}>
                  {treeLabel(node)}
                </span>
                <span className="tree-node__badges">
                  {hasCond ? <span className="tree-badge tree-badge--cond" title="显示条件"><Icon.filter size={10} /></span> : null}
                  {hasBinding ? <span className="tree-badge tree-badge--bind" title="数据绑定"><Icon.link size={10} /></span> : null}
                  {node.locked ? <span className="tree-badge tree-badge--lock" title="已锁定"><Icon.lock size={10} /></span> : null}
                </span>
                <span className="tree-node__actions" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="tree-act" title="创建副本" onClick={() => duplicateNode(node.id)}>
                    <Icon.copy size={12} />
                  </button>
                  <button type="button" className="tree-act" title={node.locked ? '解锁' : '锁定'} onClick={() => toggleLock(node.id)}>
                    {node.locked ? <Icon.unlock size={12} /> : <Icon.lock size={12} />}
                  </button>
                  <button
                    type="button"
                    className="tree-act danger"
                    title="删除"
                    disabled={node.locked}
                    onClick={() => deleteNode(node.id)}
                    style={node.locked ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
                  >
                    <Icon.trash size={12} />
                  </button>
                </span>
              </div>
            )
          })
        )}
      </div>
    </>
  )
}

function treeLabel(node: ReportNode): string {
  const t = node.props.text || node.props.caption || node.props.label || ''
  const base = componentLabel(node.type)
  if (typeof t === 'string' && t.trim()) {
    const clean = t.replace(/\s+/g, ' ').slice(0, 18)
    return `${base} · ${clean}`
  }
  if (node.type === 'ihc-table') return `${base}（${node.props.rows?.length ?? 0} 行）`
  if (node.type === 'image-grid') return `${base}（${node.props.images?.length ?? 0} 图）`
  if (node.type === 'container') return `${base}（${node.children?.length ?? 0} 子节点）`
  return base
}

export const LeftPanel: React.FC<{ dnd: DndController }> = ({ dnd }) => {
  const [tab, setTab] = useState<'library' | 'tree'>('library')
  return (
    <aside className="panel panel--left">
      <div className="panel__tabs">
        <button
          type="button"
          className={`panel__tab ${tab === 'library' ? 'is-active' : ''}`}
          onClick={() => setTab('library')}
        >
          <Icon.blocks size={15} /> 组件库
        </button>
        <button
          type="button"
          className={`panel__tab ${tab === 'tree' ? 'is-active' : ''}`}
          onClick={() => setTab('tree')}
        >
          <Icon.tree size={15} /> 结构树
        </button>
      </div>
      <div className="panel__body">
        {tab === 'library' ? <LibraryTab dnd={dnd} /> : <TreeTab dnd={dnd} />}
      </div>
      <div className="panel__footer" style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: 1.8 }}>
        <div>快捷键：<b style={{ color: 'var(--text-2)' }}>Del</b> 删除 · <b style={{ color: 'var(--text-2)' }}>Ctrl+C/V</b> 复制粘贴</div>
        <div><b style={{ color: 'var(--text-2)' }}>Ctrl+D</b> 副本 · <b style={{ color: 'var(--text-2)' }}>Ctrl+Z/Y</b> 撤销重做 · <b style={{ color: 'var(--text-2)' }}>Esc</b> 取消拖拽</div>
      </div>
    </aside>
  )
}
