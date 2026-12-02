'use strict';
/* Node 桩件测试:用最小 Two.js / DOM 桩跑通 app.js 全流程并校验数值合理性 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function shape() {
  return {
    fill: '', stroke: '', linewidth: 1, opacity: 1, dashes: null,
    noStroke() { return this; }, noFill() { return this; },
  };
}
function group() {
  return { children: [], add(o) { this.children.push(o); }, remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); } };
}
const Two = function (opts) {
  return {
    width: opts.width, height: opts.height, type: opts.type,
    update() {}, appendTo() { return this; },
    makeGroup: group,
    makeCircle: () => shape(),
  };
};
Two.Types = { svg: 'svg' };
Two.RoundedRectangle = class { constructor() { Object.assign(this, shape()); } };
Two.Line = class { constructor() { Object.assign(this, shape()); } };
Two.Text = class { constructor(text) { Object.assign(this, shape()); this.value = text; this.alignment = ''; } };
Two.Shape = class { constructor() { Object.assign(this, shape()); } };

const els = {};
function makeEl(id) {
  return els[id] || (els[id] = {
    id, textContent: '', innerHTML: '', value: '', style: {},
    _ls: {},
    addEventListener(t, fn) { (this._ls[t] = this._ls[t] || []).push(fn); },
    querySelector() { return { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1120, height: 700 }) }; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1120, height: 700 }),
    closest() { return null; },
  });
}
const sandbox = {
  Two,
  document: {
    getElementById: makeEl,
    querySelector: () => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 1120, height: 700 }) }),
  },
  console,
  setInterval: () => 0, clearInterval: () => {},
};
vm.createContext(sandbox);
const code = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
vm.runInContext(code, sandbox, { filename: 'app.js' });

const num = id => parseFloat(String(els[id].textContent).replace(/[^\d.]/g, ''));
const txt = id => els[id].textContent;
function fire(id, type, value) {
  els[id].value = String(value);
  els[id]._ls[type].forEach(fn => fn({ target: { value: String(value) } }));
}
function snapshot(tag) {
  return {
    tag,
    oldPts: txt('oldPts'), newPts: txt('newPts'),
    oldCov: txt('oldCov'), newCov: txt('newCov'),
    oldPer: txt('oldPer'), newPer: txt('newPer'),
    oldOver: txt('oldOver'), newOver: txt('newOver'),
    oldRate: txt('oldRate'), newRate: txt('newRate'),
    gPop: txt('gPop'), gHere: txt('gHere'), gCov: txt('gCov'), gRate: txt('gRate'),
  };
}
let failures = 0;
function assert(cond, msg) { if (!cond) { failures++; console.error('  ✗ ' + msg); } else console.log('  ✓ ' + msg); }

console.log('— 启动默认态(密度1.0, 10点, 09:00)');
const s0 = snapshot('default');
console.log(JSON.stringify(s0, null, 2));
assert(num('oldPts') + num('newPts') === 10, '接种点总数=10');
assert(num('oldPts') > num('newPts'), '老城区点数多于新区(人口加权分配)');
assert(num('gCov') > 0 && num('gCov') <= num('gHere'), '覆盖人数>0 且不超过地图总人口(无重复累计)');
assert(Math.abs(num('gHere') - num('gPop')) / num('gPop') < 0.02, '通勤只在区块间移动,地图总人口不变');
assert(num('oldOver') > 0, '老城区存在重叠覆盖人数');

console.log('— 拖动接种点数量到 20');
fire('slPoints', 'input', 20);
assert(num('oldPts') + num('newPts') === 20, '点数变为20');
const dens20 = snapshot('k20');
console.log(JSON.stringify(dens20, null, 2));
assert(num('gCov') > 0, '20点时覆盖正常计算');

console.log('— 拖到最少 4 点');
fire('slPoints', 'input', 4);
assert(num('oldPts') + num('newPts') === 4, '点数变为4,边界不崩');

console.log('— 密度滑块 0.6 / 1.8');
fire('slPoints', 'input', 10);
fire('slDensity', 'input', 0.6);
const popLow = num('gPop');
fire('slDensity', 'input', 1.8);
const popHigh = num('gPop');
console.log('  人口 0.6x =', popLow, ' 1.8x =', popHigh);
assert(popHigh > popLow * 2.5, '密度滑块真实改变区块人口');
fire('slDensity', 'input', 1.0);

console.log('— 时间轴 06:00(无人通勤) vs 12:00 vs 20:00');
fire('slTime', 'input', 6);
const here6 = num('gHere'), cov6 = num('gCov');
const oldPop6 = num('oldPop'), newPop6 = num('newPop');
fire('slTime', 'input', 12);
const here12 = num('gHere'), cov12 = num('gCov');
const oldPop12 = num('oldPop'), newPop12 = num('newPop');
fire('slTime', 'input', 20);
const here20 = num('gHere');
console.log('  地图总人口 06点 =', here6, ' 12点 =', here12, ' 20点 =', here20);
console.log('  老城当前人口 06点 =', oldPop6, ' 12点 =', oldPop12, ' 新区 =', newPop6, '→', newPop12);
assert(Math.abs(here6 - num('gPop')) / num('gPop') < 0.02, '清晨地图总人口≈规划总人口');
assert(oldPop12 < oldPop6 * 0.95, '中午老城区人口流向商务区,当前人口下降');
assert(newPop12 > newPop6, '含商务区的新区中午人口上升(人群移动可见)');
assert(Math.abs(here20 - num('gPop')) / num('gPop') < 0.02, '晚间回家后地图总人口恢复');
assert(cov6 > 0 && cov12 > 0, '两时段覆盖人数均正常重算');

console.log('— 老城区 vs 新区:单点覆盖与重叠对照(默认参数, 09:00)');
fire('slTime', 'input', 9);
const oldPer = num('oldPer'), newPer = num('newPer');
console.log('  老城单点均覆 =', oldPer, ' 新区 =', newPer, ' 重叠 老城=', txt('oldOver'), ' 新区=', txt('newOver'));
assert(newPer >= oldPer, '新区单点覆盖不小于老城区(点稀疏、单点覆盖大)');
const oldOverlap = parseInt(txt('oldOver').replace(/[^\d]/g, ''), 10);
const newOverlap = parseInt(txt('newOver').replace(/[^\d]/g, ''), 10);
assert(oldOverlap >= newOverlap, '默认 10 点下老城区重叠人数不少于新区(点密、重叠多)');

console.log('— 点击接种点:详情面板');
// wrap 是通过 getElementById('canvas-wrap') 创建的桩,触发其 click 监听
const wrapEl = els['canvas-wrap'];
assert(!!wrapEl && Array.isArray(wrapEl._ls.click), '地图点击监听已注册');
// 直接以第一个点坐标点击(桩的坐标换算为恒等映射)
const ev = { clientX: 0, clientY: 0, target: { closest: () => null } };
// 点坐标取自内部不可见,改为在整个 1120x700 网格上扫描首个命中点
let hit = false;
for (let x = 0; x < 1120 && !hit; x += 20) {
  for (let y = 0; y < 700 && !hit; y += 20) {
    const e = { clientX: x, clientY: y, target: { closest: () => null } };
    wrapEl._ls.click.forEach(fn => fn(e));
    if (els['selCard'].innerHTML.includes('接种点 #')) { hit = true; }
  }
}
assert(hit, '点击蓝点后详情面板显示该接种点');
assert(els['selCard'].innerHTML.includes('实际覆盖人数'), '详情含实际覆盖人数');
assert(els['selCard'].innerHTML.includes('最远覆盖距离'), '详情含最远覆盖距离');
assert(els['selCard'].innerHTML.includes('被相邻点抢走') || els['selCard'].innerHTML.includes('无相邻覆盖'), '详情含被抢人数说明');
// 再次点击空白处取消
wrapEl._ls.click.forEach(fn => fn({ clientX: 2, clientY: 2, target: { closest: () => null } }));

console.log(failures === 0 ? '\n全部断言通过 ✔' : `\n${failures} 条断言失败 ✘`);
process.exit(failures === 0 ? 0 : 1);
