// 结构化文档 JSON -> Markdown
// 物种卡片 / 坐标块导出为专用 fenced 语法片段；表格导出为 Markdown 表格；
// 老师批注锚定在对应块之后导出。

function escapeCell(s) {
  return String(s ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
}

function formatTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return String(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function inlineMarks(node) {
  if (node.type === 'text') {
    let t = node.text || ''
    const marks = node.marks || []
    for (const m of marks) {
      if (m.type === 'bold') t = `**${t}**`
      else if (m.type === 'italic') t = `*${t}*`
      else if (m.type === 'underline') t = `<u>${t}</u>`
      else if (m.type === 'link' && m.attrs?.href) t = `[${t}](${m.attrs.href})`
    }
    return t
  }
  if (Array.isArray(node.content)) return node.content.map(inlineMarks).join('')
  return ''
}

function mdTable(columns, rows) {
  const cols = columns && columns.length ? columns : (rows[0] || []).map((_, i) => `列${i + 1}`)
  const lines = []
  lines.push(`| ${cols.map(escapeCell).join(' | ')} |`)
  lines.push(`| ${cols.map(() => '---').join(' | ')} |`)
  for (const r of rows) {
    const cells = cols.map((_, i) => escapeCell(r[i] ?? ''))
    lines.push(`| ${cells.join(' | ')} |`)
  }
  return lines.join('\n')
}

function annotationLines(anns) {
  if (!anns || !anns.length) return []
  const blocks = []
  for (const a of anns) {
    const who = a.authorName || a.author?.name || '老师'
    const role = a.authorRole === 'teacher' ? '带队老师' : '队员'
    const lines = [`> 💬 **批注 · ${who}（${role}）· ${formatTime(a.createdAt)}**`]
    for (const line of String(a.text || '').split(/\r?\n/)) lines.push(`> ${line}`)
    blocks.push(lines.join('\n'))
  }
  // 每条批注作为独立引用块，块前留空行，避免与表格/代码块粘连
  return blocks.flatMap((b, i) => (i === 0 ? ['', b] : ['', b]))
}

function blockToMarkdown(node, annsByBlock) {
  const id = node.attrs?.blockId
  const anns = id ? annsByBlock?.[id] : null
  const tail = annotationLines(anns)
  let body = ''

  switch (node.type) {
    case 'paragraph':
      body = inlineMarks(node) || ''
      break
    case 'heading': {
      const level = Math.min(4, Math.max(1, node.attrs?.level || 2))
      body = `${'#'.repeat(level)} ${inlineMarks(node)}`
      break
    }
    case 'bulletList':
      body = (node.content || [])
        .map((li) => {
          const txt = (li.content || []).map(inlineMarks).join(' ')
          return `- ${txt}`
        })
        .join('\n')
      break
    case 'orderedList':
      body = (node.content || [])
        .map((li, i) => {
          const txt = (li.content || []).map(inlineMarks).join(' ')
          return `${i + 1}. ${txt}`
        })
        .join('\n')
      break
    case 'speciesCard': {
      const a = node.attrs
      const lines = [
        '```species-card',
        `物种: ${a.nameCn || '(未选择)'}`,
        `学名: ${a.nameLatin || '(未填写)'}`,
        `数量: ${a.count ?? 0} ${a.unit || '只'}`.replace(/\s+/g, ' '),
      ]
      if (a.category) lines.push(`类别: ${a.category}`)
      if (a.speciesId) lines.push(`物种编号: ${a.speciesId}`)
      if (a.remark) lines.push(`备注: ${a.remark}`)
      lines.push('```')
      // 同时给出可读片段，便于直接阅读
      const readable = [
        `**🐾 物种卡片｜${a.nameCn || '未命名物种'}**${a.nameLatin ? `（*${a.nameLatin}*）` : ''}`,
        `数量：${a.count ?? 0} ${a.unit || '只'}${a.category ? `　类别：${a.category}` : ''}`,
      ]
      if (a.remark) readable.push(`备注：${a.remark}`)
      body = readable.join('\n') + '\n\n' + lines.join('\n')
      break
    }
    case 'coordBlock': {
      const a = node.attrs
      const hasCoord = a.lat != null && a.lng != null && a.lat !== '' && a.lng !== ''
      const mapUrl = hasCoord
        ? `https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lng}#map=15/${a.lat}/${a.lng}`
        : ''
      const lines = ['```coord-point']
      lines.push(`纬度: ${a.lat ?? '(未填写)'}`)
      lines.push(`经度: ${a.lng ?? '(未填写)'}`)
      lines.push(`海拔(m): ${a.altitude ?? '(未填写)'}`)
      if (a.note) lines.push(`点位说明: ${a.note}`)
      if (mapUrl) lines.push(`地图链接: ${mapUrl}`)
      lines.push('```')
      const readable = [
        `**📍 坐标点位**`,
        `经纬度：${a.lat ?? '—'}, ${a.lng ?? '—'}　海拔：${a.altitude ?? '—'} m`,
      ]
      if (a.note) readable.push(`说明：${a.note}`)
      if (mapUrl) readable.push(`[在地图中查看](${mapUrl})`)
      body = readable.join('\n') + '\n\n' + lines.join('\n')
      break
    }
    case 'photoGroup': {
      const photos = node.attrs?.photos || []
      if (!photos.length) {
        body = '*（空照片组）*'
      } else {
        body = photos
          .map((p, i) => {
            const name = p.name || `照片 ${i + 1}`
            return `![${name}](${p.url || ''})`
          })
          .join('\n')
      }
      break
    }
    case 'quadratTable': {
      const a = node.attrs
      const title = a.title || '样方统计'
      body = `**📊 ${title}**\n\n${mdTable(a.columns || [], a.rows || [])}`
      break
    }
    case 'gridTable': {
      const rows = node.attrs?.rows || []
      if (!rows.length) body = '*（空表格）*'
      else {
        const cols = a_cols(node)
        body = mdTable(cols, rows)
      }
      break
    }
    default:
      body = inlineMarks(node) || ''
  }

  return [body, ...tail].join('\n')
}

function a_cols(node) {
  const rows = node.attrs?.rows || []
  const width = Math.max(0, ...rows.map((r) => r.length))
  const first = node.attrs?.header !== false && rows.length ? rows[0] : null
  return first && first.length === width ? first : Array.from({ length: width }, (_, i) => `列${i + 1}`)
}

export function docToMarkdown({ title, doc, annotations = [], authorName = '', statusLabel = '' }) {
  const annsByBlock = {}
  for (const a of annotations || []) {
    if (!a.blockId) continue
    ;(annsByBlock[a.blockId] ||= []).push(a)
  }
  for (const list of Object.values(annsByBlock)) {
    list.sort((x, y) => new Date(x.createdAt || 0) - new Date(y.createdAt || 0))
  }

  const parts = []
  parts.push(`# ${title || '未命名考察日志'}`)
  const meta = []
  if (authorName) meta.push(`记录人：${authorName}`)
  if (statusLabel) meta.push(`状态：${statusLabel}`)
  meta.push(`导出时间：${formatTime(new Date().toISOString())}`)
  parts.push(`> ${meta.join('　｜　')}`)
  parts.push('')

  for (const node of doc?.content || []) {
    const md = blockToMarkdown(node, annsByBlock)
    if (md) parts.push(md, '')
  }
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function downloadMarkdown(filename, markdown) {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.md') ? filename : `${filename}.md`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
