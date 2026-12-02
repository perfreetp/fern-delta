<script>
  import { store } from '$lib/ledger/store.svelte.js';
  import { ui } from '$lib/ledger/ui.svelte.js';
  import { colLetter, ROLE_LABEL } from '$lib/ledger/schema.js';

  const cols = $derived(store.gridColumns);
  const rows = $derived.by(() => {
    store.filterVersion;
    return store.filteredRows;
  });
  const dv = $derived(store.dataVersion);

  const rect = $derived(ui.rect);
  const selRows = $derived(rect.r1 - rect.r0 + 1);
  const selCols = $derived(rect.c1 - rect.c0 + 1);
  const selCount = $derived(selRows * selCols);

  const active = $derived(ui.activeCell);
  const address = $derived(`${colLetter(active.c)}${active.r + 1}`);
  const activeCol = $derived(cols[active.c]);
  const activeRow = $derived(rows[active.r]);

  /** 公式结果 / 选区数值合计 */
  const formulaInfo = $derived.by(() => {
    void dv;
    const col = activeCol;
    const row = activeRow;
    if (col && row && col.type === 'formula') {
      return {
        kind: 'formula',
        title: col.title,
        expr: col.formula,
        value: store.displayText(row, col)
      };
    }
    // 多选区数值汇总（数字列 + 公式列）
    let sum = 0;
    let n = 0;
    for (let r = rect.r0; r <= rect.r1; r++) {
      const rr = rows[r];
      if (!rr) continue;
      for (let c = rect.c0; c <= rect.c1; c++) {
        const cc = cols[c];
        if (!cc) continue;
        let v = null;
        if (cc.type === 'formula') v = store.formulaValue(rr, cc);
        else if (cc.type === 'number') v = Number(rr[cc.key]);
        if (v !== null && Number.isFinite(v)) {
          sum += v;
          n++;
        }
      }
    }
    if (n > 0) {
      return {
        kind: 'sum',
        count: n,
        value: sum.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
      };
    }
    if (col && row) {
      return { kind: 'cell', value: store.displayText(row, col), title: col.title };
    }
    return null;
  });

  const savedTime = $derived(
    store.lastSavedAt
      ? store.lastSavedAt.toLocaleTimeString('zh-CN', { hour12: false })
      : ''
  );
</script>

<footer class="statusbar">
  <div class="sb-group left">
    <span class="role-badge" class:expert={store.role === 'expert'}>
      <span class="role-dot"></span>
      {ROLE_LABEL[store.role]}模式
    </span>
    <span class="sb-item tnum" title="当前筛选条件下的行数（行号列按此连续编号）">
      可见行数 <b>{rows.length.toLocaleString()}</b>
    </span>
    <span class="sb-item tnum hide-sm" title="虚拟滚动实际挂载的 DOM 行数">
      窗口渲染 <b>{ui.renderedRows}</b>
    </span>
    <span class="sb-item tnum hide-md">
      全库 <b>{store.totalCount.toLocaleString()}</b> 行
    </span>
  </div>

  <div class="sb-group center">
    <span class="sb-item tnum">
      选区 <b>{selRows}</b> 行 × <b>{selCols}</b> 列 · <b>{selCount.toLocaleString()}</b> 格
    </span>
    <span class="addr tnum">{address}</span>
    {#if formulaInfo?.kind === 'formula'}
      <span class="formula-result" title={`公式：${formulaInfo.expr}`}>
        <span class="fx-tag">fx</span>
        {formulaInfo.title} = <b class="tnum">{formulaInfo.value}</b>
      </span>
    {:else if formulaInfo?.kind === 'sum'}
      <span class="formula-result">
        数值合计（{formulaInfo.count} 格）= <b class="tnum">{formulaInfo.value}</b>
      </span>
    {:else if formulaInfo?.kind === 'cell' && formulaInfo.value}
      <span class="formula-result cell-preview" title={formulaInfo.title}>
        {formulaInfo.title}：<b>{formulaInfo.value}</b>
      </span>
    {/if}
  </div>

  <div class="sb-group right">
    <span class="sb-hint hide-lg">双击编辑 · 方向键移动 · Shift 框选 · Ctrl+C/V · Ctrl+Z</span>
    <span class={`save-state ${store.saveState}`}>
      {#if store.saveState === 'saving'}
        <span class="save-dot pulse"></span> 正在保存…
      {:else if store.saveState === 'error'}
        <span class="save-dot err"></span> 保存失败
      {:else if store.saveState === 'saved'}
        <span class="save-dot ok"></span> 已存本地 {savedTime}
      {:else}
        <span class="save-dot"></span> 本地 IndexedDB
      {/if}
    </span>
  </div>
</footer>

<style>
  .statusbar {
    flex: none;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 12px;
    background: var(--panel);
    border-top: 1px solid var(--border);
    font-size: 12px;
    color: var(--text-2);
    z-index: 40;
    overflow: hidden;
  }
  .sb-group {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
    white-space: nowrap;
  }
  .sb-group.center {
    flex: 1 1 auto;
    justify-content: center;
    overflow: hidden;
  }
  .sb-group.right {
    flex: none;
  }
  .sb-item b {
    color: var(--text);
    font-weight: 700;
  }
  .role-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
    padding: 1px 9px;
    border-radius: 999px;
    font-size: 11.5px;
  }
  .role-badge.expert {
    color: var(--warning);
    background: var(--warning-soft);
    border-color: color-mix(in srgb, var(--warning) 28%, transparent);
  }
  .role-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }
  .addr {
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 700;
    color: var(--text);
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 1px 7px;
  }
  .formula-result {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-2);
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 420px;
  }
  .formula-result b {
    color: var(--accent);
    font-size: 12.5px;
  }
  .fx-tag {
    font-family: var(--mono);
    font-style: italic;
    font-weight: 700;
    font-size: 10px;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 4px;
    padding: 0 4px;
    line-height: 16px;
  }
  .cell-preview b {
    color: var(--text);
    font-weight: 600;
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sb-hint {
    color: var(--muted);
    font-size: 11.5px;
  }
  .save-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    font-size: 11.5px;
  }
  .save-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--border-strong);
  }
  .save-dot.ok {
    background: var(--success);
  }
  .save-dot.err {
    background: var(--danger);
  }
  .save-dot.pulse {
    background: var(--warning);
    animation: pulse-dot 1s infinite;
  }
  @media (max-width: 1280px) {
    .hide-lg {
      display: none;
    }
  }
  @media (max-width: 900px) {
    .hide-md {
      display: none;
    }
  }
  @media (max-width: 640px) {
    .hide-sm {
      display: none;
    }
    .formula-result {
      max-width: 180px;
    }
  }
</style>
