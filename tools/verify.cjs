const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'file:///D:/ccfb/runs/46374/workspace/index.html';
const SHOTS = 'D:/ccfb/runs/46374/workspace/tools/shots';
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
      '--window-size=1600,1000',
    ],
  });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (msg) => logs.push(`[console.${msg.type()}] ${msg.text()}`));
  page.on('pageerror', (err) => logs.push(`[pageerror] ${err.stack || err.message}`));
  page.on('requestfailed', (req) => logs.push(`[reqfail] ${req.url()} ${req.failure()?.errorText}`));

  const summary = { steps: [], errors: [] };
  function record(name, data) { summary.steps.push({ name, ...data }); console.log('STEP', name, JSON.stringify(data).slice(0, 600)); }

  await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
  try {
    await page.waitForFunction('window.__cryoApp && document.getElementById("loading").classList.contains("done")', { timeout: 45000 });
    record('boot', { ok: true });
  } catch (e) {
    record('boot', { ok: false, err: String(e) });
    await page.screenshot({ path: path.join(SHOTS, '00-boot-fail.png') });
    console.log(logs.join('\n'));
    await browser.close();
    process.exit(1);
  }
  await sleep(2200); // let intro sweep finish
  await page.screenshot({ path: path.join(SHOTS, '01-initial.png') });
  record('initial', await page.evaluate(() => ({
    state: window.__cryoApp.state,
    maps: window.__cryoApp.maps.length,
    vpScale: window.__cryoApp.vp.scale.x,
    fitScale: window.__cryoApp.fitScale,
    hud: document.getElementById('hudInfo').innerText,
    hint: document.getElementById('hintText').innerText,
    zoom: document.getElementById('zoomBadge').textContent,
  })));

  // threshold high
  await page.evaluate(() => {
    const sl = document.getElementById('thrSlider');
    sl.value = '0.52';
    sl.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, '02-thr-high.png') });
  record('thr-high', await page.evaluate(() => ({
    t: window.__cryoApp.state.threshold,
    area: window.__cryoApp.maps[0].analysis.contour.main ? Math.round(window.__cryoApp.maps[0].analysis.contour.main.area) : null,
    comps: window.__cryoApp.maps[0].analysis.comps.length,
    stats: document.getElementById('statsBody').innerText.replace(/\n/g, ' | ').slice(0, 300),
  })));

  // back to standard 0.32
  await page.evaluate(() => {
    const sl = document.getElementById('thrSlider');
    sl.value = '0.32';
    sl.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(400);

  // find a clickable point inside main contour of map 0 and click via real mouse
  const clickPt = await page.evaluate(() => {
    const App = window.__cryoApp;
    const m = App.maps[0];
    for (let y = 2; y < 21; y += 0.25) for (let x = 2; x < 24; x += 0.25) {
      if (m.hitMain(x, y)) { const s = App.worldToScreen(x, y); return { x: s.x, y: s.y, wx: x, wy: y }; }
    }
    return null;
  });
  record('click-point', clickPt);
  const rect = await page.evaluate(() => { const r = document.getElementById('canvasHost').getBoundingClientRect(); return { left: r.left, top: r.top, w: r.width, h: r.height }; });
  console.log('canvas rect', JSON.stringify(rect), 'clickPt', JSON.stringify(clickPt));
  if (clickPt) {
    await page.mouse.click(rect.left + clickPt.x, rect.top + clickPt.y);
    await sleep(900);
  }
  await page.screenshot({ path: path.join(SHOTS, '03-skeleton.png') });
  record('skeleton', await page.evaluate(() => ({
    active: window.__cryoApp.maps[0].skeletonActive,
    markers: window.__cryoApp.maps[0].curModel ? window.__cryoApp.maps[0].curModel.markers.length : 0,
    mainPaths: window.__cryoApp.maps[0].curModel ? window.__cryoApp.maps[0].curModel.mainPaths.length : 0,
    hint: document.getElementById('hintText').innerText,
    step2Done: document.getElementById('step2').classList.contains('done'),
  })));

  // smooth on (default sigma 0.45)
  await page.click('#smoothBtn');
  await sleep(700);
  await page.screenshot({ path: path.join(SHOTS, '04-smooth.png') });
  record('smooth', await page.evaluate(() => ({
    smooth: window.__cryoApp.state.smooth,
    offMax: document.getElementById('offMax').textContent,
    offA: document.getElementById('offA').textContent,
    detail: document.getElementById('offDetail').innerText.replace(/\n/g, ' | '),
    repMax: window.__cryoApp.maps[0].rep ? window.__cryoApp.maps[0].rep.max : null,
    step3Done: document.getElementById('step3').classList.contains('done'),
  })));

  // stronger sigma
  await page.evaluate(() => {
    const r = document.getElementById('sigmaRange');
    r.value = '0.75';
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(500);
  record('smooth-sigma075', await page.evaluate(() => ({
    sigma: window.__cryoApp.state.sigmaNm,
    offMax: document.getElementById('offMax').textContent,
    repMax: window.__cryoApp.maps[0].rep.max,
  })));

  // switch to low-res dataset (smooth stays on; fresh map -> click to skeleton)
  await page.click('[data-ds="lr"]');
  await sleep(700);
  const lrPt = await page.evaluate(() => {
    const App = window.__cryoApp; const m = App.maps[0];
    for (let y = 2; y < 21; y += 0.25) for (let x = 2; x < 24; x += 0.25) {
      if (m.hitMain(x, y)) { const s = App.worldToScreen(x, y); return { x: s.x, y: s.y }; }
    }
    return null;
  });
  if (lrPt) { await page.mouse.click(rect.left + lrPt.x, rect.top + lrPt.y); await sleep(900); }
  await page.screenshot({ path: path.join(SHOTS, '05-lr-smooth.png') });
  record('lr-skeleton', await page.evaluate(() => ({
    ds: window.__cryoApp.state.ds,
    active: window.__cryoApp.maps[0].skeletonActive,
    offMax: document.getElementById('offMax').textContent,
    detail: document.getElementById('offDetail').innerText.replace(/\n/g, ' | ').slice(0, 300),
  })));

  // compare mode
  await page.click('#compareBtn');
  await sleep(800);
  await page.screenshot({ path: path.join(SHOTS, '06-compare.png') });
  record('compare', await page.evaluate(() => ({
    mode: window.__cryoApp.state.mode,
    maps: window.__cryoApp.maps.length,
    worldW: window.__cryoApp.worldW,
    chips: [!document.getElementById('chipHR').hidden, !document.getElementById('chipLR').hidden],
  })));

  // click skeletons in both panels
  const pts = await page.evaluate(() => {
    const App = window.__cryoApp; const out = [];
    App.maps.forEach((m, idx) => {
      for (let y = 2; y < 21; y += 0.25) for (let x = 1; x < 25; x += 0.25) {
        if (m.hitMain(x, y)) { const w = { x: m.ox + x, y: m.oy + y }; const s = App.worldToScreen(w.x, w.y); out.push({ idx, x: s.x, y: s.y }); return; }
      }
    });
    return out;
  });
  for (const p of pts) { await page.mouse.click(rect.left + p.x, rect.top + p.y); await sleep(700); }
  await sleep(400);
  await page.screenshot({ path: path.join(SHOTS, '07-compare-skel.png') });
  record('compare-skel', await page.evaluate(() => ({
    active: window.__cryoApp.maps.map((m) => m.skeletonActive),
    detail: document.getElementById('offDetail').innerText.replace(/\n/g, ' | ').slice(0, 500),
  })));

  // zoom in via wheel over center of stage
  const cx = rect.left + rect.w / 2, cy = rect.top + rect.h / 2;
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel({ deltaY: -120 }); await sleep(120); }
  await sleep(600);
  await page.screenshot({ path: path.join(SHOTS, '08-zoom.png') });
  record('zoom', await page.evaluate(() => ({ scale: window.__cryoApp.vp.scale.x, badge: document.getElementById('zoomBadge').textContent })));

  // pan drag
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(cx - i * 22, cy + i * 10, { steps: 2 }); await sleep(30); }
  await page.mouse.up();
  await sleep(700);
  await page.screenshot({ path: path.join(SHOTS, '09-pan.png') });
  record('pan', await page.evaluate(() => ({ vpX: window.__cryoApp.vp.position.x, vpY: window.__cryoApp.vp.position.y })));

  // reset view
  await page.click('#resetViewBtn');
  await sleep(700);
  await page.screenshot({ path: path.join(SHOTS, '10-reset.png') });

  summary.logs = logs;
  summary.errorLogs = logs.filter((l) => l.includes('[pageerror]') || l.includes('[console.error]') || l.includes('[reqfail]'));
  fs.writeFileSync('D:/ccfb/runs/46374/workspace/tools/verify-summary.json', JSON.stringify(summary, null, 2));
  console.log('\n===== ERROR LOGS =====');
  console.log(summary.errorLogs.length ? summary.errorLogs.join('\n') : '(none)');
  await browser.close();
})().catch((e) => { console.error('VERIFY FATAL', e); process.exit(1); });
