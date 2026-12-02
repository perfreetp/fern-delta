import React from 'react'
import type { ReportNode } from '../../types'
import { useBuilder, componentLabel } from '../../store/builderStore'
import { findSiblings } from '../../lib/tree'
import { NodeContent } from '../report/ReportRenderer'
import { Icon } from '../Icons'
import { COMPONENT_META } from '../../lib/tree'
import type { DndController } from './useDnd'

function NodeTypeIcon({ type, size = 14 }: { type: ReportNode['type']; size?: number }) {
  const metaIcon = COMPONENT_META[type].icon as keyof typeof Icon
  const Cmp = Icon[metaIcon] as (p: { size?: number; className?: string }) => React.ReactElement
  return <Cmp size={size} />
}

interface CanvasNodeProps {
  node: ReportNode
  dnd: DndController
  ctxData: Parameters<typeof NodeContent>[0]['ctx']['data']
}

/** 画布中的节点包装：选择/悬浮/工具条/拖拽发起/注册几何 */
export const CanvasNode: React.FC<CanvasNodeProps> = ({ node, dnd, ctxData }) => {
  const selectedId = useBuilder((s) => s.selectedId)
  const draggingId = useBuilder((s) => s.draggingId)
  const templates = useBuilder((s) => s.templates)
  const activeTemplateId = useBuilder((s) => s.activeTemplateId)
  const select = useBuilder((s) => s.select)
  const toggleLock = useBuilder((s) => s.toggleLock)
  const deleteNode = useBuilder((s) => s.deleteNode)
  const duplicateNode = useBuilder((s) => s.duplicateNode)
  const copyNode = useBuilder((s) => s.copyNode)
  const moveNodeSibling = useBuilder((s) => s.moveNodeSibling)

  const nodes = templates.find((t) => t.id === activeTemplateId)?.nodes ?? []
  const selected = selectedId === node.id
  const isSource = draggingId === node.id
  const isDropInside = dnd.dnd?.insideId === node.id
  const hasBinding = !!node.bindings && Object.keys(node.bindings).length > 0
  const hasCond = !!node.visibleWhen?.length

  const sib = findSiblings(nodes, node.id)
  const canUp = sib ? sib.index > 0 : false
  const canDown = sib ? sib.index < sib.list.length - 1 : false

  const cls = [
    'cnode',
    selected ? 'cnode--selected' : '',
    node.locked ? 'cnode--locked' : '',
    isDropInside ? 'cnode--drop-inside' : '',
    isSource ? 'is-dragging-source' : '',
  ].join(' ')

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.cnode__toolbar')) return
    e.stopPropagation()
    select(node.id)
    dnd.armFromNode(node, e)
  }

  const toolBtn = (
    key: string,
    title: string,
    onClick: (e: React.MouseEvent) => void,
    icon: React.ReactNode,
    extraCls = '',
    disabled = false,
  ) => (
    <button
      key={key}
      type="button"
      className={`cnode__tool-btn ${extraCls}`}
      title={title}
      disabled={disabled}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClick(e)
      }}
    >
      {icon}
    </button>
  )

  return (
    <div
      ref={(el) => dnd.registerNode(node.id, el)}
      data-cnode-id={node.id}
      className={cls}
      onPointerDown={onPointerDown}
    >
      <span className="cnode__tag">
        <NodeTypeIcon type={node.type} size={11} />
        {componentLabel(node.type)}
        {node.locked ? <span className="lock-mini"><Icon.lock size={10} /></span> : null}
      </span>

      <div className="cnode__toolbar" onPointerDown={(e) => e.stopPropagation()}>
        {toolBtn('lock', node.locked ? '解锁' : '锁定', () => toggleLock(node.id),
          node.locked ? <Icon.unlock size={14} /> : <Icon.lock size={14} />,
          node.locked ? 'is-active' : '')}
        {toolBtn('up', '同层上移', () => moveNodeSibling(node.id, -1), <Icon.up size={14} />, '', !canUp)}
        {toolBtn('down', '同层下移', () => moveNodeSibling(node.id, 1), <Icon.down size={14} />, '', !canDown)}
        {toolBtn('copy', '复制节点（Ctrl+C）', () => copyNode(node.id), <Icon.copy size={14} />)}
        {toolBtn('dup', '创建副本（Ctrl+D）', () => duplicateNode(node.id), <Icon.blocks size={14} />)}
        {toolBtn('del', '删除（Delete）', () => deleteNode(node.id), <Icon.trash size={14} />, 'danger', !!node.locked)}
      </div>

      {hasCond ? (
        <span className="cnode__cond-flag" title="已设置显示条件">
          <Icon.filter size={11} />
        </span>
      ) : null}
      {hasBinding ? (
        <span className="cnode__binding-flag" title={`已绑定字段：${Object.values(node.bindings!).map((b) => (typeof b === 'string' ? b : b.path)).join(', ')}`}>
          <Icon.link size={11} />
        </span>
      ) : null}

      <NodeContent
        node={node}
        ctx={{ data: ctxData, mode: 'edit' }}
        renderChild={(child) => <CanvasNode key={child.id} node={child} dnd={dnd} ctxData={ctxData} />}
      />
    </div>
  )
}
