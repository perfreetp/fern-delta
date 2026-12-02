<script>
  import { store } from '$lib/ledger/store.svelte.js';
  import { ui } from '$lib/ledger/ui.svelte.js';
  import { history, ColumnMetaCommand } from '$lib/ledger/history.svelte.js';

  function close() {
    ui.columnsPanelOpen = false;
  }

  function toggleHidden(col) {
    const oldPatch = { hidden: col.hidden };
    const newPatch = { hidden: !col.hidden };
    store.toggleColumnHidden(col.key);
    history.record(new ColumnMetaCommand(col.key, newPatch, oldPatch));
  }

  function toggleLocked(col) {
    const oldPatch = { locked: col.locked };
    const newPatch = { locked: !col.locked };
    store.toggleColumnLocked(col.key);
    history.record(new ColumnMetaCommand(col.key, newPatch, oldPatch));
  }

  function resetWidth(col) {
    const oldW = col.width;
    const def = store.columns.find((c) => c.key === col.key);
    store.resetColumnWidth(col.key);
    if (def && oldW !== def.width) {
      history.record(new ColumnMetaCommand(col.key, { width: def.width }, { width: oldW }));
    }
  }

  function resetAll() {
    store.resetAllColumns();
    ui.toast('已恢复默认列宽/显示/冻结', 'success');
  }
</script>

<div class="menu-backdrop" onclick={close} oncontextmenu={(e) => e.preventDefault()}></div>
<div class="col-panel" role="dialog" aria-label="列设置">
  <div class="panel-head">
    <div>
      <strong>列设置</strong>
      <span class="panel-hint">隐藏 / 冻结到左侧 / 复位宽度</span>
    </div>
    <button class="btn icon-only" onclick={close} aria-label="关闭列设置">
      <svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
    </button>
  </div>

  <div class="col-list scroll-surface">
    {#each store.columns as col (col.key)}
      <div class="col-row" class:hidden-row={col.hidden}>
        <button
          class="pin-btn"
          class:active={col.locked}
          onclick={() => toggleLocked(col)}
          title={col.locked ? '取消冻结（列将回到原顺序）' : '冻结到左侧'}
          aria-pressed={col.locked}
        >
          <svg viewBox="0 0 16 16" width="14" height="14">
            <path d="M9.5 1.5l5 5-2.2.6-2.6 2.6-.4 3.3-1.4-1.4-3.4 3.4-1-1 3.4-3.4-1.4-1.4 3.3-.4 2.6-2.6.6-2.2z"
              fill={col.locked ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
          </svg>
        </button>
        <span class="col-name" title={col.title}>{col.title}</span>
        <span class="col-w tnum">{col.width}px</span>
        <button class="mini-btn" onclick={() => resetWidth(col)} title="恢复默认列宽">
          <svg viewBox="0 0 16 16" width="13" height="13">
            <path d="M3 8a5 5 0 1 1 1.5 3.5M3 12V8.5H6.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <button
          class="eye-btn"
          class:off={col.hidden}
          onclick={() => toggleHidden(col)}
          title={col.hidden ? '显示该列' : '隐藏该列'}
          aria-pressed={!col.hidden}
        >
          {#if col.hidden}
            <svg viewBox="0 0 16 16" width="15" height="15">
              <path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8z" fill="none" stroke="currentColor" stroke-width="1.4"/>
              <path d="M3 3l10 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          {:else}
            <svg viewBox="0 0 16 16" width="15" height="15">
              <path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8z" fill="none" stroke="currentColor" stroke-width="1.4"/>
              <circle cx="8" cy="8" r="1.8" fill="currentColor"/>
            </svg>
          {/if}
        </button>
      </div>
    {/each}
  </div>

  <div class="panel-foot">
    <button class="btn" onclick={resetAll}>恢复全部默认</button>
    <span class="foot-hint">冻结列始终固定在左侧，横向滚动不移动</span>
  </div>
</div>

<style>
  .menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: transparent;
  }
  .col-panel {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    width: 320px;
    max-width: calc(100vw - 24px);
    max-height: min(70vh, 620px);
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow-pop);
    z-index: 61;
    overflow: hidden;
    animation: fade-in 0.12s ease;
  }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 10px 14px;
    border-bottom: 1px solid var(--border);
  }
  .panel-head strong {
    display: block;
    font-size: 14px;
  }
  .panel-hint {
    font-size: 11.5px;
    color: var(--muted);
  }
  .col-list {
    overflow-y: auto;
    padding: 6px;
    flex: 1 1 auto;
  }
  .col-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 6px;
    border-radius: var(--radius-sm);
  }
  .col-row:hover {
    background: var(--panel-2);
  }
  .col-row.hidden-row .col-name {
    color: var(--muted);
    text-decoration: line-through;
  }
  .pin-btn,
  .eye-btn,
  .mini-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    flex: none;
  }
  .pin-btn:hover,
  .eye-btn:hover,
  .mini-btn:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .pin-btn.active {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .eye-btn.off {
    color: var(--danger);
  }
  .col-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }
  .col-w {
    font-size: 11px;
    color: var(--muted);
    flex: none;
  }
  .panel-foot {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-top: 1px solid var(--border);
    background: var(--panel-2);
  }
  .foot-hint {
    font-size: 11px;
    color: var(--muted);
    line-height: 1.35;
  }
</style>
