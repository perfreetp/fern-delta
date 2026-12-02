// 诊断：加载页面并打印所有 console / 异常 / 全局依赖状态
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PROFILE = path.join(__dirname, '.chrome-profile-diag');
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9334;
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader',
  '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  '--window-size=1600,900', URL,
], { stdio: 'pipe' });
chrome.stderr.on('data', (d) => process.stderr.write('[chrome] ' + d));

let ws, msgId = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId; ws.send(JSON.stringify({ id, method, params }));
  pending.set(id, { resolve, reject });
  setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); } }, 15000);
});

try {
  let wsUrl;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await sleep(500);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method) {
      if (m.method === 'Runtime.consoleAPICalled') {
        const text = (m.params.args || []).map((a) => a.value ?? a.description ?? a.preview?.description ?? '').join(' ');
        console.log(`[console.${m.params.type}]`, text.slice(0, 500));
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        console.log('[EXCEPTION]', d.exception?.description || d.text);
        if (d.stackTrace?.callFrames) {
          for (const f of d.stackTrace.callFrames.slice(0, 12)) {
            console.log(`    at ${f.functionName || '(anon)'} ${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1}`);
          }
        }
      }
      if (m.method === 'Log.entryAdded') console.log('[log.' + m.params.entry.level + ']', m.params.entry.text.slice(0, 300));
    }
  };
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await sleep(1000);
  await send('Page.reload', { ignoreCache: true });
  await sleep(8000);
  const globals = await send('Runtime.evaluate', {
    expression: `JSON.stringify({ BABYLON: typeof window.BABYLON, PathPlanner: typeof window.PathPlanner, App: typeof window.App, loadingText: document.querySelector('#loading .lt')?.textContent, canvas: !!document.querySelector('#render'), appErrors: window.__appErrors || null, scripts: [...document.scripts].map(s=>s.src||'inline') })`,
    returnByValue: true,
  });
  console.log('[globals]', globals.result.value);
} catch (e) {
  console.error('DIAG FAIL:', e);
} finally {
  try { ws?.close(); } catch {}
  try { execSync(`taskkill /pid ${chrome.pid} /T /F`, { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(0), 500);
}
