// ============ 核心数据模型 ============

/** 组件类型：六类基础组件 + 容器 */
export type NodeType =
  | 'container'
  | 'title'
  | 'paragraph'
  | 'diagnosis'
  | 'ihc-table'
  | 'image-grid'
  | 'signature'

/** 显示条件运算符 */
export type ConditionOp =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notContains'
  | 'gt'
  | 'lt'
  | 'exists'
  | 'empty'

export interface DisplayCondition {
  id: string
  /** 会诊单字段路径，如 patient.name / ihcResults */
  field: string
  op: ConditionOp
  /** 比较值（exists / empty 时忽略） */
  value: string
}

/**
 * 属性绑定：组件属性 key -> 会诊单字段路径。
 * 文本类属性可带 format，用 {value} 占位，例如 "会诊编号：{value}"。
 */
export type BindingValue = string | { path: string; format?: string }
export type NodeBindings = Record<string, BindingValue>

/** 切片图片 */
export interface SlideImage {
  url: string
  caption: string
  magnification?: string
}

/** 免疫组化行 */
export interface IhcRow {
  marker: string
  result: string
  location: string
  intensity: string
}

/** 组件属性（各类型共用一个宽松结构，面板按类型渲染对应控件） */
export interface NodeProps {
  // 通用文本 / 样式
  text?: string
  label?: string
  caption?: string
  fontSize?: number
  fontWeight?: number
  align?: 'left' | 'center' | 'right' | 'justify'
  lineHeight?: number
  color?: string
  // 间距（px，作用于节点外壳上下外边距）
  marginTop?: number
  marginBottom?: number
  // 容器 / 网格
  columns?: number
  gap?: number
  padding?: number
  bg?: string
  radius?: number
  // 表格
  rows?: IhcRow[]
  // 图片网格
  images?: SlideImage[]
  // 签名
  showSignatureImage?: boolean
  [key: string]: unknown
}

/** 画布节点（树形） */
export interface ReportNode {
  id: string
  type: NodeType
  props: NodeProps
  bindings?: NodeBindings
  visibleWhen?: DisplayCondition[]
  locked?: boolean
  children?: ReportNode[]
}

/** 模板状态：草稿 / 已发布 */
export type TemplateStatus = 'draft' | 'published'

export interface ReportTemplate {
  id: string
  name: string
  status: TemplateStatus
  createdAt: number
  updatedAt: number
  nodes: ReportNode[]
}

/** 会诊单数据（字段清单对应的真实数据结构） */
export interface ConsultationData {
  consultNo: string
  hospital: string
  department: string
  applyDate: string
  pathologyNo: string
  clinicalDiagnosis: string
  patient: {
    name: string
    gender: string
    age: number
  }
  specimen: {
    name: string
    site: string
  }
  doctor: {
    name: string
    title: string
  }
  diagnosis: {
    conclusion: string
    advice: string
  }
  ihcResults: IhcRow[]
  slides: SlideImage[]
  molecular: {
    status: string
    conclusion: string
  }
  pathologist: {
    name: string
    title: string
    date: string
    signature: string
  }
  disclaimer: string
  [key: string]: unknown
}

/** 字段清单定义 */
export interface FieldDef {
  path: string
  label: string
  type: 'string' | 'number' | 'table' | 'images' | 'text'
  group: string
}

/** 拖拽载荷 */
export type DragPayload =
  | { kind: 'library'; type: NodeType }
  | { kind: 'node'; id: string }

/** 落位目标 */
export interface DropTarget {
  /** 父节点 id；'root' 表示画布根 */
  parentId: string
  /** 在父级 children 中的插入索引 */
  index: number
  /** before/after：相对锚点节点；inside：落入容器中部 */
  mode: 'before' | 'after' | 'inside'
  /** 锚点节点 id（inside 时为容器 id） */
  anchorId: string
}

/** 参考线 */
export interface GuideLine {
  orientation: 'v' | 'h'
  /** 相对纸张覆盖层的坐标 */
  pos: number
  start: number
  end: number
  label?: string
  snapped?: boolean
}

export interface DimensionBadge {
  x: number
  y: number
  text: string
  orientation: 'v' | 'h'
}

export interface DropState {
  target: DropTarget
  /** 需要高亮嵌套的容器 id */
  insideId: string | null
  /** 插入线几何（相对纸张） */
  line: { x1: number; x2: number; y: number }
  guides: GuideLine[]
  dimensions: DimensionBadge[]
  /** 幽灵拖拽框 */
  ghost: { x: number; y: number; w: number; h: number; offsetX: number; offsetY: number }
  invalid: boolean
}

export type AppView = 'builder' | 'expert'
export type CanvasMode = 'edit' | 'preview'
