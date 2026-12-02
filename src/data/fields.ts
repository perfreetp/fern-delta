import type { ConsultationData, FieldDef } from '../types'

/** 会诊单字段清单 —— 属性绑定时从这里选择路径 */
export const FIELD_SCHEMA: FieldDef[] = [
  { path: 'consultNo', label: '会诊编号', type: 'string', group: '会诊信息' },
  { path: 'hospital', label: '送检医院', type: 'string', group: '会诊信息' },
  { path: 'department', label: '送检科室', type: 'string', group: '会诊信息' },
  { path: 'applyDate', label: '申请日期', type: 'string', group: '会诊信息' },
  { path: 'pathologyNo', label: '病理号', type: 'string', group: '会诊信息' },
  { path: 'clinicalDiagnosis', label: '临床诊断', type: 'text', group: '会诊信息' },
  { path: 'patient.name', label: '患者姓名', type: 'string', group: '患者信息' },
  { path: 'patient.gender', label: '性别', type: 'string', group: '患者信息' },
  { path: 'patient.age', label: '年龄', type: 'number', group: '患者信息' },
  { path: 'specimen.name', label: '标本名称', type: 'string', group: '标本信息' },
  { path: 'specimen.site', label: '取材部位', type: 'string', group: '标本信息' },
  { path: 'doctor.name', label: '送检医生', type: 'string', group: '送检医生' },
  { path: 'doctor.title', label: '医生职称', type: 'string', group: '送检医生' },
  { path: 'diagnosis.conclusion', label: '病理诊断结论', type: 'text', group: '诊断内容' },
  { path: 'diagnosis.advice', label: '诊断建议', type: 'text', group: '诊断内容' },
  { path: 'ihcResults', label: '免疫组化结果表', type: 'table', group: '检测结果' },
  { path: 'slides', label: '切片图片网格', type: 'images', group: '检测结果' },
  { path: 'molecular.status', label: '分子检测状态', type: 'string', group: '分子检测' },
  { path: 'molecular.conclusion', label: '分子检测结论', type: 'text', group: '分子检测' },
  { path: 'pathologist.name', label: '会诊专家姓名', type: 'string', group: '签名信息' },
  { path: 'pathologist.title', label: '专家职称', type: 'string', group: '签名信息' },
  { path: 'pathologist.date', label: '报告日期', type: 'string', group: '签名信息' },
  { path: 'pathologist.signature', label: '专家签名图', type: 'images', group: '签名信息' },
  { path: 'disclaimer', label: '报告说明', type: 'text', group: '签名信息' },
]

export const FIELD_MAP: Record<string, FieldDef> = Object.fromEntries(
  FIELD_SCHEMA.map((f) => [f.path, f]),
)

/** 按分组组织字段（绑定选择器用） */
export const FIELD_GROUPS: { group: string; fields: FieldDef[] }[] = FIELD_SCHEMA.reduce<
  { group: string; fields: FieldDef[] }[]
>((acc, f) => {
  let g = acc.find((x) => x.group === f.group)
  if (!g) {
    g = { group: f.group, fields: [] }
    acc.push(g)
  }
  g.fields.push(f)
  return acc
}, [])

/** 取字段路径的值（支持 a.b.c） */
export function getFieldValue(data: unknown, path: string): unknown {
  if (!path) return undefined
  return path.split('.').reduce<unknown>((cur, key) => {
    if (cur == null || typeof cur !== 'object') return undefined
    return (cur as Record<string, unknown>)[key]
  }, data)
}

/** 把绑定值解析成最终显示文本：绑定优先，format 中 {value} 替换，否则用默认 props */
export function resolveBoundText(
  binding: string | { path: string; format?: string } | undefined,
  data: ConsultationData,
  fallback: string,
): string {
  if (!binding) return fallback ?? ''
  const path = typeof binding === 'string' ? binding : binding.path
  const format = typeof binding === 'string' ? undefined : binding.format
  const raw = getFieldValue(data, path)
  const value = raw == null ? '' : String(raw)
  if (format) return format.replace(/\{value\}/g, value)
  return value || fallback || ''
}

// ---- 示例数据：预览态 / 专家端使用的真实会诊单 ----

function makeSlideSvg(label: string, hue: number): string {
  // 生成一个模拟病理切片的 SVG data URI（无外部依赖，导出 HTML 也能显示）
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
<defs><radialGradient id="g" cx="50%" cy="45%" r="75%">
<stop offset="0%" stop-color="hsl(${hue},45%,82%)"/>
<stop offset="60%" stop-color="hsl(${hue + 12},40%,72%)"/>
<stop offset="100%" stop-color="hsl(${hue - 8},38%,60%)"/>
</radialGradient></defs>
<rect width="400" height="300" fill="url(#g)"/>
${Array.from({ length: 90 })
  .map(() => {
    const x = Math.round(Math.random() * 400)
    const y = Math.round(Math.random() * 300)
    const r = 3 + Math.random() * 9
    const o = 0.25 + Math.random() * 0.4
    return `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.7}" fill="hsl(${hue + 30},55%,42%)" opacity="${o.toFixed(2)}"/>`
  })
  .join('')}
<rect x="0" y="268" width="400" height="32" fill="rgba(255,255,255,0.82)"/>
<text x="14" y="289" font-family="sans-serif" font-size="15" fill="#334155">${label}</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function makeSignatureSvg(name: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="80" viewBox="0 0 220 80">
<path d="M18 52 C 40 18, 58 70, 78 44 S 112 18, 128 46 S 160 66, 176 40 S 200 26, 206 48" fill="none" stroke="#1e3a8a" stroke-width="3.2" stroke-linecap="round"/>
<text x="70" y="70" font-family="KaiTi, STKaiti, serif" font-size="26" fill="#1e3a8a" transform="rotate(-4 70 70)">${name}</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export const SAMPLE_DATA: ConsultationData = {
  consultNo: 'HZ-2026-1128-0073',
  hospital: '江城市第一人民医院',
  department: '胃肠外科',
  applyDate: '2026-11-26',
  pathologyNo: 'BL2026-11-4421',
  clinicalDiagnosis: '胃窦部占位，待查（胃癌？）',
  patient: { name: '王秀兰', gender: '女', age: 67 },
  specimen: { name: '胃窦活检组织', site: '胃窦小弯侧' },
  doctor: { name: '陈建国', title: '主任医师' },
  diagnosis: {
    conclusion:
      '（胃窦小弯侧活检）腺癌，中-低分化。肿瘤细胞呈不规则腺管状、巢片状浸润性生长，细胞核大深染、核仁明显，可见核分裂象；间质纤维组织增生伴淋巴细胞浸润。建议结合内镜及影像学评估临床分期。',
    advice:
      '1. 建议完善腹部增强 CT 及超声内镜评估浸润深度与淋巴结情况；\n2. 建议加做 HER2、MSI/MMR 及 PD-L1 检测以指导靶向与免疫治疗；\n3. 建议胃肠肿瘤多学科（MDT）会诊制定治疗方案。',
  },
  ihcResults: [
    { marker: 'CK7', result: '阳性（+）', location: '胞浆', intensity: '强' },
    { marker: 'CK20', result: '阴性（-）', location: '—', intensity: '—' },
    { marker: 'HER2', result: '2+', location: '胞膜', intensity: '中' },
    { marker: 'Ki-67', result: '约 45% 阳性', location: '胞核', intensity: '中-强' },
    { marker: 'p53', result: '异常表达（弥漫强阳）', location: '胞核', intensity: '强' },
    { marker: 'MLH1/MSH2/MSH6/PMS2', result: '均阳性（pMMR）', location: '胞核', intensity: '强' },
  ],
  slides: [
    { url: makeSlideSvg('HE 染色 · ×40 · 胃窦', 330), caption: 'HE ×40', magnification: '×40' },
    { url: makeSlideSvg('HE 染色 · ×200 · 腺癌', 340), caption: 'HE ×200', magnification: '×200' },
    { url: makeSlideSvg('IHC · HER2 2+ · ×200', 200), caption: 'HER2 ×200', magnification: '×200' },
    { url: makeSlideSvg('IHC · Ki-67 · ×200', 260), caption: 'Ki-67 ×200', magnification: '×200' },
  ],
  molecular: { status: '已完成', conclusion: 'HER2 经 FISH 验证无扩增；MSI-L；EGFR 未见敏感突变。' },
  pathologist: {
    name: '李明远',
    title: '病理科主任医师 / 会诊专家',
    date: '2026-12-01',
    signature: makeSignatureSvg('李明远'),
  },
  disclaimer:
    '本会诊报告仅对送检标本及所提供资料负责，供临床诊疗参考，不构成最终诊断依据。如对结果有异议，请于收到报告 7 个工作日内申请复核。',
}
