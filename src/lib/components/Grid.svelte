<script>
  import { onMount, onDestroy, tick } from 'svelte';
  import { store } from '$lib/ledger/store.svelte.js';
  import { ui } from '$lib/ledger/ui.svelte.js';
  import { history, CellEditCommand, BatchCellCommand, ResizeCommand } from '$lib/ledger/history.svelte.js';
  import {
    ROW_NO_WIDTH,
    ROW_HEIGHT,
    HEADER_HEIGHT,
    OVERSCAN,
    SCHEMA_BY_KEY
  } from '$lib/ledger/schema.js';
  import { parseTSV, matrixToTSV } from '$lib/ledger/io.js';
  import { coerceValue, rawDraft } from '$lib/ledger/format.js';

  const RH = ROW_HEIGHT;
  const HH = HEADER_HEIGHT;

  let viewport;
  let editInput;

  /* ---------- 虚拟滚动视口状态 ---------- */
  let scrollTop = $state(0);
  let viewH = $state(600);
  let viewW = $state(1200);
  let editing = $state(null); // { r, c, draft }

  /* ---------- 非响应式交互状态 ---------- */
  let dragging = false;
  let resizeState = null;
  let rafId = 0;
  let ro = null;

  /* ---------- 派生数据 ---------- */
  const cols = $derived(store.gridColumns);
  const allRows = $derived.by(() => {
    store.filterVersion;
    return store.filteredRows;
  });
  // 读取 dataVersion 使可见单元格文本在编辑/撤销/粘贴后重算
  const dataVersion = $derived(store.dataVersion);

  const totalRowsH = $derived(allRows.length * RH);
  const totalWidth = $derived(ROW_NO_WIDTH + cols.reduce((sum, c) => sum + c.width, 0));
  const canvasW = $derived(Math.max(totalWidth, viewW));

  const startIdx = $derived(Math.max(0, Math.floor(scrollTop / RH) - OVERSCAN));
  const endIdx = $derived(
    Math.min(allRows.length, Math.ceil((scrollTop + viewH - HH) / RH) + OVERSCAN + 1)
  );
  const visibleRows = $derived(allRows.slice(startIdx, endIdx));

  /** 每列布局：在“显示顺序”中的自然 left（锁定列即 sticky left） */
  const layout = $derived.by(() => {
    let x = ROW_NO_WIDTH;
    return cols.map((col) => {
      const left = x;
      x += col.width;
      return { col, width: col.width, left, sticky: !!col.locked, stickyLeft: col.locked ? left : 0 };
    });
  });

  const frozenWidth = $derived(ROW_NO_WIDTH + cols.filter((c) => c.locked).reduce((s, c) => s + c.width, 0));

  /* 筛选变化后把选区复位到左上角，避免坐标越界 */
  $effect(() => {
    store.filterVersion;
    ui.setSelection(0, 0, 0, 0);
  });

  /* 上报实际渲染行数 */
  $effect(() => {
    ui.renderedRows = visibleRows.length;
  });

  /* ---------- 工具 ---------- */
  function cellText(row, col) {
    void dataVersion; // 建立对数据版本的追踪
    return store.displayText(row, col);
  }

  function inRect(r, c) {
    const rc = ui.rect;
    return r >= rc.r0 && r <= rc.r1 && c >= rc.c0 && c <= rc.c1;
  }
  function isActive(r, c) {
    return ui.selection.ar === r && ui.selection.ac === c;
  }
  function isWholeColSelected(c) {
    const rc = ui.rect;
    return rc.c0 === c && rc.c1 === c && rc.r0 === 0 && rc.r1 >= allRows.length - 1;
  }

  function cellStyle(lay) {
    const justify =
      lay.col.align === 'right' ? 'flex-end' : lay.col.align === 'center' ? 'center' : 'flex-start';
    return `width:${lay.width}px;${lay.sticky ? `left:${lay.stickyLeft}px;` : ''}justify-content:${justify};`;
  }
  function thStyle(lay) {
    return `width:${lay.width}px;${lay.sticky ? `left:${lay.stickyLeft}px;` : ''}`;
  }

  function colOffset(c) {
    let x = ROW_NO_WIDTH;
    for (let i = 0; i < c && i < cols.length; i++) x += cols[i].width;
    return x;
  }

  /** 把单元格滚动到可视区域（键盘导航/外部调用） */
  function scrollIntoView(r, c) {
    const el = viewport;
    if (!el) return;
    const yTop = HH + r * RH;
    const yBot = yTop + RH;
    const top = el.scrollTop;
    if (yTop < top + HH) el.scrollTop = Math.max(0, yTop - HH);
    else if (yBot > top + el.clientHeight) el.scrollTop = yBot - el.clientHeight;

    if (c >= 0 && c < cols.length && !cols[c].locked) {
      const x = colOffset(c);
      const w = cols[c].width;
      const left = el.scrollLeft;
      if (x < left + frozenWidth) el.scrollLeft = Math.max(0, x - frozenWidth);
      else if (x + w > left + el.clientWidth) el.scrollLeft = x + w - el.clientWidth;
    }
  }

  /* ---------- 滚动 ---------- */
  function onScroll() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      const el = viewport;
      if (!el) return;
      if (el.scrollTop !== scrollTop) scrollTop = el.scrollTop;
    });
  }

  /* ---------- 选区鼠标交互 ---------- */
  function onCellPointerDown(e, r, c) {
    if (e.button !== 0) return;
    // 点击正在编辑的输入框内部：交给编辑器处理光标/选择，不触发单元格选中与提交
    if (e.target && e.target.closest && e.target.closest('.cell-editor')) return;
    if (editing) commitEdit();
    viewport?.focus({ preventScroll: true });
    if (e.shiftKey) {
      ui.selection.fr = r;
      ui.selection.fc = c;
    } else {
      ui.setSelection(r, c, r, c);
    }
    dragging = true;
  }

  function onRowNumPointerDown(e, r) {
    if (e.button !== 0) return;
    viewport?.focus({ preventScroll: true });
    ui.setSelection(r, 0, r, 0);
    dragging = false;
  }

  function onHeaderPointerDown(e, c) {
    if (e.button !== 0) return;
    e.preventDefault();
    viewport?.focus({ preventScroll: true });
    ui.setSelection(0, c, Math.max(0, allRows.length - 1), c);
  }

  function onPointerMove(e) {
    if (resizeState) {
      const rs = resizeState;
      store.setColumnWidth(rs.key, rs.oldWidth + (e.clientX - rs.startX));
      return;
    }
    if (!dragging) return;

    // 拖选到视口边缘时自动滚动
    const el = viewport;
    if (el) {
      const rect = el.getBoundingClientRect();
      const EDGE = 28;
      const STEP = 18;
      if (e.clientY < rect.top + EDGE) el.scrollTop -= STEP;
      else if (e.clientY > rect.bottom - EDGE) el.scrollTop += STEP;
      if (e.clientX < rect.left + EDGE) el.scrollLeft -= STEP;
      else if (e.clientX > rect.right - EDGE) el.scrollLeft += STEP;
    }

    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-cell]');
    if (hit) {
      const r = Number(hit.dataset.r);
      const c = Number(hit.dataset.c);
      if (Number.isFinite(r) && Number.isFinite(c)) {
        const s = ui.selection;
        if (s.fr !== r || s.fc !== c) {
          s.fr = r;
          s.fc = c;
        }
      }
    }
  }

  function onPointerUp() {
    if (resizeState) {
      const rs = resizeState;
      resizeState = null;
      document.body.classList.remove('col-resizing');
      const col = store.columns.find((x) => x.key === rs.key);
      const finalW = col ? col.width : rs.oldWidth;
      if (Math.abs(finalW - rs.oldWidth) >= 1) {
        // 拖拽过程中宽度已实时生效，这里仅把整条拖拽作为一个历史条目记录
        history.record(new ResizeCommand(rs.key, rs.oldWidth, finalW));
      }
    }
    dragging = false;
  }

  /* ---------- 列宽拖拽 / 双击复位 ---------- */
  function onResizeDown(e, col) {
    e.preventDefault();
    e.stopPropagation();
    viewport?.focus({ preventScroll: true });
    resizeState = { key: col.key, startX: e.clientX, oldWidth: col.width };
    document.body.classList.add('col-resizing');
  }

  function onResizeDbl(e, col) {
    e.stopPropagation();
    const def = SCHEMA_BY_KEY[col.key];
    if (!def) return;
    const oldW = col.width;
    store.resetColumnWidth(col.key);
    if (oldW !== def.width) history.record(new ResizeCommand(col.key, oldW, def.width));
  }

  /* ---------- 编辑 ---------- */
  function startEdit(r, c, initial = '') {
    const col = cols[c];
    const row = allRows[r];
    if (!col || !row) return;
    if (!store.isArchivist) {
      ui.openDrawer(row.id);
      return;
    }
    if (col.type === 'formula' || col.type === 'status' || !col.editable) {
      ui.toast(`「${col.title}」是自动计算列，由公式/状态生成，不可直接编辑`, 'info');
      return;
    }
    if (row.locked) {
      ui.toast('该行已归档锁定，为只读行（粘贴批量覆盖时同样跳过）', 'warning', 2600);
      return;
    }
    editing = { r, c, draft: initial === '' ? rawDraft(col, row[col.key]) : initial };
    tick().then(() => {
      if (editInput) {
        editInput.focus();
        editInput.select();
      }
    });
  }

  function cancelEdit() {
    editing = null;
  }

  function commitEdit(move) {
    const ed = editing;
    if (!ed) return;
    const { r, c, draft } = ed;
    editing = null;
    const col = cols[c];
    const row = allRows[r];
    if (!col || !row) return;

    const res = coerceValue(col, draft);
    if (!res.ok) {
      ui.toast(res.error || '输入内容无效，已放弃', 'error');
    } else {
      const oldVal = row[col.key] === undefined ? null : row[col.key];
      const newVal = res.value;
      const same =
        oldVal === newVal ||
        (oldVal === null && (newVal === null || newVal === '')) ||
        String(oldVal ?? '') === String(newVal ?? '');
      if (!same) {
        history.push(new CellEditCommand(row.id, col.key, oldVal ?? null, newVal));
      }
    }

    if (move) {
      let nr = r;
      let nc = c;
      if (move === 'down') nr = Math.min(allRows.length - 1, r + 1);
      if (move === 'up') nr = Math.max(0, r - 1);
      if (move === 'right') nc = Math.min(cols.length - 1, c + 1);
      if (move === 'left') nc = Math.max(0, c - 1);
      ui.setSelection(nr, nc, nr, nc);
      scrollIntoView(nr, nc);
      // 移动到可编辑单元格时直接进入编辑（Excel 式录入流）
      if (move === 'down' || move === 'right') {
        const targetCol = cols[nc];
        if (store.isArchivist && targetCol && targetCol.editable && targetCol.type !== 'formula' && targetCol.type !== 'status') {
          startEdit(nr, nc);
        }
      }
    }
  }

  function onEditKeydown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitEdit(e.shiftKey ? 'up' : 'down');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      commitEdit(e.shiftKey ? 'left' : 'right');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    }
  }

  function onCellDblClick(e, r, c) {
    e.preventDefault();
    startEdit(r, c);
  }

  /* ---------- 复制 / 粘贴 ---------- */
  function buildTSV() {
    const rc = ui.rect;
    const matrix = [];
    for (let r = rc.r0; r <= rc.r1; r++) {
      const row = allRows[r];
      if (!row) continue;
      const line = [];
      for (let c = rc.c0; c <= rc.c1; c++) {
        line.push(store.rawValueForClipboard(row, cols[c]));
      }
      matrix.push(line);
    }
    return matrixToTSV(matrix);
  }

  function onCopy(e) {
    if (editing) return; // 编辑框内使用原生复制
    const rc = ui.rect;
    if (rc.r1 < rc.r0 || rc.c1 < rc.c0) return;
    const tsv = buildTSV();
    try {
      e.clipboardData?.setData('text/plain', tsv);
      e.preventDefault();
      const n = (rc.r1 - rc.r0 + 1) * (rc.c1 - rc.c0 + 1);
      ui.toast(`已复制 ${n.toLocaleString()} 格（制表符分隔，可粘贴到 Excel）`, 'success', 1800);
    } catch {
      // 某些环境 clipboardData 不可写时忽略
    }
  }

  function applyPasteText(text) {
    if (!store.isArchivist) {
      ui.toast('会诊专家为只读角色：不能粘贴覆盖，可在行详情中添加批注', 'error', 3200);
      return;
    }
    const matrix = parseTSV(text);
    if (!matrix.length) return;
    const anchor = ui.activeCell;
    const aR = anchor.r;
    const aC = anchor.c;
    const maxR = allRows.length - 1;
    const maxC = cols.length - 1;

    const changes = [];
    let skipped = 0;
    let invalid = 0;
    const maxWidth = Math.max(...matrix.map((m) => m.length));

    for (let i = 0; i < matrix.length; i++) {
      for (let j = 0; j < matrix[i].length; j++) {
        const r = aR + i;
        const c = aC + j;
        if (r > maxR || c > maxC) {
          skipped++;
          continue;
        }
        const row = allRows[r];
        const col = cols[c];
        if (!row || !col) {
          skipped++;
          continue;
        }
        // 跳过只读行（归档锁定行）与自动计算列
        if (row.locked || col.type === 'formula' || col.type === 'status' || !col.editable) {
          skipped++;
          continue;
        }
        const parsed = coerceValue(col, matrix[i][j]);
        if (!parsed.ok) {
          invalid++;
          skipped++;
          continue;
        }
        const oldVal = row[col.key] === undefined ? null : row[col.key];
        const newVal = parsed.value;
        const same =
          oldVal === newVal ||
          (oldVal === null && (newVal === null || newVal === '')) ||
          String(oldVal ?? '') === String(newVal ?? '');
        if (!same) changes.push({ rowId: row.id, key: col.key, old: oldVal ?? null, new: newVal });
      }
    }

    if (!changes.length) {
      ui.toast(`粘贴完成：没有可覆盖的单元格（跳过 ${skipped} 个只读/公式/无效格）`, 'info', 3000);
      return;
    }
    history.push(new BatchCellCommand(changes, `粘贴 ${changes.length} 格`));

    // 选区扩展到实际粘贴区域
    const endR = Math.min(maxR, aR + matrix.length - 1);
    const endC = Math.min(maxC, aC + maxWidth - 1);
    ui.setSelection(aR, aC, endR, endC);
    scrollIntoView(aR, aC);

    const parts = [`已粘贴覆盖 ${changes.length.toLocaleString()} 格`];
    if (skipped) parts.push(`跳过 ${skipped} 格（只读行/公式列/越界/无效值）`);
    ui.toast(parts.join('，'), 'success', 3400);
  }

  function onPaste(e) {
    if (editing) return; // 编辑框内原生粘贴
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    applyPasteText(text);
  }

  /* ---------- 清除选区 ---------- */
  function clearSelection() {
    if (!store.isArchivist) {
      ui.toast('会诊专家为只读角色，不能清除内容', 'error');
      return;
    }
    const rc = ui.rect;
    const changes = [];
    let skipped = 0;
    for (let r = rc.r0; r <= rc.r1; r++) {
      const row = allRows[r];
      if (!row) continue;
      for (let c = rc.c0; c <= rc.c1; c++) {
        const col = cols[c];
        if (!col) continue;
        if (row.locked || col.type === 'formula' || col.type === 'status' || !col.editable) {
          skipped++;
          continue;
        }
        const oldVal = row[col.key] === undefined ? null : row[col.key];
        if (oldVal !== null && oldVal !== '') changes.push({ rowId: row.id, key: col.key, old: oldVal, new: null });
      }
    }
    if (changes.length) {
      history.push(new BatchCellCommand(changes, `清除 ${changes.length} 格`));
      ui.toast(`已清除 ${changes.length} 格${skipped ? `，跳过 ${skipped} 个只读/公式格` : ''}`, 'success');
    } else {
      ui.toast('选区中没有可清除的内容', 'info');
    }
  }

  /* ---------- 键盘导航 ---------- */
  function onKeyDown(e) {
    if (editing) return;
    if (allRows.length === 0 || cols.length === 0) return;
    const s = ui.selection;
    const r = s.ar;
    const c = s.ac;
    const maxR = allRows.length - 1;
    const maxC = cols.length - 1;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key;

    if (ctrl && k.toLowerCase() === 'a') {
      e.preventDefault();
      ui.setSelection(0, 0, maxR, maxC);
      scrollIntoView(0, 0);
      return;
    }
    if (ctrl && k === 'Home') {
      e.preventDefault();
      ui.setSelection(0, 0);
      scrollIntoView(0, 0);
      return;
    }
    if (ctrl && k === 'End') {
      e.preventDefault();
      ui.setSelection(maxR, maxC);
      scrollIntoView(maxR, maxC);
      return;
    }

    if (k.startsWith('Arrow')) {
      e.preventDefault();
      const extend = e.shiftKey;
      // 普通移动以锚点（=活动格）为基准并折叠选区；
      // Shift 扩展以当前焦点为基准，使连续按键逐格累积。
      const baseR = extend ? s.fr : s.ar;
      const baseC = extend ? s.fc : s.ac;
      let nr = baseR;
      let nc = baseC;
      if (k === 'ArrowUp') nr = Math.max(0, baseR - 1);
      else if (k === 'ArrowDown') nr = Math.min(maxR, baseR + 1);
      else if (k === 'ArrowLeft') nc = Math.max(0, baseC - 1);
      else if (k === 'ArrowRight') nc = Math.min(maxC, baseC + 1);
      if (extend) {
        ui.selection.fr = nr;
        ui.selection.fc = nc;
      } else {
        ui.setSelection(nr, nc, nr, nc);
      }
      scrollIntoView(nr, nc);
      return;
    }

    if (k === 'Tab') {
      e.preventDefault();
      let nr = r;
      let nc = c + (e.shiftKey ? -1 : 1);
      if (nc > maxC) {
        nc = 0;
        nr = Math.min(maxR, r + 1);
      } else if (nc < 0) {
        nc = maxC;
        nr = Math.max(0, r - 1);
      }
      ui.setSelection(nr, nc);
      scrollIntoView(nr, nc);
      return;
    }

    if (k === 'Enter' || k === 'F2') {
      e.preventDefault();
      startEdit(r, c);
      return;
    }

    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      clearSelection();
      return;
    }

    if (k === 'Escape') {
      ui.setSelection(r, c);
      return;
    }

    // 可打印字符：直接进入编辑并以该字符起始（Excel 式）
    if (!ctrl && !e.altKey && k.length === 1 && !e.isComposing) {
      e.preventDefault();
      startEdit(r, c, k);
    }
  }

  /* ---------- 生命周期 ---------- */
  onMount(() => {
    ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        viewW = rect.width;
        viewH = rect.height;
      }
    });
    ro.observe(viewport);
    viewW = viewport.clientWidth;
    viewH = viewport.clientHeight;

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    ui.revealHandler = (r, c) => scrollIntoView(r, c);
  });

  onDestroy(() => {
    if (typeof window === 'undefined') return;
    ro?.disconnect();
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    document.body.classList.remove('col-resizing');
    ui.revealHandler = null;
  });
</script>

<div
  class="grid-viewport scroll-surface"
  bind:this={viewport}
  onscroll={onScroll}
  oncopy={onCopy}
  onpaste={onPaste}
  onkeydown={onKeyDown}
  tabindex="0"
  role="grid"
  aria-label="病理切片借阅台账表格"
  aria-rowcount={allRows.length}
  aria-colcount={cols.length + 1}
>
  <div class="grid-canvas" style="width:{canvasW}px">
    <!-- ============ 冻结表头 ============ -->
    <div class="grid-header" style="height:{HH}px" role="row">
      <div
        class="th th-corner"
        style="width:{ROW_NO_WIDTH}px;left:0"
        role="columnheader"
        title="行号列：筛选后仍连续编号；点击行号查看该行详情"
        onpointerdown={(e) => {
          e.preventDefault();
          viewport?.focus({ preventScroll: true });
        }}
      >
        <span class="th-text">行号</span>
      </div>
      {#each cols as col, c (col.key)}
        {@const lay = layout[c]}
        <div
          class="th"
          class:sticky-l={col.locked}
          class:col-selected={isWholeColSelected(c)}
          style={thStyle(lay)}
          role="columnheader"
          onpointerdown={(e) => onHeaderPointerDown(e, c)}
        >
          <span class="th-text" title={col.title + (col.formula ? `\n公式：${col.formula}` : '')}>
            {col.title}
          </span>
          {#if col.type === 'formula'}
            <span class="fx-badge" title={col.formulaLabel || col.formula}>fx</span>
          {/if}
          <button
            class="col-resizer"
            aria-label={`拖动调整「${col.title}」列宽，双击复位`}
            title="拖动调整列宽 · 双击恢复默认"
            onpointerdown={(e) => onResizeDown(e, col)}
            ondblclick={(e) => onResizeDbl(e, col)}
          ></button>
        </div>
      {/each}
      <div class="th-filler" aria-hidden="true"></div>
    </div>

    <!-- ============ 虚拟表体 ============ -->
    <div class="grid-body" style="height:{totalRowsH}px" role="presentation">
      {#each visibleRows as row, i (row.id)}
        {@const r = startIdx + i}
        <div
          class="grid-row"
          class:row-active={ui.drawerRowId === row.id}
          style="top:{r * RH}px;height:{RH}px;width:{canvasW}px"
          role="row"
        >
          <!-- 常驻行号列（冻结） -->
          <div
            class="cell rownum tnum"
            style="width:{ROW_NO_WIDTH}px;left:0"
            title="点击展开该行借阅历史与专家批注"
            onpointerdown={(e) => onRowNumPointerDown(e, r)}
            onclick={() => ui.openDrawer(row.id)}
            role="rowheader"
          >
            <span class="rn-num">{r + 1}</span>
            {#if row.locked}
              <span class="rn-lock" title="归档锁定行：粘贴时跳过">🔒</span>
            {/if}
            {#if row.comments && row.comments.length > 0}
              <span class="rn-comment" title={`${row.comments.length} 条专家批注`}>{row.comments.length}</span>
            {/if}
            <svg class="rn-chev" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>

          {#each cols as col, c (col.key)}
            {@const lay = layout[c]}
            <div
              class="cell"
              class:sticky-l={col.locked}
              class:sel={inRect(r, c)}
              class:active={isActive(r, c)}
              class:editing-cell={editing && editing.r === r && editing.c === c}
              style={cellStyle(lay)}
              data-cell="1"
              data-r={r}
              data-c={c}
              role="gridcell"
              aria-selected={inRect(r, c)}
              onpointerdown={(e) => onCellPointerDown(e, r, c)}
              ondblclick={(e) => onCellDblClick(e, r, c)}
            >
              {#if editing && editing.r === r && editing.c === c}
                <input
                  class="cell-editor"
                  bind:this={editInput}
                  bind:value={editing.draft}
                  onkeydown={onEditKeydown}
                  onblur={() => commitEdit()}
                  autocomplete="off"
                  spellcheck="false"
                  aria-label={`编辑 ${col.title}`}
                />
              {:else}
                <span class="cell-value tnum" class:is-formula={col.type === 'formula'}>
                  {cellText(row, col)}
                </span>
                {#if col.key === 'slideNo' && row.comments && row.comments.length > 0}
                  <span class="cell-flag" title="该切片有专家批注"></span>
                {/if}
              {/if}
            </div>
          {/each}
          <div class="cell-filler" aria-hidden="true"></div>
        </div>
      {/each}
    </div>
  </div>

  {#if allRows.length === 0}
    <div class="empty-state">
      <div class="empty-icon">🗂️</div>
      <div class="empty-title">没有符合筛选条件的切片记录</div>
      <div class="empty-sub">可调整关键词或状态筛选，或清除全部筛选</div>
      <button class="btn primary" onclick={() => store.clearFilter()}>清除筛选条件</button>
    </div>
  {/if}
</div>

<style>
  .grid-viewport {
    position: absolute;
    inset: 0;
    overflow: auto;
    background: var(--panel);
    outline: none;
    user-select: none;
    -webkit-user-select: none;
    overscroll-behavior: contain;
  }
  .grid-canvas {
    position: relative;
    min-width: 100%;
  }

  /* ===== 表头 ===== */
  .grid-header {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: stretch;
    background: var(--header-bg);
    box-shadow: 0 1px 0 var(--border-strong);
  }
  .th {
    position: relative;
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border-strong);
    background: var(--header-bg);
    color: var(--text-2);
    font-weight: 600;
    font-size: 12.5px;
    white-space: nowrap;
    cursor: default;
    overflow: visible;
  }
  .th.sticky-l {
    position: sticky;
    z-index: 31;
    background: var(--frozen-header-bg);
    box-shadow: 1px 0 0 var(--border);
  }
  .th-corner {
    position: sticky;
    left: 0;
    z-index: 32;
    background: var(--frozen-header-bg);
    justify-content: center;
  }
  .th-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }
  .th.col-selected {
    background: var(--accent-soft-2);
    color: var(--accent);
  }
  .fx-badge {
    flex: none;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 700;
    font-style: italic;
    color: var(--accent);
    background: var(--accent-soft);
    border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
    border-radius: 4px;
    padding: 0 3px;
    line-height: 15px;
  }
  .th-filler {
    flex: 1 1 auto;
    background: var(--header-bg);
    border-bottom: 1px solid var(--border-strong);
  }

  /* 列宽拖拽手柄 */
  .col-resizer {
    position: absolute;
    top: 0;
    right: -3px;
    width: 7px;
    height: 100%;
    padding: 0;
    border: none;
    background: transparent;
    cursor: col-resize;
    z-index: 5;
  }
  .col-resizer::after {
    content: '';
    position: absolute;
    top: 22%;
    bottom: 22%;
    left: 3px;
    width: 2px;
    border-radius: 2px;
    background: transparent;
    transition: background 0.12s;
  }
  .col-resizer:hover::after,
  .th:has(.col-resizer:hover) .col-resizer::after {
    background: var(--accent);
  }
  :global(body.col-resizing),
  :global(body.col-resizing *) {
    cursor: col-resize !important;
    user-select: none !important;
  }

  /* ===== 表体行 ===== */
  .grid-body {
    position: relative;
  }
  .grid-row {
    position: absolute;
    left: 0;
    display: flex;
    align-items: stretch;
  }
  .grid-row.row-active .cell.rownum {
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .cell {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    padding: 0 8px;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    background: var(--panel);
    overflow: hidden;
    cursor: cell;
  }
  .cell.sticky-l {
    position: sticky;
    z-index: 9;
    background: var(--frozen-bg);
    box-shadow: 1px 0 0 var(--border);
  }
  .cell.rownum {
    position: sticky;
    left: 0;
    z-index: 10;
    background: var(--frozen-bg);
    justify-content: center;
    gap: 3px;
    color: var(--muted);
    font-size: 12px;
    cursor: pointer;
  }
  .cell-value {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.3;
  }
  .cell-value.is-formula {
    color: var(--accent);
    font-weight: 600;
  }

  /* 悬停 */
  .grid-row:hover .cell {
    background: var(--hover);
  }
  .grid-row:hover .cell.sticky-l,
  .grid-row:hover .cell.rownum {
    background: var(--hover);
  }

  /* 选区 */
  .cell.sel {
    background: var(--selection);
  }
  .grid-row:hover .cell.sel {
    background: var(--selection-strong);
  }
  .cell.active {
    box-shadow: inset 0 0 0 2px var(--accent);
    z-index: 12;
  }
  .cell.active.sticky-l,
  .cell.active.rownum {
    z-index: 13;
  }
  .cell.editing-cell {
    padding: 0;
    overflow: visible;
    background: var(--panel) !important;
    box-shadow: inset 0 0 0 2px var(--accent);
    z-index: 14;
  }

  /* 批注标记 */
  .cell-flag {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--warning);
    margin-left: 5px;
    box-shadow: 0 0 0 2px var(--panel);
  }
  .rn-num {
    min-width: 26px;
    text-align: right;
  }
  .rn-chev {
    width: 11px;
    height: 11px;
    opacity: 0;
    color: var(--muted);
    flex: none;
    transition: opacity 0.12s;
  }
  .cell.rownum:hover .rn-chev {
    opacity: 1;
  }
  .rn-comment {
    position: absolute;
    top: 2px;
    right: 3px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    background: var(--warning);
    color: #fff;
    font-size: 9.5px;
    font-weight: 700;
    line-height: 14px;
    text-align: center;
  }
  .rn-lock {
    font-size: 10px;
    line-height: 1;
  }

  .cell-filler {
    flex: 1 1 auto;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
  }

  /* 编辑器 */
  .cell-editor {
    width: 100%;
    height: 100%;
    border: none;
    outline: none;
    padding: 0 8px;
    background: var(--panel);
    color: var(--text);
    font-size: 13.5px;
    font-family: inherit;
    user-select: text;
    box-shadow: none;
  }

  /* 空状态 */
  .empty-state {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: color-mix(in srgb, var(--panel) 88%, transparent);
    z-index: 5;
    pointer-events: none;
  }
  .empty-state .btn {
    pointer-events: auto;
    margin-top: 6px;
  }
  .empty-icon {
    font-size: 44px;
    opacity: 0.7;
  }
  .empty-title {
    font-size: 16px;
    font-weight: 700;
    color: var(--text);
  }
  .empty-sub {
    color: var(--muted);
    font-size: 13px;
  }
</style>
