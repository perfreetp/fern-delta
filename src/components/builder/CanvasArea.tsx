import React from 'react'
import type { ConsultationData } from '../../types'
import { useBuilder } from '../../store/builderStore'
import { SAMPLE_DATA } from '../../data/fields'
import { ReportRenderer } from '../report/ReportRenderer'
import { Icon } from '../Icons'
import { CanvasNode } from './CanvasNode'
import type { DndController } from './useDnd'

/** 编辑态画布：节点树 + 拖拽指示层 + 拖影 */
export const EditCanvas: React.FC<{ dnd: DndController }> = ({ dnd }) => {
  const nodes = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId)?.nodes ?? [])
  const select = useBuilder((s) => s.select)
  const setCanvasMode = useBuilder((s) => s.setCanvasMode)
  const activeTemplate = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId))
  const d = dnd.dnd

  return (
    <section className="canvas-stage">
      <div className="canvas-toolbar">
        <span className="canvas-toolbar__hint">
          <Icon.grip size={14} />
          从左侧拖入组件 · 拖动节点调整顺序/嵌套 · 插入线自动吸附边缘
        </span>
        <span className="canvas-toolbar__spacer" />
        <div className="mode-switch">
          <button type="button" className="is-active" onClick={() => setCanvasMode('edit')}>
            <Icon.edit size={13} /> 编排
          </button>
          <button type="button" onClick={() => setCanvasMode('preview')}>
            <Icon.eye size={13} /> 预览
          </button>
        </div>
      </div>

      <div className="canvas-scroll" ref={dnd.scrollRef}>
        <div className="canvas-paper-wrap">
          <div
            className={`canvas-paper ${d?.target ? 'is-drag-over' : ''}`}
            ref={dnd.paperRef}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('[data-cnode-id]')) return
              select(null)
            }}
          >
            {nodes.length === 0 ? (
              <div className="canvas-empty">
                <div className="canvas-empty__icon"><Icon.blocks size={30} /></div>
                <div className="canvas-empty__title">画布还是空的</div>
                <div className="canvas-empty__desc">
                  从左侧「组件库」把标题、段落、诊断结论、免疫组化表格、切片图片网格或签名块拖到这里；
                  也可以点击组件卡片上的 ＋ 直接添加。容器组件可以嵌套其他组件。
                </div>
              </div>
            ) : (
              <div className="rp-report">
                {nodes.map((n) => (
                  <CanvasNode key={n.id} node={n} dnd={dnd} ctxData={SAMPLE_DATA as ConsultationData} />
                ))}
              </div>
            )}

            {/* 拖拽指示层 */}
            <div className="dnd-overlay">
              {d?.line ? (
                <div
                  className="dnd-line"
                  style={{ top: d.line.y, left: d.line.x1, width: Math.max(8, d.line.x2 - d.line.x1) }}
                />
              ) : null}
              {d?.guides.map((g, i) =>
                g.orientation === 'v' ? (
                  <div
                    key={`gv${i}`}
                    className="dnd-guide dnd-guide--v"
                    style={{
                      left: g.pos,
                      top: g.start,
                      height: Math.max(4, g.end - g.start),
                      background: g.snapped ? 'var(--guide)' : undefined,
                      boxShadow: g.snapped ? '0 0 6px rgba(245,158,11,.8)' : undefined,
                    }}
                  />
                ) : (
                  <div
                    key={`gh${i}`}
                    className="dnd-guide dnd-guide--h"
                    style={{
                      top: g.pos,
                      left: g.start,
                      width: Math.max(4, g.end - g.start),
                      background: g.snapped ? 'var(--guide)' : undefined,
                      boxShadow: g.snapped ? '0 0 6px rgba(245,158,11,.8)' : undefined,
                    }}
                  />
                ),
              )}
              {d?.dims.map((dim, i) => (
                <span key={`dim${i}`} className="dnd-dim" style={{ left: dim.x, top: dim.y }}>
                  {dim.text}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 拖拽跟随幽灵 */}
      {d ? (
        <div
          className={`dnd-ghost ${d.invalid ? 'dnd-ghost--invalid' : ''}`}
          style={{ left: d.pointer.x + d.snap.dx, top: d.pointer.y + d.snap.dy }}
        >
          <span className="dnd-ghost__icon">
            {d.payload.kind === 'library' ? (
              <NodeTypeIconLazy type={d.payload.type} />
            ) : (
              <Icon.grip size={16} />
            )}
          </span>
          {d.invalid ? '不能放置到此处（不可嵌套自身）' : dnd.ghostLabel}
        </div>
      ) : null}

      {activeTemplate?.status === 'draft' ? (
        <div className="canvas-draft-ribbon">草稿模板 · 发布后专家端才可套用</div>
      ) : null}
    </section>
  )
}

function NodeTypeIconLazy({ type }: { type: import('../../types').NodeType }) {
  const metaIcon = {
    container: Icon.container,
    title: Icon.title,
    paragraph: Icon.paragraph,
    diagnosis: Icon.diagnosis,
    'ihc-table': Icon.table,
    'image-grid': Icon.image,
    signature: Icon.signature,
  }[type]
  const Cmp = metaIcon as (p: { size?: number }) => React.ReactElement
  return <Cmp size={16} />
}

/** 预览态：按示例数据渲染真实报告 */
export const PreviewStage: React.FC<{ onExport: () => void }> = ({ onExport }) => {
  const nodes = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId)?.nodes ?? [])
  const tplName = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId)?.name ?? '')
  const setCanvasMode = useBuilder((s) => s.setCanvasMode)

  return (
    <section className="canvas-stage">
      <div className="preview-stage">
        <div className="preview-bar">
          <span className="preview-bar__title">
            <Icon.eye size={16} style={{ color: 'var(--primary)' }} />
            预览 · {tplName}
          </span>
          <span className="status-pill status-pill--published" style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }}>
            <span className="dot" /> 示例数据渲染
          </span>
          <span className="preview-bar__spacer" />
          <button type="button" className="btn btn--sm" onClick={() => setCanvasMode('edit')}>
            <Icon.edit size={13} /> 返回编排
          </button>
          <button type="button" className="btn btn--sm" onClick={() => window.print()}>
            <Icon.print size={13} /> 打印 / PDF
          </button>
          <button type="button" className="btn btn--sm btn--primary" onClick={onExport}>
            <Icon.download size={13} /> 导出源码
          </button>
        </div>
        <div className="rp-paper">
          <ReportRenderer nodes={nodes} data={SAMPLE_DATA} mode="preview" />
        </div>
      </div>
    </section>
  )
}
