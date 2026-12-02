// 探针：测量 Babylon CreateTorus / CreateDisc 的默认朝向（包围盒）
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PROFILE = path.join(__dirname, '.chrome-profile-probe');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9335;
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-first-run',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1600,900', URL], { stdio: 'ignore' });
let ws, id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); pend.set(i, { res, rej }); setTimeout(() => pend.has(i) && pend.get(i).rej(new Error('timeout')), 15000); });
try {
  let url;
  for (let i = 0; i < 60; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p?.webSocketDebuggerUrl) { url = p.webSocketDebuggerUrl; break; } } catch {} await sleep(500); }
  ws = new WebSocket(url); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
  await send('Runtime.enable');
  for (let i = 0; i < 40; i++) { await sleep(500); const r = await send('Runtime.evaluate', { expression: '!!window.App', returnByValue: true }); if (r.result.value) break; }
  const expr = `(() => {
    const B = window.App.B, sc = window.App.scene;
    const out = {};
    const t0 = B.MeshBuilder.CreateTorus('probeT0', { diameter: 2, thickness: 0.2, tessellation: 24 }, sc);
    const bb0 = t0.getBoundingInfo().boundingBox;
    out.torusDefault = { min: bb0.minimumWorld.asArray().map(v=>+v.toFixed(3)), max: bb0.maximumWorld.asArray().map(v=>+v.toFixed(3)) };
    const t1 = B.MeshBuilder.CreateTorus('probeT1', { diameter: 2, thickness: 0.2, tessellation: 24 }, sc);
    t1.rotation.x = -Math.PI/2; t1.computeWorldMatrix(true);
    const bb1 = t1.getBoundingInfo().boundingBox;
    out.torusRotX = { min: bb1.minimumWorld.asArray().map(v=>+v.toFixed(3)), max: bb1.maximumWorld.asArray().map(v=>+v.toFixed(3)) };
    const d0 = B.MeshBuilder.CreateDisc('probeD0', { radius: 1, tessellation: 24 }, sc);
    const bbd = d0.getBoundingInfo().boundingBox;
    out.discDefault = { min: bbd.minimumWorld.asArray().map(v=>+v.toFixed(3)), max: bbd.maximumWorld.asArray().map(v=>+v.toFixed(3)) };
    const d1 = B.MeshBuilder.CreateDisc('probeD1', { radius: 1, tessellation: 24 }, sc);
    d1.rotation.x = -Math.PI/2; d1.computeWorldMatrix(true);
    const bbd1 = d1.getBoundingInfo().boundingBox;
    out.discRotX = { min: bbd1.minimumWorld.asArray().map(v=>+v.toFixed(3)), max: bbd1.maximumWorld.asArray().map(v=>+v.toFixed(3)) };
    return JSON.stringify(out, null, 1);
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  console.log(r.result.value);
} catch (e) { console.error('PROBE FAIL', e); } finally {
  try { ws?.close(); } catch {}
  try { execSync(`taskkill /pid ${chrome.pid} /T /F`, { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(0), 500);
}
