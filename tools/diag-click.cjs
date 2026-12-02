const puppeteer = require('puppeteer-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push('[pageerror] ' + (e.stack || e.message)));
  await page.goto('file:///D:/ccfb/runs/46374/workspace/index.html', { waitUntil: 'load' });
  await page.waitForFunction('window.__cryoApp && document.getElementById("loading").classList.contains("done")', { timeout: 45000 });
  await sleep(2000);
  await page.evaluate(() => { const sl = document.getElementById('thrSlider'); sl.value = '0.32'; sl.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(300);

  const info = await page.evaluate(() => {
    const App = window.__cryoApp;
    const m = App.maps[0];
    const pt = [];
    for (let y = 3; y < 12; y += 0.5) for (let x = 5; x < 21; x += 0.5) {
      if (m.hitMain(x, y)) { const s = App.worldToScreen(x, y); pt.push({ wx: x, wy: y, sx: s.x, sy: s.y }); if (pt.length >= 3) break; }
      if (pt.length >= 3) break;
    }
    const cv = App.app.canvas;
    const r = cv.getBoundingClientRect();
    return {
      pts: pt,
      canvasRect: { left: r.left, top: r.top, width: r.width, height: r.height },
      canvasCss: { w: cv.style.width, h: cv.style.height, cw: cv.clientWidth, ch: cv.clientHeight },
      renderer: { w: App.app.renderer.width, h: App.app.renderer.height, res: App.app.renderer.resolution },
      vpPos: { x: App.vp.position.x, y: App.vp.position.y, sx: App.vp.scale.x },
      hitArea: App.vp.hitArea ? { x: App.vp.hitArea.x, y: App.vp.hitArea.y, w: App.vp.hitArea.width, h: App.vp.hitArea.height } : null,
      eventMode: App.vp.eventMode,
      forceHitArea: App.vp.forceHitArea,
    };
  });
  console.log('INFO', JSON.stringify(info, null, 1));

  const target = info.pts[0];
  const cx = info.canvasRect.left + target.sx;
  const cy = info.canvasRect.top + target.sy;
  console.log('click viewport coords', cx, cy, 'world', target.wx, target.wy);
  await page.mouse.click(cx, cy);
  await sleep(800);

  const dbg = await page.evaluate(() => ({
    nativeDown: window.__nativeDown, nativeUp: window.__nativeUp,
    vpDown: window.__vpDown, lastDownG: window.__lastDownG,
    lastTap: window.__lastTap,
    active: window.__cryoApp.maps[0].skeletonActive,
    hint: document.getElementById('hintText').innerText,
    hitCtor: window.__cryoApp.vp.hitArea && window.__cryoApp.vp.hitArea.constructor && window.__cryoApp.vp.hitArea.constructor.name,
    hitKeys: window.__cryoApp.vp.hitArea ? Object.keys(window.__cryoApp.vp.hitArea) : null,
    hitVals: window.__cryoApp.vp.hitArea ? [window.__cryoApp.vp.hitArea.x, window.__cryoApp.vp.hitArea.y, window.__cryoApp.vp.hitArea.width, window.__cryoApp.vp.hitArea.height] : null,
  }));
  const elAt = await page.evaluate((x, y) => { const el = document.elementFromPoint(x, y); return el ? el.tagName + ' id=' + el.id + ' class=' + (typeof el.className === 'string' ? el.className : el.className.baseVal) : null; }, cx, cy);
  console.log('ELEMENT AT POINT:', elAt);
  console.log('DBG', JSON.stringify(dbg, null, 1));
  console.log('LOGS\n' + logs.join('\n'));
  await page.screenshot({ path: 'D:/ccfb/runs/46374/workspace/tools/shots/diag-click.png' });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
