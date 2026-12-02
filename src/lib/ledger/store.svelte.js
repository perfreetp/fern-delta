/**
 * 台账全局数据 Store（Svelte 5 runes 单例）。
 *
 * 性能要点：
 *  - 10 万行原始数据放在普通数组 rows 中（不做深度 $state 代理），
 *    只通过 dataVersion($state) 通知可见区域重绘；
 *  - 公式结果按 行×公式列 惰性缓存，字段变更时按依赖只失效“受影响行”的缓存；
 *  - 持久化按脏行增量写入 IndexedDB，防抖合并；
 *  - 筛选结果 filteredRows 为普通数组，筛选/数据变更时整体替换并 bump filterVersion。
 */
import { COLUMNS, SCHEMA_BY_KEY, ROLE_ARCHIVIST, ROLE_EXPERT, STATUS_ALL } from './schema.js';
import { evaluateFormula, formulaDeps } from './formula.js';
import { formatDisplay, loanStatus, statusLabel } from './format.js';
import * as db from './db.js';
import { generateRows } from './seed.js';
import { downloadJSON, downloadText, toCSV, timestampName } from './io.js';
import { history as historyInstance } from './history.svelte.js';

const SEARCH_KEYS = COLUMNS.filter((c) => c.searchable).map((c) => c.key);
const SAVE_DEBOUNCE_MS = 450;
const COL_META_DEBOUNCE_MS = 300;

class LedgerStore {
  /* ---------- 加载状态 ---------- */
  ready = $state(false);
  loading = $state(false);
  busy = $state(false);
  busyLabel = $state('');
  loadProgress = $state(0);
  loadPhase = $state('');
  saveState = $state('idle'); // idle | saving | saved | error
  lastSavedAt = $state(null);

  /* ---------- 角色 ---------- */
  role = $state(typeof localStorage !== 'undefined' ? localStorage.getItem('sl-role') || ROLE_ARCHIVIST : ROLE_ARCHIVIST);
  expertName = $state(
    typeof localStorage !== 'undefined' ? localStorage.getItem('sl-expert-name') || '会诊专家' : '会诊专家'
  );

  /* ---------- 列运行时配置（深度响应式，数量小） ---------- */
  columns = $state(COLUMNS.map((c) => ({ ...c, width: c.width, hidden: false, locked: !!c.locked })));

  /* ---------- 筛选 ---------- */
  query = $state('');
  statusFilter = $state(STATUS_ALL);
  filterVersion = $state(0);

  /* ---------- 数据版本（行是普通对象，靠它触发可见单元格重绘） ---------- */
  dataVersion = $state(0);
  /** 全库行数（导入/重置/初始化时更新，供状态栏等响应式读取） */
  totalCount = $state(0);

  /** @type {Array<object>} 全量行（普通数组，非响应式代理） */
  rows = [];
  /** @type {Array<object>} 当前筛选后的行（普通数组） */
  filteredRows = [];
  /** id -> row 索引/对象，便于命令按 id 定位 */
  rowIndex = new Map();

  /** 公式缓存 key: `${rowId}|${colKey}` -> number */
  formulaCache = new Map();

  /** 待持久化脏行 id */
  dirtyIds = new Set();
  saveTimer = null;
  colMetaTimer = null;
  initPromise = null;

  /* ================= 初始化 ================= */

  init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._init();
    return this.initPromise;
  }

  async _init() {
    this.loading = true;
    this.loadPhase = '正在打开本地数据库…';
    this.loadProgress = 0.05;
    try {
      await db.openDB();
      const count = await db.countRows();
      if (count === 0) {
        this.loadPhase = '正在生成 100,000 行示例台账…';
        const rows = await generateRows(100000, (done, total) => {
          this.loadProgress = 0.05 + (done / total) * 0.55;
          this.loadPhase = `正在生成示例数据 ${done.toLocaleString()} / ${total.toLocaleString()}`;
        });
        this.rows = rows;
        this._buildIndex();
        this.loadPhase = '正在写入浏览器本地数据库…';
        const CHUNK = 2000;
        for (let i = 0; i < rows.length; i += CHUNK) {
          await db.putRows(rows.slice(i, i + CHUNK));
          this.loadProgress = 0.6 + ((i + CHUNK) / rows.length) * 0.35;
        }
        this.loadProgress = 0.97;
      } else {
        this.loadPhase = '正在读取本地台账…';
        const rows = await db.getAllRows();
        this.rows = rows;
        this._buildIndex();
        this.loadProgress = 0.9;
      }

      // 恢复列配置
      const colMeta = await db.getMeta('columns', null);
      if (Array.isArray(colMeta)) this._applyColumnMeta(colMeta);
      const savedRole = await db.getMeta('role', null);
      if (savedRole === ROLE_ARCHIVIST || savedRole === ROLE_EXPERT) this.setRole(savedRole, { persist: false });

      this.totalCount = this.rows.length;
      this.applyFilter();
      this.ready = true;
      this.loading = false;
      this.loadProgress = 1;
      this._bindUnloadFlush();
      return true;
    } catch (err) {
      console.error('[ledger] init failed', err);
      this.loadPhase = `初始化失败：${err.message || err}`;
      this.loading = false;
      this.ready = true; // 允许界面出现，错误可在操作时暴露
      // 兜底：内存中生成数据，保证 UI 可用
      if (this.rows.length === 0) {
        const rows = await generateRows(2000, () => {});
        this.rows = rows;
        this._buildIndex();
        this.totalCount = rows.length;
        this.applyFilter();
      }
      return false;
    }
  }

  _buildIndex() {
    this.rowIndex = new Map();
    for (const r of this.rows) this.rowIndex.set(r.id, r);
  }

  _bindUnloadFlush() {
    if (typeof window === 'undefined' || this._unloadBound) return;
    this._unloadBound = true;
    const flush = () => {
      // 尽力同步触发；IDB 事务在页面卸载时通常仍会完成
      this.flushSave();
    };
    window.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('beforeunload', flush);
  }

  /* ================= 角色 ================= */

  setRole(role, { persist = true } = {}) {
    this.role = role;
    if (typeof localStorage !== 'undefined') localStorage.setItem('sl-role', role);
    if (persist) db.setMeta('role', role).catch(() => {});
  }

  setExpertName(name) {
    this.expertName = name || '会诊专家';
    if (typeof localStorage !== 'undefined') localStorage.setItem('sl-expert-name', this.expertName);
  }

  get isArchivist() {
    return this.role === ROLE_ARCHIVIST;
  }

  /* ================= 列配置 ================= */

  columnTitle(key) {
    return this.columns.find((c) => c.key === key)?.title || key;
  }

  /** 当前可见列（未隐藏），顺序即表格列顺序 */
  get visibleColumns() {
    return this.columns.filter((c) => !c.hidden);
  }

  /**
   * 网格实际列顺序：被“锁定/冻结”的列排在最前（与行号列组成连续冻结区），
   * 其余列保持 schema 相对顺序。CSS sticky 偏移据此计算。
   */
  get gridColumns() {
    const v = this.visibleColumns;
    return [...v.filter((c) => c.locked), ...v.filter((c) => !c.locked)];
  }

  setColumnWidth(key, width, { fromHistory = false } = {}) {
    const col = this.columns.find((c) => c.key === key);
    if (!col) return;
    const w = Math.max(col.minWidth || 48, Math.min(col.maxWidth || 640, Math.round(width)));
    if (col.width === w) return;
    col.width = w; // $state 深代理 -> 网格即时重排
    this._scheduleColumnsSave();
    if (!fromHistory) {
      // 拖拽实时更新不逐条入栈；由 Grid 在 pointerup 时记录 ResizeCommand
    }
  }

  toggleColumnHidden(key) {
    const col = this.columns.find((c) => c.key === key);
    if (!col) return;
    col.hidden = !col.hidden;
    this._scheduleColumnsSave();
  }

  toggleColumnLocked(key) {
    const col = this.columns.find((c) => c.key === key);
    if (!col) return;
    col.locked = !col.locked;
    this._scheduleColumnsSave();
  }

  resetColumnWidth(key) {
    const def = SCHEMA_BY_KEY[key];
    if (!def) return;
    const col = this.columns.find((c) => c.key === key);
    if (col) col.width = def.width;
    this._scheduleColumnsSave();
  }

  resetAllColumns() {
    for (const col of this.columns) {
      const def = SCHEMA_BY_KEY[col.key];
      if (def) {
        col.width = def.width;
        col.hidden = false;
        col.locked = !!def.locked;
      }
    }
    this._scheduleColumnsSave();
  }

  updateColumnMeta(key, patch) {
    const col = this.columns.find((c) => c.key === key);
    if (!col) return;
    Object.assign(col, patch);
    this._scheduleColumnsSave();
  }

  _columnMetaSnapshot() {
    return this.columns.map((c) => ({ key: c.key, width: c.width, hidden: c.hidden, locked: c.locked }));
  }

  _applyColumnMeta(meta) {
    for (const m of meta) {
      const col = this.columns.find((c) => c.key === m.key);
      if (!col) continue;
      if (Number.isFinite(m.width)) col.width = Math.max(col.minWidth || 48, Math.min(col.maxWidth || 640, m.width));
      if (typeof m.hidden === 'boolean') col.hidden = m.hidden;
      if (typeof m.locked === 'boolean') col.locked = m.locked;
    }
  }

  _scheduleColumnsSave() {
    if (typeof window === 'undefined') return;
    clearTimeout(this.colMetaTimer);
    this.colMetaTimer = setTimeout(() => {
      db.setMeta('columns', this._columnMetaSnapshot()).catch(() => {});
    }, COL_META_DEBOUNCE_MS);
  }

  /* ================= 筛选 ================= */

  setQuery(q) {
    this.query = q;
    this.applyFilter();
  }

  setStatusFilter(s) {
    this.statusFilter = s;
    this.applyFilter();
  }

  applyFilter() {
    const q = this.query.trim().toLowerCase();
    const sf = this.statusFilter;
    if (!q && sf === STATUS_ALL) {
      this.filteredRows = this.rows;
    } else {
      this.filteredRows = this.rows.filter((row) => {
        if (sf !== STATUS_ALL && loanStatus(row) !== sf) return false;
        if (q) {
          let hit = false;
          for (const key of SEARCH_KEYS) {
            const v = row[key];
            if (v !== null && v !== undefined && String(v).toLowerCase().includes(q)) {
              hit = true;
              break;
            }
          }
          if (!hit) return false;
        }
        return true;
      });
    }
    this.filterVersion++;
  }

  clearFilter() {
    this.query = '';
    this.statusFilter = STATUS_ALL;
    this.applyFilter();
  }

  /* ================= 单元格读写 / 公式 ================= */

  getRow(id) {
    return this.rowIndex.get(id) || null;
  }

  /** 公式结果（带缓存） */
  formulaValue(row, col) {
    const key = `${row.id}|${col.key}`;
    const cached = this.formulaCache.get(key);
    if (cached !== undefined) return cached;
    const { value } = evaluateFormula(col.formula, row);
    this.formulaCache.set(key, value);
    return value;
  }

  /** 单元格用于界面显示的文本 */
  displayText(row, col) {
    if (!row || !col) return '';
    if (col.type === 'formula') {
      return formatDisplay(col, this.formulaValue(row, col), row);
    }
    return formatDisplay(col, row[col.key], row);
  }

  /** 复制/导出用的规范原始值（数字不带千分位，日期 ISO，公式取数值，状态取中文） */
  rawValueForClipboard(row, col) {
    if (!row || !col) return '';
    if (col.type === 'formula') {
      const v = this.formulaValue(row, col);
      return col.decimals === 0 ? String(Math.round(v)) : String(Number(v.toFixed(6)));
    }
    if (col.type === 'status') {
      return statusLabel(row);
    }
    const v = row[col.key];
    if (v === null || v === undefined) return '';
    return String(v);
  }

  /**
   * 写入单个单元格（命令重做/撤销也走这里）。
   * 只失效受影响行的相关公式缓存，只标记该行脏数据。
   */
  setCellValue(rowId, key, value, { fromHistory = false } = {}) {
    const row = this.rowIndex.get(rowId);
    if (!row) return;
    row[key] = value;
    this._invalidateFormulas(row, [key]);
    this.dirtyIds.add(rowId);
    this._scheduleSave();
    this.dataVersion++;
  }

  /** 批量写入（粘贴/清除/命令 undo/redo） */
  applyCellChanges(changes, { fromHistory = false } = {}) {
    if (!changes.length) return;
    const affected = new Map(); // rowId -> Set(keys)
    for (const ch of changes) {
      const row = this.rowIndex.get(ch.rowId);
      if (!row) continue;
      row[ch.key] = ch.value;
      if (!affected.has(ch.rowId)) affected.set(ch.rowId, new Set());
      affected.get(ch.rowId).add(ch.key);
      this.dirtyIds.add(ch.rowId);
    }
    for (const [rowId, keys] of affected) {
      const row = this.rowIndex.get(rowId);
      this._invalidateFormulas(row, [...keys]);
    }
    this._scheduleSave();
    this.dataVersion++;
  }

  /** 按公式依赖精确失效；LOAN_DAYS 额外依赖日期字段与历史 */
  _invalidateFormulas(row, changedKeys) {
    if (!row) return;
    const changed = new Set(changedKeys);
    for (const col of this.columns) {
      if (col.type !== 'formula') continue;
      const deps = formulaDeps(col);
      let hit = deps.some((d) => changed.has(d));
      if (!hit && col.formula && col.formula.includes('LOAN_DAYS')) {
        hit = changed.has('borrowDate') || changed.has('returnDate');
      }
      if (hit) this.formulaCache.delete(`${row.id}|${col.key}`);
    }
  }

  /* ================= 批注 ================= */

  addComment(rowId, author, text) {
    const row = this.rowIndex.get(rowId);
    if (!row || !text.trim()) return null;
    if (!Array.isArray(row.comments)) row.comments = [];
    const comment = {
      id: `C${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      author: author || this.expertName || '会诊专家',
      text: text.trim(),
      at: new Date().toISOString()
    };
    row.comments.push(comment);
    this.dirtyIds.add(rowId);
    this._scheduleSave();
    this.dataVersion++;
    return comment;
  }

  /* ================= 持久化调度 ================= */

  _scheduleSave() {
    if (typeof window === 'undefined') return;
    this.saveState = 'idle';
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flushSave(), SAVE_DEBOUNCE_MS);
  }

  async flushSave() {
    if (this.dirtyIds.size === 0) return;
    const ids = [...this.dirtyIds];
    this.dirtyIds.clear();
    this.saveState = 'saving';
    try {
      const rows = ids.map((id) => this.rowIndex.get(id)).filter(Boolean);
      const CHUNK = 2000;
      for (let i = 0; i < rows.length; i += CHUNK) {
        await db.putRows(rows.slice(i, i + CHUNK));
      }
      this.saveState = 'saved';
      this.lastSavedAt = new Date();
    } catch (err) {
      console.error('[ledger] save failed', err);
      // 放回脏集合以便下次重试
      for (const id of ids) this.dirtyIds.add(id);
      this.saveState = 'error';
    }
  }

  /* ================= 导入 / 导出 / 重置 ================= */

  async exportJSONFile() {
    await this.flushSave();
    const data = await db.exportAll();
    // 列配置以当前内存为准
    data.columns = this._columnMetaSnapshot();
    data.role = this.role;
    downloadJSON(timestampName('切片借阅台账-备份', 'json'), data);
    return data.rows.length;
  }

  exportCSVFile() {
    const cols = this.visibleColumns;
    const header = ['行号', ...cols.map((c) => c.title)];
    const lines = [header];
    this.filteredRows.map((row, i) => {
      lines.push([i + 1, ...cols.map((c) => this.rawValueForClipboard(row, c))]);
    });
    // BOM 让 Excel 正确识别中文
    downloadText(timestampName('切片借阅台账-筛选视图', 'csv'), '﻿' + toCSV(lines), 'text/csv;charset=utf-8');
    return this.filteredRows.length;
  }

  async importData(data, { onProgress } = {}) {
    if (!data || !Array.isArray(data.rows) || data.rows.length === 0) {
      throw new Error('文件中没有有效的 rows 数据');
    }
    this.busy = true;
    this.busyLabel = '正在导入文件…';
    try {
      onProgress?.('正在写入本地数据库…', 0.3);
      this.busyLabel = '正在写入本地数据库…';
      await db.importAll(data);
      onProgress?.(`正在加载 ${data.rows.length.toLocaleString()} 行…`, 0.8);
      this.busyLabel = `正在加载 ${data.rows.length.toLocaleString()} 行…`;
      this.rows = data.rows;
      this._buildIndex();
      this.totalCount = data.rows.length;
      this.formulaCache.clear();
      this.dirtyIds.clear();
      if (Array.isArray(data.columns)) this._applyColumnMeta(data.columns);
      if (data.role === ROLE_ARCHIVIST || data.role === ROLE_EXPERT) this.setRole(data.role, { persist: false });
      this.clearFilter();
      historyClear();
      this.dataVersion++;
      onProgress?.('导入完成', 1);
      return data.rows.length;
    } finally {
      this.busy = false;
    }
  }

  async resetDemoData({ onProgress } = {}) {
    this.busy = true;
    this.busyLabel = '正在重置示例数据…';
    try {
      await db.clearRows();
      this.formulaCache.clear();
      this.dirtyIds.clear();
      const rows = await generateRows(100000, (done, total) => {
        const msg = `正在重新生成示例数据 ${done.toLocaleString()} / ${total.toLocaleString()}`;
        this.busyLabel = msg;
        onProgress?.(msg, done / total);
      });
      this.rows = rows;
      this._buildIndex();
      this.totalCount = rows.length;
      const CHUNK = 2000;
      for (let i = 0; i < rows.length; i += CHUNK) {
        await db.putRows(rows.slice(i, i + CHUNK));
        this.busyLabel = `正在写入本地数据库 ${Math.min(100, Math.round(((i + CHUNK) / rows.length) * 100))}%`;
      }
      this.resetAllColumns();
      this.clearFilter();
      historyClear();
      this.dataVersion++;
      return rows.length;
    } finally {
      this.busy = false;
    }
  }
}

/* 历史栈清空（导入/重置后旧命令不再适用） */
function historyClear() {
  historyInstance.clear();
}

export const store = new LedgerStore();
