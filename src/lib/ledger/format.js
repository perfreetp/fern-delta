/**
 * 显示格式化与粘贴输入校验（纯函数，可在 Node 冒烟测试中复用）。
 */
import { STATUS_LABEL } from './schema.js';

const DAY_MS = 86400000;

/** Date -> YYYY-MM-DD（本地时区） */
export function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DD / YYYY/M/D / YYYY.M.D -> 当天 0 点的毫秒数；无效或空返回 null */
export function daySerial(s) {
  if (s === null || s === undefined || s === '') return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const m = String(s).trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!m) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : Math.round(t / DAY_MS);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return Math.round(dt.getTime() / DAY_MS);
}

/** 今天的日序号 */
export function todaySerial(now = new Date()) {
  return Math.round(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / DAY_MS);
}

/** 行的借阅状态：returned / overdue / borrowing */
export function loanStatus(row, now = new Date()) {
  if (row?.returnDate) return 'returned';
  const due = daySerial(row?.dueDate);
  if (due !== null && due < todaySerial(now)) return 'overdue';
  return 'borrowing';
}

export function statusLabel(row, now) {
  return STATUS_LABEL[loanStatus(row, now)] || '';
}

/** 数字显示（千分位 + 精度） */
export function formatNumber(v, decimals) {
  if (v === null || v === undefined || v === '') return '';
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  const d = decimals ?? 2;
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: d
  });
}

/**
 * 单元格用于界面展示的文本。
 * @param {object} col 列定义
 * @param {*} value 已解析的值（公式列传入计算结果）
 * @param {object} [row] 行（状态列需要）
 */
export function formatDisplay(col, value, row) {
  if (col.type === 'status') return statusLabel(row);
  if (value === null || value === undefined || value === '') return '';
  if (col.type === 'number' || col.type === 'formula') return formatNumber(value, col.decimals ?? 2);
  return String(value);
}

/** 编辑框初始草稿（原始值） */
export function rawDraft(col, value) {
  if (value === null || value === undefined) return '';
  if (col.type === 'number') return String(value);
  return String(value);
}

/**
 * 把粘贴/键入的文本按列类型转换为存储值。
 * @returns {{ok:true,value:*} | {ok:false,error:string}}
 */
export function coerceValue(col, text) {
  const raw = String(text ?? '').trim();
  if (col.type === 'text') return { ok: true, value: raw };
  if (col.type === 'number') {
    if (raw === '') return { ok: true, value: null };
    const n = Number(raw.replace(/[,，\s]/g, ''));
    if (!Number.isFinite(n)) return { ok: false, error: `“${raw}”不是有效数字` };
    return { ok: true, value: col.decimals === 0 ? Math.round(n) : n };
  }
  if (col.type === 'date') {
    if (raw === '') return { ok: true, value: null };
    const serial = daySerial(raw);
    if (serial === null) return { ok: false, error: `“${raw}”不是有效日期(YYYY-MM-DD)` };
    // 还原为标准 ISO
    const dt = new Date(serial * DAY_MS);
    return { ok: true, value: toISODate(dt) };
  }
  return { ok: true, value: raw };
}

/** 格式化时间戳用于批注/历史 */
export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

/** 天数差（用于历史记录展示） */
export function daysBetween(a, b) {
  const sa = daySerial(a);
  const sb = daySerial(b);
  if (sa === null || sb === null) return null;
  return sb - sa;
}
