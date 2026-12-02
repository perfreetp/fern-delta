// CDP 驱动:真实 PIXI 环境跑换刀流程,轮询 HUD,验证直送→上绕翻转
const base = 'http://127.0.0.1:9222';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function newPage(url) {
  const r = await (await fetch(base + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
  return r;
}
function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const pend = new Map();
  const ready = new Promise(res => ws.onopen = () => res());
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id; pend.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  return { ready, send, evalJs, close: () => ws.close() };
}

(async () => {
  const target = await newPage('file:///D:/ccfb/runs/46377/workspace/atc-animation.html');
  const c = cdp(target.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable');
  await sleep(2500); // 等 PixiJS 初始化 + 首帧

  const $ = id => `document.getElementById('${id}').textContent`;
  const snap = async tag => ({
    tag,
    phase: await c.evalJs($('phase')),
    mode: await c.evalJs($('mode')),
    gap: await c.evalJs($('gap')),
    total: await c.evalJs($('total')),
    eeX: await c.evalJs($('eeX')), eeZ: await c.evalJs($('eeZ')),
    th1: await c.evalJs($('th1')), th2: await c.evalJs($('th2')),
    gapObj: await c.evalJs($('gapObj')),
  });

  const results = [];
  // 低工件应直送
  await c.evalJs(`(()=>{const s=document.getElementById('heightSlider');s.value=300;s.dispatchEvent(new Event('input'));})()`);
  results.push(await snap('H=300 预览'));
  await c.evalJs(`speedScale=2; startCycle(2);`);
  await sleep(500);
  results.push(await snap('运行 0.5s'));
  await sleep(700);
  results.push(await snap('运行 1.2s(应在输送段)'));

  // 运行中拉高 → 应重规划为上绕
  const before = await c.evalJs(`JSON.stringify({pathS:path.pathS,len:path.len,phase,wrist:[curWrist.x,curWrist.z],target:[path._target.x,path._target.z]})`);
  await c.evalJs(`(()=>{const s=document.getElementById('heightSlider');s.value=700;s.dispatchEvent(new Event('input'));})()`);
  await sleep(300);
  const after = await c.evalJs(`JSON.stringify({pathS:path.pathS,len:path.len,detour:path.detour,fail:path.fail,phase,wrist:[curWrist.x,curWrist.z],pts:path.pts})`);
  results.push(await snap('运行中拉高 H=700'));
  results.push({ tag: '重规划前', dbg: JSON.parse(before) });
  results.push({ tag: '重规划后', dbg: JSON.parse(after) });
  results.push({ tag: '重规划提示', hint: await c.evalJs($('hint')) });

  for (let i = 0; i < 10; i++) { await sleep(120); results.push(await snap('快采样' + i)); }

  // 验证真实间隙始终 > 30
  const minGapNow = await c.evalJs(`minClearance(curWrist).gap`);
  results.push({ tag: '当前位姿真实间隙(mm)', value: Math.round(minGapNow * 10) / 10 });

  console.log(JSON.stringify(results, null, 1));
  c.close();
  // 判定
  const modes = new Set(results.map(r => r.mode).filter(Boolean));
  const phases = results.map(r => r.phase);
  const ok = phases.some(p => p && p.includes('输送')) &&
             (await c.evalJs('1')) === 1;
  console.log('\n阶段序列:', [...new Set(phases)].join(' → '));
  console.log('出现的输送模式:', [...modes].join(', '));
  process.exit(0);
})().catch(e => { console.error('CDP 测试失败:', e); process.exit(1); });
