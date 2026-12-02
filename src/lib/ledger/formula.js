/**
 * 轻量公式引擎：支持
 *  - 四则运算 + 括号 + 一元负号： stainCount * unitPrice
 *  - 函数：LOAN_DAYS()  按行内借阅历史累计借出天数
 *          DAYS(dateA, dateB) 两个日期字段/字面量相差天数
 *          SUM(a, b, ...) / ROUND(x, n)
 *  - 字段引用即列 key（标识符），日期字段按日序号参与运算
 *
 * 依赖提取用于“依赖变更时只重算受影响行”：
 * 每一行的公式结果按 (rowId, colKey) 缓存；某字段变化时，
 * 仅当该字段出现在公式依赖中才让对应公式缓存失效。
 */
import { daySerial, todaySerial } from './format.js';

const FUNCTIONS = new Set(['LOAN_DAYS', 'DAYS', 'SUM', 'ROUND', 'IF']);

/* ---------------- 词法 ---------------- */

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const s = String(src);
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if ('+-*/(),'.includes(ch)) {
      tokens.push({ t: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      const num = Number(raw);
      if (!Number.isFinite(num)) throw new Error(`公式中的数字无效: ${raw}`);
      tokens.push({ t: 'num', v: num });
      i = j;
      continue;
    }
    if (/[A-Za-z_一-龥]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_一-龥]/.test(s[j])) j++;
      tokens.push({ t: 'id', v: s.slice(i, j) });
      i = j;
      continue;
    }
    throw new Error(`公式含无法识别的字符: ${ch}`);
  }
  tokens.push({ t: 'eof' });
  return tokens;
}

/* ---------------- 语法（递归下降） ----------------
 * expr   := term (('+'|'-') term)*
 * term   := factor (('*'|'/') factor)*
 * factor := ('-'|'+') factor | primary
 * primary:= number | call | IDENT | '(' expr ')'
 */

function parse(src) {
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p];
  const next = () => tokens[ p++ ];
  const expect = (t) => {
    const tk = next();
    if (tk.t !== t) throw new Error(`公式语法错误：期望 ${t}，实际 ${tk.t}`);
    return tk;
  };

  function expr() {
    let node = term();
    while (peek().t === '+' || peek().t === '-') {
      const op = next().t;
      node = { k: 'bin', op, a: node, b: term() };
    }
    return node;
  }
  function term() {
    let node = factor();
    while (peek().t === '*' || peek().t === '/') {
      const op = next().t;
      node = { k: 'bin', op, a: node, b: factor() };
    }
    return node;
  }
  function factor() {
    const tk = peek();
    if (tk.t === '-' || tk.t === '+') {
      next();
      return { k: 'un', op: tk.t, a: factor() };
    }
    return primary();
  }
  function primary() {
    const tk = peek();
    if (tk.t === 'num') {
      next();
      return { k: 'num', v: tk.v };
    }
    if (tk.t === '(') {
      next();
      const node = expr();
      expect(')');
      return node;
    }
    if (tk.t === 'id') {
      next();
      const name = tk.v;
      if (peek().t === '(') {
        next();
        const args = [];
        if (peek().t !== ')') {
          args.push(expr());
          while (peek().t === ',') {
            next();
            args.push(expr());
          }
        }
        expect(')');
        return { k: 'call', name: name.toUpperCase(), args };
      }
      return { k: 'ref', name };
    }
    throw new Error('公式语法错误：意外的表达式结尾');
  }

  const ast = expr();
  if (peek().t !== 'eof') throw new Error('公式语法错误：存在多余内容');
  return ast;
}

/** 提取公式引用的字段 key（函数名不计；LOAN_DAYS 无字段依赖，依赖行历史） */
export function extractDeps(formula) {
  const ast = parse(formula);
  const deps = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.k === 'ref') deps.add(node.name);
    else if (node.k === 'bin') {
      walk(node.a);
      walk(node.b);
    } else if (node.k === 'un') walk(node.a);
    else if (node.k === 'call') node.args.forEach(walk);
  };
  walk(ast);
  return [...deps];
}

/* ---------------- 求值 ---------------- */

function loanDaysFromHistory(row) {
  // 累计借出天数：优先用借阅历史；没有历史时回退到本行 借出->归还/今天
  const hist = Array.isArray(row.history) ? row.history : [];
  let total = 0;
  let found = false;
  for (const h of hist) {
    const start = daySerial(h.borrowDate ?? h.startDate);
    if (start === null) continue;
    const end = daySerial(h.returnDate ?? h.endDate);
    const finish = end === null ? todaySerial() : end;
    if (finish >= start) {
      total += finish - start;
      found = true;
    }
  }
  if (!found) {
    const start = daySerial(row.borrowDate);
    if (start !== null) {
      const end = daySerial(row.returnDate);
      const finish = end === null ? todaySerial() : end;
      if (finish >= start) total += finish - start;
    }
  }
  return total;
}

function evalAst(node, row, ctx) {
  switch (node.k) {
    case 'num':
      return node.v;
    case 'ref': {
      if (node.name in row) {
        const v = row[node.name];
        if (typeof v === 'number') return v;
        if (v === null || v === undefined || v === '') return 0;
        // 日期字段：转日序号，便于 DAYS / 算术
        const serial = daySerial(v);
        if (serial !== null) return serial;
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      }
      // 允许上下文中的常量
      if (ctx && node.name in ctx) return ctx[node.name];
      return 0;
    }
    case 'un': {
      const v = evalAst(node.a, row, ctx);
      return node.op === '-' ? -v : v;
    }
    case 'bin': {
      const a = evalAst(node.a, row, ctx);
      const b = evalAst(node.b, row, ctx);
      switch (node.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? 0 : a / b;
      }
      return 0;
    }
    case 'call': {
      const args = node.args.map((a) => evalAst(a, row, ctx));
      switch (node.name) {
        case 'LOAN_DAYS':
          return loanDaysFromHistory(row);
        case 'DAYS': {
          // 参数可能是日期字符串(经 ref 已转序号)或数字
          const [a, b] = args;
          const end = b === undefined || b === null || b === 0 ? todaySerial() : b;
          return Math.max(0, end - (a ?? 0));
        }
        case 'SUM':
          return args.reduce((s, v) => s + (Number(v) || 0), 0);
        case 'ROUND': {
          const [x, n = 0] = args;
          const f = 10 ** (n || 0);
          return Math.round((Number(x) || 0) * f) / f;
        }
        case 'IF': {
          const [cond, yes, no] = args;
          return cond ? yes : no;
        }
        default:
          return 0;
      }
    }
    default:
      return 0;
  }
}

/**
 * 计算一个公式。
 * @returns {{value:number, error?:string}}
 */
export function evaluateFormula(formula, row, ctx = {}) {
  try {
    const ast = parse(formula);
    const value = evalAst(ast, row, ctx);
    if (!Number.isFinite(value)) return { value: 0, error: '结果非数值' };
    return { value };
  } catch (err) {
    return { value: 0, error: err.message };
  }
}

/** 公式列 -> 依赖字段映射（模块级缓存，schema 不变时只解析一次） */
const depCache = new Map();
export function formulaDeps(col) {
  if (depCache.has(col.key)) return depCache.get(col.key);
  let deps = [];
  if (col.type === 'formula' && col.formula) {
    try {
      deps = extractDeps(col.formula).filter((d) => FUNCTIONS.has(d.toUpperCase()) === false);
    } catch {
      deps = [];
    }
  }
  depCache.set(col.key, deps);
  return deps;
}
