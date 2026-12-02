// EditorCore：装配 ProseMirror 视图、插件、自定义块 NodeView、斜杠菜单、
// 块选择/移动/复制/删除、粘贴清洗接入、批注弹层与浮动工具条状态。
import { reactive } from 'vue'
import { EditorView, Decoration, DecorationSet } from 'prosemirror-view'
import { EditorState, TextSelection, NodeSelection, Plugin, PluginKey } from 'prosemirror-state'
import { history, undo, redo, closeHistory } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { baseKeymap } from 'prosemirror-commands'
import { Fragment } from 'prosemirror-model'

import { schema } from '../core/schema.js'
import { filterCommands } from '../core/slashCommands.js'
import { cleanPaste } from '../core/pasteClean.js'
import { createBlockNodeView } from './blockNodeViews.js'
import { uid, ensureBlockIds } from '../core/docFactory.js'

export const CUSTOM_BLOCK_TYPES = ['speciesCard', 'coordBlock', 'photoGroup', 'quadratTable', 'gridTable']
const BLOCK_MIME = 'application/x-field-block'

export class EditorCore {
  constructor(host, opts) {
    this.host = host
    this.opts = opts || {}
    this.mode = this.opts.mode || 'edit'
    this.annMap = this.opts.annMap || reactive({})
    this.destroyed = false

    this.ui = reactive({
      slash: { open: false, query: '', index: 0, top: 0, left: 0, from: 0, to: 0, items: [] },
      tools: { visible: false, blockId: '', top: 0, left: 0 },
      popover: { open: false, blockId: '', top: 0, left: 0 },
    })

    this.hoverBlockId = ''
    this._onScroll = () => this.repositionFloating()
    this._onMouseOver = (e) => this.onEditorMouseOver(e)
    this._onCopy = (e) => this.onCopyBlock(e)
    this._onWindowKeyDown = (e) => this.onWindowKeyDown(e)

    this.controller = {
      patchAttrs: (blockId, patch, options) => this.patchAttrs(blockId, patch, options),
      moveBlock: (blockId, dir) => this.moveBlock(blockId, dir),
      duplicateBlock: (blockId) => this.duplicateBlock(blockId),
      deleteBlock: (blockId) => this.deleteBlock(blockId),
      selectBlock: (blockId) => this.selectBlock(blockId),
      openAnnotationPopover: (blockId, anchorEl) => this.openAnnotationPopover(blockId, anchorEl),
      addAnnotation: (blockId, text) => this.opts.addAnnotation?.(blockId, text),
    }

    const state = EditorState.create({
      schema,
      doc: schema.nodeFromJSON(ensureBlockIds(this.opts.doc || { type: 'doc', content: [] })),
      plugins: this.buildPlugins(),
    })

    this.view = new EditorView(host, {
      state,
      // PM 1.44 要求 editable 为函数 (state) => boolean
      editable: () => this.mode === 'edit',
      nodeViews: Object.fromEntries(
        CUSTOM_BLOCK_TYPES.map((t) => [t, createBlockNodeView(t, this)]),
      ),
      attributes: { class: 'fl-prosemirror' },
    })

    this.view.dom.addEventListener('mouseover', this._onMouseOver)
    this.view.dom.addEventListener('copy', this._onCopy)
    window.addEventListener('scroll', this._onScroll, true)
    window.addEventListener('resize', this._onScroll)
    window.addEventListener('keydown', this._onWindowKeyDown, true)
  }

  // ---------- 插件 ----------
  buildPlugins() {
    const slashPlugin = new Plugin({
      key: new PluginKey('field-slash'),
      props: {
        handleKeyDown: (view, e) => this.onSlashKeyDown(e),
        handlePaste: (view, e) => this.onPaste(e),
      },
    })

    // 注意：prosemirror-keymap 绑定按命令协议调用 (state, dispatch, view)，
    // 这里统一使用 Core 持有的 this.view（处理器触发时视图早已构造完成）
    const blockKeymap = keymap({
      ArrowUp: () => this.onBlockArrow(this.view, -1),
      ArrowDown: () => this.onBlockArrow(this.view, 1),
      'Mod-d': () => {
        const id = this.selectedTopBlockId(this.view)
        if (id && this.mode === 'edit') { this.duplicateBlock(id); return true }
        return false
      },
      Delete: () => this.deleteSelectedBlock(this.view),
      Backspace: () => this.deleteSelectedBlock(this.view),
      Escape: () => {
        if (this.ui.popover.open) { this.closePopover(); return true }
        if (this.ui.tools.visible && this.selectedTopBlockId(this.view)) {
          this.clearNodeSelection(); return true
        }
        return false
      },
      'Alt-ArrowUp': () => { const id = this.currentTopBlockId(this.view); if (id && this.mode === 'edit') { this.moveBlock(id, -1); return true } return false },
      'Alt-ArrowDown': () => { const id = this.currentTopBlockId(this.view); if (id && this.mode === 'edit') { this.moveBlock(id, 1); return true } return false },
    })

    const updatePlugin = new Plugin({
      key: new PluginKey('field-update'),
      view: () => ({
        update: (view, prevState) => {
          if (this.destroyed) return
          if (view.state.doc !== prevState.doc) this.opts.onDocChange?.()
          this.afterUpdate(view)
        },
      }),
    })

    // 空文档首段占位提示
    const placeholderPlugin = new Plugin({
      key: new PluginKey('field-placeholder'),
      props: {
        decorations(state) {
          const doc = state.doc
          if (
            doc.childCount === 1 &&
            doc.firstChild.type.name === 'paragraph' &&
            doc.firstChild.content.size === 0
          ) {
            const p = doc.firstChild
            return DecorationSet.create(doc, [
              Decoration.node(0, p.nodeSize, {
                class: 'is-editor-empty',
                'data-placeholder': '输入考察日志正文，或输入 / 插入物种卡片、坐标点位、照片组、样方表格…',
              }),
            ])
          }
          return DecorationSet.empty
        },
      },
    })

    const historyKeymapPlugin = keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Mod-Shift-z': redo,
    })

    return [slashPlugin, blockKeymap, history(), historyKeymapPlugin, keymap(baseKeymap), placeholderPlugin, updatePlugin]
  }

  afterUpdate(view) {
    this.detectSlash(view)
    this.repositionFloating()
  }

  // ---------- 文档 API ----------
  getJSON() {
    return ensureBlockIds(this.view.state.doc.toJSON())
  }

  undo() { undo(this.view.state, (tr) => this.view.dispatch(tr)) }
  redo() { redo(this.view.state, (tr) => this.view.dispatch(tr)) }

  destroy() {
    this.destroyed = true
    this.view.dom.removeEventListener('mouseover', this._onMouseOver)
    this.view.dom.removeEventListener('copy', this._onCopy)
    window.removeEventListener('scroll', this._onScroll, true)
    window.removeEventListener('resize', this._onScroll)
    window.removeEventListener('keydown', this._onWindowKeyDown, true)
    this.view.destroy()
  }

  // 焦点落在块内按钮/浮动工具条按钮上、PM 自身 keydown 被 NodeView.stopEvent
  // 跳过或事件根本不在编辑器内时，保证“块选中后方向键移动 / Ctrl+D 复制”仍生效。
  onWindowKeyDown(e) {
    if (e.defaultPrevented || this.mode !== 'edit') return
    const target = e.target
    const tag = target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    if (target?.isContentEditable && tag !== 'BUTTON') return
    const id = this.selectedTopBlockId(this.view)
    if (!id) return
    if (e.key === 'ArrowUp') { e.preventDefault(); this.moveBlock(id, -1) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); this.moveBlock(id, 1) }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); this.duplicateBlock(id) }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.deleteBlock(id) }
  }

  focus() { this.view.focus() }

  // ---------- 顶层块定位 ----------
  findTopBlock(doc, blockId) {
    let found = null
    doc.content.forEach((node, offset, index) => {
      if (node.attrs && node.attrs.blockId === blockId) found = { node, pos: offset, index }
    })
    return found
  }

  selectedTopBlockId(view) {
    const sel = view.state.selection
    if (sel instanceof NodeSelection) {
      const $ = view.state.doc.resolve(sel.from)
      if ($.parent === view.state.doc && sel.node?.attrs?.blockId) return sel.node.attrs.blockId
    }
    return ''
  }

  // 块处于 NodeSelection 时，方向键移动整块；否则交还给 PM 默认光标移动
  onBlockArrow(view, dir) {
    const id = this.selectedTopBlockId(view)
    if (id && this.mode === 'edit') {
      this.moveBlock(id, dir)
      return true
    }
    return false
  }

  currentTopBlockId(view) {
    const sel = view.state.selection
    if (sel instanceof NodeSelection) return this.selectedTopBlockId(view)
    const $from = sel.$from
    if ($from.depth >= 1) {
      const top = $from.node(1)
      if (top?.attrs?.blockId) return top.attrs.blockId
    }
    return ''
  }

  clearNodeSelection() {
    const { state } = this.view
    const sel = state.selection
    if (sel instanceof NodeSelection) {
      // 折叠到块前一个文本位置或块后
      const pos = Math.max(1, sel.from)
      this.view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos))).scrollIntoView())
    }
    this.ui.tools.visible = false
  }

  // ---------- 块操作（每个离散操作都是独立历史步） ----------
  patchAttrs(blockId, patch, options = {}) {
    if (this.mode !== 'edit') return
    const found = this.findTopBlock(this.view.state.doc, blockId)
    if (!found) return
    const tr = this.view.state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, ...patch })
    if (options.discrete !== false) closeHistory(tr)
    this.view.dispatch(tr)
  }

  moveBlock(blockId, dir) {
    if (this.mode !== 'edit') return
    const { doc } = this.view.state
    const found = this.findTopBlock(doc, blockId)
    if (!found) return
    const { index } = found
    const target = index + dir
    if (target < 0 || target >= doc.childCount) return
    const a = doc.child(index)
    const b = doc.child(target)
    const posA = this.topPosAt(doc, index)
    const posB = this.topPosAt(doc, target)
    const start = Math.min(posA, posB)
    const end = start + a.nodeSize + b.nodeSize
    const tr = this.view.state.tr
    // 相邻两块交换：上移时旧序 [b(prev), a(cur)] -> [a, b]；下移时 [a, b(next)] -> [b, a]
    tr.replaceWith(start, end, Fragment.from(dir < 0 ? [a, b] : [b, a]))
    const moved = this.findTopBlock(tr.doc, blockId)
    if (moved) tr.setSelection(NodeSelection.create(tr.doc, moved.pos))
    closeHistory(tr)
    this.view.dispatch(tr)
    this.positionToolsFor(blockId)
  }

  topPosAt(doc, index) {
    let pos = 0
    for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
    return pos
  }

  duplicateBlock(blockId) {
    if (this.mode !== 'edit') return
    const found = this.findTopBlock(this.view.state.doc, blockId)
    if (!found) return
    const copyAttrs = { ...found.node.attrs, blockId: uid('copy') }
    const copy = found.node.copy(copyAttrs, found.node.content)
    const insertAt = found.pos + found.node.nodeSize
    const tr = this.view.state.tr.insert(insertAt, copy)
    closeHistory(tr)
    this.view.dispatch(tr)
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, insertAt)))
  }

  deleteBlock(blockId) {
    if (this.mode !== 'edit') return
    const { doc } = this.view.state
    const found = this.findTopBlock(doc, blockId)
    if (!found) return
    const tr = this.view.state.tr
    if (doc.childCount <= 1) {
      // 至少保留一个块：替换为空段落
      const p = schema.nodes.paragraph.create({ blockId: uid('p') })
      tr.replaceWith(found.pos, found.pos + found.node.nodeSize, p)
    } else {
      tr.delete(found.pos, found.pos + found.node.nodeSize)
    }
    closeHistory(tr)
    this.view.dispatch(tr)
    this.ui.tools.visible = false
  }

  deleteSelectedBlock(view) {
    const id = this.selectedTopBlockId(view)
    if (id && this.mode === 'edit') { this.deleteBlock(id); return true }
    return false
  }

  selectBlock(blockId) {
    const found = this.findTopBlock(this.view.state.doc, blockId)
    if (!found) return
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, found.pos)))
    this.view.focus()
    this.positionToolsFor(blockId)
  }

  scrollToBlock(blockId) {
    const el = this.view.dom.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.remove('fl-block-flash')
    void el.offsetWidth
    el.classList.add('fl-block-flash')
    setTimeout(() => el.classList.remove('fl-block-flash'), 1900)
  }

  // ---------- 复制块到剪贴板（自定义 MIME，可跨日志粘贴） ----------
  onCopyBlock(e) {
    const id = this.selectedTopBlockId(this.view)
    if (!id) return
    const found = this.findTopBlock(this.view.state.doc, id)
    if (!found || !e.clipboardData) return
    const json = JSON.stringify(found.node.toJSON())
    e.clipboardData.setData(BLOCK_MIME, json)
    e.clipboardData.setData('text/plain', `[野外日志块 ${found.node.type}]`)
  }

  // ---------- 粘贴 ----------
  async onPaste(e) {
    const cd = e.clipboardData
    if (!cd) return false
    const blockJson = cd.getData(BLOCK_MIME)
    if (blockJson) {
      try {
        const json = JSON.parse(blockJson)
        const node = this.view.state.schema.nodeFromJSON(json)
        this.insertNodesAtCursor([node])
        return true
      } catch {
        /* 落到常规清洗 */
      }
    }
    const html = cd.getData('text/html') || ''
    const text = cd.getData('text/plain') || ''
    const files = Array.from(cd.files || [])
    const hasImgFiles = files.some((f) => f.type && f.type.startsWith('image/'))
    if (!html.trim() && !text.trim() && !hasImgFiles) return false
    e.preventDefault()
    const report = await cleanPaste({ html, text, files })
    if (this.destroyed) return true
    const nodes = report.nodes.map((j) => this.view.state.schema.nodeFromJSON(j))
    if (nodes.length) this.insertNodesAtCursor(nodes)
    this.opts.onPasteReport?.(report)
    return true
  }

  insertNodesAtCursor(nodes) {
    if (!nodes.length) return
    const { state } = this.view
    const sel = state.selection
    const tr = state.tr
    const frag = Fragment.from(nodes)
    if (sel instanceof NodeSelection) {
      tr.replaceWith(sel.from, sel.to, frag)
    } else {
      const $from = sel.$from
      const topNode = $from.node(1)
      const topStart = $from.before(1)
      const topEnd = $from.after(1)
      const emptyPara = topNode && topNode.type.name === 'paragraph' && topNode.content.size === 0
      if (emptyPara) {
        tr.replaceWith(topStart, topEnd, frag)
      } else {
        tr.insert(topEnd, frag)
      }
    }
    closeHistory(tr)
    this.view.dispatch(tr)
    this.view.focus()
  }

  // ---------- 斜杠菜单 ----------
  detectSlash(view) {
    const ui = this.ui.slash
    const sel = view.state.selection
    if (this.mode !== 'edit' || !(sel instanceof TextSelection) || !sel.empty) {
      if (ui.open) this.closeSlash()
      return
    }
    const $from = sel.$from
    const parent = $from.parent
    if (!parent.isTextblock) { if (ui.open) this.closeSlash(); return }
    const before = parent.textBetween(0, $from.parentOffset, '\n')
    const m = /(?:^|\s)\/([一-龥A-Za-z0-9]*)$/.exec(before)
    if (!m) { if (ui.open) this.closeSlash(); return }
    const slashInMatch = m[0].indexOf('/')
    const slashOffset = m.index + slashInMatch
    const slashFrom = $from.start() + slashOffset
    const slashTo = sel.head
    const query = m[1] || ''
    const coords = view.coordsAtPos(slashTo)
    if (this._lastSlashQuery !== query) {
      ui.index = 0
      this._lastSlashQuery = query
    }
    ui.open = true
    ui.query = query
    ui.from = slashFrom
    ui.to = slashTo
    ui.items = filterCommands(query)
    ui.top = coords.bottom + 6
    ui.left = Math.max(12, Math.min(coords.left, window.innerWidth - 360))
    if (ui.index >= ui.items.length) ui.index = 0
  }

  closeSlash() {
    this.ui.slash.open = false
    this.ui.slash.query = ''
    this.ui.slash.items = []
    this.ui.slash.index = 0
    this._lastSlashQuery = null
  }

  onSlashKeyDown(e) {
    const ui = this.ui.slash
    if (!ui.open) return false
    if (e.isComposing || e.keyCode === 229) return false
    const items = ui.items
    if (e.key === 'Escape') { this.closeSlash(); return true }
    if (e.key === 'ArrowDown') { ui.index = items.length ? (ui.index + 1) % items.length : 0; return true }
    if (e.key === 'ArrowUp') { ui.index = items.length ? (ui.index - 1 + items.length) % items.length : 0; return true }
    if (e.key === 'Enter' || e.key === 'Tab') {
      const cmd = items[ui.index]
      if (cmd) { this.chooseSlashCommand(cmd); return true }
      return false
    }
    return false
  }

  chooseSlashCommand(cmd) {
    const ui = this.ui.slash
    const { from, to } = ui
    this.closeSlash()
    this.applySlashCommand(cmd, from, to)
    this.view.focus()
  }

  applySlashCommand(cmd, slashFrom, slashTo) {
    const { state } = this.view
    const sel = state.selection
    const $from = sel.$from
    const topNode = $from.node(1)
    const topStart = $from.before(1)
    const topEnd = $from.after(1)
    // 斜杠前是否只有空白（即整块就是 /query）：父文本中斜杠位于内容偏移 slashFrom-(topStart+1)
    const parentText = topNode.textContent || ''
    const slashOffsetInParent = Math.max(0, slashFrom - topStart - 1)
    const prefixText = parentText.slice(0, slashOffsetInParent)
    const onlySlash = prefixText.trim() === '' && topNode.isTextblock

    const tr = state.tr
    const schemaNodes = schema.nodes

    if (cmd.id === 'paragraph') {
      tr.delete(slashFrom, slashTo)
      closeHistory(tr)
      this.view.dispatch(tr)
      return
    }

    if (cmd.id === 'heading') {
      if (onlySlash) {
        const h = schemaNodes.heading.create({ blockId: uid('h'), level: 2 })
        tr.replaceWith(topStart, topEnd, h)
        tr.setSelection(TextSelection.create(tr.doc, topStart + 1))
      } else {
        tr.delete(slashFrom, slashTo)
        const s = tr.mapping.map(topStart)
        const e = tr.mapping.map(topEnd)
        tr.setBlockType(s, e, schemaNodes.heading, { level: 2 })
      }
      closeHistory(tr)
      this.view.dispatch(tr)
      return
    }

    if (cmd.id === 'bulletList' || cmd.id === 'orderedList') {
      const list = schemaNodes[cmd.id].create(
        { blockId: uid(cmd.id === 'bulletList' ? 'ul' : 'ol') },
        Fragment.from([schemaNodes.listItem.create(null, Fragment.from([schemaNodes.paragraph.create({ blockId: uid('p') })]))]),
      )
      if (onlySlash) {
        tr.replaceWith(topStart, topEnd, list)
        tr.setSelection(TextSelection.near(tr.doc.resolve(topStart + 3)))
      } else {
        tr.delete(slashFrom, slashTo)
        tr.insert(tr.mapping.map(topEnd), list)
      }
      closeHistory(tr)
      this.view.dispatch(tr)
      return
    }

    // 自定义块 / 通用表格：替换空段落，或插入到当前块之后，并补一个空段落便于继续输入
    const jsonFactory = {
      speciesCard: () => ({ type: 'speciesCard', attrs: { blockId: uid('sp'), speciesId: '', nameCn: '', nameLatin: '', count: 1, unit: '只', category: '', remark: '' } }),
      coordBlock: () => ({ type: 'coordBlock', attrs: { blockId: uid('co'), lat: null, lng: null, altitude: null, note: '' } }),
      photoGroup: () => ({ type: 'photoGroup', attrs: { blockId: uid('pg'), photos: [] } }),
      quadratTable: () => ({ type: 'quadratTable', attrs: { blockId: uid('qt'), title: '样方统计', columns: ['样方编号', '物种', '学名', '个体数', '盖度(%)', '备注'], rows: [['Q1', '', '', '', '', '']] } }),
      gridTable: () => ({ type: 'gridTable', attrs: { blockId: uid('gt'), rows: [['', ''], ['', '']], header: true } }),
    }
    const json = jsonFactory[cmd.id]?.()
    if (!json) return
    const blockNode = schema.nodeFromJSON(json)
    const tailPara = schemaNodes.paragraph.create({ blockId: uid('p') })
    const frag = Fragment.from([blockNode, tailPara])
    if (onlySlash) {
      tr.replaceWith(topStart, topEnd, frag)
      // 光标落到尾部空段落
      const cursorPos = topStart + blockNode.nodeSize + 1
      try { tr.setSelection(TextSelection.create(tr.doc, cursorPos)) } catch { /* ignore */ }
    } else {
      tr.delete(slashFrom, slashTo)
      tr.insert(tr.mapping.map(topEnd), frag)
    }
    closeHistory(tr)
    this.view.dispatch(tr)
  }

  // ---------- 浮动工具条 / 批注弹层定位 ----------
  onEditorMouseOver(e) {
    const el = e.target.closest?.('[data-block-id]')
    if (!el || !this.view.dom.contains(el)) return
    const blockId = el.dataset.blockId
    if (!blockId) return
    this.hoverBlockId = blockId
    // 自定义块卡片自带头部操作区，浮动工具条只服务原生文本块（p/h/ul/ol），
    // 避免与卡片手柄/按钮重叠造成误点
    if (CUSTOM_BLOCK_TYPES.includes(el.dataset.blockType)) {
      this.ui.tools.visible = false
      return
    }
    if (!this.ui.popover.open) this.positionToolsFor(blockId)
  }

  positionToolsFor(blockId) {
    const found = this.findTopBlock(this.view.state.doc, blockId)
    if (found && CUSTOM_BLOCK_TYPES.includes(found.node.type.name)) {
      this.ui.tools.visible = false
      return
    }
    if (this.mode !== 'edit' && this.mode !== 'review') return
    const el = this.view.dom.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
    if (!el) return
    const rect = el.getBoundingClientRect()
    this.ui.tools.blockId = blockId
    this.ui.tools.top = Math.max(8, rect.top - 4)
    this.ui.tools.left = Math.max(8, rect.left - 46)
    this.ui.tools.visible = true
  }

  repositionFloating() {
    if (this.ui.tools.visible && this.ui.tools.blockId) this.positionToolsFor(this.ui.tools.blockId)
    if (this.ui.popover.open) this.positionPopover(this.ui.popover.blockId)
  }

  hideTools() { this.ui.tools.visible = false }

  openAnnotationPopover(blockId, anchorEl) {
    this.ui.popover.blockId = blockId
    this.ui.popover.open = true
    this.positionPopover(blockId, anchorEl)
  }

  positionPopover(blockId) {
    const el = this.view.dom.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`)
    if (!el) return
    const rect = el.getBoundingClientRect()
    const w = 360
    let left = rect.right + 14
    if (left + w > window.innerWidth - 12) left = rect.left - w - 14
    if (left < 12) left = Math.max(12, Math.min(rect.left, window.innerWidth - w - 12))
    this.ui.popover.top = Math.min(rect.top, window.innerHeight - 320)
    this.ui.popover.left = Math.max(12, left)
  }

  closePopover() { this.ui.popover.open = false }
}
