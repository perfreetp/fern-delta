/**
 * 真实 Chrome（系统安装）端到端验证：
 *   node scripts/e2e-check.mjs
 * 覆盖：首屏 10 万行生成/虚拟滚动、冻结、键盘选区、复制 TSV、
 *       编辑→公式重算→撤销/重做、粘贴批量、筛选连续行号、
 *       专家只读+批注持久化、列隐藏/列宽拖拽+撤销、刷新后 IndexedDB 持久化、滚动定位。
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:4173/';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profileDir = join(tmpdir(), 'sl-e2e-chrome-profile');
rmSync(profileDir, { recursive: true, force: true });
mkdirSync(profileDir, { recursive: true });

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function combo(page, key) {
  await page.keyboard.down('Control');
  await page.keyboard.press(key);
  await page.keyboard.up('Control');
}
async function dblclick(page, selector) {
  await page.click(selector, { clickCount: 2 });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profileDir,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--window-size=1600,1000', '--lang=zh-CN']
});

const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });
const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + err.message));

try {
  const ctx = browser.defaultBrowserContext();
  await ctx.overridePermissions(BASE, ['clipboard-read', 'clipboard-write']);

  console.log('\n== 1. 首屏加载与 10 万行 ==');
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector('.loading-overlay'), { timeout: 180000 });
  const loadMs = Date.now() - t0;
  await sleep(800);
  check('加载遮罩消失（10万行生成+IDB写入完成）', true, `${loadMs}ms`);

  const stats = await page.evaluate(() => {
    const body = document.querySelector('.statusbar')?.innerText || '';
    const rows = document.querySelectorAll('.grid-row').length;
    const thCount = document.querySelectorAll('.grid-header .th:not(.th-corner)').length;
    const corner = !!document.querySelector('.th-corner');
    const canvasW = document.querySelector('.grid-canvas')?.style.width || '';
    const firstRn = document.querySelector('.grid-row .rn-num')?.textContent;
    const total = document.querySelector('.statusbar')?.innerText.match(/全库\s*([\d,]+)\s*行/)?.[1];
    return { body, rows, thCount, corner, canvasW, firstRn, total };
  });
  check('状态栏显示 可见行数 100,000', /可见行数\s*100,000/.test(stats.body));
  check('状态栏显示 全库 100,000（响应式总数）', stats.total === '100,000', `total=${stats.total}`);
  check('虚拟渲染行数远小于 10 万（DOM 行 ≈ 窗口+overscan）', stats.rows > 10 && stats.rows < 120, `DOM .grid-row=${stats.rows}`);
  check('数据表头列数 = 17（不含行号角头）', stats.thCount === 17, `th=${stats.thCount}`);
  check('行号冻结角头存在', stats.corner);
  check('画布总宽 > 视口（横向滚动内容）', parseInt(stats.canvasW, 10) > 2000, `canvasW=${stats.canvasW}`);
  check('首行连续行号为 1', stats.firstRn === '1', `firstRn=${stats.firstRn}`);

  console.log('\n== 2. 键盘移动与区域框选 ==');
  await page.click('[data-r="0"][data-c="0"] .cell-value');
  await sleep(120);
  const addr1 = await page.$eval('.addr', (el) => el.textContent);
  check('点击后活动单元格地址 B1（行号占 A）', addr1 === 'B1', `addr=${addr1}`);

  await page.keyboard.press('ArrowDown');
  await sleep(60);
  const addr2 = await page.$eval('.addr', (el) => el.textContent);
  check('方向键下移 → B2', addr2 === 'B2', `addr=${addr2}`);

  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.up('Shift');
  await sleep(120);
  const selText = await page.$eval('.statusbar', (el) => el.innerText);
  const m = selText.match(/选区\s*(\d+)\s*行\s*×\s*(\d+)\s*列\s*·\s*([\d,]+)\s*格/);
  check('Shift+方向键累积框选 2 行 × 3 列 = 6 格', !!m && m[1] === '2' && m[2] === '3' && m[3] === '6', m ? m[0] : 'no selection text');

  console.log('\n== 3. 复制输出 TSV ==');
  await combo(page, 'c');
  await sleep(300);
  const clip = await page.evaluate(async () => {
    try {
      return await navigator.clipboard.readText();
    } catch (e) {
      return '__CLIP_ERR__' + e.message;
    }
  });
  const clipLines = clip.split('\n');
  check('剪贴板为 TSV：2 行 × 3 列、含制表符', clip.includes('\t') && clipLines.length === 2 && clipLines[0].split('\t').length === 3,
    clip.slice(0, 100).replace(/\t/g, '␉'));
  check('复制内容对应框选区域（第2~3行、切片号/病理号/姓名）', /-00000[23]/.test(clip) && /\t/.test(clip));

  console.log('\n== 4. 双击编辑 → 公式联动重算 → 撤销/重做 ==');
  const before = await page.evaluate(() => {
    const num = (sel) => document.querySelector(sel + ' .cell-value')?.textContent.trim() || null;
    return {
      stain: num('[data-r="0"][data-c="8"]'),
      price: num('[data-r="0"][data-c="9"]'),
      fee: num('[data-r="0"][data-c="10"]')
    };
  });
  console.log('   编辑前:', JSON.stringify(before));
  await dblclick(page, '[data-r="0"][data-c="9"]'); // 单价列
  await sleep(150);
  check('双击进入编辑态（输入框出现）', !!(await page.$('[data-r="0"][data-c="9"] .cell-editor')));
  await page.click('[data-r="0"][data-c="9"] .cell-editor');
  await combo(page, 'a');
  await page.keyboard.type('100');
  await page.keyboard.press('Tab'); // 提交并右移到公式列（公式列不进入编辑）
  await sleep(300);
  const after = await page.evaluate(() => ({
    price: document.querySelector('[data-r="0"][data-c="9"] .cell-value')?.textContent.trim(),
    fee: document.querySelector('[data-r="0"][data-c="10"] .cell-value')?.textContent.trim()
  }));
  const stainNum = Number(String(before.stain).replace(/,/g, ''));
  const expectedFee = (stainNum * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  check('单价改为 100', after.price === '100', `price=${after.price}`);
  check(`染色费公式按依赖只重算该行 = ${stainNum}×100 = ${expectedFee}`, after.fee === expectedFee, `fee=${after.fee}`);
  const formulaStatus = await page.$eval('.formula-result', (el) => el.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');
  check('状态栏实时显示公式计算结果', /染色费/.test(formulaStatus) && formulaStatus.replace(/,/g, '').includes(expectedFee.replace(/,/g, '')), formulaStatus.slice(0, 90));

  await combo(page, 'z');
  await sleep(300);
  const undone = await page.evaluate(() => ({
    price: document.querySelector('[data-r="0"][data-c="9"] .cell-value')?.textContent.trim(),
    fee: document.querySelector('[data-r="0"][data-c="10"] .cell-value')?.textContent.trim()
  }));
  check('Ctrl+Z 撤销编辑，单价与公式恢复', undone.price === before.price && undone.fee === before.fee,
    `price=${undone.price} fee=${undone.fee} (before fee=${before.fee})`);
  await combo(page, 'y');
  await sleep(300);
  const redone = await page.evaluate(() => document.querySelector('[data-r="0"][data-c="10"] .cell-value')?.textContent.trim());
  check('Ctrl+Y 重做后公式再次更新', redone === expectedFee, `fee=${redone}`);
  await combo(page, 'z'); // 还原原始数据
  await sleep(200);

  console.log('\n== 5. 粘贴按区域逐格覆盖 ==');
  await page.click('[data-r="5"][data-c="2"] .cell-value');
  await sleep(100);
  await page.evaluate((tsv) => {
    const vp = document.querySelector('.grid-viewport');
    const dt = new DataTransfer();
    dt.setData('text/plain', tsv);
    vp.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  }, '测试患者甲\t测试性别甲\n测试患者乙\t测试性别乙');
  await sleep(300);
  const pasted = await page.evaluate(() => ({
    a: document.querySelector('[data-r="5"][data-c="2"] .cell-value')?.textContent.trim(),
    b: document.querySelector('[data-r="5"][data-c="3"] .cell-value')?.textContent.trim(),
    c: document.querySelector('[data-r="6"][data-c="2"] .cell-value')?.textContent.trim(),
    d: document.querySelector('[data-r="6"][data-c="3"] .cell-value')?.textContent.trim()
  }));
  check('区域粘贴逐格覆盖 2×2', pasted.a === '测试患者甲' && pasted.b === '测试性别甲' && pasted.c === '测试患者乙' && pasted.d === '测试性别乙',
    JSON.stringify(pasted));
  await combo(page, 'z');
  await sleep(300);
  const pasteUndone = await page.evaluate(() => document.querySelector('[data-r="5"][data-c="2"] .cell-value')?.textContent.trim());
  check('粘贴作为单个历史条目一次撤销', pasteUndone !== '测试患者甲', `restored=${pasteUndone}`);

  console.log('\n== 6. 筛选后行号连续 ==');
  await page.click('.search-input');
  await page.keyboard.type('不存在的关键词zzz');
  await sleep(500);
  check('无匹配时显示空状态且可见行数为 0', !!(await page.$('.empty-state')) &&
    (await page.evaluate(() => document.querySelector('.statusbar').innerText.match(/可见行数\s*([\d,]+)/)?.[1])) === '0');
  await page.click('.search-clear');
  await sleep(400);
  await page.select('.status-select', 'overdue');
  await sleep(700);
  const overdueInfo = await page.evaluate(() => ({
    cnt: document.querySelector('.statusbar').innerText.match(/可见行数\s*([\d,]+)/)?.[1],
    firstRn: document.querySelector('.grid-row .rn-num')?.textContent
  }));
  const overdueCount = Number(overdueInfo.cnt.replace(/,/g, ''));
  check('逾期筛选为子集且首行号仍为 1（连续编号）', overdueCount > 0 && overdueCount < 100000 && overdueInfo.firstRn === '1',
    `count=${overdueInfo.cnt} firstRn=${overdueInfo.firstRn}`);
  await page.select('.status-select', 'all');
  await sleep(400);

  console.log('\n== 7. 专家只读 + 行批注 ==');
  const roleBtns = await page.$$('.role-btn');
  await roleBtns[1].click();
  await sleep(300);
  const expertBadge = await page.$eval('.role-badge', (el) => el.textContent);
  check('切换到会诊专家角色', /会诊专家/.test(expertBadge), expertBadge.replace(/\s+/g, ' '));
  await dblclick(page, '[data-r="0"][data-c="2"]');
  await sleep(400);
  check('专家双击行打开详情侧栏', !!(await page.$('.drawer')));
  const drawerTitle = await page.$eval('.dh-slide', (el) => el.textContent).catch(() => '');
  check('侧栏显示该行切片号', /QP\d{4}-000001/.test(drawerTitle), drawerTitle);
  const historyCount = await page.$$eval('.tl-item', (els) => els.length);
  check('侧栏展示借阅历史时间线（≥1 条）', historyCount >= 1, `history=${historyCount}`);
  await page.click('.comment-input');
  await page.type('.comment-input', 'E2E自动化批注：染色质量良好，建议补充免疫组化。');
  await sleep(100);
  await page.click('.comment-actions .btn.primary');
  await page.waitForFunction(
    (txt) => [...document.querySelectorAll('.c-text')].some((el) => el.textContent.includes(txt)),
    { timeout: 5000 },
    'E2E自动化批注'
  );
  check('专家批注即时出现在侧栏列表', true);
  await page.click('.drawer-head .btn.icon-only');
  await sleep(300);
  await dblclick(page, '[data-r="0"][data-c="8"]');
  await sleep(300);
  check('专家双击数据格不出现编辑器（只读），改为打开侧栏',
    !(await page.$('[data-r="0"][data-c="8"] .cell-editor')) && !!(await page.$('.drawer')));
  await page.click('.drawer-head .btn.icon-only');
  await sleep(200);
  const roleBtns2 = await page.$$('.role-btn');
  await roleBtns2[0].click();
  await sleep(200);

  console.log('\n== 8. 列隐藏 / 撤销 / 列宽拖拽 / 撤销 ==');
  await page.click('button[aria-label="列设置：显示、隐藏、冻结与列宽"]');
  await sleep(300);
  check('列设置面板打开', !!(await page.$('.col-panel')));
  const thCountSel = '.grid-header .th:not(.th-corner)';
  const thBefore = await page.$$eval(thCountSel, (els) => els.length);
  const panelRows = await page.$$('.col-panel .col-row');
  await (await panelRows[panelRows.length - 1].$('.eye-btn')).click(); // 隐藏最后一列（备注）
  await sleep(300);
  const thAfterHide = await page.$$eval(thCountSel, (els) => els.length);
  check('隐藏列后 17 → 16', thBefore === 17 && thAfterHide === 16, `${thBefore} → ${thAfterHide}`);
  await combo(page, 'z');
  await sleep(300);
  const thAfterUndo = await page.$$eval(thCountSel, (els) => els.length);
  check('Ctrl+Z 撤销列隐藏恢复 17 列', thAfterUndo === 17, `th=${thAfterUndo}`);
  await page.click('.col-panel .panel-head .btn.icon-only');
  await sleep(200);

  const resizerBox = await page.evaluate(() => {
    const btn = document.querySelector('[aria-label^="拖动调整「性别」"]');
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const widthOfSex = () =>
    page.evaluate(() => {
      const t = [...document.querySelectorAll('.grid-header .th')].find((el) => el.querySelector('.th-text')?.textContent === '性别');
      return t ? t.getBoundingClientRect().width : 0;
    });
  const wBefore = await widthOfSex();
  await page.mouse.move(resizerBox.x, resizerBox.y);
  await page.mouse.down();
  await page.mouse.move(resizerBox.x + 70, resizerBox.y, { steps: 6 });
  await page.mouse.up();
  await sleep(400);
  const wAfter = await widthOfSex();
  check('拖拽列宽生效（性别列明显变宽）', wAfter > wBefore + 20, `${Math.round(wBefore)} → ${Math.round(wAfter)}`);
  await combo(page, 'z');
  await sleep(300);
  const wUndo = await widthOfSex();
  check('Ctrl+Z 撤销列宽调整回到原宽', Math.abs(wUndo - wBefore) < 2, `${Math.round(wBefore)} → ${Math.round(wUndo)}`);

  console.log('\n== 9. 十万行滚动定位与响应 ==');
  const scrollTiming = await page.evaluate(() => {
    const vp = document.querySelector('.grid-viewport');
    const t0 = performance.now();
    vp.scrollTop = 99999 * 34;
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
        resolve({
          ms: performance.now() - t0,
          firstRn: document.querySelector('.grid-row .rn-num')?.textContent,
          rowCount: document.querySelectorAll('.grid-row').length,
          scrollTop: Math.round(vp.scrollTop)
        });
      }, 150)));
    });
  });
  check('滚到近底部后窗口正确定位（首行号 > 99900）', Number(scrollTiming.firstRn) > 99900,
    `firstRn=${scrollTiming.firstRn} domRows=${scrollTiming.rowCount} scrollTop=${scrollTiming.scrollTop}`);
  check('远端滚动后更新在 500ms 内完成', scrollTiming.ms < 500, `${Math.round(scrollTiming.ms)}ms（含等待）`);
  const hScroll = await page.evaluate(() => {
    const vp = document.querySelector('.grid-viewport');
    vp.scrollLeft = vp.scrollWidth; // 滚到最右端（浏览器会钳制到最大可滚动距离）
    return new Promise((resolve) =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          // 冻结的切片号列(c=0)在横向滚动后仍应贴在行号列右侧（≈58px）
          const locked = document.querySelector('.grid-row [data-c="0"].sticky-l');
          const r = locked?.getBoundingClientRect();
          resolve({ left: Math.round(vp.scrollLeft), lockedLeft: r ? Math.round(r.left) : null });
        }, 150)
      )
    );
  });
  check('水平滚动到达右端（最大 scrollLeft ≥ 500）', hScroll.left >= 500, `scrollLeft=${hScroll.left}`);
  check('横向滚动后冻结切片号列仍固定在左侧（left≈58）', hScroll.lockedLeft !== null && hScroll.lockedLeft >= 50 && hScroll.lockedLeft <= 70,
    `lockedLeft=${hScroll.lockedLeft}`);
  await page.evaluate(() => document.querySelector('.grid-viewport').scrollTo(0, 0));
  await sleep(300);

  console.log('\n== 10. 刷新后 IndexedDB 持久化（批注保留）==');
  await sleep(900);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.querySelector('.loading-overlay'), { timeout: 120000 });
  await sleep(1000);
  const afterReload = await page.evaluate(() => document.querySelector('.statusbar')?.innerText.match(/可见行数\s*([\d,]+)/)?.[1]);
  check('刷新后仍为 100,000 行', afterReload === '100,000', `count=${afterReload}`);
  await page.click('.grid-row .cell.rownum'); // 第一行行号 → 侧栏
  await sleep(500);
  check('刷新后 E2E 批注仍在（IDB 持久化）',
    await page.evaluate((txt) => [...document.querySelectorAll('.c-text')].some((el) => el.textContent.includes(txt)), 'E2E自动化批注'));

  console.log('\n== 11. 运行时错误检查 ==');
  const realErrors = consoleErrors.filter((e) => !/ExperimentalWarning|localStorage is not available|favicon|Failed to load resource/i.test(e));
  check('浏览器控制台无未捕获错误', realErrors.length === 0, realErrors.slice(0, 3).join(' | ').slice(0, 300));
  if (realErrors.length) console.log('   console errors:\n     ' + realErrors.join('\n     ').slice(0, 1500));
} catch (err) {
  console.error('\nE2E 脚本异常:', err);
  await page.screenshot({ path: 'scripts/e2e-error.png', fullPage: false }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n===== E2E 结果：${results.length - failed.length}/${results.length} 通过 =====`);
  if (failed.length) {
    console.log('失败项：');
    for (const f of failed) console.log(`  - ${f.name} ${f.detail ? '(' + f.detail + ')' : ''}`);
    process.exitCode = 1;
  }
}
