/* Mobile-viewport CDP check: layout diagnostics + screenshot at 390x844. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, 'shots');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///D:/ccfb/runs/46373/workspace/antibody-virus/index.html';
const PORT = 9528;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-extensions', '--no-first-run',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + PORT,
  '--remote-allow-origins=*',
  '--user-data-dir=' + path.join(__dirname, '.chrome-mobile-cdp-' + process.pid),
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', 'about:blank',
], { stdio: 'ignore' });
function kill() { try { spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }

try {
  let tab;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      tab = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (tab) break;
    } catch {}
    await sleep(500);
  }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: URL });
  await sleep(8000);

  const diag = await evalJs(`(() => {
    const q = (s) => document.querySelector(s);
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const p = q('.brand-text p');
    const btn = q('#btn-reset');
    const panel = q('.ep-panel');
    const ab = window.__av ? window.__av.app._project(window.__av.app.rig.root.position) : null;
    return {
      inner: [window.innerWidth, window.innerHeight],
      media480: window.matchMedia('(max-width: 480px)').matches,
      subDisplay: p ? getComputedStyle(p).display : null,
      resetRect: btn ? rect(btn) : null,
      resetVisible: btn ? getComputedStyle(btn).visibility + '/' + getComputedStyle(btn).display : null,
      panelRect: rect(panel),
      abProject: ab ? { x: Math.round(ab.x), y: Math.round(ab.y), visible: ab.visible } : null,
      state: window.__av ? window.__av.state().root : null,
    };
  })()`);
  console.log(JSON.stringify(diag, null, 2));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, '09-mobile-cdp.png'), Buffer.from(shot.data, 'base64'));
  console.log('shot -> tools/shots/09-mobile-cdp.png');
  ws.close();
} catch (e) {
  console.error('MOBILE DIAG ERROR', e);
  process.exitCode = 1;
} finally {
  kill();
}
