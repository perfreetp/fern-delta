import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type {
  AppView,
  CanvasMode,
  ConsultationData,
  DisplayCondition,
  NodeBindings,
  NodeProps,
  NodeType,
  ReportNode,
  ReportTemplate,
} from '../types'
import { SAMPLE_DATA } from '../data/fields'
import { createSeedTemplates } from '../data/seedTemplates'
import {
  cloneNodeWithNewIds,
  countNodes,
  createNode,
  findSiblings,
  insertNode,
  moveNode as treeMoveNode,
  removeNodeFromTree,
  updateNodeInTree,
  uid,
} from '../lib/tree'

export interface Toast {
  id: string
  message: string
  kind: 'success' | 'info' | 'error'
}

interface BuilderState {
  // 持久化部分
  templates: ReportTemplate[]
  activeTemplateId: string
  expertData: ConsultationData
  // 运行时 UI 状态（不持久化）
  view: AppView
  canvasMode: CanvasMode
  selectedId: string | null
  expandedIds: string[]
  clipboard: ReportNode | null
  toasts: Toast[]
  historyPast: ReportNode[][]
  historyFuture: ReportNode[][]
  /** 拖拽中的节点 id（用于画布禁用选中等） */
  draggingId: string | null
  /** 最近一次导出的绑定清单（导出弹窗用） */

  // ---- 模板 ----
  setView: (v: AppView) => void
  setCanvasMode: (m: CanvasMode) => void
  setActiveTemplate: (id: string) => void
  addTemplate: (name?: string) => string
  duplicateTemplate: (id: string) => void
  renameTemplate: (id: string, name: string) => void
  deleteTemplate: (id: string) => void
  setTemplateStatus: (id: string, status: ReportTemplate['status']) => void

  // ---- 选择 / 树展开 ----
  select: (id: string | null) => void
  toggleExpand: (id: string) => void
  expandAll: () => void
  collapseAll: () => void
  setDraggingId: (id: string | null) => void

  // ---- 节点操作 ----
  addNode: (type: NodeType, parentId?: string, index?: number, selectAfter?: boolean) => string
  moveNodeTo: (dragId: string, parentId: string, index: number) => void
  updateNodeProps: (id: string, patch: Partial<NodeProps>) => void
  setNodeBinding: (id: string, propKey: string, binding: NodeBindings[string] | null) => void
  setNodeConditions: (id: string, conds: DisplayCondition[]) => void
  toggleLock: (id: string) => void
  deleteNode: (id: string) => void
  duplicateNode: (id: string) => string | null
  copyNode: (id: string) => void
  pasteNode: () => string | null
  moveNodeSibling: (id: string, dir: -1 | 1) => void
  undo: () => void
  redo: () => void

  // ---- 专家数据 ----
  updateExpertData: (patch: Partial<ConsultationData>) => void
  updateExpertPath: (path: string, value: unknown) => void
  resetExpertData: () => void

  // ---- toast ----
  toast: (message: string, kind?: Toast['kind']) => void
  dismissToast: (id: string) => void

  // ---- 内部 ----
  _activeTemplate: () => ReportTemplate
  _commit: (producer: (nodes: ReportNode[]) => ReportNode[], opts?: { history?: boolean; touch?: boolean }) => void
}

const SEED_TEMPLATES = createSeedTemplates()

function cloneData<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

export const useBuilder = create<BuilderState>()(
  persist(
    (set, get) => {
      /** 取当前模板 */
      const activeTemplate = (): ReportTemplate => {
        const { templates, activeTemplateId } = get()
        return templates.find((t) => t.id === activeTemplateId) ?? templates[0]
      }

      /**
       * 统一提交：producer 基于当前模板节点返回新树。
       * history=true 时先把当前节点压入撤销栈。
       */
      const commit = (
        producer: (nodes: ReportNode[]) => ReportNode[],
        opts: { history?: boolean; touch?: boolean } = {},
      ) => {
        const tpl = activeTemplate()
        if (!tpl) return
        const { historyPast, historyFuture } = get()
        const past = opts.history === false ? historyPast : [...historyPast.slice(-49), cloneData(tpl.nodes)]
        const nextNodes = producer(tpl.nodes)
        const now = Date.now()
        set({
          historyPast: past,
          historyFuture: opts.history === false ? historyFuture : [],
          templates: get().templates.map((t) =>
            t.id === tpl.id ? { ...t, nodes: nextNodes, updatedAt: opts.touch === false ? t.updatedAt : now } : t,
          ),
        })
      }

      return {
        templates: SEED_TEMPLATES,
        activeTemplateId: SEED_TEMPLATES[0].id,
        expertData: cloneData(SAMPLE_DATA),

        view: 'builder',
        canvasMode: 'edit',
        selectedId: null,
        expandedIds: SEED_TEMPLATES[0].nodes.filter((n) => n.type === 'container').map((n) => n.id),
        clipboard: null,
        toasts: [],
        historyPast: [],
        historyFuture: [],
        draggingId: null,

        setView: (v) => set({ view: v }),
        setCanvasMode: (m) => set({ canvasMode: m }),

        setActiveTemplate: (id) => {
          const tpl = get().templates.find((t) => t.id === id)
          if (!tpl) return
          set({
            activeTemplateId: id,
            selectedId: null,
            historyPast: [],
            historyFuture: [],
            expandedIds: tpl.nodes.filter((n) => n.type === 'container').map((n) => n.id),
            canvasMode: 'edit',
          })
        },

        addTemplate: (name) => {
          const id = uid('tpl')
          const tpl: ReportTemplate = {
            id,
            name: name || `未命名模板 ${get().templates.length + 1}`,
            status: 'draft',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            nodes: (() => {
              const t = createNode('title')
              t.props.text = '病理会诊报告'
              const p = createNode('paragraph')
              p.props.text = '从左侧组件库拖入组件，开始编排报告模板。'
              const s = createNode('signature')
              return [t, p, s]
            })(),
          }
          set((s) => ({
            templates: [...s.templates, tpl],
            activeTemplateId: id,
            selectedId: null,
            historyPast: [],
            historyFuture: [],
            expandedIds: [],
          }))
          get().toast(`已创建模板「${tpl.name}」（草稿）`, 'success')
          return id
        },

        duplicateTemplate: (id) => {
          const src = get().templates.find((t) => t.id === id)
          if (!src) return
          const copy: ReportTemplate = {
            ...cloneData(src),
            id: uid('tpl'),
            name: `${src.name} 副本`,
            status: 'draft',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          }
          set((s) => ({ templates: [...s.templates, copy], activeTemplateId: copy.id, selectedId: null, historyPast: [], historyFuture: [] }))
          get().toast('模板已复制为草稿', 'success')
        },

        renameTemplate: (id, name) => {
          const trimmed = name.trim()
          if (!trimmed) return
          set((s) => ({ templates: s.templates.map((t) => (t.id === id ? { ...t, name: trimmed, updatedAt: Date.now() } : t)) }))
        },

        deleteTemplate: (id) => {
          const remain = get().templates.filter((t) => t.id !== id)
          if (remain.length === 0) {
            get().toast('至少需要保留一个模板', 'error')
            return
          }
          const nextActive = get().activeTemplateId === id ? remain[0].id : get().activeTemplateId
          set({
            templates: remain,
            activeTemplateId: nextActive,
            selectedId: null,
            historyPast: [],
            historyFuture: [],
          })
          get().toast('模板已删除', 'info')
        },

        setTemplateStatus: (id, status) => {
          set((s) => ({
            templates: s.templates.map((t) => (t.id === id ? { ...t, status, updatedAt: Date.now() } : t)),
          }))
          const tpl = get().templates.find((t) => t.id === id)
          get().toast(status === 'published' ? `「${tpl?.name}」已发布，专家端可套用` : `「${tpl?.name}」已撤回为草稿`, 'success')
        },

        select: (id) => set({ selectedId: id }),

        toggleExpand: (id) =>
          set((s) => ({
            expandedIds: s.expandedIds.includes(id) ? s.expandedIds.filter((x) => x !== id) : [...s.expandedIds, id],
          })),

        expandAll: () => {
          const ids: string[] = []
          const walk = (list: ReportNode[]) => list.forEach((n) => { if (n.children) { ids.push(n.id); walk(n.children) } })
          walk(activeTemplate().nodes)
          set({ expandedIds: ids })
        },

        collapseAll: () => set({ expandedIds: [] }),

        setDraggingId: (id) => set({ draggingId: id }),

        addNode: (type, parentId, index, selectAfter = true) => {
          const node = createNode(type)
          const targetParent = parentId ?? (() => {
            // 默认：若选中节点是容器则放入其末尾；否则根末尾
            const sel = get().selectedId
            if (sel) {
              const selNode = findNodeSafe(activeTemplate().nodes, sel)
              if (selNode?.type === 'container') return sel
            }
            return 'root'
          })()
          const idx = index ?? (targetParent === 'root' ? activeTemplate().nodes.length : (findNodeSafe(activeTemplate().nodes, targetParent)?.children?.length ?? 0))
          commit((nodes) => insertNode(nodes, targetParent, idx, node))
          if (selectAfter) set({ selectedId: node.id })
          if (targetParent !== 'root') {
            set((s) => (s.expandedIds.includes(targetParent) ? {} : { expandedIds: [...s.expandedIds, targetParent] }))
          }
          return node.id
        },

        moveNodeTo: (dragId, parentId, index) => {
          if (dragId === parentId) return
          commit((nodes) => treeMoveNode(nodes, dragId, parentId, index))
          set({ selectedId: dragId })
          if (parentId !== 'root') {
            set((s) => (s.expandedIds.includes(parentId) ? {} : { expandedIds: [...s.expandedIds, parentId] }))
          }
        },

        updateNodeProps: (id, patch) => {
          commit(
            (nodes) => updateNodeInTree(nodes, id, (n) => ({ ...n, props: { ...n.props, ...patch } })),
            { history: false },
          )
        },

        setNodeBinding: (id, propKey, binding) => {
          commit(
            (nodes) =>
              updateNodeInTree(nodes, id, (n) => {
                const bindings = { ...(n.bindings ?? {}) }
                if (binding == null) delete bindings[propKey]
                else bindings[propKey] = binding
                return { ...n, bindings }
              }),
            { history: false },
          )
        },

        setNodeConditions: (id, conds) => {
          commit((nodes) => updateNodeInTree(nodes, id, (n) => ({ ...n, visibleWhen: conds.length ? conds : undefined })))
        },

        toggleLock: (id) => {
          commit((nodes) => updateNodeInTree(nodes, id, (n) => ({ ...n, locked: !n.locked })))
          const n = findNodeSafe(activeTemplate().nodes, id)
          get().toast(n?.locked ? '节点已锁定，不可拖拽/删除' : '节点已解锁', 'info')
        },

        deleteNode: (id) => {
          const n = findNodeSafe(activeTemplate().nodes, id)
          if (n?.locked) {
            get().toast('节点已锁定，请先解锁', 'error')
            return
          }
          commit((nodes) => removeNodeFromTree(nodes, id).tree)
          if (get().selectedId === id) set({ selectedId: null })
          get().toast('节点已删除（可 Ctrl+Z 撤销）', 'info')
        },

        duplicateNode: (id) => {
          const src = findNodeSafe(activeTemplate().nodes, id)
          if (!src) return null
          const { node: copy } = cloneNodeWithNewIds(src)
          const sib = findSiblings(activeTemplate().nodes, id)
          const parentId = sib?.parent ? sib.parent.id : 'root'
          const index = sib ? sib.index + 1 : activeTemplate().nodes.length
          commit((nodes) => insertNode(nodes, parentId, index, copy))
          set({ selectedId: copy.id })
          get().toast('已复制节点', 'success')
          return copy.id
        },

        copyNode: (id) => {
          const src = findNodeSafe(activeTemplate().nodes, id)
          if (!src) return
          const { node: copy } = cloneNodeWithNewIds(src)
          set({ clipboard: copy })
          get().toast(`已复制「${componentLabel(src.type)}」`, 'success')
        },

        pasteNode: () => {
          const clip = get().clipboard
          if (!clip) {
            get().toast('剪贴板为空，请先复制节点', 'error')
            return null
          }
          const { node: copy } = cloneNodeWithNewIds(clip)
          const sel = get().selectedId
          let parentId = 'root'
          let index = activeTemplate().nodes.length
          if (sel) {
            const selNode = findNodeSafe(activeTemplate().nodes, sel)
            if (selNode?.type === 'container') {
              parentId = sel
              index = selNode.children?.length ?? 0
            } else {
              const sib = findSiblings(activeTemplate().nodes, sel)
              if (sib) {
                parentId = sib.parent ? sib.parent.id : 'root'
                index = sib.index + 1
              }
            }
          }
          commit((nodes) => insertNode(nodes, parentId, index, copy))
          set({ selectedId: copy.id })
          if (parentId !== 'root') set((s) => (s.expandedIds.includes(parentId) ? {} : { expandedIds: [...s.expandedIds, parentId] }))
          get().toast('已粘贴节点', 'success')
          return copy.id
        },

        moveNodeSibling: (id, dir) => {
          const sib = findSiblings(activeTemplate().nodes, id)
          if (!sib) return
          const target = sib.index + dir
          if (target < 0 || target >= sib.list.length) {
            get().toast(dir < 0 ? '已是同层第一个节点' : '已是同层最后一个节点', 'info')
            return
          }
          commit((nodes) => treeMoveNode(nodes, id, sib.parent ? sib.parent.id : 'root', target))
        },

        undo: () => {
          const { historyPast, historyFuture } = get()
          if (historyPast.length === 0) return
          const tpl = activeTemplate()
          const prev = historyPast[historyPast.length - 1]
          set({
            historyPast: historyPast.slice(0, -1),
            historyFuture: [...historyFuture, cloneData(tpl.nodes)],
            templates: get().templates.map((t) => (t.id === tpl.id ? { ...t, nodes: prev, updatedAt: Date.now() } : t)),
            selectedId: null,
          })
        },

        redo: () => {
          const { historyPast, historyFuture } = get()
          if (historyFuture.length === 0) return
          const tpl = activeTemplate()
          const next = historyFuture[historyFuture.length - 1]
          set({
            historyFuture: historyFuture.slice(0, -1),
            historyPast: [...historyPast, cloneData(tpl.nodes)],
            templates: get().templates.map((t) => (t.id === tpl.id ? { ...t, nodes: next, updatedAt: Date.now() } : t)),
            selectedId: null,
          })
        },

        updateExpertData: (patch) => set((s) => ({ expertData: { ...s.expertData, ...patch } })),

        updateExpertPath: (path, value) => {
          set((s) => {
            const data = cloneData(s.expertData) as Record<string, unknown>
            const keys = path.split('.')
            let cur = data
            for (let i = 0; i < keys.length - 1; i++) {
              cur[keys[i]] = cur[keys[i]] && typeof cur[keys[i]] === 'object' ? cur[keys[i]] : {}
              cur = cur[keys[i]] as Record<string, unknown>
            }
            cur[keys[keys.length - 1]] = value
            return { expertData: data as ConsultationData }
          })
        },

        resetExpertData: () => {
          set({ expertData: cloneData(SAMPLE_DATA) })
          get().toast('已恢复示例会诊数据', 'info')
        },

        toast: (message, kind = 'success') => {
          const id = uid('toast')
          set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, kind }] }))
          setTimeout(() => get().dismissToast(id), 2800)
        },

        dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

        _activeTemplate: activeTemplate,
        _commit: commit,
      }
    },
    {
      name: 'pathology-report-builder-v1',
      partialize: (s) => ({
        templates: s.templates,
        activeTemplateId: s.activeTemplateId,
        expertData: s.expertData,
        expandedIds: s.expandedIds,
      }),
      onRehydrateStorage: () => (state) => {
        // 兼容：若本地存档里没有模板（极端情况），写入种子
        if (state && (!state.templates || state.templates.length === 0)) {
          state.templates = createSeedTemplates()
          state.activeTemplateId = state.templates[0].id
        }
      },
    },
  ),
)

function findNodeSafe(nodes: ReportNode[], id: string): ReportNode | null {
  for (const n of nodes) {
    if (n.id === id) return n
    if (n.children) {
      const f = findNodeSafe(n.children, id)
      if (f) return f
    }
  }
  return null
}

export function componentLabel(type: NodeType): string {
  const map: Record<NodeType, string> = {
    container: '容器',
    title: '标题',
    paragraph: '段落',
    diagnosis: '诊断结论',
    'ihc-table': '免疫组化表格',
    'image-grid': '切片图片网格',
    signature: '签名块',
  }
  return map[type]
}

export { countNodes }
