// 纯数据层：ProseMirror 文档 JSON 的工厂函数（浏览器与 Node 种子脚本共用，不依赖 PM/Vue）

export function uid(prefix = 'blk') {
  const rnd =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36)
  return `${prefix}_${rnd}`
}

export function textNode(text, marks) {
  const node = { type: 'text', text }
  if (marks && marks.length) node.marks = marks
  return node
}

// 把纯文本（可能含 **bold** / *em* 的简单标记由调用方处理）拆成 text 节点
export function inlineFromText(text, marks = []) {
  if (text == null) return []
  const out = []
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(textNode(text.slice(last, m.index), marks))
    const tok = m[0]
    if (tok.startsWith('**')) {
      out.push(textNode(tok.slice(2, -2), [...marks, { type: 'strong' }]))
    } else {
      out.push(textNode(tok.slice(1, -1), [...marks, { type: 'em' }]))
    }
    last = re.lastIndex
  }
  if (last < text.length) out.push(textNode(text.slice(last), marks))
  return out.length ? out : [textNode('')]
}

export function paragraph(text = '', attrs = {}) {
  return {
    type: 'paragraph',
    attrs: { blockId: uid('p'), ...attrs },
    content: text ? inlineFromText(text) : [],
  }
}

export function heading(level = 2, text = '') {
  return {
    type: 'heading',
    attrs: { blockId: uid('h'), level },
    content: text ? inlineFromText(text) : [],
  }
}

export function bulletList(items = []) {
  return {
    type: 'bulletList',
    attrs: { blockId: uid('ul') },
    content: items.map((t) => ({
      type: 'listItem',
      content: [paragraph(t)],
    })),
  }
}

export function orderedList(items = []) {
  return {
    type: 'orderedList',
    attrs: { blockId: uid('ol') },
    content: items.map((t, i) => ({
      type: 'listItem',
      attrs: { order: i + 1 },
      content: [paragraph(t)],
    })),
  }
}

export function speciesCard(data = {}) {
  return {
    type: 'speciesCard',
    attrs: {
      blockId: uid('sp'),
      speciesId: data.speciesId || '',
      nameCn: data.nameCn || '',
      nameLatin: data.nameLatin || '',
      count: Number.isFinite(data.count) ? data.count : 1,
      unit: data.unit || '只',
      category: data.category || '',
      remark: data.remark || '',
    },
  }
}

export function coordinateBlock(data = {}) {
  return {
    type: 'coordBlock',
    attrs: {
      blockId: uid('co'),
      lat: data.lat ?? null,
      lng: data.lng ?? null,
      altitude: data.altitude ?? null,
      note: data.note || '',
    },
  }
}

export function photoGroup(photos = []) {
  return {
    type: 'photoGroup',
    attrs: {
      blockId: uid('pg'),
      photos: photos.map((p, i) => ({
        id: p.id || uid('ph'),
        name: p.name || `照片 ${i + 1}`,
        url: p.url || '',
        mime: p.mime || 'image/jpeg',
        size: p.size || 0,
      })),
    },
  }
}

export const DEFAULT_QUADRAT_COLUMNS = ['样方编号', '物种', '学名', '个体数', '盖度(%)', '备注']

export function quadratTable(data = {}) {
  const columns = data.columns && data.columns.length ? data.columns : [...DEFAULT_QUADRAT_COLUMNS]
  const rows = data.rows && data.rows.length ? data.rows : [['Q1', '', '', '', '', '']]
  return {
    type: 'quadratTable',
    attrs: {
      blockId: uid('qt'),
      title: data.title || '样方统计',
      columns,
      rows,
    },
  }
}

export function gridTable(data = {}) {
  const rows = data.rows || [
    ['', ''],
    ['', ''],
  ]
  return {
    type: 'gridTable',
    attrs: {
      blockId: uid('gt'),
      rows,
      header: data.header !== false,
    },
  }
}

export function createEmptyDoc() {
  return { type: 'doc', content: [paragraph('')] }
}

// 给所有顶层块补 blockId（兼容旧数据 / 外部导入）
export function ensureBlockIds(doc) {
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return createEmptyDoc()
  let changed = false
  const content = doc.content.map((node) => {
    if (!node.attrs || typeof node.attrs.blockId !== 'string' || !node.attrs.blockId) {
      changed = true
      node = { ...node, attrs: { ...(node.attrs || {}), blockId: uid('b') } }
    }
    return node
  })
  return changed ? { ...doc, content } : doc
}

// 统计文档中的块类型分布
export function summarizeDoc(doc) {
  const summary = { total: 0, speciesCard: 0, coordBlock: 0, photoGroup: 0, quadratTable: 0, gridTable: 0, text: 0 }
  if (!doc || !Array.isArray(doc.content)) return summary
  for (const n of doc.content) {
    summary.total++
    if (n.type in summary) summary[n.type]++
    else summary.text++
  }
  return summary
}

// 找到某个 blockId 对应的顶层块及其在 doc.content 中的下标
export function findTopBlockIndex(doc, blockId) {
  if (!doc || !Array.isArray(doc.content)) return -1
  return doc.content.findIndex((n) => n.attrs && n.attrs.blockId === blockId)
}
