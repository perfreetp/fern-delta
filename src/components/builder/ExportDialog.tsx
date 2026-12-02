import React, { useMemo, useState } from 'react'
import { useBuilder } from '../../store/builderStore'
import {
  buildBindingsMarkdown,
  buildManifest,
  buildReportHtml,
  copyText,
  downloadFile,
  safeFileName,
} from '../../lib/exportHtml'
import { countNodes } from '../../lib/tree'
import { Icon } from '../Icons'

type Tab = 'preview' | 'code' | 'bindings'

export const ExportDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const tpl = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId))
  const toast = useBuilder((s) => s.toast)
  const [tab, setTab] = useState<Tab>('preview')
  const [copied, setCopied] = useState(false)

  const html = useMemo(() => (tpl ? buildReportHtml(tpl) : ''), [tpl])
  const manifest = useMemo(() => (tpl ? buildManifest(tpl) : null), [tpl])
  const md = useMemo(() => (tpl ? buildBindingsMarkdown(tpl) : ''), [tpl])

  if (!open || !tpl || !manifest) return null
  const base = safeFileName(tpl.name)

  const doCopy = async () => {
    const ok = await copyText(html)
    if (ok) {
      setCopied(true)
      toast('页面源码已复制到剪贴板', 'success')
      setTimeout(() => setCopied(false), 1800)
    } else {
      toast('复制失败，请手动选择代码复制', 'error')
    }
  }

  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal modal--xl" role="dialog" aria-modal="true">
        <div className="modal__head">
          <span className="prop-head__icon" style={{ width: 34, height: 34 }}><Icon.download size={17} /></span>
          <div>
            <div className="modal__title">导出可运行报告页面</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 2 }}>
              模板「{tpl.name}」· {countNodes(tpl.nodes)} 个节点 · {manifest.bindings.length} 条绑定/条件
            </div>
          </div>
          <button type="button" className="modal__close" onClick={onClose}><Icon.x size={18} /></button>
        </div>

        <div className="modal__body">
          <div className="export-note">
            <Icon.spark size={17} style={{ flex: 'none', marginTop: 2 }} />
            <div>
              导出产物为<strong>零依赖单文件页面 <code>report.html</code></strong>：内嵌与搭建器同一套渲染样式和运行时，
              已按示例会诊数据渲染真实效果，<strong>下载后双击即可在本地浏览器打开</strong>，布局与画布预览一致；
              同时附带 <code>bindings.json</code> 绑定清单与 <code>bindings.md</code> 说明。接入真实系统时替换 payload 中的 data 即可。
            </div>
          </div>

          <div className="export-tabs">
            <button type="button" className={tab === 'preview' ? 'is-active' : ''} onClick={() => setTab('preview')}>
              <Icon.eye size={14} /> 导出效果预览
            </button>
            <button type="button" className={tab === 'code' ? 'is-active' : ''} onClick={() => setTab('code')}>
              <Icon.code size={14} /> 页面源码（{Math.round(html.length / 1024)}KB）
            </button>
            <button type="button" className={tab === 'bindings' ? 'is-active' : ''} onClick={() => setTab('bindings')}>
              <Icon.clipboard size={14} /> 绑定清单（{manifest.bindings.length}）
            </button>
          </div>

          {tab === 'preview' && (
            <iframe
              title="导出页面预览"
              className="export-preview-frame"
              sandbox="allow-scripts"
              srcDoc={html}
            />
          )}

          {tab === 'code' && (
            <pre className="code-block">{html}</pre>
          )}

          {tab === 'bindings' && (
            <div className="bind-list">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>组件</th>
                    <th style={{ width: 110 }}>属性</th>
                    <th style={{ width: 90 }}>类型</th>
                    <th>字段路径 / 条件</th>
                    <th style={{ width: 220 }}>显示格式</th>
                  </tr>
                </thead>
                <tbody>
                  {manifest.bindings.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-3)', padding: 26 }}>该模板暂无绑定，所有内容均为静态文字</td></tr>
                  ) : manifest.bindings.map((b, i) => (
                    <tr key={i}>
                      <td>{b.nodeType}</td>
                      <td><code>{b.propKey}</code></td>
                      <td>{b.kind === 'condition' ? '显示条件' : '属性绑定'}</td>
                      <td><code>{b.fieldPath}</code></td>
                      <td style={{ color: 'var(--text-2)' }}>{b.format ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="modal__foot">
          <button type="button" className="btn" onClick={doCopy}>
            {copied ? <Icon.check size={15} /> : <Icon.copy size={15} />}
            {copied ? '已复制' : '复制源码'}
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            onClick={() => {
              downloadFile(`${base}-bindings.md`, md, 'text/markdown;charset=utf-8')
              toast('绑定清单 Markdown 已下载', 'success')
            }}
          >
            <Icon.file size={15} /> 绑定清单 .md
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              downloadFile(`${base}-bindings.json`, JSON.stringify(manifest, null, 2), 'application/json;charset=utf-8')
              toast('绑定清单 JSON 已下载', 'success')
            }}
          >
            <Icon.clipboard size={15} /> bindings.json
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              downloadFile(`${base}-report.html`, html, 'text/html;charset=utf-8')
              toast('report.html 已导出，双击即可在浏览器打开', 'success')
            }}
          >
            <Icon.download size={15} /> 下载可运行页面
          </button>
        </div>
      </div>
    </div>
  )
}
