// 指定视口截图：node tools/shot-size.mjs <width> <height> <name>
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const [W = 1280, H = 720, name = 'shot-size.png'] = process.argv.slice(2);
const PORT = 9336;
const PROFILE = path.join(__dirname, '.chrome-shot');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-first-run',
  '--no-default-browser-check', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  `--window-size=${W},${H}`, '--force-device-scale-factor=1', URL], { stdio: 'ignore' });
let ws, id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); pend.set(i, { res, rej }); setTimeout(() => pend.has(i) && pend.get(i).rej(new Error('timeout ' + method)), 20000); });
try {
  let wsUrl;
  for (let i = 0; i < 60; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) { wsUrl = p.webSocketDebuggerUrl; break; } } catch {} await sleep(500); }
  ws = new WebSocket(wsUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
  await send('Runtime.enable'); await send('Page.enable');
  for (let i = 0; i < 40; i++) { await sleep(500); const r = await send('Runtime.evaluate', { expression: '!!window.App', returnByValue: true }); if (r.result.value) break; }
  await sleep(4500);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const out = path.join(__dirname, 'shots', name);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  const metrics = await send('Runtime.evaluate', { expression: `JSON.stringify({rw:document.getElementById('readoutPanel').scrollHeight,rc:document.getElementById('readoutPanel').clientHeight,cw:document.getElementById('controlPanel').scrollHeight,cc:document.getElementById('controlPanel').clientHeight})`, returnByValue: true });
  console.log('saved', out, metrics.result.value);
} catch (e) { console.error('FAIL', e); process.exitCode = 1; } finally {
  try { ws?.close(); } catch {}
  try { execSync(`taskkill /pid ${chrome.pid} /T /F`, { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(process.exitCode || 0), 500);
}
