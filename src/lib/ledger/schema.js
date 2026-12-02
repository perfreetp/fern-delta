/**
 * 台账列模式定义。
 * - type: text | number | date | formula | status
 * - locked: 默认冻结(锁定)到左侧冻结区
 * - editable: 资料室角色下是否可直接编辑（公式列/状态列不可）
 * - formula: 公式表达式，由 formula.js 解析
 */

export const ROW_NO_WIDTH = 58; // 行号列宽（常驻、冻结）
export const ROW_HEIGHT = 34; // 固定行高 => 虚拟滚动数学精确
export const HEADER_HEIGHT = 42;
export const OVERSCAN = 10; // 视口上下额外渲染行数

export const ROLE_ARCHIVIST = 'archivist'; // 资料室：全表可改
export const ROLE_EXPERT = 'expert'; // 会诊专家：只读 + 批注

export const ROLE_LABEL = {
  archivist: '资料室',
  expert: '会诊专家'
};

// 状态筛选
export const STATUS_ALL = 'all';
export const STATUS_BORROWING = 'borrowing'; // 在借未还
export const STATUS_RETURNED = 'returned'; // 已归还
export const STATUS_OVERDUE = 'overdue'; // 逾期未还

export const STATUS_LABEL = {
  borrowing: '在借',
  returned: '已还',
  overdue: '逾期'
};

export const COLUMNS = [
  {
    key: 'slideNo',
    title: '切片号',
    width: 158,
    minWidth: 120,
    maxWidth: 320,
    type: 'text',
    editable: true,
    locked: true,
    required: true,
    align: 'left',
    searchable: true
  },
  {
    key: 'pathologyNo',
    title: '病理号',
    width: 132,
    minWidth: 100,
    maxWidth: 280,
    type: 'text',
    editable: true,
    locked: false,
    align: 'left',
    searchable: true
  },
  {
    key: 'patientName',
    title: '患者姓名',
    width: 96,
    minWidth: 72,
    maxWidth: 200,
    type: 'text',
    editable: true,
    align: 'left',
    searchable: true
  },
  {
    key: 'sex',
    title: '性别',
    width: 60,
    minWidth: 52,
    maxWidth: 100,
    type: 'text',
    editable: true,
    align: 'center'
  },
  {
    key: 'age',
    title: '年龄',
    width: 64,
    minWidth: 52,
    maxWidth: 100,
    type: 'number',
    editable: true,
    align: 'right',
    decimals: 0
  },
  {
    key: 'department',
    title: '送检科室',
    width: 132,
    minWidth: 96,
    maxWidth: 240,
    type: 'text',
    editable: true,
    align: 'left',
    searchable: true
  },
  {
    key: 'specimenType',
    title: '标本类型',
    width: 124,
    minWidth: 96,
    maxWidth: 240,
    type: 'text',
    editable: true,
    align: 'left'
  },
  {
    key: 'diagnosis',
    title: '病理诊断',
    width: 268,
    minWidth: 140,
    maxWidth: 520,
    type: 'text',
    editable: true,
    align: 'left',
    searchable: true
  },
  {
    key: 'stainCount',
    title: '染色片数',
    width: 92,
    minWidth: 76,
    maxWidth: 160,
    type: 'number',
    editable: true,
    align: 'right',
    decimals: 0
  },
  {
    key: 'unitPrice',
    title: '单片单价(元)',
    width: 112,
    minWidth: 92,
    maxWidth: 200,
    type: 'number',
    editable: true,
    align: 'right',
    decimals: 2
  },
  {
    key: 'stainFee',
    title: '染色费(元)',
    width: 112,
    minWidth: 96,
    maxWidth: 200,
    type: 'formula',
    editable: false,
    formula: 'stainCount * unitPrice',
    formulaLabel: '染色片数 × 单片单价',
    align: 'right',
    decimals: 2
  },
  {
    key: 'borrowDate',
    title: '借出日期',
    width: 112,
    minWidth: 100,
    maxWidth: 180,
    type: 'date',
    editable: true,
    align: 'center'
  },
  {
    key: 'dueDate',
    title: '应还日期',
    width: 112,
    minWidth: 100,
    maxWidth: 180,
    type: 'date',
    editable: true,
    align: 'center'
  },
  {
    key: 'returnDate',
    title: '归还日期',
    width: 112,
    minWidth: 100,
    maxWidth: 180,
    type: 'date',
    editable: true,
    align: 'center'
  },
  {
    key: 'loanDays',
    title: '累计借出天数',
    width: 124,
    minWidth: 104,
    maxWidth: 200,
    type: 'formula',
    editable: false,
    formula: 'LOAN_DAYS()',
    formulaLabel: '按借阅历史累计 (归还日-借出日)',
    align: 'right',
    decimals: 0
  },
  {
    key: 'status',
    title: '状态',
    width: 92,
    minWidth: 80,
    maxWidth: 140,
    type: 'status',
    editable: false,
    align: 'center'
  },
  {
    key: 'remark',
    title: '备注',
    width: 180,
    minWidth: 120,
    maxWidth: 420,
    type: 'text',
    editable: true,
    align: 'left'
  }
];

export const SCHEMA_BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]));

/** 搜索覆盖的字段 */
export const SEARCH_KEYS = COLUMNS.filter((c) => c.searchable).map((c) => c.key);

/** 生成 Excel 风格列字母（行号列占 A，数据列从 B 开始） */
export function colLetter(dataColIndex) {
  // dataColIndex 0 => B（A 是行号列）
  let n = dataColIndex + 2;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
