/* CDP 交互冒烟测试：node tools/cdp-check.mjs
 * 启动无头 Chrome，通过 DevTools 协议：
 *  - 收集页面异常/console 错误
 *  - 校验 URL 参数初始状态与播放图标 hidden
 *  - 真实鼠标点击肘/指关节 → 校验选中态与检视器
 *  - 点击预设 B 卡片 / 简化单节按钮 → 校验状态联动
 *  - 拖拽寻帧钩子 → 校验时间读数
 *  - 保存交互后截图到 tools/shots
 */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'tools', 'shots');
mkdirSync(SHOTS, { recursive: true });
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const URL = 'file:///D:/ccfb/runs/46880/workspace/index.html?play=0&t=2.8&preset=A&mode=full&sel=wrist';
const PROFILE = path.join(ROOT, 'tools', 'cdp-profile');

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--user-data-dir=${PROFILE}`, '--window-size=1600,1500',
  '--force-device-scale-factor=1', URL
], { stdio: 'ignore' });

let failures = 0;
function check(cond, msg) {
  console.log((cond ? '  PASS ' : '  FAIL ') + msg);
  if (!cond) failures++;
}

async function getJson(u, opts) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u, opts); if (r.ok) return await r.json(); } catch {}
    await sleep(250);
  }
  throw new Error('CDP endpoint not ready: ' + u);
}

const version = await getJson(`http://127.0.0.1:${PORT}/json/version`);
console.log('Chrome CDP:', version.Browser);
const list = await getJson(`http://127.0.0.1:${PORT}/json/list`);
const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) { console.error('no page target'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

let msgId = 0;
const pending = new Map();
const consoleErrors = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    consoleErrors.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push('console.error: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
  }
});
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve) => { pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('Eval error: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result.result.value;
}
async function clickAt(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(40);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(250);
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, name), Buffer.from(r.result.data, 'base64'));
  console.log('  screenshot ->', name);
}

await send('Runtime.enable');
await send('Page.enable');
await sleep(1200); // 让首帧与 ResizeObserver 完成

/* 1. 初始状态 + 图标 */
console.log('\n[1] 初始 URL 参数状态');
const init = JSON.parse(await evalJs(`JSON.stringify({
  playing: ObserverApp.state.playing,
  frame: ObserverApp.state.frame,
  preset: ObserverApp.state.preset,
  mode: ObserverApp.state.mode,
  selected: ObserverApp.state.selected,
  iconPlayHidden: document.getElementById('iconPlay').hidden,
  iconPauseHidden: document.getElementById('iconPause').hidden,
  inspName: document.getElementById('inspName').textContent,
  theta: document.getElementById('inspTheta').textContent,
  canvasW: document.getElementById('fabricStage').width
})`));
console.log('   ', init);
check(init.playing === false, 'play=0 时初始为暂停');
check(Math.abs(init.frame - 84) < 1.5, 't=2.8s → 帧 84 附近 (got ' + init.frame + ')');
check(init.preset === 'A' && init.mode === 'full' && init.selected === 'wrist', '预设A/完整模式/选中腕');
check(init.iconPlayHidden === false && init.iconPauseHidden === true, '暂停态只显示播放三角图标');
check(init.inspName === '腕' && parseFloat(init.theta) === 22.0, '检视器腕关节累计 θ=22.0 (got ' + init.theta + ')');
check(init.canvasW >= 900, 'Fabric 画布按容器响应式设置后摄宽 (' + init.canvasW + ')，设计坐标由 VPT 保持');

/* 2. 真实点击肘关节 */
console.log('\n[2] 点击肘关节');
const elbowXY = JSON.parse(await evalJs(`(() => {
  const fc = ObserverApp.stage.fc;
  const r = fc.upperCanvasEl.getBoundingClientRect();
  const s = fc.viewportTransform[0];
  const pose = Skeleton.buildPose(MotionData.sampleLocal(ObserverApp.state.frame/MotionData.FPS), ObserverApp.state.mode, ObserverApp.state.preset);
  const n = pose.nodes.find(n => n.id === 'elbow');
  return JSON.stringify({ x: r.left + n.x*s, y: r.top + n.y*s });
})()`));
console.log('    elbow client coords', elbowXY);
await clickAt(elbowXY.x, elbowXY.y);
const afterElbow = JSON.parse(await evalJs(`JSON.stringify({
  selected: ObserverApp.state.selected,
  inspName: document.getElementById('inspName').textContent,
  ladderRows: document.querySelectorAll('#chainLadder .ladder-row').length,
  activeRow: document.querySelector('#chainLadder .ladder-row.active .ladder-name')?.textContent
})`));
console.log('   ', afterElbow);
check(afterElbow.selected === 'elbow', '点击肘 → state.selected=elbow');
check(afterElbow.inspName === '肘', '检视器标题变为 肘');
check(afterElbow.ladderRows === 2, '链梯显示 肩→肘 共 2 行 (got ' + afterElbow.ladderRows + ')');
check(afterElbow.activeRow === '肘', '链梯高亮行=肘');
await shot('shot2-click-elbow.png');

/* 3. 点击第二指节 */
console.log('\n[3] 点击第二指节 f2');
const f2xy = JSON.parse(await evalJs(`(() => {
  const fc = ObserverApp.stage.fc; const r = fc.upperCanvasEl.getBoundingClientRect(); const s = fc.viewportTransform[0];
  const pose = Skeleton.buildPose(MotionData.sampleLocal(ObserverApp.state.frame/MotionData.FPS), 'full', 'A');
  const n = pose.nodes.find(n => n.id === 'f2');
  return JSON.stringify({ x: r.left + n.x*s, y: r.top + n.y*s });
})()`));
await clickAt(f2xy.x, f2xy.y);
const afterF2 = JSON.parse(await evalJs(`JSON.stringify({ selected: ObserverApp.state.selected, name: document.getElementById('inspName').textContent, rows: document.querySelectorAll('#chainLadder .ladder-row').length, delta: document.getElementById('inspDelta').textContent })`));
console.log('   ', afterF2);
check(afterF2.selected === 'f2' && afterF2.name === '第二指节', '点击 f2 → 检视器显示第二指节');
check(afterF2.rows === 5, '链梯显示 肩肘腕指1指2 共 5 行 (got ' + afterF2.rows + ')');

/* 4. 点击预设 B 卡片 */
console.log('\n[4] 切换预设 B（真实点击卡片）');
const bCard = JSON.parse(await evalJs(`(() => { const r=document.querySelector('.preset-card[data-preset="B"]').getBoundingClientRect(); return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2}); })()`));
await clickAt(bCard.x, bCard.y);
const afterB = JSON.parse(await evalJs(`JSON.stringify({ preset: ObserverApp.state.preset, activeCard: document.querySelector('.preset-card.active')?.dataset.preset, statMax: document.getElementById('statMax').textContent, hudDelta: document.getElementById('hudDelta').textContent })`));
console.log('   ', afterB);
check(afterB.preset === 'B' && afterB.activeCard === 'B', '预设 B 卡片激活');
check(/px @/.test(afterB.statMax), '全片最大偏差已计算: ' + afterB.statMax);
await shot('shot3-preset-B-f2.png');

/* 5. 切换简化单节 */
console.log('\n[5] 切换手指简化单节');
const simpBtn = JSON.parse(await evalJs(`(() => { const r=document.querySelector('#fingerSeg button[data-mode="simple"]').getBoundingClientRect(); return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2}); })()`));
await clickAt(simpBtn.x, simpBtn.y);
const afterSimple = JSON.parse(await evalJs(`JSON.stringify({ mode: ObserverApp.state.mode, selected: ObserverApp.state.selected, tag: document.getElementById('cmpModeTag').textContent, rows: document.querySelectorAll('#contribList .contrib-row').length, ladderRows: document.querySelectorAll('#chainLadder .ladder-row').length })`));
console.log('   ', afterSimple);
check(afterSimple.mode === 'simple', '模式切换为 simple');
check(afterSimple.tag === '简化单节手指', '对比标签更新');
check(afterSimple.rows === 3, '贡献分解变为 3 段 (got ' + afterSimple.rows + ')');
check(['wrist','ftip'].includes(afterSimple.selected), '原 f2 选择映射到 ' + afterSimple.selected);
await shot('shot4-simple-B.png');

/* 6. 寻帧与播放 */
console.log('\n[6] 寻帧 / 播放按钮');
await evalJs(`ObserverApp.seek(150)`);
const seekInfo = JSON.parse(await evalJs(`JSON.stringify({ t: document.getElementById('timeCur').textContent, frame: document.getElementById('frameCur').textContent, scrub: document.getElementById('scrub').value })`));
console.log('   ', seekInfo);
check(seekInfo.t === '5.00' && seekInfo.frame === '150', 'seek(150) → 5.00s/帧150');
// 真实点击播放按钮
const playBtn = JSON.parse(await evalJs(`(() => { const r=document.getElementById('btnPlay').getBoundingClientRect(); return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2}); })()`));
await clickAt(playBtn.x, playBtn.y);
await sleep(700);
const playingInfo = JSON.parse(await evalJs(`JSON.stringify({ playing: ObserverApp.state.playing, frameAdvanced: ObserverApp.state.frame > 150, iconPauseShown: !document.getElementById('iconPause').hidden })`));
console.log('   ', playingInfo);
check(playingInfo.playing === true && playingInfo.frameAdvanced, '点击播放后状态为播放且帧前进');
check(playingInfo.iconPauseShown, '播放态显示暂停图标（hidden 修复生效）');
await shot('shot5-playing.png');

/* 7. 错误收集 */
await sleep(300);
console.log('\n[7] 页面错误');
if (consoleErrors.length === 0) console.log('  PASS  无未捕获异常 / console.error');
else consoleErrors.forEach(e => console.log('  LOG  ' + e));
check(consoleErrors.length === 0, '运行期间无 JS 错误');

ws.close();
try { spawn('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
setTimeout(() => process.exit(failures ? 1 : 0), 600);
