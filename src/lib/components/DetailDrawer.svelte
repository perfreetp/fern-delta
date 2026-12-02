<script>
  import { store } from '$lib/ledger/store.svelte.js';
  import { ui } from '$lib/ledger/ui.svelte.js';
  import { STATUS_LABEL } from '$lib/ledger/schema.js';
  import { loanStatus, formatDateTime, daysBetween } from '$lib/ledger/format.js';

  let author = $state(store.expertName);
  let draft = $state('');
  /** 批注提交后的本地刷新信号（行数据是普通对象，靠它驱动批注列表重算） */
  let commentRev = $state(0);

  const row = $derived.by(() => {
    store.dataVersion;
    return store.getRow(ui.drawerRowId);
  });

  /** 详情字段按 schema 原始顺序展示（含隐藏列也可在侧栏查看） */
  const detailCols = $derived(store.columns);
  const historyDesc = $derived(row ? [...(row.history || [])].reverse() : []);
  const commentList = $derived.by(() => {
    commentRev;
    store.dataVersion;
    const r = store.getRow(ui.drawerRowId);
    return r ? [...(r.comments || [])].reverse() : [];
  });
  const commentCount = $derived(commentList.length);

  function close() {
    ui.closeDrawer();
  }

  function submitComment() {
    if (!row) return;
    const text = draft.trim();
    if (!text) {
      ui.toast('请输入批注内容', 'warning');
      return;
    }
    store.setExpertName(author.trim() || '会诊专家');
    store.addComment(row.id, author.trim() || store.expertName, text);
    draft = '';
    commentRev++;
    ui.toast('批注已保存到本地', 'success', 2000);
  }

  function historyDays(h) {
    const d = daysBetween(h.borrowDate, h.returnDate || undefined);
    return d === null ? '' : `${d} 天`;
  }

  function cellOrDash(row, col) {
    const t = store.displayText(row, col);
    return t === '' ? '—' : t;
  }
</script>

{#if row}
  <div class="drawer-backdrop" onclick={close} aria-hidden="true"></div>
  <aside class="drawer scroll-surface" role="dialog" aria-label="切片详情与批注">
    <header class="drawer-head">
      <div class="dh-top">
        <div class="dh-id">
          <span class="dh-slide tnum">{row.slideNo}</span>
          <span class={`chip ${loanStatus(row)}`}>{STATUS_LABEL[loanStatus(row)]}</span>
          {#if row.locked}<span class="chip locked-chip">归档锁定</span>{/if}
        </div>
        <button class="btn icon-only" onclick={close} aria-label="关闭侧栏">
          <svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="dh-sub">
        <span>{row.pathologyNo || '—'}</span>
        <span class="dot-sep">·</span>
        <span>{row.patientName || '未知患者'}</span>
        {#if row.sex}<span class="dot-sep">·</span><span>{row.sex}{row.age ? ` ${row.age}岁` : ''}</span>{/if}
      </div>
    </header>

    <div class="drawer-body">
      <!-- 基本信息 -->
      <section class="d-section">
        <h3 class="d-title">台账信息</h3>
        <dl class="info-grid">
          {#each detailCols as col (col.key)}
            {#if col.key !== 'status'}
                <div class="info-item" class:wide={col.key === 'diagnosis' || col.key === 'remark'}>
                  <dt>{col.title}{col.type === 'formula' ? ' ' : ''}{#if col.type === 'formula'}<i class="fx-inline">fx</i>{/if}</dt>
                  <dd class:formula-dd={col.type === 'formula'} class:empty-dd={store.displayText(row, col) === ''}>
                    {cellOrDash(row, col)}
                  </dd>
                </div>
            {/if}
          {/each}
        </dl>
      </section>

      <!-- 借阅历史 -->
      <section class="d-section">
        <h3 class="d-title">
          借阅历史
          <span class="title-count tnum">{(row.history || []).length}</span>
        </h3>
        {#if historyDesc.length}
          <ol class="timeline">
            {#each historyDesc as h (h.id)}
              <li class="tl-item">
                <div class="tl-rail">
                  <span class={`tl-dot ${h.action === '归还' ? 'ok' : h.action === '续借' ? 'warn' : 'accent'}`}></span>
                  <span class="tl-line"></span>
                </div>
                <div class="tl-card">
                  <div class="tl-head">
                    <span class={`chip ${h.action === '归还' ? 'returned' : h.action === '续借' ? 'overdue' : 'borrowing'}`}>{h.action}</span>
                    <span class="tl-dates tnum">
                      {h.borrowDate || '?'} → {h.returnDate || '未还'}
                    </span>
                    {#if historyDays(h)}<span class="tl-days tnum">{historyDays(h)}</span>{/if}
                  </div>
                  <div class="tl-meta">{h.operator || '—'}{#if h.note} · {h.note}{/if}</div>
                </div>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="empty-block">暂无借阅历史记录</p>
        {/if}
      </section>

      <!-- 专家批注 -->
      <section class="d-section">
        <h3 class="d-title">
          专家批注
          <span class="title-count tnum">{commentCount}</span>
        </h3>

        <div class="comment-form">
          <input
            class="field author-input"
            type="text"
            placeholder="专家署名（如：周明远 · 会诊专家）"
            bind:value={author}
            maxlength="40"
            aria-label="批注署名"
          />
          <textarea
            class="field comment-input"
            placeholder={store.isArchivist ? '资料室可记录核对说明；会诊专家在此留下会诊意见…' : '请输入会诊批注，保存到浏览器本地…'}
            bind:value={draft}
            rows="3"
            maxlength="1000"
          ></textarea>
          <div class="comment-actions">
            <span class="char-count tnum">{draft.length}/1000</span>
            <button class="btn primary" onclick={submitComment} disabled={!draft.trim()}>
              <svg viewBox="0 0 16 16" width="14" height="14"><path d="M2.5 8.5 6 12l7.5-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
              保存批注
            </button>
          </div>
        </div>

        <ul class="comment-list">
          {#each commentList as c (c.id)}
            <li class="comment-card">
              <div class="c-head">
                <span class="c-avatar">{(c.author || '专').slice(0, 1)}</span>
                <div class="c-meta">
                  <strong>{c.author}</strong>
                  <time>{formatDateTime(c.at)}</time>
                </div>
              </div>
              <p class="c-text">{c.text}</p>
            </li>
          {:else}
            <li class="empty-block">还没有批注，会诊专家可在此添加第一条意见</li>
          {/each}
        </ul>
      </section>
    </div>
  </aside>
{/if}

<style>
  .drawer-backdrop {
    display: none;
  }
  .drawer {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(460px, 94vw);
    z-index: 45;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border-left: 1px solid var(--border);
    box-shadow: var(--shadow-drawer);
    animation: slide-in-right 0.18s ease;
  }
  .drawer-head {
    flex: none;
    padding: 14px 16px 12px;
    border-bottom: 1px solid var(--border);
    background: linear-gradient(180deg, var(--panel-2), var(--panel));
  }
  .dh-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .dh-id {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
  .dh-slide {
    font-size: 19px;
    font-weight: 800;
    letter-spacing: 0.3px;
    color: var(--text);
  }
  .locked-chip {
    color: var(--muted);
    background: var(--panel-2);
    border: 1px solid var(--border);
  }
  .dh-sub {
    margin-top: 6px;
    color: var(--text-2);
    font-size: 13px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .dot-sep {
    color: var(--border-strong);
  }
  .drawer-body {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: 14px 16px 28px;
  }
  .d-section {
    margin-bottom: 22px;
  }
  .d-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 10px;
    font-size: 13.5px;
    font-weight: 800;
    color: var(--text);
    padding-left: 9px;
    border-left: 3px solid var(--accent);
    line-height: 1.2;
  }
  .title-count {
    font-size: 11px;
    font-weight: 700;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 999px;
    padding: 1px 8px;
  }
  .info-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 10px;
    margin: 0;
  }
  .info-item {
    min-width: 0;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 7px 10px;
  }
  .info-item.wide {
    grid-column: 1 / -1;
  }
  .info-item dt {
    font-size: 11px;
    color: var(--muted);
    margin-bottom: 3px;
  }
  .info-item dd {
    margin: 0;
    font-size: 13px;
    color: var(--text);
    word-break: break-word;
    line-height: 1.4;
  }
  .formula-dd {
    color: var(--accent) !important;
    font-weight: 700;
  }
  .info-item dd.empty-dd {
    color: var(--border-strong);
  }
  .fx-inline {
    font-family: var(--mono);
    font-style: italic;
    color: var(--accent);
    font-size: 10px;
  }

  /* 时间线 */
  .timeline {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .tl-item {
    display: flex;
    gap: 10px;
  }
  .tl-rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    width: 14px;
  }
  .tl-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    margin-top: 5px;
    background: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
    flex: none;
  }
  .tl-dot.ok {
    background: var(--success);
    box-shadow: 0 0 0 3px var(--success-soft);
  }
  .tl-dot.warn {
    background: var(--warning);
    box-shadow: 0 0 0 3px var(--warning-soft);
  }
  .tl-line {
    flex: 1 1 auto;
    width: 2px;
    background: var(--border);
    margin: 2px 0;
  }
  .tl-item:last-child .tl-line {
    display: none;
  }
  .tl-card {
    flex: 1 1 auto;
    min-width: 0;
    padding: 8px 10px;
    margin-bottom: 10px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .tl-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .tl-dates {
    font-size: 12px;
    color: var(--text-2);
  }
  .tl-days {
    margin-left: auto;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--accent);
  }
  .tl-meta {
    margin-top: 5px;
    font-size: 12px;
    color: var(--muted);
    line-height: 1.4;
  }
  .empty-block {
    margin: 0;
    padding: 14px;
    text-align: center;
    color: var(--muted);
    font-size: 12.5px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-sm);
    list-style: none;
  }

  /* 批注 */
  .comment-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 14px;
  }
  .author-input {
    height: 30px;
    font-size: 12.5px;
  }
  .comment-input {
    height: auto;
    min-height: 74px;
    padding: 8px 10px;
    resize: vertical;
    line-height: 1.5;
  }
  .comment-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .char-count {
    font-size: 11px;
    color: var(--muted);
  }
  .comment-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .comment-card {
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--panel);
    box-shadow: 0 1px 2px rgba(16, 32, 60, 0.04);
  }
  .c-head {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-bottom: 7px;
  }
  .c-avatar {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 14px;
    color: #fff;
    background: linear-gradient(135deg, var(--accent), #7c3aed);
    flex: none;
  }
  .c-meta strong {
    display: block;
    font-size: 13px;
  }
  .c-meta time {
    font-size: 11px;
    color: var(--muted);
  }
  .c-text {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--text-2);
    white-space: pre-wrap;
    word-break: break-word;
  }

  @media (max-width: 720px) {
    .drawer {
      width: 100%;
    }
    .drawer-backdrop {
      display: block;
      position: absolute;
      inset: 0;
      background: rgba(8, 14, 26, 0.45);
      z-index: 44;
    }
  }
</style>
