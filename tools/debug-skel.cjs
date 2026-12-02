const S = require('D:/ccfb/runs/46374/workspace/sim.js');
const fs = require('fs');

function degStats(skel, nx, ny) {
  const deg = S ? null : null;
  // replicate degree
  const d = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * nx + x; if (!skel[i]) continue;
    let c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue;
      c += skel[yy * nx + xx];
    }
    d[i] = c;
  }
  const eps = [], junc = [];
  for (let k = 0; k < skel.length; k++) if (skel[k]) {
    if (d[k] === 1) eps.push([(k % nx) + 0.5, ((k / nx) | 0) + 0.5]);
    if (d[k] >= 3) junc.push(k);
  }
  return { d, eps, juncCount: junc.length, junc };
}

for (const ds of ['hr', 'lr']) {
  const cfg = S.DATASETS[ds];
  const data = S.generateDataset(cfg);
  const t = 0.30;
  const a = S.analyze(data.raw, data, t, false);
  const sk0 = S.zhangSuen(a.mainMask, cfg.nx, cfg.ny);
  const st0 = degStats(sk0, cfg.nx, cfg.ny);
  console.log(`== ${ds} raw ZS: skelPx=${sk0.reduce((s, v) => s + v, 0)} endpoints=${st0.eps.length} junctions=${st0.juncCount}`);
  console.log('  endpoints:', st0.eps.map(p => `(${p[0].toFixed(1)},${p[1].toFixed(1)})`).join(' '));
  // prune with varying min lengths
  for (const minNm of [0.5, 0.8, 1.2, 2.0]) {
    const sk = S.pruneSpurs(sk0, cfg.nx, cfg.ny, minNm / cfg.cellNm);
    const st = degStats(sk, cfg.nx, cfg.ny);
    console.log(`  prune min=${minNm}nm: px=${sk.reduce((s, v) => s + v, 0)} endpoints=${st.eps.length} -> ${st.eps.map(p => `(${p[0].toFixed(1)},${p[1].toFixed(1)})`).join(' ')}`);
  }
  // dump skeleton ASCII (raw) to file, crop to antibody bbox with margin
  const sk = S.pruneSpurs(sk0, cfg.nx, cfg.ny, 0.8 / cfg.cellNm);
  const st = degStats(sk, cfg.nx, cfg.ny);
  let minX = cfg.nx, maxX = 0, minY = cfg.ny, maxY = 0;
  for (let k = 0; k < sk.length; k++) if (sk[k]) { const x = k % cfg.nx, y = (k / cfg.nx) | 0; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const pad = 6;
  minX = Math.max(0, minX - pad); maxX = Math.min(cfg.nx - 1, maxX + pad);
  minY = Math.max(0, minY - pad); maxY = Math.min(cfg.ny - 1, maxY + pad);
  const lines = [];
  for (let y = minY; y <= maxY; y++) {
    let line = '';
    for (let x = minX; x <= maxX; x++) {
      const k = y * cfg.nx + x;
      if (sk[k]) line += st.d[k] === 1 ? 'E' : st.d[k] >= 3 ? 'J' : '#';
      else if (a.mainMask[k]) line += '·';
      else line += ' ';
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  fs.writeFileSync(`D:/ccfb/runs/46374/workspace/tools/skel-${ds}.txt`, lines.join('\n'));
  console.log(`  wrote tools/skel-${ds}.txt crop x[${minX},${maxX}] y[${minY},${maxY}]`);
}
