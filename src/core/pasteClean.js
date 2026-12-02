// 粘贴清洗管线：Word / 网页 HTML -> 干净的结构化块 JSON
//  - 去除内联样式 / 残留字体标签 / 空段落 / 脚本
//  - 语义标记保留为 bold/italic/underline/link
//  - 表格还原为 gridTable 块
//  - 图片按文档顺序上传为本地附件，连续图片合并为 photoGroup
//  - 所有失败/丢弃都记入 report.warnings，由 UI 弹出清洗报告，绝不静默丢失
import { api } from './api.js'
import { uid, paragraph, heading, bulletList, orderedList, gridTable, photoGroup } from './docFactory.js'

const BLOCK_TAGS = new Set([
  'P', 'DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'ADDRESS', 'PRE', 'CENTER',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'HR',
  'FORM', 'FIELDSET', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'FIGURE', 'FIGCAPTION',
])

const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK', 'TITLE', 'HEAD', 'OBJECT', 'EMBED', 'IFRAME', 'SVG'])

function emptyReport() {
  return {
    stats: {
      stylesStripped: 0,
      attrsStripped: 0,
      fontTagsUnwrapped: 0,
      emptyParasRemoved: 0,
      droppedNodes: 0,
      tablesRestored: 0,
      listsRestored: 0,
      imagesTotal: 0,
      imagesLocalized: 0,
      imagesFailed: 0,
    },
    warnings: [],
    nodes: [],
  }
}

function warn(report, level, message) {
  report.warnings.push({ level, message })
}

// ---------- 第一遍：全局净化 ----------
function sanitize(root, report) {
  root.querySelectorAll('script,style,noscript,template,meta,link,title,head,object,embed,iframe,svg').forEach((el) => {
    el.remove()
    report.stats.droppedNodes++
  })
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT)
  const comments = []
  while (walker.nextNode()) comments.push(walker.currentNode)
  comments.forEach((c) => c.parentNode && c.parentNode.removeChild(c))

  const all = Array.from(root.querySelectorAll('*'))
  for (const el of all) {
    const tag = el.tagName
    if (el.hasAttribute && el.hasAttribute('style')) {
      report.stats.stylesStripped++
      el.removeAttribute('style')
    }
    const keep = new Set()
    if (tag === 'A') keep.add('href')
    if (tag === 'IMG') {
      keep.add('src')
      keep.add('alt')
    }
    if (tag === 'TD' || tag === 'TH') {
      keep.add('colspan')
      keep.add('rowspan')
    }
    if (el.attributes) {
      for (const attr of Array.from(el.attributes)) {
        if (!keep.has(attr.name.toLowerCase())) {
          el.removeAttribute(attr.name)
          report.stats.attrsStripped++
        }
      }
    }
    // Word 残留 <font face="..." color="...">：解包保留文字
    if (tag === 'FONT') {
      unwrap(el)
      report.stats.fontTagsUnwrapped++
    }
  }

  // 移除空段落 / 空容器
  let removed = true
  let guard = 0
  while (removed && guard++ < 30) {
    removed = false
    root.querySelectorAll('p,div,section,article,blockquote,address,pre,center').forEach((el) => {
      if (isEmptyBlock(el)) {
        el.remove()
        report.stats.emptyParasRemoved++
        removed = true
      }
    })
  }
}

function isEmptyBlock(el) {
  if (el.querySelector('img,table,ul,ol,hr')) return false
  const text = el.textContent.replace(/ /g, '').trim()
  if (text) return false
  // <p><br></p> 这类只有换行的空段落
  if (el.querySelector('br') && !el.querySelector('img,table,ul,ol')) return true
  return true
}

function unwrap(el) {
  const parent = el.parentNode
  if (!parent) return
  while (el.firstChild) parent.insertBefore(el.firstChild, el)
  parent.removeChild(el)
}

// ---------- 行内内容提取为 PM inline JSON（保留语义标记） ----------
function extractInline(node, baseMarks = [], report) {
  const out = []
  const walk = (n, marks) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const text = n.nodeValue.replace(/ /g, ' ')
      if (text) out.push({ type: 'text', text, marks: marks.length ? marks.map((m) => ({ ...m })) : undefined })
      return
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return
    const tag = n.tagName
    if (tag === 'BR') {
      out.push({ type: 'hardBreak' })
      return
    }
    if (tag === 'IMG') return
    const marks2 = marks.map((m) => ({ ...m }))
    const addMark = (m) => {
      if (!marks2.some((x) => x.type === m.type)) marks2.push(m)
    }
    if (tag === 'STRONG' || tag === 'B') addMark({ type: 'bold' })
    else if (tag === 'EM' || tag === 'I') addMark({ type: 'italic' })
    else if (tag === 'U') addMark({ type: 'underline' })
    else if (tag === 'A') {
      const href = n.getAttribute('href') || ''
      if (/^(javascript|vbscript|data):/i.test(href)) {
        warn(report, 'warn', `已移除不安全链接（${href.slice(0, 40)}…），保留链接文字`)
      } else if (href) {
        addMark({ type: 'link', attrs: { href, title: n.getAttribute('title') } })
      }
    }
    // SPAN / 未知标签（含 Office 命名空间标签）按透明容器处理
    for (const child of Array.from(n.childNodes)) walk(child, marks2)
  }
  walk(node, baseMarks)
  return out
}

// ---------- 表格 -> gridTable JSON ----------
function tableToBlock(tableEl, report) {
  try {
    const trs = Array.from(tableEl.querySelectorAll('tr'))
    if (!trs.length) throw new Error('表格没有任何行')
    const rows = []
    let width = 0
    for (const tr of trs) {
      const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
      const row = []
      for (const cell of cells) {
        const span = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1)
        const text = cell.textContent.replace(/ /g, ' ').replace(/[ \t]+/g, ' ').trim()
        for (let k = 0; k < span; k++) row.push(k === 0 ? text : '')
      }
      width = Math.max(width, row.length)
      rows.push(row)
    }
    if (!rows.length || !width) throw new Error('表格内容为空')
    const norm = rows.map((r) => {
      const copy = [...r]
      while (copy.length < width) copy.push('')
      return copy.slice(0, width)
    })
    report.stats.tablesRestored++
    return gridTable({ rows: norm, header: true })
  } catch (e) {
    warn(report, 'error', `一个表格清洗失败，已转为纯文本保留：${e.message}`)
    return paragraph(tableEl.textContent.replace(/\n{3,}/g, '\n\n').trim() || '（表格内容无法解析）')
  }
}

// 列表（含嵌套）-> 多个列表块 JSON，保持顺序
function listToNodes(listEl, report) {
  const out = []
  const ordered = listEl.tagName === 'OL'
  const items = []
  const directLis = Array.from(listEl.children).filter((c) => c.tagName === 'LI')
  for (const li of directLis) {
    const clone = li.cloneNode(true)
    clone.querySelectorAll('ul,ol').forEach((n) => n.remove())
    const inline = extractInline(clone, [], report)
    const text = inline
      .map((x) => (x.type === 'text' ? x.text : x.type === 'hardBreak' ? '\n' : ''))
      .join('')
      .trim()
    if (text) items.push(text)
  }
  if (items.length) {
    report.stats.listsRestored++
    out.push(ordered ? orderedList(items) : bulletList(items))
  }
  for (const li of directLis) {
    const nested = Array.from(li.querySelectorAll(':scope > ul, :scope > ol'))
    for (const n of nested) out.push(...listToNodes(n, report))
  }
  return out
}

function imageRefFrom(imgEl) {
  const src = imgEl.getAttribute('src') || ''
  const alt = imgEl.getAttribute('alt') || ''
  return { src, alt, name: alt || `粘贴图片 ${Math.random().toString(36).slice(2, 8)}` }
}

function isBlockElement(el) {
  return el.nodeType === Node.ELEMENT_NODE && (BLOCK_TAGS.has(el.tagName) || el.tagName === 'IMG')
}

// ---------- 线性化：DOM -> 有序 segments ----------
// segment: { kind:'text', inline } | { kind:'image', ref } | { kind:'node', json }
function linearize(root, report) {
  const segments = []

  function pushText(inline) {
    const meaningful = inline.some((x) => x.type === 'hardBreak' || (x.type === 'text' && x.text.trim()))
    if (meaningful) segments.push({ kind: 'text', inline })
  }

  // 处理一个以行内内容为主的容器（p / li / 行内元素），在图片/换行处切分
  function walkInline(container) {
    let buf = []
    const flush = () => {
      if (buf.length) pushText(buf)
      buf = []
    }
    const rec = (n, marks) => {
      if (n.nodeType === Node.TEXT_NODE) {
        buf.push(...extractInline(n, marks, report))
        return
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return
      const tag = n.tagName
      if (tag === 'IMG') {
        flush()
        segments.push({ kind: 'image', ref: imageRefFrom(n) })
        return
      }
      if (tag === 'BR') {
        buf.push({ type: 'hardBreak' })
        return
      }
      if (isBlockElement(n) && tag !== 'P' && tag !== 'DIV') {
        flush()
        processBlock(n)
        return
      }
      if ((tag === 'P' || tag === 'DIV') && Array.from(n.children).some(isBlockElement)) {
        flush()
        processBlock(n)
        return
      }
      const marks2 = marks.map((m) => ({ ...m }))
      const add = (m) => {
        if (!marks2.some((x) => x.type === m.type)) marks2.push(m)
      }
      if (tag === 'STRONG' || tag === 'B') add({ type: 'bold' })
      else if (tag === 'EM' || tag === 'I') add({ type: 'italic' })
      else if (tag === 'U') add({ type: 'underline' })
      else if (tag === 'A') {
        const href = n.getAttribute('href') || ''
        if (/^(javascript|vbscript|data):/i.test(href)) {
          warn(report, 'warn', `已移除不安全链接（${href.slice(0, 40)}…），保留链接文字`)
        } else if (href) add({ type: 'link', attrs: { href, title: n.getAttribute('title') } })
      }
      for (const c of Array.from(n.childNodes)) rec(c, marks2)
    }
    for (const c of Array.from(container.childNodes)) rec(c, [])
    flush()
  }

  function processBlock(el) {
    const tag = el.tagName
    if (DROP_TAGS.has(tag)) return
    if (tag === 'TABLE') {
      segments.push({ kind: 'node', json: tableToBlock(el, report) })
      return
    }
    if (/^H[1-6]$/.test(tag)) {
      const level = Math.min(3, Math.max(1, parseInt(tag[1], 10)))
      segments.push({ kind: 'node', json: { type: 'heading', attrs: { blockId: uid('h'), level }, content: extractInline(el, [], report) } })
      return
    }
    if (tag === 'UL' || tag === 'OL') {
      for (const json of listToNodes(el, report)) segments.push({ kind: 'node', json })
      return
    }
    if (tag === 'HR') {
      report.stats.droppedNodes++
      warn(report, 'info', '一条分隔线（<hr>）在清洗中移除，可用空行或标题分隔内容。')
      return
    }
    if (tag === 'IMG') {
      segments.push({ kind: 'image', ref: imageRefFrom(el) })
      return
    }
    // 段落 / div / 其他容器：按子节点顺序处理，块级子元素递归，行内内容走 walkInline
    const kids = Array.from(el.childNodes)
    const hasBlockKid = kids.some((n) => n.nodeType === Node.ELEMENT_NODE && isBlockElement(n))
    if (hasBlockKid) {
      for (const c of kids) {
        if (c.nodeType === Node.TEXT_NODE) {
          if (c.nodeValue.trim()) pushText(extractInline(c, [], report))
        } else if (c.nodeType === Node.ELEMENT_NODE) {
          if (isBlockElement(c)) processBlock(c)
          else walkInline(c)
        }
      }
    } else {
      walkInline(el)
    }
  }

  const top = root.body || root
  for (const child of Array.from(top.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) processBlock(child)
    else if (child.nodeType === Node.TEXT_NODE && child.nodeValue.trim()) {
      pushText(extractInline(child, [], report))
    }
  }
  return segments
}

// ---------- 图片本地化 ----------
async function resolveImage(ref, index, clipboardFiles, report) {
  report.stats.imagesTotal++
  const entryBase = { id: uid('ph'), name: ref.name || `图片 ${index + 1}`, mime: 'image/png', size: 0, status: 'ok' }
  try {
    if (ref.file) {
      const dataUrl = await fileToDataUrl(ref.file)
      const up = await api.uploadDataUrl({ name: ref.file.name || entryBase.name, mime: ref.file.type || 'image/png', dataUrl })
      report.stats.imagesLocalized++
      return { ...entryBase, name: up.name || ref.file.name || entryBase.name, url: up.url, mime: up.mime || ref.file.type || 'image/png', size: up.size || ref.file.size || 0 }
    }
    if (/^data:image\//i.test(ref.src)) {
      const mime = (ref.src.match(/^data:(image\/[a-zA-Z+.-]+);/) || [])[1] || 'image/png'
      const up = await api.uploadDataUrl({ name: entryBase.name, mime, dataUrl: ref.src })
      report.stats.imagesLocalized++
      return { ...entryBase, url: up.url, mime: up.mime || mime, size: up.size || 0 }
    }
    if (/^https?:\/\//i.test(ref.src)) {
      try {
        const up = await api.fetchRemoteImage(ref.src)
        report.stats.imagesLocalized++
        return { ...entryBase, name: up.name || entryBase.name, url: up.url, mime: up.mime || 'image/*', size: up.size || 0 }
      } catch (e1) {
        try {
          const resp = await fetch(ref.src, { mode: 'cors' })
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
          const blob = await resp.blob()
          const dataUrl = await blobToDataUrl(blob)
          const up = await api.uploadDataUrl({ name: entryBase.name, mime: blob.type || 'image/png', dataUrl })
          report.stats.imagesLocalized++
          return { ...entryBase, url: up.url, mime: up.mime || blob.type || 'image/png', size: up.size || blob.size }
        } catch (e2) {
          throw new Error(`远程图片无法本地化（服务端：${e1.message || e1}；浏览器直抓：${e2.message || e2}）`)
        }
      }
    }
    if (/^blob:/i.test(ref.src)) {
      const resp = await fetch(ref.src)
      const blob = await resp.blob()
      const dataUrl = await blobToDataUrl(blob)
      const up = await api.uploadDataUrl({ name: entryBase.name, mime: blob.type || 'image/png', dataUrl })
      report.stats.imagesLocalized++
      return { ...entryBase, url: up.url, mime: up.mime || blob.type || 'image/png', size: up.size || blob.size }
    }
    // file: / 本地路径 / 未知 src：按序消耗剪贴板图片文件
    const f = clipboardFiles.shift()
    if (f) {
      const dataUrl = await fileToDataUrl(f)
      const up = await api.uploadDataUrl({ name: f.name || entryBase.name, mime: f.type || 'image/png', dataUrl })
      report.stats.imagesLocalized++
      return { ...entryBase, name: up.name || f.name, url: up.url, mime: up.mime || f.type || 'image/png', size: up.size || f.size || 0 }
    }
    throw new Error(`图片源不可访问（${(ref.src || '空 src').slice(0, 80)}），剪贴板中也没有对应图片文件`)
  } catch (e) {
    report.stats.imagesFailed++
    warn(report, 'error', `第 ${index + 1} 张图片「${entryBase.name}」未能转成本地附件：${e.message}。已保留原始引用，可在照片组中重试或手动上传。`)
    return { ...entryBase, url: ref.src || '', status: 'error', error: e.message }
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error || new Error('文件读取失败'))
    r.readAsDataURL(file)
  })
}
function blobToDataUrl(blob) {
  return fileToDataUrl(blob)
}

// ---------- 主入口 ----------
export async function cleanPaste(input) {
  const report = emptyReport()
  const { html = '', text = '', files = [] } = input || {}
  const clipboardFiles = [...files].filter((f) => f && f.type && f.type.startsWith('image/'))

  let parsed = null
  if (html && html.trim()) {
    try {
      parsed = new DOMParser().parseFromString(html, 'text/html')
      sanitize(parsed.body || parsed, report)
    } catch (e) {
      warn(report, 'error', `HTML 解析失败，已改用纯文本粘贴：${e.message}`)
      parsed = null
    }
  }

  const nodes = []
  if (parsed) {
    let segments = []
    try {
      segments = linearize(parsed, report)
    } catch (e) {
      warn(report, 'error', `内容结构清洗中断，已回退为纯文本：${e.message}`)
      segments = []
    }

    const imageSegs = segments.filter((s) => s.kind === 'image')
    const resolvedPhotos = []
    for (let i = 0; i < imageSegs.length; i++) {
      resolvedPhotos.push(await resolveImage(imageSegs[i].ref, i, clipboardFiles, report))
    }
    if (clipboardFiles.length) {
      let idx = report.stats.imagesTotal
      for (const f of clipboardFiles) {
        resolvedPhotos.push(await resolveImage({ src: '', alt: f.name || '剪贴板图片', name: f.name || '剪贴板图片', file: f }, idx++, [], report))
      }
      warn(report, 'info', `剪贴板中 ${clipboardFiles.length} 张未在网页内容里引用的图片，已作为照片组追加到粘贴位置。`)
    }

    // segments -> 节点；连续图片合并为同一个 photoGroup（严格保持文档顺序）
    const photoQueue = []
    let imgCursor = 0
    const flushPhotos = () => {
      if (photoQueue.length) nodes.push(photoGroup(photoQueue.splice(0)))
    }
    for (const seg of segments) {
      if (seg.kind === 'image') {
        photoQueue.push(resolvedPhotos[imgCursor++])
      } else if (seg.kind === 'text') {
        flushPhotos()
        nodes.push({ type: 'paragraph', attrs: { blockId: uid('p') }, content: seg.inline })
      } else if (seg.kind === 'node' && seg.json) {
        flushPhotos()
        nodes.push(seg.json)
      }
    }
    flushPhotos()
  }

  // 无结构化结果 -> 纯文本按行成段
  if (!nodes.length) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
    for (const line of lines) if (line.trim()) nodes.push(paragraph(line.trim()))
    if (!nodes.length && (text || html)) warn(report, 'info', '粘贴内容为空，未插入任何块。')
  }

  const s = report.stats
  if (s.stylesStripped || s.fontTagsUnwrapped || s.emptyParasRemoved || s.attrsStripped) {
    warn(report, 'info',
      `格式清洗完成：移除内联样式 ${s.stylesStripped} 处、表现属性 ${s.attrsStripped} 个、字体标签 ${s.fontTagsUnwrapped} 个、空段落 ${s.emptyParasRemoved} 个。`)
  }
  if (s.tablesRestored) warn(report, 'info', `已将 ${s.tablesRestored} 个表格还原为表格块。`)
  if (s.listsRestored) warn(report, 'info', `已还原 ${s.listsRestored} 个列表。`)
  if (s.imagesTotal) {
    warn(report, s.imagesFailed ? 'warn' : 'info',
      `图片处理：共 ${s.imagesTotal} 张，成功转本地附件 ${s.imagesLocalized} 张${s.imagesFailed ? `，失败 ${s.imagesFailed} 张（详见上方错误提示）` : ''}。`)
  }

  report.nodes = nodes
  return report
}

// 照片组中失败图片的重试
export async function reuploadPhotoEntry(entry) {
  if (entry.url && /^data:image\//i.test(entry.url)) {
    const mime = (entry.url.match(/^data:(image\/[a-zA-Z+.-]+);/) || [])[1] || entry.mime || 'image/png'
    const up = await api.uploadDataUrl({ name: entry.name, mime, dataUrl: entry.url })
    return { ...entry, url: up.url, mime: up.mime || mime, size: up.size || 0, status: 'ok', error: null }
  }
  if (entry.url && /^https?:\/\//i.test(entry.url)) {
    const up = await api.fetchRemoteImage(entry.url)
    return { ...entry, url: up.url, mime: up.mime || entry.mime, size: up.size || 0, status: 'ok', error: null }
  }
  throw new Error('该图片没有可重新上传的源数据')
}
