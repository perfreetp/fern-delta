/**
 * 剪贴板 TSV 与本地文件导入导出工具（纯浏览器 API）。
 */

/** 二维数组 -> 制表符分隔文本（单元格内的 Tab/换行做转义保留） */
export function matrixToTSV(matrix) {
  return matrix
    .map((row) =>
      row
        .map((cell) => {
          const s = cell === null || cell === undefined ? '' : String(cell);
          // TSV 约定：含制表/换行/引号时用双引号包裹并转义
          if (/[\t\n\r"]/.test(s)) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        })
        .join('\t')
    )
    .join('\n');
}

/**
 * 解析 TSV 文本为二维数组。
 * 支持引号包裹、"" 转义、\r\n / \n / \r 换行。
 */
export function parseTSV(text) {
  const matrix = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const src = String(text ?? '');

  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === '\t') {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      // 消费 \r\n
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      matrix.push(row);
      row = [];
      field = '';
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  // 最后一个字段/行
  if (field !== '' || row.length > 0) {
    row.push(field);
    matrix.push(row);
  }
  // 去掉尾部完全空行（复制时末尾换行造成）
  while (matrix.length && matrix[matrix.length - 1].length === 1 && matrix[matrix.length - 1][0] === '') {
    matrix.pop();
  }
  return matrix;
}

/** 复制文本到剪贴板，带 execCommand 回退 */
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 落到回退方案
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** 触发浏览器下载文本文件 */
export function downloadText(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadJSON(filename, obj) {
  downloadText(filename, JSON.stringify(obj), 'application/json;charset=utf-8');
}

/** 读取 File 为文本 */
export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('文件读取失败'));
    reader.readAsText(file, 'utf-8');
  });
}

/** 生成带时间戳的文件名 */
export function timestampName(prefix, ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
}

/** 简单 CSV 转义 */
export function toCSV(matrix) {
  return matrix
    .map((row) =>
      row
        .map((cell) => {
          const s = cell === null || cell === undefined ? '' : String(cell);
          return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    )
    .join('\r\n');
}
