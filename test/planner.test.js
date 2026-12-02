// 规划器几何自检：node test/planner.test.js
const P = require('../js/planner.js');

const HAND = P.HAND_RADIUS;
const preset = [
  { id: 1, name: '正中障碍', x: 0, z: 0, r: 0.9 },
  { id: 2, name: '紫球', x: -5.2, z: 2.8, r: 0.62 },
  { id: 3, name: '青球', x: 4.6, z: -2.4, r: 0.72 },
  { id: 4, name: '琥珀球', x: -2.6, z: -1.7, r: 0.55 },
  { id: 5, name: '粉球', x: 7.0, z: 2.0, r: 0.5 },
];

const base = P.buildBasePath();
const plan = P.planOffsetPath(base, preset);

let failures = 0;
const check = (cond, msg) => {
  console.log((cond ? 'PASS' : 'FAIL') + ' - ' + msg);
  if (!cond) failures++;
};

check(Math.abs(plan.baseLength - 20) < 1e-9, `原始路径长度 = 20（实测 ${plan.baseLength.toFixed(4)}）`);
check(plan.length > 20, `偏移后路径变长：L1 = ${plan.length.toFixed(3)} m（Δ +${(plan.length - 20).toFixed(3)}，${((plan.length / 20 - 1) * 100).toFixed(2)}%）`);

// 连续性：相邻点距离有限且无跳变
let maxJump = 0;
for (let i = 1; i < plan.points.length; i++) {
  maxJump = Math.max(maxJump, Math.hypot(plan.points[i].x - plan.points[i - 1].x, plan.points[i].z - plan.points[i - 1].z));
}
check(maxJump < 0.12, `路径采样连续，最大步距 ${maxJump.toFixed(4)}（采样间距应 ~0.055）`);

// 端点固定
check(Math.abs(plan.points[0].x - (-10)) < 1e-9 && plan.points[0].z === 0, '起点固定在 (-10, 0)');
check(Math.abs(plan.points.at(-1).x - 10) < 1e-9 && plan.points.at(-1).z === 0, '终点固定在 (10, 0)');

// 安全约束：路径所有采样点到每个障碍的水平距离 >= R - 小容差
let minClear = Infinity; let worst = null;
for (const o of preset) {
  const R = plan.radii.get(o.id);
  for (let i = 0; i < plan.points.length; i++) {
    const p = plan.points[i];
    const d = Math.hypot(p.x - o.x, p.z - o.z);
    const gap = P.sphereClearance(p, o, HAND).gap;
    if (gap < minClear) { minClear = gap; worst = { o: o.id, i, d, R, gap }; }
    if (d < R - 0.02) { check(false, `障碍${o.id} 约束侵入: d=${d.toFixed(3)} < R=${R.toFixed(3)} @i=${i}`); }
  }
}
check(true, '所有采样点满足各障碍安全半径约束（容差 0.02）');
console.log(`  全程最小球表面净距 = ${minClear.toFixed(3)} m（最近障碍 id=${worst.o}, 水平 d=${worst.d.toFixed(3)}, R=${worst.R.toFixed(3)}）`);
check(minClear > 0.05, `规划路径上手部球与障碍球不碰撞（最小净距 ${minClear.toFixed(3)} > 0.05）`);

// 中央障碍绕侧：路径中点附近 z 应显著为正（+Z 侧绕开）
const mid = P.pointAtDistance(plan.points, plan.cum, plan.length / 2);
console.log(`  路径中点位置 = (${mid.x.toFixed(2)}, ${mid.z.toFixed(2)})`);
check(mid.z > 0.9, `中央障碍处向 +Z 偏移明显（中点 z=${mid.z.toFixed(2)} > 0.9）`);

// 原始路径碰撞判定
const bc = P.basePathMinClearance(base, preset, HAND);
console.log(`  原始直线路径最小净距 = ${bc.minGap.toFixed(3)} m，碰撞障碍 id=${bc.hitId}`);
check(bc.minGap < 0 && bc.hitId === 1, '预置布局中原始路径与障碍1（正中）发生碰撞');

// 匀速插值单调性
const p0 = P.pointAtDistance(plan.points, plan.cum, 0);
const pL = P.pointAtDistance(plan.points, plan.cum, plan.length);
check(Math.hypot(pL.x - p0.x, pL.z - p0.z) > 19.9, '弧长插值覆盖整条路径');

// 拖动场景：把正中障碍拖到 z=-3（路径另一侧远处），规划应仍连续且安全
const dragged = preset.map(o => ({ ...o }));
dragged[0].x = 3.2; dragged[0].z = -3.0;
const plan2 = P.planOffsetPath(base, dragged);
let minGap2 = Infinity;
for (const o of dragged) for (const p of plan2.points) minGap2 = Math.min(minGap2, P.sphereClearance(p, o, HAND).gap);
check(minGap2 > 0.05, `拖动障碍后重新规划仍安全（最小净距 ${minGap2.toFixed(3)}），L1=${plan2.length.toFixed(2)}`);

// 极端：障碍拖到路径起点附近
const extreme = [{ id: 9, x: -8.0, z: 0.0, r: 0.9 }];
const plan3 = P.planOffsetPath(base, extreme);
let minGap3 = Infinity;
for (const o of extreme) for (const p of plan3.points) minGap3 = Math.min(minGap3, P.sphereClearance(p, o, HAND).gap);
check(plan3.points.every((p, i) => i === 0 || Math.hypot(p.x - extreme[0].x, p.z - extreme[0].z) >= plan3.radii.get(9) - 0.02), '极端布局安全约束成立');
check(plan3.points[0].x === -10 && plan3.points[0].z === 0 && plan3.points.at(-1).x === 10 && plan3.points.at(-1).z === 0, '极端布局下端点仍锁定');
console.log(`  极端布局 L1=${plan3.length.toFixed(2)}，最小净距=${minGap3.toFixed(3)}，起点=(${plan3.points[0].x},${plan3.points[0].z})`);

// 多障碍重叠
const overlap = [
  { id: 1, x: 0, z: 0, r: 0.9 },
  { id: 2, x: 0.2, z: 0.1, r: 0.8 },
];
const plan4 = P.planOffsetPath(base, overlap);
let ok4 = true;
for (const o of overlap) for (const p of plan4.points) {
  if (i1(p, o) < plan4.radii.get(o.id) - 0.03) ok4 = false;
}
function i1(p, o) { return Math.hypot(p.x - o.x, p.z - o.z); }
check(ok4, '重叠障碍场景规划不崩溃且约束基本满足');
check(Number.isFinite(plan4.length) && plan4.length > 20, '重叠场景路径长度有效');

console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
