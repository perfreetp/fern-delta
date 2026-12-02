// 全局常量与纯工具函数

export const PROJECTS = ['据点争夺', '攻坚夺旗', '资源采集', '全域演练']

export const STATUS = {
  pending: { key: 'pending', label: '待审', tone: 'amber' },
  annotated: { key: 'annotated', label: '已标注', tone: 'blue' },
  archived: { key: 'archived', label: '已归档', tone: 'green' },
}

export const ROLES = {
  director: { id: 'director', name: '沈策', title: '赛事主管', short: '主管' },
  referee: { id: 'referee', name: '林铎', title: '裁判', short: '裁判' },
}

export const SAMPLE_BASE = `${import.meta.env.BASE_URL}samples/`
export const VENDOR_BASE = `${import.meta.env.BASE_URL}vendor/`

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v))
}

export function fmtBytes(n) {
  if (!n && n !== 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function fmtNumber(n) {
  return (n ?? 0).toLocaleString('zh-CN')
}

export function fmtDateTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fmtDate(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const pad = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function timeAgo(ts) {
  if (!ts) return '—'
  const diff = Date.now() - ts
  const min = 60 * 1000
  const hour = 60 * min
  const day = 24 * hour
  if (diff < min) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / min)} 分钟前`
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`
  return fmtDate(ts)
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function todayStamp() {
  const d = new Date()
  const pad = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`
}

export function yieldFrame() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

// 大小写不敏感的关键词出现位置（用于搜索与高亮）
export function findOccurrences(text, keyword) {
  const out = []
  if (!keyword) return out
  const hay = String(text).toLowerCase()
  const needle = keyword.toLowerCase()
  let from = 0
  while (from <= hay.length) {
    const idx = hay.indexOf(needle, from)
    if (idx === -1) break
    out.push({ start: idx, end: idx + needle.length })
    from = idx + Math.max(1, needle.length)
  }
  return out
}

// 把文本按关键词切分为片段，供高亮 <mark> 渲染
export function splitByKeyword(text, keyword) {
  const occ = findOccurrences(text, keyword)
  if (occ.length === 0) return [{ text, match: false, occ: -1 }]
  const segments = []
  let cursor = 0
  occ.forEach((o, i) => {
    if (o.start > cursor) segments.push({ text: text.slice(cursor, o.start), match: false, occ: -1 })
    segments.push({ text: text.slice(o.start, o.end), match: true, occ: i })
    cursor = o.end
  })
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false, occ: -1 })
  return segments
}
