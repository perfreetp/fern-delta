import React from 'react'
import type { BindingValue, DisplayCondition, IhcRow, NodeProps, ReportNode, SlideImage } from '../../types'
import { useBuilder } from '../../store/builderStore'
import { FIELD_GROUPS, FIELD_SCHEMA } from '../../data/fields'
import { CONDITION_OP_LABELS, createCondition } from '../../lib/tree'
import { Icon } from '../Icons'

/* ---------- 通用小控件 ---------- */

const Section: React.FC<{ title: string; icon?: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <section className="prop-section">
    <div className="prop-section__title">{icon}{title}</div>
    {children}
  </section>
)

const Label: React.FC<{ text: string; value?: string | number }> = ({ text, value }) => (
  <div className="prop-label">
    <span>{text}</span>
    {value !== undefined ? <span className="prop-value">{value}</span> : null}
  </div>
)

const Seg: React.FC<{
  value: string | number
  options: { value: string | number; label: React.ReactNode; title?: string }[]
  onChange: (v: never) => void
}> = ({ value, options, onChange }) => (
  <div className="prop-seg">
    {options.map((o) => (
      <button
        key={String(o.value)}
        type="button"
        title={o.title}
        className={String(value) === String(o.value) ? 'is-active' : ''}
        onClick={() => onChange(o.value as never)}
      >
        {o.label}
      </button>
    ))}
  </div>
)

const RangeField: React.FC<{
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (v: number) => void
}> = ({ label, value, min, max, step = 1, unit = 'px', onChange }) => (
  <div className="prop-field">
    <Label text={label} value={`${value}${unit}`} />
    <div className="prop-range">
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <input
        className="prop-input prop-num"
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  </div>
)

/* ---------- 数据绑定编辑器 ---------- */

const BINDABLE: Record<string, { key: string; label: string; accept: 'string' | 'text' | 'table' | 'images'; textFormat?: boolean }[]> = {
  title: [{ key: 'text', label: '文字内容', accept: 'text', textFormat: true }],
  paragraph: [{ key: 'text', label: '段落正文', accept: 'text', textFormat: true }],
  diagnosis: [{ key: 'text', label: '诊断结论', accept: 'text', textFormat: true }],
  'ihc-table': [{ key: 'rows', label: '表格数据', accept: 'table' }],
  'image-grid': [{ key: 'images', label: '图片数组', accept: 'images' }],
  signature: [
    { key: 'text', label: '专家姓名行', accept: 'string', textFormat: true },
    { key: 'title', label: '职称', accept: 'string', textFormat: true },
    { key: 'date', label: '报告日期', accept: 'string', textFormat: true },
    { key: 'signature', label: '签名图片', accept: 'images' },
  ],
  container: [],
}

function bindingPath(b: BindingValue | undefined): string | null {
  if (!b) return null
  return typeof b === 'string' ? b : b.path
}
function bindingFormat(b: BindingValue | undefined): string | undefined {
  return typeof b === 'object' ? b.format : undefined
}

const BindingEditor: React.FC<{ node: ReportNode; def: (typeof BINDABLE)[string][number] }> = ({ node, def }) => {
  const setNodeBinding = useBuilder((s) => s.setNodeBinding)
  const binding = node.bindings?.[def.key]
  const path = bindingPath(binding)
  const format = bindingFormat(binding)
  const fields = FIELD_SCHEMA.filter((f) => {
    if (def.accept === 'table') return f.type === 'table'
    if (def.accept === 'images') return f.type === 'images'
    if (def.accept === 'text') return f.type === 'text' || f.type === 'string' || f.type === 'number'
    return f.type === 'string' || f.type === 'number'
  })

  if (!path) {
    return (
      <div className="prop-field">
        <button
          type="button"
          className="bind-add-btn"
          onClick={() => {
            const first = fields[0]
            if (!first) return
            setNodeBinding(node.id, def.key, def.textFormat ? { path: first.path, format: '{value}' } : first.path)
          }}
        >
          <Icon.link size={13} /> 绑定「{def.label}」到字段
        </button>
      </div>
    )
  }

  return (
    <div className="bind-card">
      <div className="bind-card__head">
        <span className="bind-card__key">{def.key}</span>
        <span style={{ fontSize: 11, color: 'var(--text-2)' }}>→ {def.label}</span>
        <button
          type="button"
          className="bind-card__clear"
          title="解除绑定"
          onClick={() => setNodeBinding(node.id, def.key, null)}
        >
          <Icon.x size={13} />
        </button>
      </div>
      <div className="bind-path">
        <Icon.link size={12} />
        <span>{path}</span>
      </div>
      <select
        className="prop-select"
        style={{ marginTop: 8 }}
        value={path}
        onChange={(e) => {
          const np = e.target.value
          if (def.textFormat) setNodeBinding(node.id, def.key, { path: np, format: format ?? '{value}' })
          else setNodeBinding(node.id, def.key, np)
        }}
      >
        {FIELD_GROUPS.map((g) => (
          <optgroup key={g.group} label={g.group}>
            {g.fields.filter((f) => fields.includes(f)).map((f) => (
              <option key={f.path} value={f.path}>{f.label}（{f.path}）</option>
            ))}
          </optgroup>
        ))}
      </select>
      {def.textFormat ? (
        <div className="bind-format">
          <input
            className="prop-input"
            value={format ?? '{value}'}
            placeholder="显示格式，用 {value} 代表字段值，如：会诊编号：{value}"
            onChange={(e) => setNodeBinding(node.id, def.key, { path, format: e.target.value })}
          />
          <div className="bind-tip">格式中 <code>{'{value}'}</code> 会替换为字段值；留空则直接显示字段值。</div>
        </div>
      ) : (
        <div className="bind-tip">预览与专家端将按会诊单该字段的真实数据渲染。</div>
      )}
    </div>
  )
}

/* ---------- 显示条件编辑器 ---------- */

const ConditionEditor: React.FC<{ node: ReportNode }> = ({ node }) => {
  const setNodeConditions = useBuilder((s) => s.setNodeConditions)
  const conds = node.visibleWhen ?? []

  const update = (id: string, patch: Partial<DisplayCondition>) => {
    setNodeConditions(node.id, conds.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  }
  const remove = (id: string) => setNodeConditions(node.id, conds.filter((c) => c.id !== id))
  const add = () => setNodeConditions(node.id, [...conds, createCondition()])

  const scalarFields = FIELD_SCHEMA.filter((f) => f.type !== 'table' && f.type !== 'images')
  const ops = Object.keys(CONDITION_OP_LABELS) as DisplayCondition['op'][]

  return (
    <Section title="显示条件" icon={<Icon.filter size={13} />}>
      {conds.length > 0 ? <div className="cond-logic">满足全部条件（AND）时，预览/专家端才显示该节点；编排态始终显示。</div> : null}
      {conds.map((c) => {
        const noValue = c.op === 'exists' || c.op === 'empty'
        return (
          <div className="cond-row" key={c.id}>
            <div className="cond-row__top">
              <select className="prop-select" value={c.field} onChange={(e) => update(c.id, { field: e.target.value })}>
                {FIELD_GROUPS.map((g) => (
                  <optgroup key={g.group} label={g.group}>
                    {g.fields.map((f) => (
                      <option key={f.path} value={f.path}>{f.label}（{f.path}）</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <button type="button" className="cond-row__del" title="删除条件" onClick={() => remove(c.id)}>
                <Icon.x size={14} />
              </button>
            </div>
            <div className="cond-row__bottom">
              <select className="prop-select" value={c.op} onChange={(e) => update(c.id, { op: e.target.value as DisplayCondition['op'] })}>
                {ops.map((op) => (
                  <option key={op} value={op}>{CONDITION_OP_LABELS[op]}</option>
                ))}
              </select>
              {noValue ? (
                <input className="prop-input" disabled value="—" />
              ) : (
                <input
                  className="prop-input"
                  value={c.value}
                  placeholder="比较值"
                  onChange={(e) => update(c.id, { value: e.target.value })}
                />
              )}
            </div>
          </div>
        )
      })}
      <button type="button" className="bind-add-btn" onClick={add}>
        <Icon.plus size={13} /> 添加显示条件
      </button>
    </Section>
  )
}

/* ---------- 表格/图片数据编辑 ---------- */

const IhcRowsEditor: React.FC<{ node: ReportNode }> = ({ node }) => {
  const updateNodeProps = useBuilder((s) => s.updateNodeProps)
  const rows = (node.props.rows as IhcRow[]) ?? []
  const setRows = (r: IhcRow[]) => updateNodeProps(node.id, { rows: r })
  const cell = (i: number, key: keyof IhcRow, val: string) => {
    setRows(rows.map((r, idx) => (idx === i ? { ...r, [key]: val } : r)))
  }
  return (
    <div className="prop-field">
      <Label text="表格行（默认内容，绑定后以字段数据为准）" />
      <table className="mini-table">
        <thead><tr><th>标志物</th><th>结果</th><th>定位</th><th>强度</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td><input value={r.marker} onChange={(e) => cell(i, 'marker', e.target.value)} /></td>
              <td><input value={r.result} onChange={(e) => cell(i, 'result', e.target.value)} /></td>
              <td><input value={r.location} onChange={(e) => cell(i, 'location', e.target.value)} /></td>
              <td><input value={r.intensity} onChange={(e) => cell(i, 'intensity', e.target.value)} /></td>
              <td>
                <button type="button" className="mini-row-del" title="删除行" onClick={() => setRows(rows.filter((_, idx) => idx !== i))}>
                  <Icon.trash size={12} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="mini-add" onClick={() => setRows([...rows, { marker: 'NEW', result: '阳性（+）', location: '胞核', intensity: '中' }])}>
        <Icon.plus size={12} /> 添加一行
      </button>
    </div>
  )
}

const ImagesEditor: React.FC<{ node: ReportNode }> = ({ node }) => {
  const updateNodeProps = useBuilder((s) => s.updateNodeProps)
  const images = (node.props.images as SlideImage[]) ?? []
  const setImages = (imgs: SlideImage[]) => updateNodeProps(node.id, { images: imgs })
  const upd = (i: number, patch: Partial<SlideImage>) => setImages(images.map((im, idx) => (idx === i ? { ...im, ...patch } : im)))
  return (
    <div className="prop-field">
      <Label text="图片列表（URL 为空时显示占位块）" />
      {images.map((img, i) => (
        <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 9, padding: 8, marginBottom: 8, background: 'var(--panel-2)' }}>
          <div className="prop-row" style={{ marginBottom: 6 }}>
            <input className="prop-input" placeholder="图片 URL（可粘贴 data:image/svg+xml,...）" value={img.url} onChange={(e) => upd(i, { url: e.target.value })} />
            <button type="button" className="mini-row-del" style={{ alignSelf: 'center' }} title="删除图片" onClick={() => setImages(images.filter((_, idx) => idx !== i))}>
              <Icon.trash size={14} />
            </button>
          </div>
          <div className="prop-row">
            <input className="prop-input" placeholder="图注" value={img.caption} onChange={(e) => upd(i, { caption: e.target.value })} />
            <input className="prop-input" placeholder="倍率 如 ×200" value={img.magnification ?? ''} onChange={(e) => upd(i, { magnification: e.target.value })} style={{ maxWidth: 110 }} />
          </div>
        </div>
      ))}
      <button type="button" className="mini-add" onClick={() => setImages([...images, { url: '', caption: `切片 ${images.length + 1}`, magnification: '×100' }])}>
        <Icon.plus size={12} /> 添加图片
      </button>
    </div>
  )
}

/* ---------- 主面板 ---------- */

const COLOR_SWATCHES = ['#0f2f4d', '#1f2937', '#7f1d1d', '#1d4ed8', '#0d9488', '#7e22ce', '#ffffff', '#f8fafc', '#eff6ff', '#f0fdf4', '#fef2f2', '#faf5ff']

export const PropertyPanel: React.FC = () => {
  const selectedId = useBuilder((s) => s.selectedId)
  const node = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId)?.nodes?.length ? findSelected(s.templates, s.activeTemplateId, s.selectedId) : null)
  const updateNodeProps = useBuilder((s) => s.updateNodeProps)
  const toggleLock = useBuilder((s) => s.toggleLock)
  const deleteNode = useBuilder((s) => s.deleteNode)
  const duplicateNode = useBuilder((s) => s.duplicateNode)

  if (!selectedId || !node) {
    return (
      <aside className="panel panel--right">
        <div className="prop-panel">
          <div className="prop-empty">
            <div className="prop-empty__icon"><Icon.settings size={26} /></div>
            <div className="prop-empty__title">未选中节点</div>
            <div className="prop-empty__desc">
              在画布或左侧结构树中点击一个节点，<br />即可在此编辑文字、字号、间距、列数、<br />数据绑定与显示条件。
            </div>
          </div>
        </div>
      </aside>
    )
  }

  const p: NodeProps = node.props
  const set = (patch: Partial<NodeProps>) => updateNodeProps(node.id, patch)
  const metaIcon = (['container', 'title', 'paragraph', 'diagnosis', 'table', 'image', 'signature'] as const)[
    ['container', 'title', 'paragraph', 'diagnosis', 'ihc-table', 'image-grid', 'signature'].indexOf(node.type)
  ]
  const TypeIcon = Icon[metaIcon as keyof typeof Icon] as (p: { size?: number }) => React.ReactElement

  return (
    <aside className="panel panel--right">
      <div className="prop-head">
        <span className="prop-head__icon"><TypeIcon size={18} /></span>
        <div style={{ minWidth: 0 }}>
          <div className="prop-head__name">{node.type === 'ihc-table' ? '免疫组化表格' : node.type === 'image-grid' ? '切片图片网格' : node.type === 'container' ? '容器' : ({ title: '标题', paragraph: '段落', diagnosis: '诊断结论', signature: '签名块' } as Record<string, string>)[node.type]}</div>
          <div className="prop-head__id">ID: {node.id.slice(0, 22)}</div>
        </div>
        <button
          type="button"
          className={`tb-icon-btn prop-head__lock ${node.locked ? 'is-active' : ''}`}
          style={node.locked ? { background: 'var(--warning)', borderColor: 'var(--warning)' } : undefined}
          title={node.locked ? '解锁节点' : '锁定节点'}
          onClick={() => toggleLock(node.id)}
        >
          {node.locked ? <Icon.lock size={15} /> : <Icon.unlock size={15} />}
        </button>
      </div>

      <div className="prop-panel">
        {/* 文字内容 */}
        {node.type !== 'container' && node.type !== 'ihc-table' && node.type !== 'image-grid' && (
          <Section title="文字内容" icon={<Icon.edit size={13} />}>
            {node.type === 'diagnosis' ? (
              <div className="prop-field">
                <Label text="区块标题" />
                <input className="prop-input" value={String(p.label ?? '')} onChange={(e) => set({ label: e.target.value })} />
              </div>
            ) : null}
            {node.type === 'signature' ? (
              <>
                <div className="prop-field">
                  <Label text="专家姓名行" />
                  <input className="prop-input" value={String(p.text ?? '')} onChange={(e) => set({ text: e.target.value })} placeholder="如：会诊专家：李明远" />
                </div>
                <div className="prop-field">
                  <Label text="职称" />
                  <input className="prop-input" value={String(p.title ?? '')} onChange={(e) => set({ title: e.target.value })} />
                </div>
                <div className="prop-field">
                  <Label text="报告日期" />
                  <input className="prop-input" value={String(p.date ?? '')} onChange={(e) => set({ date: e.target.value })} placeholder="如：2026-12-01" />
                </div>
                <div className="prop-field">
                  <Label text="签名图片 URL" />
                  <input className="prop-input" value={String(p.signature ?? '')} onChange={(e) => set({ signature: e.target.value })} placeholder="data:image/svg+xml,... 或图片地址" />
                </div>
                <div className="prop-field" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Label text="显示签名图" />
                  <button type="button" className={`prop-switch ${p.showSignatureImage !== false ? 'is-on' : ''}`} onClick={() => set({ showSignatureImage: p.showSignatureImage === false })} />
                </div>
              </>
            ) : (
              <div className="prop-field">
                <Label text={node.type === 'title' ? '标题文字' : node.type === 'diagnosis' ? '诊断正文' : '段落正文（支持换行）'} />
                <textarea
                  className="prop-textarea"
                  rows={node.type === 'title' ? 2 : 5}
                  value={String(p.text ?? '')}
                  onChange={(e) => set({ text: e.target.value })}
                />
              </div>
            )}
          </Section>
        )}

        {(node.type === 'ihc-table' || node.type === 'image-grid') && (
          <Section title="标题与数据" icon={<Icon.settings size={13} />}>
            <div className="prop-field">
              <Label text={node.type === 'ihc-table' ? '表格标题' : '网格标题'} />
              <input className="prop-input" value={String(p.caption ?? '')} onChange={(e) => set({ caption: e.target.value })} />
            </div>
            {node.type === 'ihc-table' ? <IhcRowsEditor node={node} /> : <ImagesEditor node={node} />}
          </Section>
        )}

        {/* 字号 / 对齐 / 颜色 */}
        {node.type !== 'container' && (
          <Section title="字体与样式" icon={<Icon.title size={13} />}>
            <RangeField label="字号" value={Number(p.fontSize ?? 14)} min={10} max={48} onChange={(v) => set({ fontSize: v })} />
            {(node.type === 'title' || node.type === 'diagnosis') && (
              <div className="prop-field">
                <Label text="字重" />
                <Seg
                  value={Number(p.fontWeight ?? (node.type === 'title' ? 700 : 600))}
                  options={[
                    { value: 400, label: '常规' },
                    { value: 600, label: '半粗' },
                    { value: 700, label: '加粗' },
                  ]}
                  onChange={(v) => set({ fontWeight: v })}
                />
              </div>
            )}
            {node.type !== 'ihc-table' && node.type !== 'image-grid' && (
              <div className="prop-field">
                <Label text="对齐方式" />
                <Seg
                  value={String(p.align ?? 'left')}
                  options={[
                    { value: 'left', label: '左', title: '左对齐' },
                    { value: 'center', label: '中', title: '居中' },
                    { value: 'right', label: '右', title: '右对齐' },
                    ...(node.type === 'paragraph' ? [{ value: 'justify', label: '两端', title: '两端对齐' }] : []),
                  ]}
                  onChange={(v) => set({ align: v as NodeProps['align'] })}
                />
              </div>
            )}
            {node.type !== 'ihc-table' && node.type !== 'image-grid' && (
              <div className="prop-field">
                <Label text="文字颜色" />
                <div className="prop-color">
                  <input type="color" value={toHex(String(p.color ?? '#1f2937'))} onChange={(e) => set({ color: e.target.value })} />
                  <input className="prop-input" value={String(p.color ?? '')} onChange={(e) => set({ color: e.target.value })} />
                </div>
                <div style={{ display: 'flex', gap: 5, marginTop: 7, flexWrap: 'wrap' }}>
                  {COLOR_SWATCHES.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={c}
                      onClick={() => set({ color: c })}
                      style={{ width: 20, height: 20, borderRadius: 6, background: c, border: '1px solid var(--border-strong)' }}
                    />
                  ))}
                </div>
              </div>
            )}
            {node.type === 'paragraph' || node.type === 'diagnosis' || node.type === 'signature' ? (
              <RangeField label="行高" value={Number(p.lineHeight ?? 1.8)} min={1.2} max={2.8} step={0.1} unit="" onChange={(v) => set({ lineHeight: v })} />
            ) : null}
          </Section>
        )}

        {/* 布局：列数 / 间距 / 容器外观 */}
        <Section title="布局与间距" icon={<Icon.container size={13} />}>
          {(node.type === 'container' || node.type === 'image-grid') && (
            <div className="prop-field">
              <Label text="列数" value={`${p.columns ?? 1} 列`} />
              <Seg
                value={Number(p.columns ?? (node.type === 'image-grid' ? 2 : 1))}
                options={[1, 2, 3, 4, ...(node.type === 'image-grid' ? [5, 6] : [])].map((n) => ({ value: n, label: String(n) }))}
                onChange={(v) => set({ columns: v })}
              />
            </div>
          )}
          {(node.type === 'container' || node.type === 'image-grid') && (
            <RangeField label="元素间距" value={Number(p.gap ?? 12)} min={0} max={48} onChange={(v) => set({ gap: v })} />
          )}
          {node.type === 'container' && (
            <>
              <RangeField label="内边距" value={Number(p.padding ?? 0)} min={0} max={48} onChange={(v) => set({ padding: v })} />
              <RangeField label="圆角" value={Number(p.radius ?? 0)} min={0} max={28} onChange={(v) => set({ radius: v })} />
              <div className="prop-field">
                <Label text="背景色" />
                <div className="prop-color">
                  <input type="color" value={toHex(String(p.bg ?? '#ffffff'))} onChange={(e) => set({ bg: e.target.value })} />
                  <input className="prop-input" value={String(p.bg ?? '')} onChange={(e) => set({ bg: e.target.value })} />
                </div>
                <div style={{ display: 'flex', gap: 5, marginTop: 7, flexWrap: 'wrap' }}>
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={c}
                      onClick={() => set({ bg: c })}
                      style={{ width: 20, height: 20, borderRadius: 6, background: c, border: '1px solid var(--border-strong)' }}
                    />
                  ))}
                </div>
              </div>
            </>
          )}
          <RangeField label="上间距" value={Number(p.marginTop ?? 0)} min={0} max={80} onChange={(v) => set({ marginTop: v })} />
          <RangeField label="下间距" value={Number(p.marginBottom ?? 0)} min={0} max={80} onChange={(v) => set({ marginBottom: v })} />
        </Section>

        {/* 数据绑定 */}
        {BINDABLE[node.type]?.length > 0 && (
          <Section title="数据绑定" icon={<Icon.link size={13} />}>
            <div className="bind-tip" style={{ marginTop: 0, marginBottom: 10 }}>
              将组件属性接到会诊单字段路径；预览/专家端按真实数据渲染，导出代码附带完整绑定清单。
            </div>
            {BINDABLE[node.type].map((def) => (
              <BindingEditor key={def.key} node={node} def={def} />
            ))}
          </Section>
        )}

        {/* 显示条件 */}
        <ConditionEditor node={node} />

        {/* 节点操作 */}
        <Section title="节点操作">
          <div className="prop-row">
            <button type="button" className="btn btn--sm" onClick={() => duplicateNode(node.id)}>
              <Icon.copy size={13} /> 创建副本
            </button>
            <button type="button" className="btn btn--sm btn--danger" disabled={!!node.locked} onClick={() => deleteNode(node.id)}>
              <Icon.trash size={13} /> 删除
            </button>
          </div>
        </Section>
      </div>
    </aside>
  )
}

function findSelected(templates: ReturnType<typeof useBuilder.getState>['templates'], activeId: string, selectedId: string | null): ReportNode | null {
  const tpl = templates.find((t) => t.id === activeId) ?? templates[0]
  if (!tpl || !selectedId) return null
  const walk = (list: ReportNode[]): ReportNode | null => {
    for (const n of list) {
      if (n.id === selectedId) return n
      if (n.children) {
        const f = walk(n.children)
        if (f) return f
      }
    }
    return null
  }
  return walk(tpl.nodes)
}

function toHex(c: string): string {
  if (/^#([0-9a-f]{6})$/i.test(c)) return c
  if (/^#([0-9a-f]{3})$/i.test(c)) return '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3]
  return '#1f2937'
}
