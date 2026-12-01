/* Node 下的物理合理性测试(不依赖浏览器): node --check 之外用 node 直接运行 */
const path = require('path');
require(path.join(__dirname, 'thermal.js'));
const T = globalThis.TVThermal;
const { SPEC, CAGE } = T;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

// 1. 模块加载
check('module loaded', typeof T.integratePoint === 'function');

// 2. 试件中点、面向 0 号分区中心:无遮挡角系数随分区张角分布,总和在物理范围内
{
  const p = T.sidePointLocal(0, 0, [0,0,0]);
  const n = T.sideNormalLocal(0, [0,0,0]);
  const f = T.integratePoint(p[0], p[1], p[2], n[0], n[1], n[2], 16, 16);
  check('F total <= 1', f.effSum <= 1.0001, { effSum: f.effSum });
  check('F total > 0.5 (cage covers most hemisphere)', f.effSum > 0.5, { effSum: f.effSum });
  check('facing zone F0 largest', f.eff[0] > f.eff[1] && f.eff[0] > f.eff[7],
    { f0: f.eff[0], f1: f.eff[1], f7: f.eff[7] });
  check('all F non-negative', f.eff.every(v => v >= -1e-15));
  // 对称性:左右相邻分区相等
  check('left-right symmetry', Math.abs(f.eff[1] - f.eff[7]) < 1e-9, { f1: f.eff[1], f7: f.eff[7] });
}

// 3. 解析解对照:点到有限宽竖直带的积分量级
//    点位于 (R,0,0) 外法线 +x;正前方带条中心 phi=0。
//    无限高窄带的 dF 退化为 (1/2)cos(phi)d(phi) 类分布,这里做有限尺寸数值一致性:加密网格应收敛
{
  const p = T.sidePointLocal(0, 0, [0,0,0]);
  const n = T.sideNormalLocal(0, [0,0,0]);
  const c = T.integratePoint(p[0], p[1], p[2], n[0], n[1], n[2], 8, 8);
  const f = T.integratePoint(p[0], p[1], p[2], n[0], n[1], n[2], 24, 24);
  const rel = Math.abs(f.effSum - c.effSum) / f.effSum;
  check('grid convergence < 2%', rel < 0.02, { coarse: c.effSum, fine: f.effSum, rel });
}

// 4. 遮挡真实存在:立柱位于 22.5° 方位,把点的全局法线转到该方位时 eff 应明显下降
{
  const p0 = T.sidePointLocal(0, 0, [0,0,0]);
  const n0 = T.sideNormalLocal(0, [0,0,0]);
  const f0 = T.integratePoint(p0[0], p0[1], p0[2], n0[0], n0[1], n0[2], 12, 10);
  const rot = 22.5 * T.DEG;
  const pg = T.rotY(p0[0], p0[1], p0[2], rot, [0,0,0]);
  const ng = T.rotY(n0[0], n0[1], n0[2], rot, [0,0,0]);
  const f1 = T.integratePoint(pg[0], pg[1], pg[2], ng[0], ng[1], ng[2], 12, 10);
  check('occlusion reduces effective F vs no-rotation case', f1.effSum < f0.effSum,
    { f0: f0.effSum, f1: f1.effSum });
  const blockRate = 1 - f1.effSum / f1.rawSum;
  check('framework blocking rate > 1% at aligned rotation', blockRate > 0.01,
    { raw: f1.rawSum, eff: f1.effSum, rate: blockRate });
  // raw 随旋转的变化仅来自面板缝隙(法线指向缝中心),应远小于遮挡损失量级
  check('raw rotation variation small (panel-gap effect only)',
    Math.abs(f1.rawSum - f0.rawSum) / f0.rawSum < 0.05,
    { r0: f0.rawSum, r1: f1.rawSum });
  // 同一点位下 eff 严格小于 raw,证明遮挡来自几何求交而非离散误差
  check('eff < raw at same geometry', f1.effSum < f1.rawSum - 0.005);
}

// 5. 射线求交单元测试
{
  // 立柱:位于 phi=22.5°,半径 1.30,沿 +Y
  const px = T.FRAME.POST_R * Math.sin(22.5 * T.DEG), pz = T.FRAME.POST_R * Math.cos(22.5 * T.DEG);
  const hit = T.rayCylinder(0, 0, 0, px, 0, pz, [0, px, -1.4, pz, 0, 1, 0, T.FRAME.POST_RADIUS, 2.8]);
  check('ray hits vertical post', hit === true);
  const miss = T.rayCylinder(0, 0, 0, -px, 0, -pz, [0, px, -1.4, pz, 0, 1, 0, T.FRAME.POST_RADIUS, 2.8]);
  check('opposite ray misses', miss === false);
  // 设备盒 AABB
  const b = T.FRAME.BOX, box = [1, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]];
  const bhit = T.rayBox(0, 0, 0, 0, 0, -1, box);
  check('ray hits equipment box', bhit === true);
  const bmiss = T.rayBox(0, 0, 0, 1, 0, 0, box);
  check('box lateral miss', bmiss === false);
}

// 6. 热流与功率线性,温度随热流单调
{
  const p = T.sidePointLocal(0, 0, [0,0,0]);
  const n = T.sideNormalLocal(0, [0,0,0]);
  const f = T.integratePoint(p[0], p[1], p[2], n[0], n[1], n[2], 12, 10);
  const P1 = new Array(8).fill(0); P1[0] = 1000;
  const P2 = new Array(8).fill(0); P2[0] = 2000;
  const q1 = T.fluxFromFactors(f, P1, 0.85);
  const q2 = T.fluxFromFactors(f, P2, 0.85);
  check('flux linear in power', Math.abs(q2.qEff - 2 * q1.qEff) < 1e-9, { q1: q1.qEff, q2: q2.qEff });
  const T1 = T.equilibriumTemp(q1.qEff, 0.85, 293.15);
  const T2 = T.equilibriumTemp(q2.qEff, 0.85, 293.15);
  check('temp increases with flux', T2 > T1 && T1 > 273, { T1, T2 });
  check('equilibrium at zero flux = Tenv', Math.abs(T.equilibriumTemp(0, 0.85, 293.15) - 293.15) < 1e-9);
}

// 7. 全场计算规模与范围
{
  const power = new Array(8).fill(1200);
  const field = T.computeField(power, 0.85, 0.85, 20, 0, 'coarse');
  check('field size', field.q.length === T.FIELD.NTH * T.FIELD.NY);
  check('field q non-negative', field.q.every(v => v >= -1e-9));
  check('field temp physically plausible (200..500 K)', field.Tmin > 200 && field.Tmax < 500,
    { Tmin: field.Tmin, Tmax: field.Tmax });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
