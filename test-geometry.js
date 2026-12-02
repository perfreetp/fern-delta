// 从 atc-animation.html 抽取纯几何段(第1~3节)做数值验证,不加载 PixiJS
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/atc-animation.html', 'utf8');
const inline = html.match(/<script>([\s\S]*?)<\/script>/g)
  .filter(s => !s.includes('src=')).map(s => s.replace(/<\/?script>/g, '')).join('\n');
const lines = inline.split('\n');
const cut = lines.findIndex(l => l.includes('4. PixiJS'));
const head = lines.slice(0, cut - 1).join('\n');
const mod = new Function(head + `
  return { A,B,BIN,HOME,BASE,L1,L2,SAFE,PLAN_LIMIT,ik,minClearance,planPath,buildPath,samplePath,
           get workH(){return workH;}, set workH(v){workH=v;},
           V_MOVE,V_INS,OMEGA_MAG,T_GRIP,dist };`)();

const { A, B, BIN, HOME, BASE, L1, L2, SAFE, PLAN_LIMIT, ik, minClearance, planPath, buildPath,
        samplePath, V_MOVE, V_INS, OMEGA_MAG, T_GRIP, dist } = mod;
const deg = r => (r * 180 / Math.PI).toFixed(2);
const setH = v => { mod.workH = v; };

console.log(`连杆 L1=${L1} L2=${L2} 臂展=${L1 + L2}  真实裕量=${SAFE}mm 规划阈值=${PLAN_LIMIT}mm`);
for (const [name, p] of Object.entries({ A, B, BIN, HOME })) {
  const s = ik(p.x, p.z);
  console.log(`IK ${name.padEnd(4)} d=${s.d.toFixed(1)}  th1=${deg(s.th1)}° th2=${deg(s.th2)}° 逆解裕量=${s.reachMargin.toFixed(1)}`);
}

function check(H) {
  setH(H);
  const plan = planPath(A, B);
  const path = buildPath(plan);
  let minGap = Infinity, worst = null, minReach = Infinity, nBad = 0;
  const N = Math.ceil(path.len / 8);
  for (let i = 0; i <= N; i++) {
    const w = samplePath(path, path.len * i / N);
    const sol = ik(w.x, w.z);
    if (!sol) { nBad++; continue; }
    minReach = Math.min(minReach, sol.reachMargin);
    const cl = minClearance(w);
    if (cl.gap < minGap) { minGap = cl.gap; worst = cl; }
    if (cl.gap <= 0) nBad++;
  }
  return { H, detour: plan.detour, fail: !!plan.fail,
    D: plan.pts.length === 3 ? plan.pts[1] : null,
    len: path.len, minGap, worstObj: worst && worst.obj, worstSeg: worst && worst.seg,
    minReach, nBad, tCarry: path.len / V_MOVE };
}

console.log('\n=== A→B 输送:滑块全区间扫频 80~740(步长 20mm)===');
let flipAt = null, anyFail = false, anyCollision = false;
for (let H = 80; H <= 740; H += 20) {
  const r = check(H);
  if (r.detour && flipAt === null) flipAt = H;
  if (r.fail) anyFail = true;
  if (r.minGap <= SAFE) anyCollision = true;
  const flag = r.fail ? ' [规划失败!]' : (r.minGap <= SAFE ? ' [真实碰撞!]' : '');
  if (H % 60 === 0 || r.detour || flag)
    console.log(`H=${String(H).padEnd(4)} ${r.detour ? '上绕' : '直送'} ` +
      `长=${String(r.len.toFixed(0)).padStart(5)} 间隙=${String(r.minGap.toFixed(1)).padStart(6)}` +
      `(${r.worstObj}/${r.worstSeg}) 逆解裕量=${r.minReach.toFixed(1)} 耗时=${r.tCarry.toFixed(2)}s${flag}` +
      (r.D ? ` D=(${r.D.x.toFixed(0)},${r.D.z.toFixed(0)})` : ''));
}
console.log('直送→上绕翻转高度 ≈', flipAt, 'mm');
console.log(anyFail ? '❌ 存在规划失败' : '✅ 全区间规划成功');
console.log(anyCollision ? '❌ 存在真实碰撞(间隙≤30)' : '✅ 全区间真实间隙 > 30mm');

console.log('\n=== 全周期总时长(取刀+输送+装刀+退回)===');
function totalTime(H) {
  setH(H);
  const pick = buildPath(planPath(HOME, A)).len;
  const carry = buildPath(planPath(A, B)).len;
  const ret = buildPath(planPath(BIN, HOME)).len;
  return 0.9 / OMEGA_MAG + pick / V_MOVE + T_GRIP + carry / V_MOVE
       + dist(B, BIN) / V_INS + T_GRIP + ret / V_MOVE;
}
for (const H of [260, 460, 600, 660, 740]) {
  setH(H);
  const plan = planPath(A, B);
  console.log(`H=${H} ${plan.detour ? '上绕' : '直送'}  总时长=${totalTime(H).toFixed(2)}s`);
}

console.log('\n=== 关节角连续性(逐点相邻跳变)===');
for (const H of [300, flipAt || 660, 740]) {
  setH(H);
  const path = buildPath(planPath(A, B));
  let prev = null, maxJump = 0, range1 = [-999, 999].map(v => v), a1s = [], a2s = [];
  for (let i = 0; i <= 40; i++) {
    const w = samplePath(path, path.len * i / 40);
    const s = ik(w.x, w.z);
    a1s.push(s.th1); a2s.push(s.th2);
    if (prev) maxJump = Math.max(maxJump, Math.abs(s.th1 - prev.th1), Math.abs(s.th2 - prev.th2));
    prev = s;
  }
  console.log(`H=${H} θ1:[${deg(Math.min(...a1s))},${deg(Math.max(...a1s))}] ` +
    `θ2:[${deg(Math.min(...a2s))},${deg(Math.max(...a2s))}] 最大相邻跳变=${deg(maxJump)}°`);
}
