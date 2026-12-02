import React, { useMemo, useState } from 'react'
import type { ConsultationData, IhcRow, SlideImage } from '../types'
import { useBuilder } from '../store/builderStore'
import { FIELD_GROUPS } from '../data/fields'
import { ReportRenderer } from './report/ReportRenderer'
import { Icon } from './Icons'

/** 生成一张示例切片 SVG（专家端“添加切片”用） */
function slideUri(label: string, hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
<rect width="400" height="300" fill="hsl(${hue},42%,74%)"/>
${Array.from({ length: 60 }).map(() => {
    const x = Math.round(Math.random() * 400), y = Math.round(Math.random() * 300), r = 3 + Math.random() * 8
    return `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.7}" fill="hsl(${hue + 30},55%,42%)" opacity="0.4"/>`
  }).join('')}
<rect x="0" y="268" width="400" height="32" fill="rgba(255,255,255,0.85)"/>
<text x="14" y="289" font-family="sans-serif" font-size="15" fill="#334155">${label}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const TextInput: React.FC<{ label: string; value: string; onChange: (v: string) => void; textarea?: boolean; rows?: number; placeholder?: string }> = ({
  label, value, onChange, textarea, rows = 3, placeholder,
}) => (
  <div className="prop-field">
    <div className="prop-label"><span>{label}</span></div>
    {textarea ? (
      <textarea className="prop-textarea" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    ) : (
      <input className="prop-input" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    )}
  </div>
)

const IhcEditor: React.FC<{ data: ConsultationData }> = ({ data }) => {
  const updateExpertData = useBuilder((s) => s.updateExpertData)
  const rows = data.ihcResults
  const setRows = (r: IhcRow[]) => updateExpertData({ ihcResults: r })
  return (
    <div className="prop-field">
      <div className="prop-label"><span>免疫组化结果表（{rows.length} 行）</span></div>
      <table className="mini-table">
        <thead><tr><th>标志物</th><th>结果</th><th>定位</th><th>强度</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td><input value={r.marker} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, marker: e.target.value } : x)))} /></td>
              <td><input value={r.result} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, result: e.target.value } : x)))} /></td>
              <td><input value={r.location} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))} /></td>
              <td><input value={r.intensity} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, intensity: e.target.value } : x)))} /></td>
              <td><button type="button" className="mini-row-del" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon.trash size={12} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="mini-add" onClick={() => setRows([...rows, { marker: 'NEW', result: '阳性（+）', location: '胞核', intensity: '中' }])}>
        <Icon.plus size={12} /> 添加指标行
      </button>
    </div>
  )
}

const SlidesEditor: React.FC<{ data: ConsultationData }> = ({ data }) => {
  const updateExpertData = useBuilder((s) => s.updateExpertData)
  const slides = data.slides
  const setSlides = (s: SlideImage[]) => updateExpertData({ slides: s })
  return (
    <div className="prop-field">
      <div className="prop-label"><span>切片图片（{slides.length} 张）</span></div>
      {slides.map((img, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
          <img src={img.url} alt="" style={{ width: 44, height: 34, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)', flex: 'none' }} />
          <input className="prop-input" value={img.caption} onChange={(e) => setSlides(slides.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} placeholder="图注" />
          <input className="prop-input" style={{ maxWidth: 84 }} value={img.magnification ?? ''} onChange={(e) => setSlides(slides.map((x, j) => (j === i ? { ...x, magnification: e.target.value } : x)))} placeholder="×200" />
          <button type="button" className="mini-row-del" onClick={() => setSlides(slides.filter((_, j) => j !== i))}><Icon.trash size={13} /></button>
        </div>
      ))}
      <button
        type="button"
        className="mini-add"
        onClick={() => setSlides([...slides, { url: slideUri(`新增切片 · ${slides.length + 1}`, 300 + slides.length * 23), caption: `切片 ${slides.length + 1}`, magnification: '×200' }])}
      >
        <Icon.plus size={12} /> 添加示例切片图
      </button>
    </div>
  )
}

export const ExpertView: React.FC = () => {
  const templates = useBuilder((s) => s.templates)
  const data = useBuilder((s) => s.expertData)
  const updatePath = useBuilder((s) => s.updateExpertPath)
  const updateData = useBuilder((s) => s.updateExpertData)
  const resetData = useBuilder((s) => s.resetExpertData)
  const setView = useBuilder((s) => s.setView)
  const toast = useBuilder((s) => s.toast)

  const published = useMemo(() => templates.filter((t) => t.status === 'published'), [templates])
  const [chosenId, setChosenId] = useState<string | null>(null)
  const tpl = published.find((t) => t.id === chosenId) ?? published[0] ?? null

  const scalar = (path: string, label: string, opts?: { textarea?: boolean; rows?: number; number?: boolean; placeholder?: string }) => (
    <TextInput
      key={path}
      label={label}
      value={opts?.number ? String(getPath(data, path) ?? '') : String(getPath(data, path) ?? '')}
      textarea={opts?.textarea}
      rows={opts?.rows}
      placeholder={opts?.placeholder}
      onChange={(v) => updatePath(path, opts?.number ? (v === '' ? '' : Number(v)) : v)}
    />
  )

  return (
    <div className="expert-shell">
      <div className="expert-body">
        <aside className="expert-form">
          <div className="expert-form__head">
            <div className="expert-form__title"><Icon.clipboard size={17} style={{ color: 'var(--primary)' }} /> 会诊单数据录入</div>
            <div className="expert-form__desc">
              专家端仅可套用<strong style={{ color: 'var(--text-2)' }}>已发布</strong>模板；修改左侧字段，右侧报告实时按绑定路径渲染。
            </div>
            <button type="button" className="btn btn--sm" style={{ marginTop: 10 }} onClick={resetData}>
              <Icon.refresh size={13} /> 恢复示例数据
            </button>
          </div>
          <div className="expert-form__body">
            <div className="expert-form__group">
              <div className="expert-form__group-title"><Icon.file size={13} /> 会诊信息</div>
              {scalar('consultNo', '会诊编号')}
              {scalar('hospital', '送检医院')}
              {scalar('department', '送检科室')}
              {scalar('applyDate', '申请日期')}
              {scalar('pathologyNo', '病理号')}
              {scalar('clinicalDiagnosis', '临床诊断', { textarea: true, rows: 2 })}
            </div>

            <div className="expert-form__group">
              <div className="expert-form__group-title"><Icon.user size={13} /> 患者与标本</div>
              {scalar('patient.name', '患者姓名')}
              {scalar('patient.gender', '性别')}
              {scalar('patient.age', '年龄', { number: true })}
              {scalar('specimen.name', '标本名称')}
              {scalar('specimen.site', '取材部位')}
              {scalar('doctor.name', '送检医生')}
              {scalar('doctor.title', '医生职称')}
            </div>

            <div className="expert-form__group">
              <div className="expert-form__group-title"><Icon.diagnosis size={13} /> 诊断内容</div>
              {scalar('diagnosis.conclusion', '病理诊断结论', { textarea: true, rows: 6 })}
              {scalar('diagnosis.advice', '诊断建议（换行有效）', { textarea: true, rows: 4 })}
            </div>

            <div className="expert-form__group">
              <div className="expert-form__group-title"><Icon.table size={13} /> 检测结果</div>
              <IhcEditor data={data} />
              <SlidesEditor data={data} />
              <div className="prop-field">
                <div className="prop-label"><span>分子检测状态（控制条件区块显隐）</span></div>
                <select
                  className="prop-select"
                  value={data.molecular.status}
                  onChange={(e) => updateData({ molecular: { ...data.molecular, status: e.target.value } })}
                >
                  <option value="已完成">已完成</option>
                  <option value="检测中">检测中</option>
                  <option value="未检测">未检测</option>
                </select>
              </div>
              {scalar('molecular.conclusion', '分子检测结论', { textarea: true, rows: 3 })}
            </div>

            <div className="expert-form__group">
              <div className="expert-form__group-title"><Icon.signature size={13} /> 签名与说明</div>
              {scalar('pathologist.name', '会诊专家姓名')}
              {scalar('pathologist.title', '专家职称')}
              {scalar('pathologist.date', '报告日期')}
              {scalar('disclaimer', '报告说明', { textarea: true, rows: 3 })}
            </div>
          </div>
        </aside>

        <main className="expert-stage">
          <div className="expert-template-bar">
            <span className="lbl"><Icon.publish size={14} style={{ verticalAlign: -2, color: 'var(--success)' }} /> 套用模板：</span>
            <div className="expert-tpl-chips">
              {published.length === 0 ? <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>暂无已发布模板</span> : null}
              {published.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`expert-tpl-chip ${tpl?.id === t.id ? 'is-active' : ''}`}
                  onClick={() => setChosenId(t.id)}
                >
                  <span className="tpl-menu__dot tpl-menu__dot--published" />
                  {t.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn--sm btn--primary"
              disabled={!tpl}
              onClick={() => toast(`已套用「${tpl?.name}」并按当前会诊数据生成报告`, 'success')}
            >
              <Icon.spark size={14} /> 生成报告
            </button>
            <button type="button" className="btn btn--sm" disabled={!tpl} onClick={() => window.print()}>
              <Icon.print size={14} /> 打印 / PDF
            </button>
          </div>

          {!tpl ? (
            <div className="expert-empty-state">
              <div className="expert-empty-state__icon"><Icon.draft size={34} /></div>
              <h2>还没有可套用的已发布模板</h2>
              <p>
                病理科管理员需要先在搭建器中编排报告模板，并将模板状态切换为「已发布」。<br />
                草稿模板仅在搭建器中可见，专家端只能套用已发布模板。
              </p>
              <button type="button" className="btn btn--primary" onClick={() => setView('builder')}>
                <Icon.arrowLeft size={15} /> 前往搭建器发布模板
              </button>
            </div>
          ) : (
            <div className="rp-paper">
              <ReportRenderer nodes={tpl.nodes} data={data} mode="preview" />
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, key) => {
    if (cur == null || typeof cur !== 'object') return undefined
    return (cur as Record<string, unknown>)[key]
  }, obj)
}

// FIELD_GROUPS 保留给后续字段选择扩展
void FIELD_GROUPS
