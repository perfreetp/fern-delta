/* Node tuning/verification harness for js/model.js (not shipped to the page). */
const M = require('../js/model.js');

function gridBest(def, mut) {
  const frame = M.epitopeFrame(def);
  const params = M.variantParams(def, mut);
  let best = null;
  for (let ox = -0.55; ox <= 0.551; ox += 0.11) {
    for (const oy of [-0.3, -0.15, 0, 0.15, 0.3]) {
      for (let wMid = 0.45; wMid <= 1.001; wMid += 0.07) {
        const pose = M.dockPose(frame, { ox: +ox.toFixed(2), oy, wMid: +wMid.toFixed(2), roll: 0 });
        const r = M.scoreEpitope(def, params, frame, pose);
        if (!best || r.force > best.r.force) best = { ox, oy, wMid, r };
      }
    }
  }
  return { best, params, frame };
}

function canonicalPose(def, mut) {
  const frame = M.epitopeFrame(def);
  const params = M.variantParams(def, mut);
  const wMid = M.idealWMid(def, params);
  return { frame, params, pose: M.dockPose(frame, { ox: 0, oy: 0, wMid, roll: 0 }), wMid };
}

// Shell-drag style scan: root anchored on sphere radius Rs at angular offset da
// from the epitope normal (in the t1-n plane); orientation radial + t1 roll-align.
function shellScan(def, mut) {
  const frame = M.epitopeFrame(def);
  const params = M.variantParams(def, mut);
  let best = null;
  for (let Rs = 3.5; Rs <= 4.61; Rs += 0.08) {
    for (let da = -0.35; da <= 0.351; da += 0.05) {
      // anchor direction = rotate n around t2? rotate n in (n,t1) plane by da
      const nA = M.V.norm(M.V.add(M.V.scale(frame.n, Math.cos(da)), M.V.scale(frame.t1, Math.sin(da))));
      const root = M.V.scale(nA, Rs);
      const pose = M.poseFromRoot(root, frame.t1);
      const r = M.scoreEpitope(def, params, frame, pose);
      if (!best || r.force > best.r.force) best = { Rs, da, r };
    }
  }
  return best;
}

function fmt(r) {
  return `F=${r.force.toFixed(1).padStart(5)} area=${r.area.toFixed(0).padStart(3)} shape=${r.shape.toFixed(0).padStart(3)} align=${r.align.toFixed(0).padStart(3)} dev=${r.deviation.toFixed(0).padStart(3)} bendL=${r.cdrLoad.bendL.toFixed(2)} bendR=${r.cdrLoad.bendR.toFixed(2)} ${r.bestContact.L}|${r.bestContact.R}`;
}

let failures = 0;
function check(cond, msg) {
  console.log((cond ? '  PASS ' : '  FAIL ') + msg);
  if (!cond) failures++;
}

console.log('================ ORIGINAL PRESETS ================');
const canon = {};
const grid = {};
const shell = {};
for (const def of M.EPITOPES) {
  const c = canonicalPose(def, 0);
  canon[def.id] = c;
  const r = M.scoreEpitope(def, c.params, c.frame, c.pose);
  grid[def.id] = gridBest(def, 0);
  shell[def.id] = shellScan(def, 0);
  console.log(`\n[${def.id}] ${def.name}`);
  console.log(`  canonical centred (w=${c.wMid.toFixed(3)}): ${fmt(r)}`);
  console.log(`  footprint grid ceiling: ${fmt(grid[def.id].best.r)} @ ox=${grid[def.id].best.ox.toFixed(2)} oy=${grid[def.id].best.oy} w=${grid[def.id].best.wMid.toFixed(2)}`);
  console.log(`  shell-drag ceiling   : ${fmt(shell[def.id].r)} @ Rs=${shell[def.id].Rs.toFixed(2)} da=${shell[def.id].da.toFixed(2)}`);
}

console.log('\n================ RANKING ================');
const fG = M.scoreEpitope(M.EPITOPES[0], canon.groove.params, canon.groove.frame, canon.groove.pose).force;
const fD = M.scoreEpitope(M.EPITOPES[1], canon.dome.params, canon.dome.frame, canon.dome.pose).force;
const fSshell = shell.spike.r.force;
console.log(`  groove canonical=${fG.toFixed(1)}  dome canonical=${fD.toFixed(1)}  spike shell-ceiling=${fSshell.toFixed(1)}`);
check(fG >= 85, `groove is the strongest match (${fG.toFixed(1)} >= 85)`);
check(fG - fD >= 25, `groove clearly beats dome (gap ${(fG - fD).toFixed(1)} >= 25)`);
check(fD >= 55 && fD <= 72, `dome lands in the medium band (${fD.toFixed(1)} in 55..72)`);
check(fSshell >= 12 && fSshell <= 42, `spike reachable peak is the weak tier (${fSshell.toFixed(1)} in 12..42)`);

// Asymmetric one-CDR grab on the spike: one arm should carry most of the load.
{
  const def = M.EPITOPES[2];
  const frame = M.epitopeFrame(def);
  const params = M.variantParams(def, 0);
  const pose = M.dockPose(frame, { ox: 0.31, oy: 0, wMid: 0.78, roll: 0 });
  const r = M.scoreEpitope(def, params, frame, pose);
  const asym = Math.abs(r.cdrLoad.bendL - r.cdrLoad.bendR);
  console.log(`  spike one-CDR grab: ${fmt(r)}  armBendAsym=${asym.toFixed(2)}`);
  check(asym > 0.15, `spike one-CDR engagement loads one arm preferentially (asym ${asym.toFixed(2)})`);
}

console.log('\n================ DECAY (groove canonical) ================');
{
  const def = M.EPITOPES[0];
  const { frame, params } = canon.groove;
  const w = canon.groove.wMid;
  const f0 = M.scoreEpitope(def, params, frame, canon.groove.pose).force;
  for (const [label, opts, test] of [
    ['centred', { ox: 0, oy: 0, wMid: w }, null],
    ['shift ox +0.15', { ox: 0.15, oy: 0, wMid: w }, null],
    ['shift ox +0.35', { ox: 0.35, oy: 0, wMid: w }, (r) => r.force < f0 * 0.6],
    ['shift oy +0.30', { ox: 0, oy: 0.30, wMid: w }, null],
    ['lift +0.25', { ox: 0, oy: 0, wMid: w, lift: 0.25 }, null],
    ['lift +0.55', { ox: 0, oy: 0, wMid: w, lift: 0.55 }, (r) => r.force < f0 * 0.25],
    ['lift +1.20', { ox: 0, oy: 0, wMid: w, lift: 1.20 }, (r) => r.force < 5],
  ]) {
    const r = M.scoreEpitope(def, params, frame, M.dockPose(frame, opts));
    console.log(`  ${label.padEnd(16)} ${fmt(r)}`);
    if (test) check(test(r), `${label} decay behaviour (F=${r.force.toFixed(1)})`);
  }
}

console.log('\n================ MUTATION AT FROZEN ORIGINAL POSE ================');
for (const def of M.EPITOPES) {
  const origCanon = canonicalPose(def, 0);
  const fOrig = M.scoreEpitope(def, origCanon.params, origCanon.frame, origCanon.pose).force;
  console.log(`\n[${def.id}] original = ${fOrig.toFixed(1)}`);
  for (let mut = 1; mut <= 3; mut++) {
    const mp = M.variantParams(def, mut);
    const atOld = M.scoreEpitope(def, mp, origCanon.frame, origCanon.pose);
    const sh = shellScan(def, mut);
    console.log(`  ${M.mutationLabel(def, mut)}: atOld=${atOld.force.toFixed(1)}  shellCeiling=${sh.r.force.toFixed(1)} (Rs=${sh.Rs.toFixed(2)},da=${sh.da.toFixed(2)})`);
    if (def.id === 'groove') {
      check(atOld.force <= 66, `groove mut${mut}: old spot collapses (${fOrig.toFixed(1)} -> ${atOld.force.toFixed(1)} <= 66)`);
      check(sh.r.force <= 70, `groove mut${mut}: no full recovery (shell ceiling ${sh.r.force.toFixed(1)} <= 70)`);
    } else {
      console.log(`    (informational) drop at old spot ${fOrig.toFixed(1)} -> ${atOld.force.toFixed(1)}`);
    }
  }
}

console.log('\n================ scoreAll smoke ================');
{
  const c = canon.groove;
  const all = M.scoreAll({ mutCounts: { groove: 0, dome: 0, spike: 0 } }, c.pose);
  console.log(all.results.map((r) => `${r.epId}:${r.force.toFixed(1)}`).join('  '));
  check(all.best.epId === 'groove', 'pose on groove frame scores groove as best');
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`);
process.exit(failures === 0 ? 0 : 1);
