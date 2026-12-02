import type { ConditionOp, ConsultationData, DisplayCondition, ReportNode, NodeType } from '../types'

let uidCounter = 0
/** 生成稳定唯一 id（避免与 Date.now 冲突场景；纯前端随机足够） */
export function uid(prefix = 'n'): string {
  uidCounter += 1
  return `${prefix}_${Date.now().toString(36)}${uidCounter}_${Math.random().toString(36).slice(2, 7)}`
}

export function createCondition(): DisplayCondition {
  return { id: uid('cond'), field: 'patient.age', op: 'gt', value: '60' }
}

/** 各类组件的默认属性 */
export function defaultProps(type: NodeType): ReportNode['props'] {
  switch (type) {
    case 'container':
      return { columns: 1, gap: 16, padding: 20, bg: '#ffffff', radius: 10, marginTop: 0, marginBottom: 12 }
    case 'title':
      return {
        text: '病理会诊报告',
        fontSize: 26,
        fontWeight: 700,
        align: 'center',
        color: '#0f2f4d',
        marginTop: 8,
        marginBottom: 16,
        lineHeight: 1.4,
      }
    case 'paragraph':
      return {
        text: '请在此输入段落正文，支持多行文本。',
        fontSize: 14,
        fontWeight: 400,
        align: 'justify',
        color: '#1f2937',
        lineHeight: 1.9,
        marginTop: 4,
        marginBottom: 10,
      }
    case 'diagnosis':
      return {
        label: '病理诊断结论',
        text: '（在此填写诊断结论）',
        fontSize: 15,
        fontWeight: 600,
        align: 'left',
        color: '#7f1d1d',
        lineHeight: 1.9,
        marginTop: 8,
        marginBottom: 12,
      }
    case 'ihc-table':
      return {
        caption: '免疫组化（IHC）结果',
        fontSize: 13,
        marginTop: 8,
        marginBottom: 12,
        rows: [
          { marker: 'CK', result: '阳性（+）', location: '胞浆', intensity: '中' },
          { marker: 'Ki-67', result: '约 30% 阳性', location: '胞核', intensity: '中' },
        ],
      }
    case 'image-grid':
      return {
        caption: '切片图像',
        columns: 2,
        gap: 12,
        fontSize: 12,
        marginTop: 8,
        marginBottom: 12,
        images: [
          { url: '', caption: '切片 1', magnification: '×100' },
          { url: '', caption: '切片 2', magnification: '×200' },
        ],
      }
    case 'signature':
      return {
        text: '',
        fontSize: 14,
        align: 'right',
        color: '#1f2937',
        lineHeight: 2,
        marginTop: 16,
        marginBottom: 4,
        showSignatureImage: true,
      }
  }
}

export const COMPONENT_META: Record<
  NodeType,
  { label: string; icon: string; description: string; category: string; isContainer?: boolean }
> = {
  container: { label: '容器', icon: 'container', description: '布局容器，可嵌套任意组件', category: '布局', isContainer: true },
  title: { label: '标题', icon: 'title', description: '报告主标题 / 小节标题', category: '内容' },
  paragraph: { label: '段落', icon: 'paragraph', description: '多行正文段落', category: '内容' },
  diagnosis: { label: '诊断结论', icon: 'diagnosis', description: '高亮病理诊断区块', category: '医疗' },
  'ihc-table': { label: '免疫组化表格', icon: 'table', description: 'IHC 指标 / 结果表格', category: '医疗' },
  'image-grid': { label: '切片图片网格', icon: 'image', description: '病理切片图网格', category: '医疗' },
  signature: { label: '签名块', icon: 'signature', description: '专家签名与日期', category: '签署' },
}

export const LIBRARY_ORDER: NodeType[] = ['container', 'title', 'paragraph', 'diagnosis', 'ihc-table', 'image-grid', 'signature']

export function createNode(type: NodeType): ReportNode {
  const node: ReportNode = { id: uid(), type, props: defaultProps(type) }
  if (type === 'container') node.children = []
  return node
}

// ============ 树操作（不可变） ============

export function findNode(nodes: ReportNode[], id: string): ReportNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    if (n.children) {
      const f = findNode(n.children, id)
      if (f) return f
    }
  }
  return null
}

/** 查找父节点；根层返回 null（用 ROOT_PARENT 表示） */
export function findParent(nodes: ReportNode[], id: string): ReportNode | null {
  for (const n of nodes) {
    if (n.children?.some((c) => c.id === id)) return n
    if (n.children) {
      const p = findParent(n.children, id)
      if (p) return p
    }
  }
  return null
}

/** 返回节点所在的兄弟数组与索引 */
export function findSiblings(nodes: ReportNode[], id: string): { list: ReportNode[]; index: number; parent: ReportNode | null } | null {
  const idx = nodes.findIndex((n) => n.id === id)
  if (idx >= 0) return { list: nodes, index: idx, parent: null }
  for (const n of nodes) {
    if (n.children) {
      const r = findSiblings(n.children, id)
      if (r) return r
    }
  }
  return null
}

export function isDescendant(maybeDesc: ReportNode, ancestorId: string): boolean {
  if (maybeDesc.id === ancestorId) return true
  return (maybeDesc.children ?? []).some((c) => isDescendant(c, ancestorId))
}

/** 深度克隆节点并重新生成 id（复制用），返回新节点与 id 映射 */
export function cloneNodeWithNewIds(node: ReportNode): { node: ReportNode; idMap: Map<string, string> } {
  const idMap = new Map<string, string>()
  const walk = (n: ReportNode): ReportNode => {
    const newId = uid()
    idMap.set(n.id, newId)
    return {
      ...n,
      id: newId,
      props: structuredCloneSafe(n.props),
      bindings: n.bindings ? structuredCloneSafe(n.bindings) : undefined,
      visibleWhen: n.visibleWhen?.map((c) => ({ ...c, id: uid('cond') })),
      children: n.children?.map(walk),
    }
  }
  return { node: walk(node), idMap }
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

/** 不可变更新：对目标节点执行 updater，返回新树 */
export function updateNodeInTree(
  nodes: ReportNode[],
  id: string,
  updater: (n: ReportNode) => ReportNode,
): ReportNode[] {
  return nodes.map((n) => {
    if (n.id === id) return updater(n)
    if (n.children) return { ...n, children: updateNodeInTree(n.children, id, updater) }
    return n
  })
}

/** 删除节点，返回新树与被删节点（用于剪贴板） */
export function removeNodeFromTree(
  nodes: ReportNode[],
  id: string,
): { tree: ReportNode[]; removed: ReportNode | null } {
  let removed: ReportNode | null = null
  const walk = (list: ReportNode[]): ReportNode[] => {
    const out: ReportNode[] = []
    for (const n of list) {
      if (n.id === id) {
        removed = n
        continue
      }
      if (n.children) out.push({ ...n, children: walk(n.children) })
      else out.push(n)
    }
    return out
  }
  const tree = walk(nodes)
  return { tree, removed }
}

/**
 * 移动节点到目标位置。
 * targetParentId: 'root' 或容器 id；index: 在目标兄弟数组中的插入索引（按移除前/后语义由调用方计算）。
 * 这里采用「先移除再插入」，index 基于移除后的数组。
 */
export function moveNode(
  nodes: ReportNode[],
  dragId: string,
  targetParentId: string,
  index: number,
): ReportNode[] {
  const { tree, removed } = removeNodeFromTree(nodes, dragId)
  if (!removed) return nodes
  if (targetParentId === 'root') {
    const list = [...tree]
    list.splice(Math.max(0, Math.min(index, list.length)), 0, removed)
    return list
  }
  return updateNodeInTree(tree, targetParentId, (p) => {
    const children = [...(p.children ?? [])]
    children.splice(Math.max(0, Math.min(index, children.length)), 0, removed!)
    return { ...p, children }
  })
}

/** 在指定父级的指定索引插入新节点 */
export function insertNode(
  nodes: ReportNode[],
  parentId: string,
  index: number,
  node: ReportNode,
): ReportNode[] {
  if (parentId === 'root') {
    const list = [...nodes]
    list.splice(Math.max(0, Math.min(index, list.length)), 0, node)
    return list
  }
  return updateNodeInTree(nodes, parentId, (p) => {
    const children = [...(p.children ?? [])]
    children.splice(Math.max(0, Math.min(index, children.length)), 0, node)
    return { ...p, children }
  })
}

/** 统计节点数 */
export function countNodes(nodes: ReportNode[]): number {
  return nodes.reduce((acc, n) => acc + 1 + countNodes(n.children ?? []), 0)
}

/** 拍平为带深度的列表（结构树用） */
export function flattenTree(
  nodes: ReportNode[],
  depth = 0,
  acc: { node: ReportNode; depth: number; parentId: string | null }[] = [],
  parentId: string | null = null,
): { node: ReportNode; depth: number; parentId: string | null }[] {
  for (const n of nodes) {
    acc.push({ node: n, depth, parentId })
    if (n.children) flattenTree(n.children, depth + 1, acc, n.id)
  }
  return acc
}

// ============ 显示条件求值 ============

export function evalCondition(c: DisplayCondition, data: unknown): boolean {
  const raw = c.field.split('.').reduce<unknown>((cur, k) => {
    if (cur == null || typeof cur !== 'object') return undefined
    return (cur as Record<string, unknown>)[k]
  }, data)
  const s = raw == null ? '' : Array.isArray(raw) ? `[${raw.length}项]` : String(raw)
  const v = c.value ?? ''
  switch (c.op) {
    case 'equals':
      return s === v
    case 'notEquals':
      return s !== v
    case 'contains':
      return s.includes(v)
    case 'notContains':
      return !s.includes(v)
    case 'gt': {
      const a = Number(raw)
      const b = Number(v)
      return Number.isFinite(a) && Number.isFinite(b) ? a > b : s > v
    }
    case 'lt': {
      const a = Number(raw)
      const b = Number(v)
      return Number.isFinite(a) && Number.isFinite(b) ? a < b : s < v
    }
    case 'exists':
      return raw !== undefined && raw !== null && s !== ''
    case 'empty':
      return s === ''
  }
}

export function evalConditions(conds: DisplayCondition[] | undefined, data: ConsultationData): boolean {
  if (!conds || conds.length === 0) return true
  return conds.every((c) => evalCondition(c, data))
}

export const CONDITION_OP_LABELS: Record<ConditionOp, string> = {
  equals: '等于',
  notEquals: '不等于',
  contains: '包含',
  notContains: '不包含',
  gt: '大于',
  lt: '小于',
  exists: '有值',
  empty: '为空',
}

/** 生成模板的可读摘要（导出清单用） */
export function collectBindings(nodes: ReportNode[]): { nodeId: string; nodeType: NodeType; propKey: string; fieldPath: string; format?: string }[] {
  const out: { nodeId: string; nodeType: NodeType; propKey: string; fieldPath: string; format?: string }[] = []
  const walk = (list: ReportNode[]) => {
    for (const n of list) {
      if (n.bindings) {
        for (const [propKey, b] of Object.entries(n.bindings)) {
          if (typeof b === 'string') out.push({ nodeId: n.id, nodeType: n.type, propKey, fieldPath: b })
          else out.push({ nodeId: n.id, nodeType: n.type, propKey, fieldPath: b.path, format: b.format })
        }
      }
      if (n.visibleWhen) {
        for (const c of n.visibleWhen) out.push({ nodeId: n.id, nodeType: n.type, propKey: 'visibleWhen', fieldPath: c.field, format: `${CONDITION_OP_LABELS[c.op]} ${c.value}` })
      }
      if (n.children) walk(n.children)
    }
  }
  walk(nodes)
  return out
}
