const S = require('D:/ccfb/runs/46374/workspace/sim.js');

for (const ds of ['hr', 'lr']) {
  const cfg = S.DATASETS[ds];
  const data = S.generateDataset(cfg);
  console.log('=====', ds, cfg.nx + 'x' + cfg.ny, 'cell', cfg.cellNm, '=====');
  // histogram-ish: print mask stats at thresholds
  for (const t of [0.10, 0.16, 0.24, 0.30, 0.40, 0.52, 0.65]) {
    const a = S.analyze(data.raw, data, t, false);
    const mainSize = a.comps.length ? a.comps[0].size : 0;
    const total = data.raw.length;
    const noiseIslands = a.comps.length - 1;
    const mainLoop = a.contour.main;
    const area = mainLoop ? mainLoop.area : 0;
    const perim = mainLoop ? mainLoop.perimeter : 0;
    console.log(` t=${t.toFixed(2)} mask%=${(100*mainSize/total).toFixed(1)} comps=${a.comps.length} noiseIsl=${noiseIslands} mainArea=${area.toFixed(1)}nm2 perim=${perim.toFixed(1)}nm hfE=${a.hfEnergy.toFixed(5)}`);
  }
  console.log('--- ASCII at t=0.16 ---');
  console.log(S.asciiPreview(ds, 0.16, 0));
  console.log('--- ASCII at t=0.30 ---');
  console.log(S.asciiPreview(ds, 0.30, 0));
  console.log('--- ASCII at t=0.45 ---');
  console.log(S.asciiPreview(ds, 0.45, 0));

  // skeleton + CDR at default t
  const a0 = S.analyze(data.raw, data, 0.30, true);
  const m0 = a0.model;
  console.log('skeleton pixels:', a0.skeleton.reduce((s, v) => s + v, 0), 'edgePolys:', a0.polylines.length, 'mainPaths:', m0.mainPaths.length);
  console.log('endpoints:', m0.endpoints.map(e=>`(${e.x.toFixed(1)},${e.y.toFixed(1)})`).join(' '));
  console.log('hinge:', m0.hinge && `(${m0.hinge.x.toFixed(2)},${m0.hinge.y.toFixed(2)})`, 'fc:', m0.fc && `(${m0.fc.x.toFixed(2)},${m0.fc.y.toFixed(2)})`);
  console.log('CDR markers raw:', a0.cdr.map(m=>`${m.id}=(${m.x.toFixed(2)},${m.y.toFixed(2)})`).join(' '));
  console.log('armCenters:', JSON.stringify(m0.armCenters));

  // smoothing offset
  for (const sigma of [0.25, 0.4, 0.6]) {
    const sm = S.blurFieldNm(data.raw, cfg, sigma);
    const a1 = S.analyze(sm, data, 0.30, true);
    const rep = S.offsetReport(a0.cdr, a1.cdr);
    console.log(` smooth sigma=${sigma}nm: maxDelta=${rep.max.toFixed(3)} mean=${rep.mean.toFixed(3)} arms=`,
      Object.fromEntries(Object.entries(rep.byArm).map(([k,v])=>[k,`mean${v.mean.toFixed(2)} max${v.max.toFixed(2)} dxy(${v.dx.toFixed(2)},${v.dy.toFixed(2)})`])));
    console.log('   smoothed markers:', a1.cdr.map(m=>`${m.id}=(${m.x.toFixed(2)},${m.y.toFixed(2)})`).join(' '));
  }
  console.log('');
}
