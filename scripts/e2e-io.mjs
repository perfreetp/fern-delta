/**
 * 导入/导出文件链路 E2E（系统 Chrome + puppeteer-core）：
 *   node scripts/e2e-io.mjs
 * 1) 菜单导出 JSON 备份并校验内容；2) 导出 CSV 校验 BOM/表头；
 * 3) 上传一个 2 行的 JSON 备份 → 确认替换 → 网格变为 2 行、公式正确、携带批注可在侧栏看到。
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:4173/';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileDir = join(tmpdir(), 'sl-e2e-io-profile');
const dlDir = join(tmpdir(), 'sl-e2e-downloads');
rmSync(profileDir, { recursive: true, force: true });
rmSync(dlDir, { recursive: true, force: true });
mkdirSync(profileDir, { recursive: true });
mkdirSync(dlDir, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForDownload(re, timeout = 25000) {
  const t = Date.now();
  while (Date.now() - t < timeout) {
    const f = readdirSync(dlDir).find((n) => re.test(n) && !n.endsWith('.crdownload'));
    if (f) return join(dlDir, f);
    await sleep(250);
  }
  return null;
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profileDir,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--window-size=1600,1000', '--lang=zh-CN']
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

try {
  const cdp = await page.createCDPSession();
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir });

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.querySelector('.loading-overlay'), { timeout: 180000 });
  await sleep(600);

  console.log('\n== 导出 JSON 备份 ==');
  const menuBtns = await page.$$('header.toolbar .menu-wrap > button.btn');
  check('工具栏存在“列”和“导出”两个菜单按钮', menuBtns.length >= 2, `count=${menuBtns.length}`);
  await menuBtns[1].click(); // 导出
  await sleep(250);
  await page.click('.dropdown button:first-child'); // JSON 备份
  const jsonPath = await waitForDownload(/\.json$/);
  check('JSON 文件已下载', !!jsonPath, jsonPath || '未检测到下载');
  if (jsonPath) {
    const data = JSON.parse(readFileSync(jsonPath, 'utf8'));
    check('JSON 标识为本应用备份格式', data.app === 'pathology-slice-ledger' && data.version === 1);
    check('JSON 含 100,000 行', Array.isArray(data.rows) && data.rows.length === 100000, `rows=${data.rows?.length}`);
    check('JSON 含列配置（17 列）', Array.isArray(data.columns) && data.columns.length === 17, `cols=${data.columns?.length}`);
    const withComments = data.rows.filter((r) => Array.isArray(r.comments) && r.comments.length > 0).length;
    const withHistory = data.rows.filter((r) => Array.isArray(r.history) && r.history.length > 0).length;
    check('JSON 行内含借阅历史（全部行）与批注（部分行）', withHistory === 100000 && withComments > 5000,
      `history=${withHistory} commentsRows=${withComments}`);
  }

  console.log('\n== 导出 CSV 当前视图 ==');
  const menuBtns2 = await page.$$('header.toolbar .menu-wrap > button.btn');
  await menuBtns2[1].click();
  await sleep(250);
  await page.click('.dropdown button:nth-child(2)'); // CSV
  const csvPath = await waitForDownload(/\.csv$/);
  check('CSV 文件已下载', !!csvPath, csvPath || '未检测到下载');
  if (csvPath) {
    const raw = readFileSync(csvPath, 'utf8');
    check('CSV 带 UTF-8 BOM（Excel 中文兼容）', raw.charCodeAt(0) === 0xfeff);
    const firstLine = raw.replace(/^﻿/, '').split('\r\n')[0];
    check('CSV 表头含“行号/切片号/染色费(元)”', firstLine.includes('行号') && firstLine.includes('切片号') && firstLine.includes('染色费(元)'),
      firstLine.slice(0, 120));
    const dataLines = raw.replace(/^﻿/, '').split('\r\n').filter((l) => l.length > 0);
    check('CSV 含表头 + 100,000 数据行', dataLines.length === 100001, `lines=${dataLines.length}`);
  }

  console.log('\n== 导入 2 行小备份（替换）==');
  const importFile = join(dlDir, 'small-ledger.json');
  const small = {
    app: 'pathology-slice-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    columns: null,
    role: 'archivist',
    rows: [
      {
        id: 'R-T1', slideNo: 'QP-TEST-001', pathologyNo: 'BL-TEST-01', patientName: '导入测试甲', sex: '男', age: 40,
        department: '测试科', specimenType: '穿刺活检标本', diagnosis: '（测试）导入诊断A', stainCount: 2, unitPrice: 30,
        borrowDate: '2026-11-01', dueDate: '2026-12-31', returnDate: null, remark: '导入行', locked: false,
        history: [{ id: 'H-T1', action: '借出', borrowDate: '2026-11-01', returnDate: null, operator: '测试员', note: '导入历史' }],
        comments: []
      },
      {
        id: 'R-T2', slideNo: 'QP-TEST-002', pathologyNo: 'BL-TEST-02', patientName: '导入测试乙', sex: '女', age: 52,
        department: '测试科', specimenType: '手术切除标本', diagnosis: '（测试）导入诊断B', stainCount: 3, unitPrice: 10,
        borrowDate: '2026-10-01', dueDate: '2026-11-01', returnDate: '2026-11-20', remark: '', locked: false,
        history: [{ id: 'H-T2', action: '借出', borrowDate: '2026-10-01', returnDate: '2026-11-20', operator: '测试员', note: '' }],
        comments: [{ id: 'C-T1', author: '导入专家', text: '导入文件携带的批注内容', at: new Date().toISOString() }]
      }
    ]
  };
  writeFileSync(importFile, JSON.stringify(small), 'utf8');

  const fileInput = await page.$('input[type=file]');
  check('存在隐藏文件输入框', !!fileInput);
  await fileInput.uploadFile(importFile);
  await page.waitForSelector('.confirm-card', { timeout: 10000 });
  check('导入前弹出替换确认对话框', true);
  await page.click('.confirm-actions .btn.danger.solid');
  await page.waitForFunction(() => !document.querySelector('.loading-overlay'), { timeout: 60000 });
  await sleep(800);

  const afterImport = await page.evaluate(() => ({
    count: document.querySelector('.statusbar')?.innerText.match(/可见行数\s*([\d,]+)/)?.[1],
    total: document.querySelector('.statusbar')?.innerText.match(/全库\s*([\d,]+)\s*行/)?.[1],
    firstSlide: document.querySelector('[data-r="0"][data-c="0"] .cell-value')?.textContent.trim(),
    firstFee: document.querySelector('[data-r="0"][data-c="10"] .cell-value')?.textContent.trim(),
    secondSlide: document.querySelector('[data-r="1"][data-c="0"] .cell-value')?.textContent.trim(),
    rowDom: document.querySelectorAll('.grid-row').length
  }));
  check('导入后可见行数 = 2（整体替换）', afterImport.count === '2', JSON.stringify(afterImport));
  check('全库总数 = 2', afterImport.total === '2', `total=${afterImport.total}`);
  check('首行切片号来自导入文件', afterImport.firstSlide === 'QP-TEST-001', afterImport.firstSlide);
  check('导入行公式正确联动（2 片 × 30 = 60）', afterImport.firstFee === '60', `fee=${afterImport.firstFee}`);
  check('第二行切片号正确', afterImport.secondSlide === 'QP-TEST-002', afterImport.secondSlide);
  check('2 行全部挂载（无虚拟化裁剪）', afterImport.rowDom === 2, `dom=${afterImport.rowDom}`);

  // 打开第二行侧栏，验证导入携带的批注
  await page.click('.grid-row:nth-child(2) .cell.rownum');
  await sleep(500);
  const importedComment = await page.evaluate(() => [...document.querySelectorAll('.c-text')].some((el) => el.textContent.includes('导入文件携带的批注内容')));
  check('侧栏可见导入文件中的专家批注', importedComment);
  const importedHistory = await page.$$eval('.tl-item', (els) => els.length);
  check('侧栏可见导入的借阅历史', importedHistory >= 1, `history=${importedHistory}`);

  check('全程无页面未捕获错误', errors.length === 0, errors.slice(0, 2).join(' | ').slice(0, 200));
} catch (err) {
  console.error('IO E2E 异常:', err);
  process.exitCode = 1;
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n===== IO E2E：${results.length - failed.length}/${results.length} 通过 =====`);
  if (failed.length) {
    console.log('失败项:', failed.map((f) => f.name).join('；'));
    process.exitCode = 1;
  }
}
