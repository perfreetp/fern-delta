// 基于 LCS 的逐行（逐条）对比，产出左右对齐的行，供冲突弹窗与审核对比使用。
// row.kind: 'same' | 'del'（仅旧侧）| 'add'（仅新侧）| 'change'（两侧都有但不同）
export function diffRows(oldText, newText) {
  const a = String(oldText == null ? '' : oldText).split(/\r?\n/);
  const b = String(newText == null ? '' : newText).split(/\r?\n/);
  const n = a.length;
  const m = b.length;

  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const script = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      script.push({ t: 'eq', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      script.push({ t: 'del', text: a[i] });
      i++;
    } else {
      script.push({ t: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) script.push({ t: 'del', text: a[i++] });
  while (j < m) script.push({ t: 'add', text: b[j++] });

  const rows = [];
  let k = 0;
  while (k < script.length) {
    const s = script[k];
    if (s.t === 'eq') {
      rows.push({ kind: 'same', left: s.text, right: s.text });
      k++;
    } else {
      const dels = [];
      const adds = [];
      while (k < script.length && script[k].t !== 'eq') {
        if (script[k].t === 'del') dels.push(script[k].text);
        else adds.push(script[k].text);
        k++;
      }
      const len = Math.max(dels.length, adds.length);
      for (let x = 0; x < len; x++) {
        const l = dels[x] ?? null;
        const r = adds[x] ?? null;
        rows.push({
          kind: l != null && r != null ? 'change' : l != null ? 'del' : 'add',
          left: l,
          right: r,
        });
      }
    }
  }
  return rows;
}

// 统计差异行数（用于“有 N 处差异”提示）
export function diffStats(oldText, newText) {
  const rows = diffRows(oldText, newText);
  return rows.reduce(
    (acc, r) => {
      if (r.kind === 'del') acc.removed++;
      else if (r.kind === 'add') acc.added++;
      else if (r.kind === 'change') { acc.changed++; acc.removed++; acc.added++; }
      return acc;
    },
    { same: 0, added: 0, removed: 0, changed: 0 }
  );
}
