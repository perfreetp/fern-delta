import React from 'react'
import type { ConsultationData, ReportNode } from '../../types'
import { resolveBoundText } from '../../data/fields'
import { evalConditions } from '../../lib/tree'

export type RenderMode = 'edit' | 'preview'

export interface NodeRenderCtx {
  data: ConsultationData
  mode: RenderMode
}

/** 取文本类属性的最终值：预览态走绑定解析，编辑态直接用 props（管理员所见即所改） */
function textOf(node: ReportNode, key: string, ctx: NodeRenderCtx): string {
  const fallback = String(node.props[key] ?? '')
  if (ctx.mode === 'preview' && node.bindings?.[key] !== undefined) {
    return resolveBoundText(node.bindings[key], ctx.data, fallback)
  }
  return fallback
}

/** 取数组/对象类绑定值（表格行、图片） */
function dataOf<T>(node: ReportNode, key: string, fallback: T, ctx: NodeRenderCtx): T {
  if (ctx.mode === 'preview' && node.bindings?.[key]) {
    const b = node.bindings[key]
    const path = typeof b === 'string' ? b : b.path
    const raw = path.split('.').reduce<unknown>((cur, k) => {
      if (cur == null || typeof cur !== 'object') return undefined
      return (cur as Record<string, unknown>)[k]
    }, ctx.data)
    if (Array.isArray(raw) && raw.length > 0) return raw as T
  }
  return fallback
}

function alignStyle(align?: string): React.CSSProperties {
  return { textAlign: (align as React.CSSProperties['textAlign']) ?? 'left' }
}

/** 免疫组化结果标签着色 */
function IhcResultTag({ value }: { value: string }) {
  const neg = /阴性|－|-/.test(value) && !/阳性/.test(value)
  return <span className={`rp-tag${neg ? ' neg' : ''}`}>{value}</span>
}

const ImagePlaceholder: React.FC<{ label: string }> = ({ label }) => (
  <div className="rp-slide__placeholder">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5L5 20" />
    </svg>
    <span>{label || '切片图片'}</span>
  </div>
)

/** 单个组件的纯视觉渲染（容器通过 renderChild 递归） */
export const NodeContent: React.FC<{
  node: ReportNode
  ctx: NodeRenderCtx
  renderChild?: (child: ReportNode) => React.ReactNode
}> = ({ node, ctx, renderChild }) => {
  const p = node.props
  const spacing: React.CSSProperties = {
    marginTop: (p.marginTop as number) ?? 0,
    marginBottom: (p.marginBottom as number) ?? 0,
  }

  switch (node.type) {
    case 'title':
      return (
        <h1
          className="rp-title"
          style={{
            ...spacing,
            ...alignStyle(p.align as string),
            fontSize: `${p.fontSize ?? 22}px`,
            fontWeight: (p.fontWeight as number) ?? 700,
            color: (p.color as string) ?? '#0f2f4d',
            lineHeight: p.lineHeight ?? 1.4,
          }}
        >
          {textOf(node, 'text', ctx) || '标题'}
        </h1>
      )

    case 'paragraph':
      return (
        <p
          className="rp-paragraph"
          style={{
            ...spacing,
            ...alignStyle((p.align as string) ?? 'justify'),
            fontSize: `${p.fontSize ?? 14}px`,
            fontWeight: (p.fontWeight as number) ?? 400,
            color: (p.color as string) ?? '#1f2937',
            lineHeight: p.lineHeight ?? 1.9,
          }}
        >
          {textOf(node, 'text', ctx)}
        </p>
      )

    case 'diagnosis':
      return (
        <div className="rp-diagnosis" style={spacing}>
          <div
            className="rp-diagnosis__label"
            style={{ fontSize: `${(p.fontSize ?? 15) + 1}px` }}
          >
            {textOf(node, 'label', ctx) || '病理诊断结论'}
          </div>
          <p
            className="rp-diagnosis__text"
            style={{
              ...alignStyle((p.align as string) ?? 'left'),
              fontSize: `${p.fontSize ?? 15}px`,
              fontWeight: (p.fontWeight as number) ?? 600,
              color: (p.color as string) ?? '#7f1d1d',
              lineHeight: p.lineHeight ?? 1.9,
            }}
          >
            {textOf(node, 'text', ctx)}
          </p>
        </div>
      )

    case 'ihc-table': {
      const rows = dataOf(node, 'rows', (p.rows as ConsultationData['ihcResults']) ?? [], ctx)
      const caption = textOf(node, 'caption', ctx)
      const fontSize = (p.fontSize as number) ?? 13
      return (
        <div className="rp-ihc" style={{ ...spacing, fontSize: `${fontSize}px` }}>
          {caption ? <div className="rp-ihc__caption">{caption}</div> : null}
          <table>
            <thead>
              <tr>
                <th style={{ width: '22%' }}>标志物</th>
                <th style={{ width: '34%' }}>表达结果</th>
                <th style={{ width: '24%' }}>阳性定位</th>
                <th style={{ width: '20%' }}>强度</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', color: '#94a3b8', padding: 22 }}>
                    暂无免疫组化数据（绑定 ihcResults 字段）
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={i}>
                    <td className="rp-marker">{r.marker}</td>
                    <td>
                      <IhcResultTag value={r.result} />
                    </td>
                    <td>{r.location || '—'}</td>
                    <td>{r.intensity || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )
    }

    case 'image-grid': {
      const images = dataOf(node, 'images', (p.images as ConsultationData['slides']) ?? [], ctx)
      const caption = textOf(node, 'caption', ctx)
      const cols = Math.min(6, Math.max(1, (p.columns as number) ?? 2))
      const gap = (p.gap as number) ?? 12
      return (
        <div className="rp-images" style={spacing}>
          {caption ? (
            <div className="rp-images__caption" style={{ fontSize: `${(p.fontSize ?? 12) + 2}px` }}>
              {caption}（{images.length} 张）
            </div>
          ) : null}
          <div
            className="rp-images__grid"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: `${gap}px` }}
          >
            {images.length === 0
              ? Array.from({ length: cols }).map((_, i) => (
                  <figure className="rp-slide" key={i}>
                    <div className="rp-slide__imgwrap">
                      <ImagePlaceholder label={`切片 ${i + 1}`} />
                    </div>
                  </figure>
                ))
              : images.map((img, i) => (
                  <figure className="rp-slide" key={i}>
                    <div className="rp-slide__imgwrap">
                      {img.url ? (
                        <img src={img.url} alt={img.caption ?? `切片 ${i + 1}`} draggable={false} />
                      ) : (
                        <ImagePlaceholder label={img.caption ?? `切片 ${i + 1}`} />
                      )}
                    </div>
                    <figcaption className="rp-slide__cap">
                      <span>{img.caption ?? `切片 ${i + 1}`}</span>
                      {img.magnification ? <span className="rp-slide__mag">{img.magnification}</span> : null}
                    </figcaption>
                  </figure>
                ))}
          </div>
        </div>
      )
    }

    case 'signature': {
      const name = textOf(node, 'text', ctx)
      const title = textOf(node, 'title', ctx)
      const date = textOf(node, 'date', ctx)
      const sigBinding = node.bindings?.signature
      let sigUrl = typeof p.signature === 'string' ? (p.signature as string) : ''
      if (ctx.mode === 'preview' && sigBinding) {
        const path = typeof sigBinding === 'string' ? sigBinding : sigBinding.path
        const raw = getPath(ctx.data, path)
        if (typeof raw === 'string' && raw) sigUrl = raw
      }
      const align = (p.align as string) ?? 'right'
      return (
        <div
          className="rp-signature"
          style={{
            ...spacing,
            alignItems: align === 'left' ? 'flex-start' : align === 'center' ? 'center' : 'flex-end',
            fontSize: `${p.fontSize ?? 14}px`,
            color: (p.color as string) ?? '#1f2937',
            lineHeight: p.lineHeight ?? 2,
          }}
        >
          {p.showSignatureImage !== false ? (
            sigUrl ? (
              <img className="rp-signature__img" src={sigUrl} alt="签名" draggable={false} />
            ) : (
              <div className="rp-signature__img--placeholder">签名图片（绑定 pathologist.signature）</div>
            )
          ) : null}
          {name ? <p className="rp-signature__line" style={{ fontWeight: 600 }}>{name}{title ? `　${title}` : ''}</p> : null}
          {date ? <p className="rp-signature__line rp-signature__date">报告日期：{date}</p> : null}
        </div>
      )
    }

    case 'container': {
      const cols = Math.min(6, Math.max(1, (p.columns as number) ?? 1))
      const gap = (p.gap as number) ?? 16
      const padding = (p.padding as number) ?? 0
      const bg = (p.bg as string) ?? 'transparent'
      const radius = (p.radius as number) ?? 0
      return (
        <div
          className={`rp-container ${cols > 1 ? 'rp-container--grid' : 'rp-container--stack'}`}
          style={{
            ...spacing,
            gridTemplateColumns: cols > 1 ? `repeat(${cols}, minmax(0, 1fr))` : undefined,
            gap: `${gap}px`,
            padding: padding ? `${padding}px` : undefined,
            background: bg && bg !== 'transparent' ? bg : undefined,
            borderRadius: radius ? `${radius}px` : undefined,
            border: bg && bg !== '#ffffff' && bg !== 'transparent' ? '1px solid #e2e8f0' : 'none',
          }}
        >
          {node.children?.map((c) => renderChild?.(c))}
        </div>
      )
    }

    default:
      return null
  }
}

function getPath(data: ConsultationData, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, k) => {
    if (cur == null || typeof cur !== 'object') return undefined
    return (cur as Record<string, unknown>)[k]
  }, data)
}

/** 预览 / 专家端 / 导出预览用的整树渲染（无编辑包装） */
export const ReportRenderer: React.FC<{ nodes: ReportNode[]; data: ConsultationData; mode?: RenderMode }> = ({
  nodes,
  data,
  mode = 'preview',
}) => {
  const ctx: NodeRenderCtx = { data, mode }
  const renderNode = (node: ReportNode): React.ReactNode => {
    if (mode !== 'edit' && !evalConditions(node.visibleWhen, data)) return null
    return (
      <div key={node.id} className="rp-node" data-node-id={node.id}>
        <NodeContent node={node} ctx={ctx} renderChild={renderNode} />
      </div>
    )
  }
  return <div className="rp-report">{nodes.map(renderNode)}</div>
}
