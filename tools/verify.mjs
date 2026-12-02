// 无头浏览器验证：node tools/verify.mjs
// 启动本机 Chrome/Edge  headless，通过 CDP 加载 index.html，
// 收集控制台错误、截图、读取 App 状态、模拟拖拽障碍球与模式切换。
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(__dirname, 'shots');
const PROFILE = path.join(__dirname, '.chrome-profile');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const CHROME = process.env.CHROME || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('未找到 Chrome/Edge，设置 CHROME 环境变量'); process.exit(2); }

const PORT = 9333;
const URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--enable-unsafe-swiftshader',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--window-size=1600,900',
  '--force-device-scale-factor=1',
  URL,
], { stdio: 'pipe' });
chrome.stdout.on('data', () => {});
chrome.stderr.on('data', (d) => { const t = d.toString(); if (/ERROR|error/i.test(t)) process.stderr.write('[chrome] ' + t); });

const errors = [];
const consoleLogs = [];
let ws;
let msgId = 0;
const pending = new Map();
const eventHandlers = [];

function cdpSend(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('CDP timeout: ' + method)); } }, 30000);
  });
}
function onEvent(cb) { eventHandlers.push(cb); }

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('index.html')) || list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* 等待 DevTools 起来 */ }
    await sleep(500);
  }
  throw new Error('无法连接 Chrome DevTools');
}

async function evalJs(expr) {
  const r = await cdpSend('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  const r = await cdpSend('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, name), Buffer.from(r.data, 'base64'));
  console.log('  截图 -> tools/shots/' + name);
}
async function mouse(type, x, y, buttons = 0) {
  await cdpSend('Input.dispatchMouseEvent', {
    type, x: Math.round(x), y: Math.round(y),
    button: type === 'mouseReleased' ? 'left' : (buttons ? 'left' : 'none'),
    buttons, clickCount: 1,
  });
}
async function dragWorld(fromExpr, toExpr, steps = 14) {
  const from = await evalJs(`window.App.${fromExpr}`);
  const to = await evalJs(`window.App.${toExpr}`);
  console.log(`  拖拽 ${JSON.stringify(from)} -> ${JSON.stringify(to)}`);
  await mouse('mouseMoved', from.x, from.y, 0);
  await sleep(120);
  await mouse('mousePressed', from.x, from.y, 1);
  await sleep(120);
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (to.x - from.x) * (i / steps);
    const y = from.y + (to.y - from.y) * (i / steps);
    await mouse('mouseMoved', x, y, 1);
    await sleep(28);
  }
  await sleep(200);
  await mouse('mouseReleased', to.x, to.y, 0);
  await sleep(600);
}

const checks = [];
function check(cond, msg) { checks.push({ cond, msg }); console.log((cond ? 'PASS' : 'FAIL') + ' - ' + msg); }

try {
  const wsUrl = await getWsUrl();
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    } else if (m.method) {
      for (const h of eventHandlers) h(m);
    }
  };

  await cdpSend('Runtime.enable');
  await cdpSend('Page.enable');
  await cdpSend('Log.enable');
  onEvent((m) => {
    if (m.method === 'Runtime.consoleAPICalled') {
      const text = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consoleLogs.push(`[console.${m.params.type}] ${text}`);
      if (m.params.type === 'error') errors.push(text);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push(d.exception?.description || d.text);
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errors.push(m.params.entry.text);
    }
  });

  // 等待 App 就绪
  let ready = false;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    ready = await evalJs('!!(window.App && window.App.scene && window.App.engine)');
    if (ready) break;
  }
  check(ready, '页面加载且 window.App 就绪');
  await sleep(2500); // 等首帧渲染与纹理

  const s0 = await evalJs('JSON.stringify(window.App.snapshot())');
  const snap0 = JSON.parse(s0);
  console.log('  初始快照:', JSON.stringify(snap0, null, 1));
  check(snap0.planLength > 20.5 && snap0.planLength < 22, `预置避让路径长度 L1=${snap0.planLength}（预期约 20.69）`);
  check(Math.abs(snap0.baseLength - 20) < 1e-6, `原始路径长度 L0=${snap0.baseLength}（=20）`);
  check(snap0.obstacles.length === 5, '场景中有 5 个障碍球');
  await shot('01-desktop-initial.png');

  // 后续确定性断言/截图先暂停动画
  await evalJs('window.App.state.playing = false');

  // 原始模式 + 手部定位到路径中点 => 应判定碰撞
  await evalJs("window.App.setMode('raw'); window.App.seek(10);");
  await sleep(500);
  const sRaw = JSON.parse(await evalJs('JSON.stringify(window.App.snapshot())'));
  console.log('  原始模式中点快照 minGap=', sRaw.minGap, 'state=', sRaw.hudState);
  check(sRaw.mode === 'raw', '切换到原始路径模式');
  check(sRaw.hudState === 'collide' && sRaw.minGap < -0.5, `原始直线穿过正中障碍：gap=${sRaw.minGap}（预期约 -0.76，状态 collide）`);
  await shot('02-raw-collision.png');

  // 避让模式 + 同一弧长位置 => 应安全绕开
  await evalJs("window.App.setMode('avoid'); window.App.seek(10.35);");
  await sleep(500);
  const sAvoid = JSON.parse(await evalJs('JSON.stringify(window.App.snapshot())'));
  console.log('  避让模式绕顶点快照 minGap=', sAvoid.minGap, 'state=', sAvoid.hudState, 'hand=', sAvoid.hand);
  check(sAvoid.hudState !== 'collide' && sAvoid.minGap > 0.05, `偏移路径绕开障碍：最小净距=${sAvoid.minGap}（>0 不碰撞）`);
  check(sAvoid.hand.z < -0.9, `手部在靠近相机一侧（-Z）绕行（hand.z=${sAvoid.hand.z.toFixed(2)} < -0.9，不被障碍遮挡）`);
  await shot('03-avoid-detour.png');

  // 模拟真实拖拽：把障碍1 从 (0,0) 拖到世界坐标 (3.6, 2.4)（投影高度与拖拽平面 y=r 一致）
  await dragWorld("screenOfObstacle('o1')", "screenOfWorld(3.6, 2.4, 0.9)");
  const sDrag = JSON.parse(await evalJs('JSON.stringify(window.App.snapshot())'));
  const o1 = sDrag.obstacles.find((o) => o.id === 'o1');
  console.log('  拖拽后 o1=', JSON.stringify(o1), 'planLength=', sDrag.planLength);
  check(Math.abs(o1.x - 3.6) < 0.3 && Math.abs(o1.z - 2.4) < 0.3, `拖拽障碍球位置跟随（o1=(${o1.x},${o1.z})）`);
  check(Number.isFinite(sDrag.planLength) && sDrag.planLength >= 20, `拖拽后路径实时重规划 L1=${sDrag.planLength}`);
  await sleep(800);
  await shot('04-after-drag.png');

  // 按钮恢复预置布局
  await evalJs("document.getElementById('resetLayoutBtn').click()");
  await sleep(900);
  const sReset = JSON.parse(await evalJs('JSON.stringify(window.App.snapshot())'));
  const o1r = sReset.obstacles.find((o) => o.id === 'o1');
  check(Math.abs(o1r.x) < 0.01 && Math.abs(o1r.z) < 0.01, '“恢复预置布局”按钮还原障碍1到中点');
  check(Math.abs(sReset.planLength - snap0.planLength) < 0.05, '恢复后路径长度回到预置值');
  await shot('05-reset-layout.png');

  // 移动端视口
  await cdpSend('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 2, mobile: true });
  await cdpSend('Page.reload', { ignoreCache: true });
  await sleep(5000);
  const mReady = await evalJs('!!(window.App && window.App.scene)');
  check(mReady, '移动端 420x900 布局下 App 正常初始化');
  await shot('06-mobile.png');

  // 汇总控制台错误（忽略 SwiftShader / GPU 相关无害警告）
  const realErrors = errors.filter((e) => !/swiftshader|SwiftShader|GPU|gpu|GL |WebGL.*software|Failed to create.*GPU|font|favicon/i.test(e));
  console.log('\n--- 控制台日志（后 15 条）---');
  console.log(consoleLogs.slice(-15).join('\n') || '(无)');
  check(realErrors.length === 0, '页面无未捕获异常/错误' + (realErrors.length ? '：\n' + realErrors.join('\n') : ''));

  const failed = checks.filter((c) => !c.cond);
  console.log(`\n${checks.length - failed.length}/${checks.length} 项检查通过`);
  if (failed.length) { console.log('失败项：'); failed.forEach((c) => console.log('  - ' + c.msg)); }
  process.exitCode = failed.length ? 1 : 0;
} catch (e) {
  console.error('验证脚本异常:', e);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  try { execSync(`taskkill /pid ${chrome.pid} /T /F`, { stdio: 'ignore' }); } catch {}
  setTimeout(() => process.exit(process.exitCode || 0), 800);
}
