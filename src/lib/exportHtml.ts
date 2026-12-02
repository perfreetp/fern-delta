import type { ReportTemplate } from '../types'
import { SAMPLE_DATA } from '../data/fields'
import { collectBindings } from '../lib/tree'
import reportCss from '../styles/report.css?raw'
import runtimeJs from '../export/runtime.vanilla.js?raw'

export interface BindingManifestEntry {
  nodeId: string
  nodeType: string
  propKey: string
  fieldPath: string
  format?: string
  kind: 'property' | 'condition'
}

export function buildManifest(tpl: ReportTemplate): {
  template: { id: string; name: string; status: string; exportedAt: string }
  dataSource: string
  fieldPaths: string[]
  bindings: BindingManifestEntry[]
} {
  const raw = collectBindings(tpl.nodes)
  const bindings: BindingManifestEntry[] = raw.map((b) => ({
    nodeId: b.nodeId,
    nodeType: b.nodeType,
    propKey: b.propKey,
    fieldPath: b.fieldPath,
    ...(b.format ? { format: b.format } : {}),
    kind: b.propKey === 'visibleWhen' ? 'condition' : 'property',
  }))
  const fieldPaths = Array.from(new Set(bindings.map((b) => b.fieldPath)))
  return {
    template: { id: tpl.id, name: tpl.name, status: tpl.status, exportedAt: new Date().toISOString() },
    dataSource: '示例会诊单数据（SAMPLE_DATA）；接入真实系统时将 payload.data 替换为会诊单接口数据',
    fieldPaths,
    bindings,
  }
}

function safeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj, null, 2).replace(/<\//g, '<\\/')
}

/** 生成零依赖、可直接双击在浏览器打开的可运行报告页面源码 */
export function buildReportHtml(tpl: ReportTemplate): string {
  const manifest = buildManifest(tpl)
  const payload = {
    templateName: tpl.name,
    nodes: tpl.nodes,
    data: SAMPLE_DATA,
    bindings: manifest.bindings,
  }

  const extraCss = `
    html,body{margin:0;padding:0;background:#e7edf5;}
    body{padding:28px 16px 60px;}
    @media print {
      body{background:#fff;padding:0;}
      .rp-paper{box-shadow:none!important;border-radius:0!important;max-width:none!important;padding:0!important;min-height:0!important;}
      #export-meta{display:none!important;}
    }
  `

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${tpl.name} · 病理会诊报告（导出页面）</title>
<style>
${reportCss}
${extraCss}
</style>
</head>
<body>
  <div id="report-root"></div>
  <div id="export-meta"></div>
  <script type="application/json" id="report-payload">
${safeJsonForScript(payload)}
  </script>
  <script>
${runtimeJs}
  </script>
</body>
</html>
`
}

export function buildBindingsMarkdown(tpl: ReportTemplate): string {
  const m = buildManifest(tpl)
  const lines: string[] = []
  lines.push(`# 病理会诊报告模板 · 绑定清单`)
  lines.push('')
  lines.push(`- 模板名称：${m.template.name}`)
  lines.push(`- 模板 ID：${m.template.id}`)
  lines.push(`- 模板状态：${m.template.status === 'published' ? '已发布' : '草稿'}`)
  lines.push(`- 导出时间：${m.template.exportedAt}`)
  lines.push(`- 数据来源：${m.dataSource}`)
  lines.push('')
  lines.push(`## 绑定字段路径（${m.fieldPaths.length} 个）`)
  lines.push('')
  m.fieldPaths.forEach((f) => lines.push(`- \`${f}\``))
  lines.push('')
  lines.push(`## 节点绑定明细（${m.bindings.length} 条）`)
  lines.push('')
  lines.push('| 节点 ID | 组件类型 | 属性 | 类型 | 字段路径 | 显示格式/条件 |')
  lines.push('| --- | --- | --- | --- | --- | --- |')
  for (const b of m.bindings) {
    const fmt = b.format ? b.format.replace(/\|/g, '\\|') : ''
    lines.push(`| \`${b.nodeId.slice(0, 10)}\` | ${b.nodeType} | ${b.propKey} | ${b.kind === 'condition' ? '显示条件' : '属性绑定'} | \`${b.fieldPath}\` | ${fmt} |`)
  }
  lines.push('')
  lines.push('## 运行方式')
  lines.push('')
  lines.push('1. 直接双击同目录 `report.html`，用浏览器打开即可看到与搭建器预览一致的报告布局（零依赖、无需构建）；')
  lines.push('2. 或在该目录执行 `npx serve .` 后访问本地地址；')
  lines.push('3. 接入真实数据时，修改 `report.html` 中 `<script id="report-payload">` 内的 `data` 对象（字段路径见上表），或在宿主页面中复用导出的渲染运行时。')
  lines.push('')
  return lines.join('\n')
}

export function downloadFile(filename: string, content: string | Blob, mime = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'pathology-report'
}

/** 复制文本到剪贴板（带降级） */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
