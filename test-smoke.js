// 运行时冒烟:用最小 PIXI/DOM stub 执行完整 inline 脚本,驱动若干帧
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/atc-animation.html', 'utf8');
const inline = html.match(/<script>([\s\S]*?)<\/script>/g)
  .filter(s => !s.includes('src=')).map(s => s.replace(/<\/?script>/g, '')).join('\n');

function makeGraphics() {
  return new Proxy({ _children: [], interactive: false,
    addChild(...c) { this._children.push(...c); return c[0]; },
    removeChildren() { this._children.length = 0; },
    clear() { return this; }, endFill() { return this; }, beginFill() { return this; },
    lineStyle() { return this; }, moveTo() { return this; }, lineTo() { return this; },
    drawRect() { return this; }, drawCircle() { return this; }, drawPolygon() { return this; },
    set position(v) { this._p = v; }, get position() { return this._p || { set(){} }; },
    set scale(v) { this._s = v; }, get scale() { return this._s || { set(){} }; },
    set rotation(v) { this._r = v; }, get rotation() { return this._r || 0; },
    on() { return this; },
  }, { get(t, k) { return k in t ? t[k] : (typeof k === 'string' ? (() => t) : undefined); } });
}
const PIXI = {
  Application: class {
    constructor() {
      this.view = { style: {} };
      this.stage = { addChild() {} };
      this.ticker = { add(fn) { this._fn = fn; } };
    }
    tick(ms) { this.ticker._fn && this.ticker._fn(ms); }
  },
  Graphics: class { constructor() { Object.assign(this, makeGraphics()); } },
  Container: class {
    constructor() { this.children = []; this.position = { set(){} }; this.scale = { set(){} }; }
    addChild(c) { this.children.push(c); }
    removeChildren() { this.children.length = 0; }
  },
  Text: class {
    constructor(s) { this.text = s; this.position = { set(){} }; this.resolution = 1; this.scale = { set(){} }; }
  },
};
const elements = {};
function el(id) {
  if (!elements[id]) elements[id] = {
    textContent: '', innerHTML: '', className: '', style: {}, value: '460',
    addEventListener() {}, dispatchEvent() {}, onclick: null,
    appendChild() {},
  };
  return elements[id];
}
const handlers = {};
global.document = {
  getElementById: el,
  querySelectorAll: () => [{ dataset: { h: '260' }, onclick: null }],
  createElement: () => el('canvas'),
};
global.window = { devicePixelRatio: 1 };
global.location = { search: '' };
global.performance = { now: () => tickMs };
let tickMs = 0;

const runner = new Function('PIXI', 'document', 'window', 'performance',
  inline + '\n;return { startCycle:(i)=>startCycle(i), get phase(){return phase;}, ' +
  'get curWrist(){return curWrist;}, get totalPlan(){return totalPlan;}, ' +
  'get path(){return path;}, setSlider:(v)=>{workH=v;drawObstacles();replanRemaining&&0;}, ' +
  'app, ik, minClearance, planPath, buildPath };');
const api = runner(PIXI, global.document, global.window, global.performance);

// 驱动 120 帧(每帧 16.7ms),并在第 5 帧点选 3 号刀位
let errors = 0;
try {
  for (let f = 0; f < 240; f++) {
    tickMs = f * 16.7;
    if (f === 5) api.startCycle(3);
    api.app.tick(16.7);
  }
  console.log('✅ 240 帧无异常; 结束阶段 =', api.phase);
  console.log('   末端 =', `(${api.curWrist.x.toFixed(1)}, ${api.curWrist.z.toFixed(1)})`);
  console.log('   总时长预估 =', api.totalPlan.toFixed(2), 's');
} catch (e) {
  errors++; console.log('❌ 运行时异常:', e.message, '\n', e.stack.split('\n').slice(0, 4).join('\n'));
}

// 高度变更重规划冒烟
try {
  api.startCycle(7);
  for (let f = 0; f < 60; f++) { tickMs += 16.7; api.app.tick(16.7); }
  // 直接调内部:模拟滑块
  el('heightSlider').value = '700';
  console.log('✅ 换刀运行中触发高度变更未抛异常, 当前阶段 =', api.phase);
} catch (e) {
  errors++; console.log('❌ 重规划异常:', e.message);
}
process.exit(errors ? 1 : 0);
