/**
 * 纯逻辑冒烟测试（Node 直接运行，不依赖浏览器/Svelte 编译）：
 *   node scripts/smoke.mjs
 * 覆盖：公式引擎、依赖提取、TSV 解析/序列化、输入校验、列字母、种子数据。
 */
import assert from 'node:assert/strict';
import { evaluateFormula, extractDeps } from '../src/lib/ledger/formula.js';
import { parseTSV, matrixToTSV } from '../src/lib/ledger/io.js';
import { coerceValue, daySerial, loanStatus } from '../src/lib/ledger/format.js';
import { colLetter } from '../src/lib/ledger/schema.js';
import { generateRows } from '../src/lib/ledger/seed.js';

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('公式引擎');
check('染色片数 * 单价 = 100', () => {
  const r = evaluateFormula('stainCount * unitPrice', { stainCount: 4, unitPrice: 25 });
  assert.equal(r.value, 100);
});
check('括号与优先级', () => {
  const r = evaluateFormula('(stainCount + 1) * unitPrice', { stainCount: 3, unitPrice: 10 });
  assert.equal(r.value, 40);
});
check('除零安全返回 0', () => {
  const r = evaluateFormula('a / b', { a: 1, b: 0 });
  assert.equal(r.value, 0);
});
check('LOAN_DAYS 按历史累计', () => {
  const row = {
    borrowDate: '2026-01-01',
    returnDate: '2026-01-10',
    history: [
      { borrowDate: '2025-01-01', returnDate: '2025-01-11' }, // 10 天
      { borrowDate: '2026-01-01', returnDate: '2026-01-10' } // 9 天
    ]
  };
  const r = evaluateFormula('LOAN_DAYS()', row);
  assert.equal(r.value, 19);
});
check('DAYS 日期字段', () => {
  const r = evaluateFormula('DAYS(borrowDate, returnDate)', {
    borrowDate: '2026-03-01',
    returnDate: '2026-03-11'
  });
  assert.equal(r.value, 10);
});
check('ROUND/SUM', () => {
  assert.equal(evaluateFormula('ROUND(x / 3, 2)', { x: 10 }).value, 3.33);
  assert.equal(evaluateFormula('SUM(a, b, 3)', { a: 1, b: 2 }).value, 6);
});
check('依赖提取', () => {
  assert.deepEqual(extractDeps('stainCount * unitPrice').sort(), ['stainCount', 'unitPrice']);
});
check('错误公式返回 error 而不抛', () => {
  const r = evaluateFormula('a *', {});
  assert.ok(r.error);
});

console.log('TSV');
check('往返简单矩阵', () => {
  const m = [
    ['QP1', '张三', '120'],
    ['QP2', '李四', ''],
    ['QP3', '含\t制表', 'x']
  ];
  const tsv = matrixToTSV(m);
  const back = parseTSV(tsv);
  assert.equal(back[0][0], 'QP1');
  assert.equal(back[2][1], '含\t制表');
  assert.equal(back[1][2], '');
});
check('解析 CRLF 与引号转义', () => {
  const m = parseTSV('a\tb\r\n"x""y"\tz\n');
  assert.deepEqual(m, [
    ['a', 'b'],
    ['x"y', 'z']
  ]);
});

console.log('校验/格式化');
check('数字 coerce 千分位', () => {
  assert.deepEqual(coerceValue({ type: 'number', decimals: 2 }, '1,234.5'), { ok: true, value: 1234.5 });
  assert.equal(coerceValue({ type: 'number' }, 'abc').ok, false);
});
check('日期兼容 2026/1/5 并归一', () => {
  const r = coerceValue({ type: 'date' }, '2026/1/5');
  assert.equal(r.value, '2026-01-05');
});
check('非法日期拒绝', () => {
  assert.equal(coerceValue({ type: 'date' }, '2026-13-40').ok, false);
});
check('daySerial 一致性', () => {
  assert.equal(daySerial('2026-01-02') - daySerial('2026-01-01'), 1);
});
check('loanStatus 三态', () => {
  const now = new Date(2026, 11, 3); // 固定基准 2026-12-03
  assert.equal(loanStatus({ returnDate: '2026-01-01', dueDate: '2025-01-01' }, now), 'returned');
  assert.equal(loanStatus({ borrowDate: '2026-10-01', dueDate: '2026-12-31' }, now), 'borrowing');
  assert.equal(loanStatus({ borrowDate: '2026-01-01', dueDate: '2026-02-01' }, now), 'overdue');
});
check('列字母（行号占 A）', () => {
  assert.equal(colLetter(0), 'B');
  assert.equal(colLetter(15), 'Q');
});

console.log('种子数据');
const rows = await generateRows(60, () => {});
check('生成 60 行且 id/切片号唯一', () => {
  assert.equal(rows.length, 60);
  const ids = new Set(rows.map((r) => r.id));
  const slides = new Set(rows.map((r) => r.slideNo));
  assert.equal(ids.size, 60);
  assert.equal(slides.size, 60);
});
check('每行公式依赖字段齐备且历史为数组', () => {
  for (const r of rows) {
    assert.ok(typeof r.stainCount === 'number');
    assert.ok(typeof r.unitPrice === 'number');
    assert.ok(Array.isArray(r.history) && r.history.length >= 1);
    assert.ok(Array.isArray(r.comments));
    const fee = evaluateFormula('stainCount * unitPrice', r).value;
    assert.ok(fee > 0);
  }
});

console.log(`\n${passed} 项检查通过${process.exitCode ? '，但存在失败' : ''}`);
