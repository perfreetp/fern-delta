// ProseMirror Schema：正文文本块 + 四种自定义块 + 通用表格块
import { Schema } from 'prosemirror-model'

const blockIdAttr = () => ({ default: '' })

// 行内标记：加粗 / 斜体 / 下划线 / 链接（粘贴清洗后保留的语义标记）
const marks = {
  bold: {
    parseDOM: [{ tag: 'strong' }, { tag: 'b' }, { style: 'font-weight', getAttrs: (v) => /bold|[6-9]00/.test(String(v)) }],
    toDOM: () => ['strong', 0],
  },
  italic: {
    parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style', getAttrs: (v) => /italic|oblique/.test(String(v)) }],
    toDOM: () => ['em', 0],
  },
  underline: {
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration', getAttrs: (v) => /underline/.test(String(v)) }],
    toDOM: () => ['u', 0],
  },
  link: {
    attrs: { href: { default: '' }, title: { default: null } },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs: (dom) => ({ href: dom.getAttribute('href') || '', title: dom.getAttribute('title') }),
      },
    ],
    toDOM: (node) => ['a', { href: node.attrs.href, title: node.attrs.title, target: '_blank', rel: 'noopener' }, 0],
  },
}

const textNode = {
  group: 'inline',
  marks: '_',
}

const hardBreak = {
  group: 'inline',
  inline: true,
  atom: true,
  parseDOM: [{ tag: 'br' }],
  toDOM: () => ['br'],
}

// 普通段落（正文）
const paragraph = {
  group: 'block',
  content: 'inline*',
  attrs: { blockId: blockIdAttr() },
  parseDOM: [{ tag: 'p' }, { tag: 'div' }],
  toDOM: (node) => ['p', { 'data-block-id': node.attrs.blockId, class: 'fl-paragraph' }, 0],
}

const heading = {
  group: 'block',
  content: 'inline*',
  attrs: { blockId: blockIdAttr(), level: { default: 2 } },
  parseDOM: [1, 2, 3].map((level) => ({ tag: `h${level}`, attrs: { level } })),
  toDOM: (node) => [`h${node.attrs.level}`, { 'data-block-id': node.attrs.blockId, class: `fl-heading fl-h${node.attrs.level}` }, 0],
}

const bulletList = {
  group: 'block',
  content: 'listItem+',
  attrs: { blockId: blockIdAttr() },
  parseDOM: [{ tag: 'ul' }],
  toDOM: (node) => ['ul', { 'data-block-id': node.attrs.blockId, class: 'fl-list' }, 0],
}

const orderedList = {
  group: 'block',
  content: 'listItem+',
  attrs: { blockId: blockIdAttr() },
  parseDOM: [{ tag: 'ol' }],
  toDOM: (node) => ['ol', { 'data-block-id': node.attrs.blockId, class: 'fl-list fl-olist' }, 0],
}

const listItem = {
  content: 'paragraph+',
  parseDOM: [{ tag: 'li' }],
  toDOM: () => ['li', 0],
}

// —— 自定义块 1：物种卡片 ——
const speciesCard = {
  group: 'block',
  atom: true,
  attrs: {
    blockId: blockIdAttr(),
    speciesId: { default: '' },
    nameCn: { default: '' },
    nameLatin: { default: '' },
    count: { default: 1 },
    unit: { default: '只' },
    category: { default: '' },
    remark: { default: '' },
  },
  parseDOM: [{ tag: 'div[data-block-type="speciesCard"]' }],
  toDOM: (node) => ['div', { 'data-block-type': 'speciesCard', 'data-block-id': node.attrs.blockId }, ''],
}

// —— 自定义块 2：坐标点位 ——
const coordBlock = {
  group: 'block',
  atom: true,
  attrs: {
    blockId: blockIdAttr(),
    lat: { default: null },
    lng: { default: null },
    altitude: { default: null },
    note: { default: '' },
  },
  parseDOM: [{ tag: 'div[data-block-type="coordBlock"]' }],
  toDOM: (node) => ['div', { 'data-block-type': 'coordBlock', 'data-block-id': node.attrs.blockId }, ''],
}

// —— 自定义块 3：照片组 ——
const photoGroup = {
  group: 'block',
  atom: true,
  attrs: {
    blockId: blockIdAttr(),
    photos: { default: [] }, // [{id,name,url,mime,size}]
  },
  parseDOM: [{ tag: 'div[data-block-type="photoGroup"]' }],
  toDOM: (node) => ['div', { 'data-block-type': 'photoGroup', 'data-block-id': node.attrs.blockId }, ''],
}

// —— 自定义块 4：样方统计表格 ——
const quadratTable = {
  group: 'block',
  atom: true,
  attrs: {
    blockId: blockIdAttr(),
    title: { default: '样方统计' },
    columns: { default: [] },
    rows: { default: [] },
  },
  parseDOM: [{ tag: 'div[data-block-type="quadratTable"]' }],
  toDOM: (node) => ['div', { 'data-block-type': 'quadratTable', 'data-block-id': node.attrs.blockId }, ''],
}

// —— 粘贴还原的通用表格块（可继续编辑单元格文本）——
const gridTable = {
  group: 'block',
  atom: true,
  attrs: {
    blockId: blockIdAttr(),
    rows: { default: [] }, // string[][]
    header: { default: true },
  },
  parseDOM: [{ tag: 'div[data-block-type="gridTable"]' }],
  toDOM: (node) => ['div', { 'data-block-type': 'gridTable', 'data-block-id': node.attrs.blockId }, ''],
}

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph,
    heading,
    bulletList,
    orderedList,
    listItem,
    speciesCard,
    coordBlock,
    photoGroup,
    quadratTable,
    gridTable,
    text: textNode,
    hardBreak,
  },
  marks,
})

export const CUSTOM_BLOCK_TYPES = ['speciesCard', 'coordBlock', 'photoGroup', 'quadratTable', 'gridTable']
