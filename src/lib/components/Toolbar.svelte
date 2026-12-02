<script>
  import { store } from '$lib/ledger/store.svelte.js';
  import { ui } from '$lib/ledger/ui.svelte.js';
  import { history } from '$lib/ledger/history.svelte.js';
  import { ROLE_ARCHIVIST, ROLE_EXPERT, ROLE_LABEL, STATUS_ALL, STATUS_LABEL } from '$lib/ledger/schema.js';
  import { readFileAsText } from '$lib/ledger/io.js';
  import ColumnMenu from './ColumnMenu.svelte';

  let fileInput;

  function switchRole(role) {
    if (store.role === role) return;
    store.setRole(role);
    ui.setSelection(ui.selection.ar, ui.selection.ac, ui.selection.ar, ui.selection.ac);
    ui.toast(
      role === ROLE_EXPERT
        ? '已切换为会诊专家：全表只读，可点击行号打开侧栏留下批注'
        : '已切换为资料室：可双击编辑、框选复制粘贴、调整列',
      'info',
      3600
    );
  }

  function onSearchInput(e) {
    store.setQuery(e.target.value);
  }

  function onStatusChange(e) {
    store.setStatusFilter(e.target.value);
  }

  function doUndo() {
    const cmd = history.undo();
    if (cmd) ui.toast(`已撤销：${cmd.label}`, 'info', 1600);
  }
  function doRedo() {
    const cmd = history.redo();
    if (cmd) ui.toast(`已重做：${cmd.label}`, 'info', 1600);
  }

  async function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const data = JSON.parse(text);
      const count = Array.isArray(data && data.rows) ? data.rows.length : 0;
      if (!count) throw new Error('文件中未找到 rows 数组（请使用本系统导出的 JSON 备份）');
      const ok = await ui.askConfirm({
        title: '导入台账备份',
        message: `文件包含 ${count.toLocaleString()} 行记录，导入将替换当前浏览器中的全部数据（含批注与借阅历史）。建议先导出当前备份。`,
        confirmText: '导入并替换',
        danger: true
      });
      if (!ok) return;
      const n = await store.importData(data);
      ui.toast(`导入成功：${n.toLocaleString()} 行已写入本地`, 'success', 3600);
    } catch (err) {
      ui.toast(`导入失败：${err.message || err}`, 'error', 4200);
    }
  }

  async function exportJSON() {
    ui.exportMenuOpen = false;
    try {
      const n = await store.exportJSONFile();
      ui.toast(`已导出 JSON 备份（${n.toLocaleString()} 行，含批注/历史/列配置）`, 'success', 3200);
    } catch (err) {
      ui.toast(`导出失败：${err.message || err}`, 'error');
    }
  }

  function exportCSV() {
    ui.exportMenuOpen = false;
    try {
      const n = store.exportCSVFile();
      ui.toast(`已导出当前筛选视图 CSV（${n.toLocaleString()} 行，Excel 可直接打开）`, 'success', 3200);
    } catch (err) {
      ui.toast(`导出失败：${err.message || err}`, 'error');
    }
  }

  async function resetDemo() {
    const ok = await ui.askConfirm({
      title: '重置为 10 万行演示数据',
      message: '将清空本地全部台账（包括你编辑的内容、粘贴结果与专家批注），并重新生成确定性示例数据。此操作不可撤销。',
      confirmText: '清空并重建',
      danger: true
    });
    if (!ok) return;
    try {
      const n = await store.resetDemoData();
      ui.toast(`已重建 ${n.toLocaleString()} 行演示数据`, 'success', 3200);
    } catch (err) {
      ui.toast(`重置失败：${err.message || err}`, 'error', 4000);
    }
  }

  function openActiveRow() {
    const r = ui.activeCell.r;
    const row = store.filteredRows[r];
    if (row) ui.openDrawer(row.id);
    else ui.toast('请先在表格中选择一行', 'info');
  }
</script>

<header class="toolbar">
  <div class="brand">
    <span class="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20">
        <path d="M9 3h6M10 3v6.2L4.6 18.2A2 2 0 0 0 6.4 21h11.2a2 2 0 0 0 1.8-2.8L14 9.2V3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M7.5 15h9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      </svg>
    </span>
    <div class="brand-text">
      <h1>病理科切片借阅台账</h1>
      <span class="brand-sub">资料室管理 · 会诊专家批注 · 本地十万行</span>
    </div>
  </div>

  <div class="role-switch" role="group" aria-label="角色切换">
    <button
      class="role-btn"
      class:active={store.role === ROLE_ARCHIVIST}
      onclick={() => switchRole(ROLE_ARCHIVIST)}
      title="资料室：可编辑全表、粘贴、调整列"
    >
      <svg viewBox="0 0 16 16" width="14" height="14"><path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12.5v-9z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 5.5h6M5 8h6M5 10.5h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
      资料室
    </button>
    <button
      class="role-btn"
      class:active={store.role === ROLE_EXPERT}
      onclick={() => switchRole(ROLE_EXPERT)}
      title="会诊专家：只读 + 行内批注"
    >
      <svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 2a4 4 0 0 0-4 4v3l-1 2h10l-1-2V6a4 4 0 0 0-4-4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6.5 13a1.6 1.6 0 0 0 3 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
      会诊专家
    </button>
  </div>

  <div class="search-wrap">
    <svg class="search-ico" viewBox="0 0 16 16" width="14" height="14"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 10.5 14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    <input
      class="field search-input"
      type="search"
      placeholder="搜索切片号 / 病理号 / 姓名 / 科室 / 诊断…"
      value={store.query}
      oninput={onSearchInput}
      aria-label="关键词筛选"
    />
    {#if store.query}
      <button class="search-clear" onclick={() => store.setQuery('')} aria-label="清除搜索">
        <svg viewBox="0 0 16 16" width="12" height="12"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
    {/if}
  </div>

  <select class="field status-select" value={store.statusFilter} onchange={onStatusChange} aria-label="按借阅状态筛选">
    <option value={STATUS_ALL}>全部状态</option>
    <option value="borrowing">{STATUS_LABEL.borrowing}（在借未还）</option>
    <option value="overdue">{STATUS_LABEL.overdue}（逾期未还）</option>
    <option value="returned">{STATUS_LABEL.returned}（已归还）</option>
  </select>

  <div class="toolbar-spacer"></div>

  <button
    class="btn icon-only"
    onclick={doUndo}
    disabled={history.undoDepth === 0}
    title={history.nextUndoLabel ? `撤销：${history.nextUndoLabel}（Ctrl+Z）` : '撤销（Ctrl+Z）'}
    aria-label="撤销"
  >
    <svg viewBox="0 0 16 16"><path d="M6 3 2.5 6.5 6 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 6.5h7a4 4 0 0 1 0 8H7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
  </button>
  <button
    class="btn icon-only"
    onclick={doRedo}
    disabled={history.redoDepth === 0}
    title={history.nextRedoLabel ? `重做：${history.nextRedoLabel}（Ctrl+Shift+Z）` : '重做（Ctrl+Y）'}
    aria-label="重做"
  >
    <svg viewBox="0 0 16 16"><path d="M10 3l3.5 3.5L10 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 6.5H6a4 4 0 0 0 0 8h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
  </button>

  <button class="btn" onclick={openActiveRow} title="展开活动行的借阅历史与专家批注">
    <svg viewBox="0 0 16 16"><path d="M2.5 3.5A1.5 1.5 0 0 1 4 2h8a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 12 14H4a1.5 1.5 0 0 1-1.5-1.5v-9z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5 5.5h6M5 8h6M5 10.5h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    行详情
  </button>

  <div class="menu-wrap">
    <button
      class="btn"
      class:active={ui.columnsPanelOpen}
      onclick={() => (ui.columnsPanelOpen = !ui.columnsPanelOpen)}
      aria-expanded={ui.columnsPanelOpen}
      aria-label="列设置：显示、隐藏、冻结与列宽"
      title="列设置：隐藏 / 冻结 / 列宽"
    >
      <svg viewBox="0 0 16 16"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="5" cy="4" r="1.4" fill="var(--panel)" stroke="currentColor" stroke-width="1.3"/><circle cx="11" cy="8" r="1.4" fill="var(--panel)" stroke="currentColor" stroke-width="1.3"/><circle cx="7" cy="12" r="1.4" fill="var(--panel)" stroke="currentColor" stroke-width="1.3"/></svg>
      列
    </button>
    {#if ui.columnsPanelOpen}
      <ColumnMenu />
    {/if}
  </div>

  <div class="menu-wrap">
    <button class="btn" class:active={ui.exportMenuOpen} onclick={() => (ui.exportMenuOpen = !ui.exportMenuOpen)} aria-expanded={ui.exportMenuOpen}>
      <svg viewBox="0 0 16 16"><path d="M8 2v8m0 0L4.5 6.5M8 10l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 11.5v1A1.5 1.5 0 0 0 4 14h8a1.5 1.5 0 0 0 1.5-1.5v-1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      导出
      <svg viewBox="0 0 16 16" width="10" height="10"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    {#if ui.exportMenuOpen}
      <div class="dropdown-backdrop" onclick={() => (ui.exportMenuOpen = false)}></div>
      <div class="dropdown">
        <button onclick={exportJSON}>
          <span class="dd-ico">JSON</span>
          <span><strong>导出 JSON 备份</strong><small>全量数据 + 批注 + 历史 + 列配置，可再导入</small></span>
        </button>
        <button onclick={exportCSV}>
          <span class="dd-ico csv">CSV</span>
          <span><strong>导出当前筛选 CSV</strong><small>按当前筛选与可见列，Excel 可打开</small></span>
        </button>
      </div>
    {/if}
  </div>

  <button class="btn" onclick={() => fileInput?.click()} title="从 JSON 备份文件导入（替换当前数据）">
    <svg viewBox="0 0 16 16"><path d="M8 10V2m0 0L4.5 5.5M8 2l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 11.5v1A1.5 1.5 0 0 0 4 14h8a1.5 1.5 0 0 0 1.5-1.5v-1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    导入
  </button>
  <input bind:this={fileInput} type="file" accept=".json,application/json" hidden onchange={onImportFile} />

  <button class="btn danger" onclick={resetDemo} title="清空并重新生成 10 万行演示数据">
    <svg viewBox="0 0 16 16"><path d="M3 4h10M6.5 4V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1M4.5 4l.7 9.2a1 1 0 0 0 1 .8h3.6a1 1 0 0 0 1-.8L11.5 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    重置数据
  </button>
</header>

<style>
  .toolbar {
    position: relative;
    z-index: 50;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
    padding: 9px 14px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    box-shadow: 0 1px 3px rgba(16, 32, 60, 0.05);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-right: 4px;
    min-width: 0;
  }
  .brand-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    color: #fff;
    background: linear-gradient(135deg, var(--accent), #0e9488);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) 35%, transparent);
    flex: none;
  }
  .brand-text h1 {
    margin: 0;
    font-size: 15.5px;
    font-weight: 800;
    letter-spacing: 0.2px;
    white-space: nowrap;
  }
  .brand-sub {
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }

  .role-switch {
    display: inline-flex;
    padding: 3px;
    gap: 2px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 9px;
    flex: none;
  }
  .role-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 12px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--muted);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    transition: all 0.14s ease;
  }
  .role-btn:hover {
    color: var(--text);
  }
  .role-btn.active {
    background: var(--panel);
    color: var(--accent);
    box-shadow: 0 1px 4px rgba(16, 32, 60, 0.14);
  }

  .search-wrap {
    position: relative;
    flex: 1 1 220px;
    min-width: 180px;
    max-width: 380px;
    display: flex;
    align-items: center;
  }
  .search-ico {
    position: absolute;
    left: 10px;
    color: var(--muted);
    pointer-events: none;
  }
  .search-input {
    width: 100%;
    padding-left: 30px;
    padding-right: 26px;
  }
  .search-clear {
    position: absolute;
    right: 6px;
    width: 22px;
    height: 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 50%;
    background: var(--border);
    color: var(--panel);
    padding: 0;
  }
  .search-clear:hover {
    background: var(--muted);
  }
  .status-select {
    flex: none;
    cursor: pointer;
    max-width: 170px;
  }
  .toolbar-spacer {
    flex: 1 1 auto;
  }
  .menu-wrap {
    position: relative;
    flex: none;
  }
  .dropdown-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
  }
  .dropdown {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    width: 300px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow-pop);
    padding: 6px;
    z-index: 61;
    animation: fade-in 0.12s ease;
  }
  .dropdown button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 9px 10px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    text-align: left;
  }
  .dropdown button:hover {
    background: var(--panel-2);
  }
  .dd-ico {
    flex: none;
    width: 38px;
    height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 6px;
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 700;
    background: var(--accent-soft);
    color: var(--accent);
  }
  .dd-ico.csv {
    background: var(--success-soft);
    color: var(--success);
  }
  .dropdown strong {
    display: block;
    font-size: 13px;
  }
  .dropdown small {
    display: block;
    color: var(--muted);
    font-size: 11.5px;
    margin-top: 2px;
    line-height: 1.35;
  }

  @media (max-width: 1100px) {
    .brand-sub {
      display: none;
    }
    .search-wrap {
      order: 10;
      max-width: none;
      flex-basis: 100%;
    }
  }
</style>
