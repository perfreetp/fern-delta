/* Headless Chrome CDP verification for the antibody binding app.
 * Usage: node tools/browser-check.mjs
 * Launches Chrome itself, drives the page, asserts behaviour, writes screenshots. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'shots');
const PROFILE = path.join(__dirname, '.chrome-profile');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(PROFILE, { recursive: true });

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'file:///D:/ccfb/runs/46373/workspace/antibody-virus/index.html';
const PORT = 9527; // unique to this verification run (9222 is occupied by other local tasks)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  '--no-sandbox',
  '--disable-extensions',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=' + PORT,
  '--remote-allow-origins=*',
  '--user-data-dir=' + PROFILE + '-' + process.pid,
  '--window-size=1600,900',
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {}); // quiet
function killChrome() {
  try { spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
}

const failures = [];
const pageErrors = [];
const consoleErrors = [];
function check(cond, msg) {
  console.log((cond ? '  PASS ' : '  FAIL ') + msg);
  if (!cond) failures.push(msg);
}

async function getJson(url, opts) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(url, opts); if (r.ok) return await r.json(); } catch { /* retry */ }
    await sleep(500);
  }
  throw new Error('CDP endpoint not reachable: ' + url);
}

let tab;
for (let i = 0; i < 40; i++) {
  const list = await getJson(`http://127.0.0.1:${PORT}/json`);
  tab = list.find((t) => t.type === 'page');
  if (tab && tab.webSocketDebuggerUrl) break;
  await sleep(500);
}
if (!tab) { console.error('no page target'); killChrome(); process.exit(2); }

const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

let msgId = 0;
const pending = new Map();
const eventHandlers = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error))); else p.resolve(msg.result);
  } else if (msg.method) {
    for (const h of eventHandlers) h(msg);
  }
});
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
function on(method, cb) { eventHandlers.push((msg) => { if (msg.method === method) cb(msg.params); }); }

on('Runtime.exceptionThrown', (p) => {
  const d = p.exceptionDetails;
  pageErrors.push((d.exception && d.exception.description) || d.text || 'exception');
});
on('Runtime.consoleAPICalled', (p) => {
  if (p.type === 'error') consoleErrors.push(p.args.map((a) => a.description || a.value || '').join(' '));
});
on('Log.entryAdded', (p) => {
  if (p.entry && p.entry.level === 'error') consoleErrors.push('[log] ' + p.entry.text);
});

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

// Navigate THIS target to our app (the port is unique to our Chrome instance).
await send('Page.navigate', { url: URL });
await sleep(7000); // load + Babylon init + first frames

async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error('JS eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}
async function shot(name) {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  const fp = path.join(SHOTS, name);
  fs.writeFileSync(fp, Buffer.from(s.data, 'base64'));
  console.log('  shot -> tools/shots/' + name);
}

try {
  await sleep(6000); // let Babylon init + first frames settle

  console.log('== boot ==');
  const boot = await evalJs(`(() => ({
    href: location.href,
    babylon: typeof BABYLON !== 'undefined',
    babylonVersion: (typeof BABYLON !== 'undefined' && (BABYLON.Version || BABYLON.VERSION)) || null,
    av: !!window.__av,
    loadingHidden: document.getElementById('loading').style.display === 'none',
    errHidden: document.getElementById('error-box').hidden,
    webgl: (()=>{ const c=document.createElement('canvas'); return !!(c.getContext('webgl2')||c.getContext('webgl')); })(),
    state: window.__av ? window.__av.state() : null,
  }))()`);
  console.log('  ', JSON.stringify(boot));
  check(boot.babylon === '7.34.0' || !!boot.babylon, 'Babylon loaded (' + boot.babylon + ')');
  check(boot.av, 'app debug API exposed');
  check(boot.webgl, 'WebGL context available (SwiftShader)');
  check(boot.errHidden, 'no fatal error box');
  check(pageErrors.length === 0, 'no uncaught page exceptions' + (pageErrors.length ? ' :: ' + pageErrors.join(' | ') : ''));

  await shot('01-initial.png');

  console.log('== dock groove (best match) ==');
  await evalJs(`__av.dockTo('groove')`);
  await sleep(1800);
  let st = await evalJs(`__av.state()`);
  console.log('  state', JSON.stringify(st));
  check(st.lastBest && st.lastBest.epId === 'groove' && st.lastBest.force >= 85,
    `groove dock yields strong force (${st.lastBest?.force})`);
  const labelTxt = await evalJs(`document.getElementById('fl-num').textContent + '|' + document.getElementById('fl-ep').textContent`);
  console.log('  force label:', labelTxt);
  await shot('02-groove.png');

  console.log('== select bound antibody -> force path ==');
  await evalJs(`__av.select(true)`);
  await sleep(1300);
  const sel = await evalJs(`({ hidden: document.getElementById('sel-card').hidden, force: document.getElementById('sel-force').textContent, armL: document.getElementById('sel-arm-l').style.width, armR: document.getElementById('sel-arm-r').style.width, bendL: document.getElementById('sel-bend-l').textContent })`);
  console.log('  sel card', JSON.stringify(sel));
  check(!sel.hidden, 'selection card visible');
  check(parseFloat(sel.force) >= 85, 'selection card shows high force');
  check(parseInt(sel.armL) > 60 && parseInt(sel.armR) > 60, 'both arms bent under dual-site load');
  await shot('03-groove-selected.png');

  console.log('== mutate groove ==');
  await evalJs(`__av.mutate('groove')`);
  await sleep(1600);
  st = await evalJs(`__av.state()`);
  const card = await evalJs(`(()=>{const c=document.querySelector('.ep-card[data-ep=groove]');return {num:c.querySelector('.lv').textContent, badge:c.querySelector('.ep-mut-badge').textContent, btn:c.querySelector('.btn-mut').textContent, mutLabel:c.querySelector('.ep-mut-label').textContent};})()`);
  console.log('  state', JSON.stringify(st));
  console.log('  groove card', JSON.stringify(card));
  check(st.lastBest && st.lastBest.force < 70, `mutation drops current force (${st.lastBest?.force})`);
  check(card.badge && card.badge.length > 0, 'mutation badge shown on card');
  await shot('04-groove-mutated.png');

  console.log('== reset + dome / spike tiers ==');
  await evalJs(`__av.reset()`);
  await sleep(1400);
  await evalJs(`__av.dockTo('dome')`);
  await sleep(1700);
  st = await evalJs(`__av.state()`);
  console.log('  dome', JSON.stringify(st.lastBest));
  check(st.lastBest.epId === 'dome' && st.lastBest.force >= 52 && st.lastBest.force <= 78, `dome medium tier (${st.lastBest?.force})`);
  await shot('05-dome.png');

  await evalJs(`__av.dockTo('spike')`);
  await sleep(1700);
  st = await evalJs(`__av.state()`);
  console.log('  spike', JSON.stringify(st.lastBest));
  check(st.lastBest.epId === 'spike' && st.lastBest.force < 45, `spike weak tier (${st.lastBest?.force})`);
  await shot('06-spike.png');

  console.log('== pull away via lift slider ==');
  await evalJs(`__av.dockTo('groove')`);
  await sleep(1500);
  const fContact = (await evalJs(`__av.state()`)).lastBest.force;
  await evalJs(`__av.setLift(1)`);
  await sleep(1200);
  const fAway = (await evalJs(`__av.state()`)).lastBest.force;
  console.log(`  groove contact=${fContact.toFixed(1)} lift=1 -> ${fAway.toFixed(1)}`);
  check(fContact >= 85 && fAway < 12, `pull-away zeros force (${fContact.toFixed(1)} -> ${fAway.toFixed(1)})`);
  await shot('07-pulled-away.png');
  await evalJs(`__av.setLift(0)`);
  await sleep(1000);

  console.log('== real CDP mouse drag test ==');
  await evalJs(`__av.reset()`);
  await sleep(1200);
  const pos = await evalJs(`(()=>{const a=window.__av.app; const p=a._project(a.rig.root.position); const g=a.eps.groove; const anchor=g.root.position.add(new BABYLON.Vector3(g.frame.n.x,g.frame.n.y,g.frame.n.z).scale(g.params.apex+0.3)); const q=a._project(anchor); return {ab:{x:p.x,y:p.y}, ep:{x:q.x,y:q.y}};})()`);
  console.log('  drag from', JSON.stringify(pos.ab), 'to', JSON.stringify(pos.ep));
  const mouse = (type, x, y, buttons) => send('Input.dispatchMouseEvent', {
    type, x: Math.round(x), y: Math.round(y), button: type === 'mouseMoved' ? 'none' : 'left',
    buttons: buttons || 0, clickCount: 1,
  });
  await mouse('mouseMoved', pos.ab.x, pos.ab.y);
  await sleep(150);
  await mouse('mousePressed', pos.ab.x, pos.ab.y, 1);
  await sleep(120);
  const STEPS = 14;
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS;
    const x = pos.ab.x + (pos.ep.x - pos.ab.x) * t;
    const y = pos.ab.y + (pos.ep.y - pos.ab.y) * t - Math.sin(t * Math.PI) * 40; // slight arc
    await mouse('mouseMoved', x, y, 1);
    await sleep(45);
  }
  await mouse('mouseReleased', pos.ep.x, pos.ep.y, 0);
  await sleep(1800);
  st = await evalJs(`__av.state()`);
  const rootAfter = st.root;
  const moved = Math.hypot(rootAfter.x - 2.7, rootAfter.y - 1.35, rootAfter.z - 5.05);
  console.log('  root after drag', JSON.stringify(rootAfter), 'moved~', moved.toFixed(2), 'best', JSON.stringify(st.lastBest));
  check(moved > 1.5, 'drag moved the antibody from its initial spot (' + moved.toFixed(2) + ')');
  check(st.lastBest && st.lastBest.force > 30, `real drag reaches a binding state (${st.lastBest?.epId} ${st.lastBest?.force?.toFixed(1)})`);
  await shot('08-after-drag.png');

  console.log('== console errors summary ==');
  const meaningful = consoleErrors.filter((e) => !/favicon|GPU|gpu|swiftshader|SwiftShader|WebGL|ANGLE|font|deprecat/i.test(e));
  console.log('  console errors:', consoleErrors.length, 'meaningful:', meaningful.length);
  meaningful.slice(0, 10).forEach((e) => console.log('   !', e.slice(0, 300)));
  check(meaningful.length === 0, 'no meaningful console errors');
} catch (e) {
  console.error('HARNESS ERROR', e);
  failures.push('harness exception: ' + e.message);
  try { await shot('99-error.png'); } catch { /* ignore */ }
} finally {
  try { ws.close(); } catch { /* ignore */ }
  killChrome();
}

console.log(`\n${failures.length === 0 ? 'BROWSER CHECKS PASSED' : failures.length + ' CHECK(S) FAILED'}`);
for (const f of failures) console.log('  - ' + f);
process.exit(failures.length ? 1 : 0);
