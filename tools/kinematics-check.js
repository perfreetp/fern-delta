/* 运动学自检：node tools/kinematics-check.js
 * 不依赖浏览器，校验关键帧姿势是否在画布内、各通道角度变化是否丰富、
 * 两组预设的末端轨迹差异是否如预期累积。 */
const MotionData = require('../js/motion-data.js');
const Sk = require('../js/skeleton.js');

const W = Sk.DESIGN_W, H = Sk.DESIGN_H;
let problems = 0;
function check(cond, msg) {
  if (!cond) { problems++; console.log('  [FAIL] ' + msg); }
}

console.log('== 关键帧姿势（完整模式 / 源长度）==');
for (const k of MotionData.KEYS) {
  const loc = MotionData.sampleLocal(k.t);
  const pose = Sk.buildPose(loc, 'full', 'source');
  const tip = pose.nodes[pose.nodes.length - 1];
  const th = pose.segments.map(s => Math.round(s.theta));
  console.log(
    `t=${k.t.toFixed(2).padStart(4)} loc=[${loc.map(v => (v >= 0 ? '+' : '') + v.toFixed(0)).join(',')}] ` +
    `θ=[${th.join(',')}] tip=(${tip.x.toFixed(0)},${tip.y.toFixed(0)})`
  );
}

console.log('\n== 全片边界（240 帧，三种配置 × 两种模式）==');
for (const mode of ['full', 'simple']) {
  for (const cfg of ['source', 'A', 'B']) {
    const traj = Sk.computeTrajectories(mode, MotionData.sampleLocal, MotionData.FRAMES, MotionData.FPS)[cfg];
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    // 同时检查所有节点（不只指尖）
    for (let f = 0; f < MotionData.FRAMES; f++) {
      const pose = Sk.buildPose(MotionData.sampleLocal(f / MotionData.FPS), mode, cfg);
      for (const n of pose.nodes) {
        minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
        minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
      }
    }
    console.log(
      `${mode.padEnd(6)} ${cfg.padEnd(6)} 所有节点 x[${minX.toFixed(0)}, ${maxX.toFixed(0)}] y[${minY.toFixed(0)}, ${maxY.toFixed(0)}]` +
      `  指尖轨迹点数=${traj.length}`
    );
    check(minX > 6 && maxX < W - 6, `${mode}/${cfg} x 越界: ${minX},${maxX}`);
    check(minY > 6 && maxY < H - 6, `${mode}/${cfg} y 越界: ${minY},${maxY}`);
  }
}

console.log('\n== 各关节局部角 / 累计角范围（完整模式）==');
for (let j = 0; j < 5; j++) {
  let dMin = 1e9, dMax = -1e9, tMin = 1e9, tMax = -1e9;
  for (let f = 0; f < MotionData.FRAMES; f++) {
    const pose = Sk.buildPose(MotionData.sampleLocal(f / MotionData.FPS), 'full', 'source');
    const s = pose.segments[j];
    dMin = Math.min(dMin, s.delta); dMax = Math.max(dMax, s.delta);
    tMin = Math.min(tMin, s.theta); tMax = Math.max(tMax, s.theta);
  }
  console.log(`${Sk.FULL_SEGMENTS[j].name.padEnd(6)} 局部δ[${dMin.toFixed(1)}, ${dMax.toFixed(1)}]  累计θ[${tMin.toFixed(1)}, ${tMax.toFixed(1)}]`);
  check(dMax - dMin > 8, `${Sk.FULL_SEGMENTS[j].name} 角度变化幅度过小 (${(dMax - dMin).toFixed(1)}°)`);
}

console.log('\n== 预设 A/B 末端轨迹分歧 ==');
for (const mode of ['full', 'simple']) {
  const traj = Sk.computeTrajectories(mode, MotionData.sampleLocal, MotionData.FRAMES, MotionData.FPS);
  const div = Sk.divergence(traj.A, traj.B);
  const divSrcA = Sk.divergence(traj.source, traj.A);
  console.log(`${mode}: A↔B 最大偏差 ${div.max.toFixed(1)}px @帧${div.maxFrame}(t=${(div.maxFrame / MotionData.FPS).toFixed(2)}s)` +
    ` | source↔A 最大 ${divSrcA.max.toFixed(1)}px`);
  check(div.max > 30, `${mode} A/B 轨迹差异过小`);
  // A 是统一 0.85 → A 指尖应 ≈ anchor + 0.85*(source指尖-anchor)
  const f = Math.floor(MotionData.FRAMES * 0.5);
  const s = traj.source[f], a = traj.A[f];
  const expectAx = Sk.ANCHOR.x + 0.85 * (s.x - Sk.ANCHOR.x);
  const expectAy = Sk.ANCHOR.y + 0.85 * (s.y - Sk.ANCHOR.y);
  const err = Math.hypot(a.x - expectAx, a.y - expectAy);
  console.log(`${mode} 等比校验 @mid: A=(${a.x.toFixed(1)},${a.y.toFixed(1)}) 期望=(${expectAx.toFixed(1)},${expectAy.toFixed(1)}) err=${err.toFixed(2)}px`);
  check(err < 0.5, `${mode} 预设A 等比相似变换不成立 err=${err}`);
}

console.log('\n== 沿链贡献分解抽查（t=3.3s 挥手谷，full）==');
{
  const loc = MotionData.sampleLocal(3.3);
  const pA = Sk.buildPose(loc, 'full', 'A');
  const pB = Sk.buildPose(loc, 'full', 'B');
  const bd = Sk.contributionBreakdown(pA, pB);
  let sumCheck = 0;
  bd.rows.forEach(r => {
    console.log(`  ${r.name.padEnd(6)} L_A=${r.lenA.toFixed(1).padStart(6)} L_B=${r.lenB.toFixed(1).padStart(6)} ΔL=${r.dL >= 0 ? '+' : ''}${r.dL.toFixed(1).padStart(6)} 贡献向量=(${r.cx.toFixed(1)},${r.cy.toFixed(1)})`);
    sumCheck += Math.hypot(r.cx, r.cy);
  });
  console.log(`  合成 Δtip=(${bd.sum.x.toFixed(1)},${bd.sum.y.toFixed(1)}) |Δ|=${bd.sum.mag.toFixed(1)}  实测 A→B=${Math.hypot(pB.nodes[5].x - pA.nodes[5].x, pB.nodes[5].y - pA.nodes[5].y).toFixed(1)}`);
  check(Math.abs(bd.sum.mag - Math.hypot(pB.nodes[5].x - pA.nodes[5].x, pB.nodes[5].y - pA.nodes[5].y)) < 0.01, '贡献合成与实测不符');
}

console.log('\n' + (problems === 0 ? 'ALL CHECKS PASSED' : `${problems} PROBLEM(S)`));
process.exit(problems === 0 ? 0 : 1);
