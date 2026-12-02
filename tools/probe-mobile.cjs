const puppeteer = require('puppeteer-core');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto('file:///D:/ccfb/runs/46374/workspace/index.html', { waitUntil: 'load' });
  await sleep(3000);
  const probe = await page.evaluate(() => {
    const cs = (sel) => { const el = document.querySelector(sel); if (!el) return null; const c = getComputedStyle(el); return { width: c.width, flexWrap: c.flexWrap, position: c.position, display: c.display, height: c.height, overflow: c.overflow }; };
    const sheets = [...document.styleSheets].map((s) => { try { return { rules: s.cssRules.length, media: [...s.cssRules].filter((r) => r.type === CSSRule.MEDIA_RULE).map((r) => r.media.mediaText + ' matches=' + r.media.matches) }; } catch (e) { return { err: String(e) }; } });
    return {
      innerW: window.innerWidth,
      match920: window.matchMedia('(max-width: 920px)').matches,
      match560: window.matchMedia('(max-width: 560px)').matches,
      panel: cs('.panel'),
      topbar: cs('.topbar'),
      stage: cs('.stage-wrap'),
      app: cs('#app'),
      sheets,
    };
  });
  console.log(JSON.stringify(probe, null, 1));
  await page.screenshot({ path: 'D:/ccfb/runs/46374/workspace/tools/shots/mobile-probe.png', fullPage: false });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
