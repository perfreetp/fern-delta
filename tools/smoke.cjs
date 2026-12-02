const puppeteer = require('puppeteer-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const errors = [];

  // ---- 1) 移动端视口（file://） ----
  const mobile = await browser.newPage();
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  mobile.on('pageerror', (e) => errors.push('[mobile] ' + e.message));
  await mobile.goto('file:///D:/ccfb/runs/46374/workspace/index.html', { waitUntil: 'load' });
  await mobile.waitForFunction('window.__cryoApp && document.getElementById("loading").classList.contains("done")', { timeout: 45000 });
  await sleep(2200);
  await mobile.screenshot({ path: 'D:/ccfb/runs/46374/workspace/tools/shots/mobile.png' });
  const mobileCheck = await mobile.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    stageH: document.getElementById('stageWrap').getBoundingClientRect().height,
    panelW: document.querySelector('.panel').getBoundingClientRect().width,
    vpScale: window.__cryoApp.vp.scale.x,
  }));
  console.log('MOBILE', JSON.stringify(mobileCheck));

  // ---- 2) HTTP 服务 + 桌面交互冒烟 ----
  const desktop = await browser.newPage();
  await desktop.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  desktop.on('pageerror', (e) => errors.push('[http] ' + (e.stack || e.message)));
  desktop.on('console', (m) => { if (m.type() === 'error') errors.push('[http.console] ' + m.text()); });
  await desktop.goto('http://127.0.0.1:9477/index.html', { waitUntil: 'load', timeout: 30000 });
  await desktop.waitForFunction('window.__cryoApp && document.getElementById("loading").classList.contains("done")', { timeout: 45000 });
  await sleep(1800);
  const pt = await desktop.evaluate(() => {
    const App = window.__cryoApp; const m = App.maps[0];
    for (let y = 4; y < 12; y += 0.4) for (let x = 6; x < 20; x += 0.4) {
      if (m.hitMain(x, y)) { const s = App.worldToScreen(x, y); const r = App.app.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }
    }
    return null;
  });
  console.log('HTTP click target', JSON.stringify(pt));
  if (pt) { await desktop.mouse.click(pt.x, pt.y); await sleep(800); }
  const httpCheck = await desktop.evaluate(() => ({
    active: window.__cryoApp.maps[0].skeletonActive,
    markers: window.__cryoApp.maps[0].curModel ? window.__cryoApp.maps[0].curModel.markers.length : 0,
    scripts: [...document.scripts].map((s) => s.src.split('/').pop()),
  }));
  await desktop.screenshot({ path: 'D:/ccfb/runs/46374/workspace/tools/shots/http-smoke.png' });
  console.log('HTTP', JSON.stringify(httpCheck));
  console.log('ERRORS', errors.length ? '\n' + errors.join('\n') : '(none)');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('SMOKE FATAL', e); process.exit(1); });
