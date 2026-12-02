/* 窄屏布局审计：node tools/mobile-audit.mjs */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9344;
const URL = 'file:///D:/ccfb/runs/46880/workspace/index.html?play=0&t=0';
const PROFILE = 'D:\\ccfb\\runs\\46880\\workspace\\tools\\cdp-profile-mobile';

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--user-data-dir=${PROFILE}`, '--window-size=430,900',
  '--force-device-scale-factor=1', URL
], { stdio: 'ignore' });

async function getJson(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return await r.json(); } catch {}
    await sleep(250);
  }
  throw new Error('CDP not ready');
}
const list = await getJson(`http://127.0.0.1:${PORT}/json/list`);
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
function send(method, params = {}) { const i = ++id; return new Promise(r => { pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }); }
async function ev(expr) { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result.result.value; }

await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 900, deviceScaleFactor: 1, mobile: true });
await sleep(1500);

const report = await ev(`(() => {
  const out = { innerW: window.innerWidth, docScrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth, offenders: [], cmp: null };
  document.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) {
      const cls = (el.className && el.className.baseVal !== undefined) ? el.className.baseVal : (typeof el.className === 'string' ? el.className : '');
      out.offenders.push({ tag: el.tagName.toLowerCase(), cls: String(cls).slice(0, 60), right: Math.round(r.right), left: Math.round(r.left), w: Math.round(r.width) });
    }
  });
  const row = document.querySelector('.cmp-row');
  if (row) {
    const cs = getComputedStyle(row);
    out.cmp = { rowW: Math.round(row.getBoundingClientRect().width), display: cs.display,
      coordRight: Math.round(row.querySelector('.cmp-coord').getBoundingClientRect().right),
      panelW: Math.round(document.querySelector('.compare-panel').getBoundingClientRect().width) };
  }
  return JSON.stringify(out, null, 1);
})()`);
console.log(report);

const shot = await send('Page.captureScreenshot', { format: 'png' });
const { writeFileSync } = await import('node:fs');
writeFileSync('D:\\ccfb\\runs\\46880\\workspace\\tools\\shots\\shot8-mobile-viewport.png', Buffer.from(shot.result.data, 'base64'));
console.log('screenshot shot8 saved');
ws.close();
try { spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
setTimeout(() => process.exit(0), 500);
