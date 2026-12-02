const puppeteer = require('puppeteer-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    defaultViewport: { width: 1600, height: 1000 },
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console.error] ' + m.text()); });
  await page.goto('file:///D:/ccfb/runs/46374/workspace/tools/artifact-preview.html', { waitUntil: 'load' });
  await page.waitForFunction('window.__cryoApp && document.getElementById("loading").classList.contains("done")', { timeout: 45000 });
  await sleep(2000);
  const pt = await page.evaluate(() => {
    const App = window.__cryoApp; const m = App.maps[0];
    for (let y = 4; y < 12; y += 0.4) for (let x = 6; x < 20; x += 0.4) {
      if (m.hitMain(x, y)) { const s = App.worldToScreen(x, y); const r = App.app.canvas.getBoundingClientRect(); return { x: r.left + s.x, y: r.top + s.y }; }
    }
    return null;
  });
  await page.mouse.click(pt.x, pt.y);
  await sleep(800);
  await page.click('#smoothBtn');
  await sleep(700);
  const result = await page.evaluate(() => ({
    boot: !!window.__cryoApp,
    PIXI: !!window.PIXI,
    viewport: !!(window.pixi_viewport && window.pixi_viewport.Viewport),
    sim: !!window.CryoSim,
    skeletonActive: window.__cryoApp.maps[0].skeletonActive,
    markers: window.__cryoApp.maps[0].curModel.markers.length,
    offMax: document.getElementById('offMax').textContent,
    smoothBtnLabel: document.querySelector('#smoothBtn .btn-label').textContent,
  }));
  await page.screenshot({ path: 'D:/ccfb/runs/46374/workspace/tools/shots/artifact-check.png' });
  console.log('ARTIFACT RESULT', JSON.stringify(result, null, 1));
  console.log('ERRORS', errors.length ? '\n' + errors.join('\n') : '(none)');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error('ARTIFACT CHECK FATAL', e); process.exit(1); });
