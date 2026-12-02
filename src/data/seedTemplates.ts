import type { ReportTemplate, ReportNode } from '../types'
import { createNode, uid } from '../lib/tree'

/** 构造一份内容完整的示范模板（首次进入时写入本地） */
function buildSeedNodes(): ReportNode[] {
  const tplTitle = createNode('title')
  tplTitle.props.text = '病理会诊报告'
  tplTitle.props.fontSize = 28

  const subTitle = createNode('paragraph')
  subTitle.props.text = 'Pathology Consultation Report'
  subTitle.props.fontSize = 12
  subTitle.props.align = 'center'
  subTitle.props.color = '#64748b'
  subTitle.props.marginBottom = 4
  subTitle.bindings = { text: { path: 'hospital', format: '{value} · 病理科' } }

  // —— 信息容器：两列网格放会诊基本信息（段落绑定字段，带标签格式） ——
  const infoCard = createNode('container')
  infoCard.props.columns = 2
  infoCard.props.gap = 10
  infoCard.props.padding = 18
  infoCard.props.bg = '#f8fafc'
  infoCard.props.radius = 12
  infoCard.props.marginBottom = 16

  const infoLines: { binding: string; format: string; text: string }[] = [
    { binding: 'consultNo', format: '会诊编号：{value}', text: '会诊编号：' },
    { binding: 'pathologyNo', format: '病理号：{value}', text: '病理号：' },
    { binding: 'hospital', format: '送检医院：{value}', text: '送检医院：' },
    { binding: 'department', format: '送检科室：{value}', text: '送检科室：' },
    { binding: 'patient.name', format: '患者：{value}', text: '患者：' },
    { binding: 'patient.gender', format: '性别：{value}', text: '性别：' },
    { binding: 'patient.age', format: '年龄：{value} 岁', text: '年龄：' },
    { binding: 'applyDate', format: '申请日期：{value}', text: '申请日期：' },
    { binding: 'specimen.name', format: '标本名称：{value}', text: '标本名称：' },
    { binding: 'specimen.site', format: '取材部位：{value}', text: '取材部位：' },
    { binding: 'doctor.name', format: '送检医生：{value}', text: '送检医生：' },
    { binding: 'clinicalDiagnosis', format: '临床诊断：{value}', text: '临床诊断：' },
  ]
  infoCard.children = infoLines.map((line) => {
    const p = createNode('paragraph')
    p.props.text = line.text
    p.props.fontSize = 13
    p.props.lineHeight = 1.7
    p.props.marginTop = 0
    p.props.marginBottom = 0
    p.props.align = 'left'
    p.bindings = { text: { path: line.binding, format: line.format } }
    return p
  })

  // —— 诊断结论 ——
  const diagnosis = createNode('diagnosis')
  diagnosis.bindings = { text: 'diagnosis.conclusion' }
  diagnosis.visibleWhen = [{ id: uid('cond'), field: 'diagnosis.conclusion', op: 'exists', value: '' }]

  // —— 诊断建议（段落，带条件：有建议才显示） ——
  const advice = createNode('paragraph')
  advice.props.text = '诊断建议'
  advice.props.fontSize = 15
  advice.props.fontWeight = 700
  advice.props.color = '#0f2f4d'
  advice.props.marginTop = 10
  advice.props.marginBottom = 6
  advice.bindings = { text: { path: 'diagnosis.advice', format: '【诊断建议】\n{value}' } }
  advice.visibleWhen = [{ id: uid('cond'), field: 'diagnosis.advice', op: 'exists', value: '' }]

  // —— 免疫组化表格（绑定整张表） ——
  const ihc = createNode('ihc-table')
  ihc.bindings = { rows: 'ihcResults' }

  // —— 切片图片网格（绑定图片数组） ——
  const images = createNode('image-grid')
  images.props.columns = 2
  images.bindings = { images: 'slides' }

  // —— 分子检测卡片（容器 + 条件内容） ——
  const molCard = createNode('container')
  molCard.props.columns = 1
  molCard.props.padding = 16
  molCard.props.bg = '#f0fdf4'
  molCard.props.radius = 12
  molCard.props.marginBottom = 12
  molCard.visibleWhen = [{ id: uid('cond'), field: 'molecular.status', op: 'equals', value: '已完成' }]

  const molTitle = createNode('title')
  molTitle.props.text = '分子病理检测'
  molTitle.props.fontSize = 16
  molTitle.props.align = 'left'
  molTitle.props.color = '#166534'
  molTitle.props.marginTop = 0
  molTitle.props.marginBottom = 6

  const molText = createNode('paragraph')
  molText.props.fontSize = 13
  molText.props.lineHeight = 1.8
  molText.props.marginTop = 0
  molText.props.marginBottom = 0
  molText.bindings = { text: { path: 'molecular.conclusion', format: '{value}' } }

  molCard.children = [molTitle, molText]

  // —— 签名块 ——
  const sign = createNode('signature')
  sign.bindings = {
    text: { path: 'pathologist.name', format: '会诊专家：{value}' },
    signature: 'pathologist.signature',
    title: 'pathologist.title',
    date: 'pathologist.date',
  }
  sign.props.align = 'right'

  // —— 免责说明 ——
  const disclaimer = createNode('paragraph')
  disclaimer.props.fontSize = 11
  disclaimer.props.color = '#94a3b8'
  disclaimer.props.lineHeight = 1.7
  disclaimer.props.align = 'justify'
  disclaimer.props.marginTop = 20
  disclaimer.bindings = { text: 'disclaimer' }

  return [tplTitle, subTitle, infoCard, diagnosis, advice, ihc, images, molCard, sign, disclaimer]
}

export function createSeedTemplates(): ReportTemplate[] {
  const now = Date.now()
  const main: ReportTemplate = {
    id: 'tpl_main_standard',
    name: '标准病理会诊报告',
    status: 'published',
    createdAt: now - 1000 * 60 * 60 * 24 * 12,
    updatedAt: now - 1000 * 60 * 60 * 5,
    nodes: buildSeedNodes(),
  }

  // 第二个模板：简洁版（草稿，演示多模板切换与草稿状态）
  const simple = createNode('title')
  simple.props.text = '病理会诊意见书（简版）'
  simple.props.fontSize = 22
  const simpleDiag = createNode('diagnosis')
  simpleDiag.bindings = { text: 'diagnosis.conclusion' }
  const simpleSign = createNode('signature')
  simpleSign.bindings = {
    text: { path: 'pathologist.name', format: '会诊医师：{value}' },
    date: 'pathologist.date',
  }

  const draft: ReportTemplate = {
    id: 'tpl_draft_quick',
    name: '快速会诊模板（草稿）',
    status: 'draft',
    createdAt: now - 1000 * 60 * 60 * 24 * 2,
    updatedAt: now - 1000 * 60 * 30,
    nodes: [simple, simpleDiag, simpleSign],
  }

  return [main, draft]
}
