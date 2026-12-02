/*!
 * CryoSim —— 合成冷冻电镜抗体密度场、阈值轮廓（marching squares）、
 * 连通域、Zhang-Suen 骨架化与 CDR 锚点分析。
 * 纯逻辑模块：浏览器中挂到 window.CryoSim，Node 中可 require 用于调参。
 * 坐标单位：nm（y 轴向下，与屏幕一致）。
 */
(function (global) {
  'use strict';

  const CryoSim = {};

  const W_NM = 26;
  const H_NM = 22;

  /* ---------------- 数据集配置（两组预置密度） ---------------- */

  const DATASETS = {
    hr: {
      id: 'hr',
      name: '高分辨率密度图',
      tag: 'HR · 合成约 3.5 Å',
      nx: 260,
      ny: 220,
      cellNm: 0.10,
      seed: 20240517,
      noiseAmp: 0.045,
      baseBlurNm: 0.12,
      blobCount: 12,
      blobR: [0.22, 0.55],
      blobW: [0.10, 0.22],
      pruneMinNm: 1.05,
    },
    lr: {
      id: 'lr',
      name: '低分辨率密度图',
      tag: 'LR · 合成约 9.0 Å',
      nx: 130,
      ny: 110,
      cellNm: 0.20,
      seed: 99173,
      noiseAmp: 0.085,
      baseBlurNm: 0.75,
      blobCount: 26,
      blobR: [0.50, 1.15],
      blobW: [0.10, 0.30],
      pruneMinNm: 1.25,
    },
  };
  CryoSim.DATASETS = DATASETS;
  CryoSim.W_NM = W_NM;
  CryoSim.H_NM = H_NM;

  /* 抗体设计几何（Y 形 IgG 示意）与 CDR 设计位置（用于回退与对照） */
  const DESIGN = {
    hinge: { x: 13.0, y: 11.5 },
    arms: {
      L: { j: { x: 12.7, y: 11.3 }, tip: { x: 7.3, y: 4.7 } },
      R: { j: { x: 13.3, y: 11.3 }, tip: { x: 18.9, y: 4.4 } },
    },
    cdrFractions: [0.72, 0.83, 0.94], // 沿绞链→臂尖，越接近 1 越靠抗原结合端
  };
  CryoSim.DESIGN = DESIGN;

  /* ---------------- 基础工具 ---------------- */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  CryoSim.clamp = clamp;
  CryoSim.lerp = lerp;
  CryoSim.smoothstep = smoothstep;

  function mulberry32(seed) {
    return function () {
      let t = (seed += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeGauss(rng) {
    let spare = null;
    return function () {
      if (spare !== null) { const v = spare; spare = null; return v; }
      let u = 0, v = 0;
      while (u === 0) u = rng();
      while (v === 0) v = rng();
      const mag = Math.sqrt(-2 * Math.log(u));
      spare = mag * Math.sin(2 * Math.PI * v);
      return mag * Math.cos(2 * Math.PI * v);
    };
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy || 1e-9;
    let t = ((px - x1) * dx + (py - y1) * dy) / l2;
    t = clamp(t, 0, 1);
    const cx = x1 + t * dx, cy = y1 + t * dy;
    return Math.hypot(px - cx, py - cy);
  }

  function densityPrim(p, x, y) {
    const sigma = p.r * 0.95;
    let d;
    if (p.k === 's') d = Math.hypot(x - p.x, y - p.y);
    else d = distToSegment(x, y, p.x1, p.y1, p.x2, p.y2);
    return p.w * Math.exp(-(d * d) / (2 * sigma * sigma));
  }

  /* ---------------- 密度场生成 ---------------- */

  function buildAntibodyPrimitives() {
    const prims = [];
    const cap = (x1, y1, x2, y2, r, w) => prims.push({ k: 'c', x1, y1, x2, y2, r, w: w == null ? 1 : w });
    const sph = (x, y, r, w) => prims.push({ k: 's', x, y, r, w: w == null ? 1 : w });

    // Fc 茎（含 CH2/CH3 结构域鼓包）
    cap(13, 12.4, 13, 19.4, 1.12, 1.0);
    sph(13, 14.9, 1.42, 0.95);
    sph(13, 17.9, 1.30, 0.95);
    sph(13, 19.6, 1.05, 0.90);
    // 绞链区
    sph(13, 11.5, 1.55, 1.0);
    // 左臂 Fab（近端结构域 + 远端可变区 + 臂尖）
    cap(12.7, 11.3, 7.3, 4.7, 1.02, 1.0);
    sph(10.9, 9.1, 1.28, 0.95);
    sph(9.0, 6.7, 1.32, 0.98);
    sph(7.35, 4.75, 0.98, 1.0);
    // 右臂 Fab（刻意轻微不对称，更像真实颗粒）
    cap(13.3, 11.3, 18.9, 4.4, 1.02, 1.0);
    sph(15.1, 9.0, 1.28, 0.95);
    sph(17.0, 6.5, 1.32, 0.98);
    sph(18.85, 4.45, 0.98, 1.0);

    // CDR 设计锚点：沿两条臂的末端段取三个位置
    const designCdr = [];
    for (const side of ['L', 'R']) {
      const a = DESIGN.arms[side];
      DESIGN.cdrFractions.forEach((f, k) => {
        designCdr.push({
          id: side + k, arm: side, k,
          x: lerp(a.j.x, a.tip.x, f),
          y: lerp(a.j.y, a.tip.y, f),
        });
      });
    }
    return { prims, designCdr };
  }

  function separableBlur(src, nx, ny, sigmaCells) {
    if (!(sigmaCells > 0.02)) return src.slice();
    const radius = Math.max(1, Math.ceil(sigmaCells * 3));
    const kernel = new Float32Array(2 * radius + 1);
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const w = Math.exp(-(i * i) / (2 * sigmaCells * sigmaCells));
      kernel[i + radius] = w;
      sum += w;
    }
    for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;

    const tmp = new Float32Array(nx * ny);
    const out = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      const row = j * nx;
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let q = -radius; q <= radius; q++) {
          const ii = clamp(i + q, 0, nx - 1);
          acc += src[row + ii] * kernel[q + radius];
        }
        tmp[row + i] = acc;
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let acc = 0;
        for (let q = -radius; q <= radius; q++) {
          const jj = clamp(j + q, 0, ny - 1);
          acc += tmp[jj * nx + i] * kernel[q + radius];
        }
        out[j * nx + i] = acc;
      }
    }
    return out;
  }
  CryoSim.blurFieldNm = function (field, cfg, sigmaNm) {
    return separableBlur(field, cfg.nx, cfg.ny, sigmaNm / cfg.cellNm);
  };

  const DATA_CACHE = new Map();

  function generateDataset(cfg) {
    if (DATA_CACHE.has(cfg.id)) return DATA_CACHE.get(cfg.id);
    const rng = mulberry32(cfg.seed);
    const gauss = makeGauss(rng);
    const { prims, designCdr } = buildAntibodyPrimitives();

    // 随机噪声团块（低分辨率组更多、更大、更粗）
    const blobs = [];
    for (let b = 0; b < cfg.blobCount; b++) {
      blobs.push({
        k: 's',
        x: 1 + rng() * (W_NM - 2),
        y: 1 + rng() * (H_NM - 2),
        r: lerp(cfg.blobR[0], cfg.blobR[1], rng()),
        w: lerp(cfg.blobW[0], cfg.blobW[1], rng()),
      });
    }

    const { nx, ny, cellNm: cell } = cfg;
    const field = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const x = (i + 0.5) * cell;
        const y = (j + 0.5) * cell;
        let v = 0;
        for (let p = 0; p < prims.length; p++) v += densityPrim(prims[p], x, y);
        for (let p = 0; p < blobs.length; p++) v += densityPrim(blobs[p], x, y);
        v += gauss() * cfg.noiseAmp;
        field[j * nx + i] = v > 0 ? v : 0;
      }
    }

    // 用固有模糊模拟分辨率差异，然后按峰值归一化到 [0,1]
    const blurred = separableBlur(field, nx, ny, cfg.baseBlurNm / cell);
    let mx = 0;
    for (let k = 0; k < blurred.length; k++) if (blurred[k] > mx) mx = blurred[k];
    for (let k = 0; k < blurred.length; k++) blurred[k] = clamp(blurred[k] / mx, 0, 1);

    const data = { cfg, raw: blurred, designCdr };
    DATA_CACHE.set(cfg.id, data);
    return data;
  }
  CryoSim.generateDataset = generateDataset;

  /* ---------------- 密度着色（灰度色块 + 阈值消隐） ---------------- */

  const DENS_BG = [7, 10, 20];

  function paintDensity(field, nx, ny, t, data) {
    const out = data.data ? data.data : data; // 兼容 ImageData 或其 Uint8ClampedArray
    for (let k = 0; k < nx * ny; k++) {
      const f = field[k];
      const g = Math.pow(clamp(f, 0, 1), 0.85);
      // 阈值门控：低于阈值的密度块向背景隐去，过渡带给出“逐渐消失”
      const gate = smoothstep(t - 0.06, t + 0.02, f);
      let lum = (10 + 205 * g) * (0.10 + 0.90 * gate);
      const core = smoothstep(0.55, 0.95, f) * gate;
      lum = lerp(lum, 238, core * 0.35);
      const o = k * 4;
      out[o] = clamp(DENS_BG[0] + lum * 0.92, 0, 255);
      out[o + 1] = clamp(DENS_BG[1] + lum * 0.97, 0, 255);
      out[o + 2] = clamp(DENS_BG[2] + lum * 1.10, 0, 255);
      out[o + 3] = 255;
    }
  }
  CryoSim.paintDensity = paintDensity;
  CryoSim.DENS_BG = DENS_BG;

  /* ---------------- 阈值掩膜 + 连通域 ---------------- */

  function thresholdMask(field, nx, ny, t) {
    const mask = new Uint8Array(nx * ny);
    for (let k = 0; k < field.length; k++) mask[k] = field[k] >= t ? 1 : 0;
    return mask;
  }
  CryoSim.thresholdMask = thresholdMask;

  function connectedComponents(mask, nx, ny) {
    const labels = new Int32Array(nx * ny).fill(-1);
    const comps = [];
    const stack = [];
    for (let k = 0; k < mask.length; k++) {
      if (!mask[k] || labels[k] !== -1) continue;
      const id = comps.length;
      let size = 0, minx = nx, maxx = -1, miny = ny, maxy = -1;
      labels[k] = id;
      stack.length = 0;
      stack.push(k);
      while (stack.length) {
        const idx = stack.pop();
        const x = idx % nx, y = (idx / nx) | 0;
        size++;
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= ny) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = x + dx;
            if (xx < 0 || xx >= nx) continue;
            const ni = yy * nx + xx;
            if (mask[ni] && labels[ni] === -1) { labels[ni] = id; stack.push(ni); }
          }
        }
      }
      comps.push({ id, size, minx, maxx, miny, maxy });
    }
    comps.sort((a, b) => b.size - a.size);
    return { labels, comps, mainId: comps.length ? comps[0].id : -1 };
  }
  CryoSim.connectedComponents = connectedComponents;

  /* ---------------- Marching Squares 轮廓 ---------------- */
  // 角点位：TL=1 TR=2 BR=4 BL=8；边序 E0=上 E1=右 E2=下 E3=左
  const MS_TABLE = [
    [],
    [[3, 0]],
    [[0, 1]],
    [[3, 1]],
    [[1, 2]],
    [[3, 0], [1, 2]],
    [[0, 2]],
    [[3, 2]],
    [[2, 3]],
    [[0, 2]],
    [[0, 1], [2, 3]],
    [[1, 2]],
    [[1, 3]],
    [[0, 1]],
    [[0, 3]],
    [],
  ];

  function polygonArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p.x * q.y - q.x * p.y;
    }
    return a / 2;
  }

  function contour(field, nx, ny, cell, t, ox, oy) {
    ox = ox || 0; oy = oy || 0;
    const edgePts = new Map();
    function edgePoint(key, va, vb, ia, ja, ib, jb) {
      let p = edgePts.get(key);
      if (p) return p;
      const ax = (ia + 0.5) * cell + ox, ay = (ja + 0.5) * cell + oy;
      const bx = (ib + 0.5) * cell + ox, by = (jb + 0.5) * cell + oy;
      let u = vb === va ? 0 : (t - va) / (vb - va);
      u = clamp(u, 0, 1);
      p = { x: ax + (bx - ax) * u, y: ay + (by - ay) * u };
      edgePts.set(key, p);
      return p;
    }

    const segments = [];
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v00 = field[j * nx + i];
        const v10 = field[j * nx + i + 1];
        const v11 = field[(j + 1) * nx + i + 1];
        const v01 = field[(j + 1) * nx + i];
        const ci = (v00 >= t ? 1 : 0) | (v10 >= t ? 2 : 0) | (v11 >= t ? 4 : 0) | (v01 >= t ? 8 : 0);
        const pairs = MS_TABLE[ci];
        if (!pairs.length) continue;
        const keys = [
          'h' + i + '_' + j,
          'v' + (i + 1) + '_' + j,
          'h' + i + '_' + (j + 1),
          'v' + i + '_' + j,
        ];
        const pts = [
          edgePoint(keys[0], v00, v10, i, j, i + 1, j),
          edgePoint(keys[1], v10, v11, i + 1, j, i + 1, j + 1),
          edgePoint(keys[2], v01, v11, i, j + 1, i + 1, j + 1),
          edgePoint(keys[3], v00, v01, i, j, i, j + 1),
        ];
        for (const pr of pairs) {
          const a = pr[0], b = pr[1];
          segments.push({ k1: keys[a], k2: keys[b], x1: pts[a].x, y1: pts[a].y, x2: pts[b].x, y2: pts[b].y });
        }
      }
    }

    // 按共享边点把线段缝合成环
    const adj = new Map();
    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      if (!adj.has(seg.k1)) adj.set(seg.k1, []);
      if (!adj.has(seg.k2)) adj.set(seg.k2, []);
      adj.get(seg.k1).push({ k: seg.k2, si: s });
      adj.get(seg.k2).push({ k: seg.k1, si: s });
    }
    const used = new Uint8Array(segments.length);
    const loops = [];
    for (let s0 = 0; s0 < segments.length; s0++) {
      if (used[s0]) continue;
      used[s0] = 1;
      const startKey = segments[s0].k1;
      const pts = [edgePts.get(startKey), edgePts.get(segments[s0].k2)];
      let node = segments[s0].k2;
      let segId = s0;
      let guard = 0;
      while (guard++ < segments.length + 8) {
        const inc = adj.get(node) || [];
        let choice = null;
        for (const e of inc) if (e.si !== segId) { choice = e; break; }
        if (!choice || used[choice.si]) break;
        used[choice.si] = 1;
        segId = choice.si;
        const s = segments[segId];
        node = s.k1 === node ? s.k2 : s.k1;
        if (node === startKey) { pts.push(edgePts.get(startKey)); break; }
        pts.push(edgePts.get(node));
      }
      if (pts.length > 1) {
        const a = pts[0], b = pts[pts.length - 1];
        if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) pts.pop();
        let perim = 0;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i], q = pts[(i + 1) % pts.length];
          perim += Math.hypot(p.x - q.x, p.y - q.y);
        }
        const area = Math.abs(polygonArea(pts));
        loops.push({ pts, area, perimeter: perim });
      }
    }
    loops.sort((a, b) => b.area - a.area);
    return { segments, loops, main: loops.length ? loops[0] : null };
  }
  CryoSim.contour = contour;

  /* ---------------- Zhang-Suen 骨架化 ---------------- */

  function zhangSuen(bin, nx, ny) {
    const img = new Uint8Array(bin);
    let changing = true;
    let iter = 0;
    while (changing && iter < 200) {
      changing = false;
      iter++;
      for (let step = 0; step < 2; step++) {
        const marks = [];
        for (let y = 1; y < ny - 1; y++) {
          const row = y * nx;
          for (let x = 1; x < nx - 1; x++) {
            const i = row + x;
            if (!img[i]) continue;
            const p2 = img[i - nx], p3 = img[i - nx + 1], p4 = img[i + 1];
            const p5 = img[i + nx + 1], p6 = img[i + nx], p7 = img[i + nx - 1];
            const p8 = img[i - 1], p9 = img[i - nx - 1];
            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;
            let A = 0;
            const seq = [p2, p3, p4, p5, p6, p7, p8, p9];
            for (let q = 0; q < 8; q++) if (!seq[q] && seq[(q + 1) % 8]) A++;
            if (A !== 1) continue;
            if (step === 0) {
              if (p2 * p4 * p6 !== 0) continue;
              if (p4 * p6 * p8 !== 0) continue;
            } else {
              if (p2 * p4 * p8 !== 0) continue;
              if (p2 * p6 * p8 !== 0) continue;
            }
            marks.push(i);
          }
        }
        if (marks.length) {
          changing = true;
          for (let m = 0; m < marks.length; m++) img[marks[m]] = 0;
        }
      }
    }
    return img;
  }
  CryoSim.zhangSuen = zhangSuen;

  function skeletonDegrees(skel, nx, ny) {
    const deg = new Uint8Array(nx * ny);
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const i = y * nx + x;
        if (!skel[i]) continue;
        let d = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= ny) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const xx = x + dx; if (xx < 0 || xx >= nx) continue;
            d += skel[yy * nx + xx];
          }
        }
        deg[i] = d;
      }
    }
    return deg;
  }

  function skelNeighbors(skel, nx, ny, idx) {
    const x = idx % nx, y = (idx / nx) | 0;
    const out = [];
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= ny) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx; if (xx < 0 || xx >= nx) continue;
        const ni = yy * nx + xx;
        if (skel[ni]) out.push(ni);
      }
    }
    return out;
  }

  /* 迭代修剪短枝（噪声毛刺），返回修剪后的骨架 */
  function pruneSpurs(skelIn, nx, ny, minLenCells) {
    const skel = new Uint8Array(skelIn);
    for (let round = 0; round < 4; round++) {
      const deg = skeletonDegrees(skel, nx, ny);
      const endpoints = [];
      for (let k = 0; k < skel.length; k++) if (skel[k] && deg[k] === 1) endpoints.push(k);
      let removedAny = false;
      for (const ep of endpoints) {
        // 从端点向内走，直到遇到分叉点（deg>=3）；path 不含分叉点
        const path = [ep];
        let prev = -1, cur = ep;
        let guard = 0;
        while (guard++ < nx * ny) {
          const nbrs = skelNeighbors(skel, nx, ny, cur).filter((q) => q !== prev);
          if (!nbrs.length) break;
          const next = nbrs[0];
          if (deg[next] >= 3) break;
          prev = cur; cur = next; path.push(cur);
        }
        if (path.length < minLenCells) {
          for (const idx of path) skel[idx] = 0;
          removedAny = true;
        }
      }
      if (!removedAny) break;
    }
    return skel;
  }
  CryoSim.pruneSpurs = pruneSpurs;

  /* 把骨架边追踪成折线（用于绘制） */
  function traceSkeletonPolylines(skel, nx, ny, cell) {
    const deg = skeletonDegrees(skel, nx, ny);
    const seen = new Set();
    const polys = [];
    const pairKey = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const p = y * nx + x;
        if (!skel[p]) continue;
        for (const q of skelNeighbors(skel, nx, ny, p)) {
          const key = pairKey(p, q);
          if (seen.has(key)) continue;
          seen.add(key);
          const poly = [p];
          let prev = p, cur = q;
          poly.push(cur);
          let guard = 0;
          while (deg[cur] === 2 && guard++ < nx * ny) {
            const nbrs = skelNeighbors(skel, nx, ny, cur).filter((r) => r !== prev);
            if (!nbrs.length) break;
            const next = nbrs[0];
            seen.add(pairKey(cur, next));
            poly.push(next);
            prev = cur; cur = next;
          }
          polys.push(poly.map((idx) => ({ x: ((idx % nx) + 0.5) * cell, y: (((idx / nx) | 0) + 0.5) * cell })));
        }
      }
    }
    return { polys, deg };
  }
  CryoSim.traceSkeletonPolylines = traceSkeletonPolylines;

  function pointAtFraction(poly, f) {
    const segs = [];
    let total = 0;
    for (let i = 0; i < poly.length - 1; i++) {
      const l = Math.hypot(poly[i + 1].x - poly[i].x, poly[i + 1].y - poly[i].y);
      segs.push(l); total += l;
    }
    let target = clamp(f, 0, 1) * total;
    for (let i = 0; i < segs.length; i++) {
      if (target <= segs[i] || i === segs.length - 1) {
        const u = segs[i] > 1e-9 ? target / segs[i] : 0;
        return { x: lerp(poly[i].x, poly[i + 1].x, u), y: lerp(poly[i].y, poly[i + 1].y, u) };
      }
      target -= segs[i];
    }
    return { x: poly[poly.length - 1].x, y: poly[poly.length - 1].y };
  }

  /* 从修剪后骨架识别两条臂尖，并在末端骨架上放置 6 个 CDR 锚点 */
  function deriveCdrMarkers(skel, nx, ny, cfg, designCdr) {
    const cell = cfg.cellNm;
    const deg = skeletonDegrees(skel, nx, ny);
    const endpoints = [];
    for (let k = 0; k < skel.length; k++) {
      if (skel[k] && deg[k] === 1) {
        endpoints.push({ idx: k, x: ((k % nx) + 0.5) * cell, y: (((k / nx) | 0) + 0.5) * cell });
      }
    }

    let tipL = null, tipR = null, fc = null;
    if (endpoints.length) {
      fc = endpoints.reduce((a, b) => (b.y > a.y ? b : a), endpoints[0]);
      const upper = endpoints.filter((e) => e.y < H_NM * 0.62 && e !== fc);
      const pool = upper.length >= 2 ? upper : endpoints.filter((e) => e !== fc);
      if (pool.length >= 2) {
        tipL = pool.reduce((a, b) => (b.x < a.x ? b : a), pool[0]);
        tipR = pool.reduce((a, b) => (b.x > a.x ? b : a), pool[0]);
        if (Math.abs(tipL.x - tipR.x) < 3.0) { tipL = null; tipR = null; }
      } else if (pool.length === 1) {
        if (pool[0].x < W_NM / 2) tipL = pool[0]; else tipR = pool[0];
      }
    }

    const markers = [];
    const cluster = { L: [], R: [] };
    for (const side of ['L', 'R']) {
      const tip = side === 'L' ? tipL : tipR;
      let poly = null;
      if (tip) {
        // 从臂尖沿骨架向内走到分叉点，得到 尖→分叉 的折线，再反转为 分叉→尖
        const path = [tip.idx];
        let prev = -1, cur = tip.idx;
        let guard = 0;
        while (guard++ < nx * ny) {
          const nbrs = skelNeighbors(skel, nx, ny, cur).filter((q) => q !== prev);
          if (!nbrs.length) break;
          const next = nbrs[0];
          if (deg[next] >= 3) break;
          prev = cur; cur = next; path.push(cur);
        }
        if (path.length >= 2) {
          poly = path.reverse().map((idx) => ({ x: ((idx % nx) + 0.5) * cell, y: (((idx / nx) | 0) + 0.5) * cell }));
        }
      }
      if (!poly) {
        const a = DESIGN.arms[side];
        poly = [{ x: a.j.x, y: a.j.y }, { x: a.tip.x, y: a.tip.y }];
      }
      DESIGN.cdrFractions.forEach((f, k) => {
        const p = pointAtFraction(poly, f);
        const m = { id: side + k, arm: side, k, x: p.x, y: p.y, fromSkeleton: !!tip };
        markers.push(m);
        cluster[side].push(m);
      });
    }
    const armCenters = {};
    for (const side of ['L', 'R']) {
      armCenters[side] = {
        x: cluster[side].reduce((s, m) => s + m.x, 0) / 3,
        y: cluster[side].reduce((s, m) => s + m.y, 0) / 3,
      };
    }
    return { markers, armCenters, endpoints, fc, tipL, tipR };
  }
  CryoSim.deriveCdrMarkers = deriveCdrMarkers;

  /* 在骨架像素上做 8 邻域 BFS 最短路径（返回索引数组，起点→终点） */
  function bfsSkeletonPath(skel, nx, ny, startIdx, goalIdx) {
    if (startIdx == null || goalIdx == null || !skel[startIdx] || !skel[goalIdx]) return null;
    const prev = new Int32Array(nx * ny).fill(-2);
    prev[startIdx] = -1;
    const queue = [startIdx];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur === goalIdx) break;
      const nbrs = skelNeighbors(skel, nx, ny, cur);
      for (let i = 0; i < nbrs.length; i++) {
        const n = nbrs[i];
        if (prev[n] === -2) { prev[n] = cur; queue.push(n); }
      }
    }
    if (prev[goalIdx] === -2) return null;
    const path = [];
    let c = goalIdx, guard = 0;
    while (c !== -1 && guard++ < nx * ny * 2) { path.push(c); c = prev[c]; }
    path.reverse();
    return path;
  }

  function idxToNm(idx, nx, cell) {
    return { x: ((idx % nx) + 0.5) * cell, y: (((idx / nx) | 0) + 0.5) * cell };
  }

  function nearestSkelIdx(skel, nx, ny, cell, xNm, yNm) {
    let best = -1, bd = Infinity;
    for (let k = 0; k < skel.length; k++) {
      if (!skel[k]) continue;
      const p = idxToNm(k, nx, cell);
      const d = (p.x - xNm) * (p.x - xNm) + (p.y - yNm) * (p.y - yNm);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  /*
   * 骨架模型：用 BFS 主路径把 Y 形主轴（两臂尖 → 铰链 → Fc 底）稳健取出，
   * CDR 锚点落在两条臂的主路径上；对 ZS 分叉簇/毛刺不敏感。
   */
  function buildSkeletonModel(skel, nx, ny, cfg) {
    const cell = cfg.cellNm;
    const deg = skeletonDegrees(skel, nx, ny);
    const endpoints = [];
    for (let k = 0; k < skel.length; k++) {
      if (skel[k] && deg[k] === 1) endpoints.push(Object.assign({ idx: k }, idxToNm(k, nx, cell)));
    }

    let fc = endpoints.length ? endpoints.reduce((a, b) => (b.y > a.y ? b : a)) : null;
    let tipL = null, tipR = null;
    const upper = endpoints.filter((e) => e.y < H_NM * 0.62 && (!fc || e.idx !== fc.idx));
    if (upper.length >= 2) {
      tipL = upper.reduce((a, b) => (b.x < a.x ? b : a), upper[0]);
      tipR = upper.reduce((a, b) => (b.x > a.x ? b : a), upper[0]);
      if (Math.abs(tipL.x - tipR.x) < 3.0) { tipL = null; tipR = null; }
    } else if (upper.length === 1) {
      if (upper[0].x < W_NM / 2) tipL = upper[0]; else tipR = upper[0];
    }

    const fcDesign = { x: DESIGN.hinge.x * 0 + 13.0, y: 19.7 };
    if (!fc) {
      const i = nearestSkelIdx(skel, nx, ny, cell, fcDesign.x, fcDesign.y);
      if (i >= 0) fc = Object.assign({ idx: i }, idxToNm(i, nx, cell));
    }
    if (!tipL) {
      const t = DESIGN.arms.L.tip;
      const i = nearestSkelIdx(skel, nx, ny, cell, t.x, t.y);
      if (i >= 0) tipL = Object.assign({ idx: i }, idxToNm(i, nx, cell));
    }
    if (!tipR) {
      const t = DESIGN.arms.R.tip;
      const i = nearestSkelIdx(skel, nx, ny, cell, t.x, t.y);
      if (i >= 0) tipR = Object.assign({ idx: i }, idxToNm(i, nx, cell));
    }

    const pathL = bfsSkeletonPath(skel, nx, ny, tipL.idx, fc.idx);
    const pathR = bfsSkeletonPath(skel, nx, ny, tipR.idx, fc.idx);

    // 两条路径的公共后缀即 Fc 茎，其第一个共享像素约为铰链分叉点
    let hingeIdx = fc.idx, commonLen = 0;
    if (pathL && pathR) {
      const maxC = Math.min(pathL.length, pathR.length);
      while (commonLen < maxC && pathL[pathL.length - 1 - commonLen] === pathR[pathR.length - 1 - commonLen]) commonLen++;
      hingeIdx = pathL[pathL.length - commonLen];
    }

    function armPoly(path) {
      if (!path) return null;
      const hi = path.indexOf(hingeIdx);
      const seg = hi >= 0 ? path.slice(0, hi + 1) : path; // 尖 → 铰链
      return seg.map((idx) => idxToNm(idx, nx, cell)).reverse(); // 铰链 → 尖
    }
    let polyL = armPoly(pathL);
    let polyR = armPoly(pathR);
    if (!polyL || polyL.length < 2) polyL = [{ x: DESIGN.arms.L.j.x, y: DESIGN.arms.L.j.y }, { x: DESIGN.arms.L.tip.x, y: DESIGN.arms.L.tip.y }];
    if (!polyR || polyR.length < 2) polyR = [{ x: DESIGN.arms.R.j.x, y: DESIGN.arms.R.j.y }, { x: DESIGN.arms.R.tip.x, y: DESIGN.arms.R.tip.y }];

    const markers = [];
    const cluster = { L: [], R: [] };
    [['L', polyL], ['R', polyR]].forEach((pair) => {
      const side = pair[0], poly = pair[1];
      DESIGN.cdrFractions.forEach((f, k) => {
        const p = pointAtFraction(poly, f);
        const m = { id: side + k, arm: side, k, x: p.x, y: p.y };
        markers.push(m);
        cluster[side].push(m);
      });
    });
    const armCenters = {};
    for (const side of ['L', 'R']) {
      armCenters[side] = {
        x: cluster[side].reduce((s, m) => s + m.x, 0) / 3,
        y: cluster[side].reduce((s, m) => s + m.y, 0) / 3,
      };
    }
    const mainPaths = [];
    if (pathL) mainPaths.push(pathL.map((i) => idxToNm(i, nx, cell)));
    if (pathR) mainPaths.push(pathR.map((i) => idxToNm(i, nx, cell)));

    return {
      markers, armCenters, endpoints, tips: { L: tipL, R: tipR }, fc,
      hinge: idxToNm(hingeIdx, nx, cell), mainPaths,
    };
  }
  CryoSim.buildSkeletonModel = buildSkeletonModel;

  /* 一键完整分析：掩膜 → 连通域 → 轮廓 → 骨架 → CDR */
  function analyze(field, data, t, withSkeleton) {
    const cfg = data.cfg, nx = cfg.nx, ny = cfg.ny;
    const mask = thresholdMask(field, nx, ny, t);
    const comp = connectedComponents(mask, nx, ny);
    let mainMask = null;
    if (comp.comps.length) {
      mainMask = new Uint8Array(nx * ny);
      for (let k = 0; k < nx * ny; k++) if (comp.labels[k] === comp.mainId) mainMask[k] = 1;
    }
    const ms = contour(field, nx, ny, cfg.cellNm, t, 0, 0);
    const hf = highFreqEnergy(field, nx, ny);
    const result = {
      mask, labels: comp.labels, comps: comp.comps, mainId: comp.mainId, mainMask,
      contour: ms, hfEnergy: hf,
      skeleton: null, polylines: null, cdr: null, model: null,
    };
    if (withSkeleton && mainMask) {
      const skel0 = zhangSuen(mainMask, nx, ny);
      result.skeleton = skel0;
      result.polylines = traceSkeletonPolylines(skel0, nx, ny, cfg.cellNm).polys;
      result.model = buildSkeletonModel(skel0, nx, ny, cfg);
      result.cdr = result.model.markers;
    }
    return result;
  }
  CryoSim.analyze = analyze;

  /* 高频能量（清晰度代理指标，平滑后下降） */
  function highFreqEnergy(field, nx, ny) {
    let e = 0, n = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (i + 1 < nx) { const d = field[k + 1] - field[k]; e += d * d; n++; }
        if (j + 1 < ny) { const d = field[k + nx] - field[k]; e += d * d; n++; }
      }
    }
    return e / Math.max(1, n);
  }
  CryoSim.highFreqEnergy = highFreqEnergy;

  /* 主轮廓边缘的物理梯度（密度单位/nm）：高分辨率组应明显更锐利 */
  function contourSharpness(analysis, field, cfg) {
    const main = analysis.contour && analysis.contour.main;
    if (!main || !main.pts.length) return 0;
    const nx = cfg.nx, ny = cfg.ny, cell = cfg.cellNm;
    let sum = 0, n = 0;
    for (const p of main.pts) {
      const i = clamp(Math.round(p.x / cell - 0.5), 1, nx - 2);
      const j = clamp(Math.round(p.y / cell - 0.5), 1, ny - 2);
      const gx = (field[j * nx + i + 1] - field[j * nx + i - 1]) / (2 * cell);
      const gy = (field[(j + 1) * nx + i] - field[(j - 1) * nx + i]) / (2 * cell);
      sum += Math.hypot(gx, gy);
      n++;
    }
    return sum / Math.max(1, n);
  }
  CryoSim.contourSharpness = contourSharpness;

  /* 偏移量汇总：按 id 对齐两组 CDR 锚点 */
  function offsetReport(refMarkers, curMarkers) {
    const ref = new Map(refMarkers.map((m) => [m.id, m]));
    const rows = [];
    let max = 0, sum = 0;
    for (const m of curMarkers) {
      const r = ref.get(m.id);
      if (!r) continue;
      const dx = m.x - r.x, dy = m.y - r.y;
      const d = Math.hypot(dx, dy);
      rows.push({ id: m.id, arm: m.arm, k: m.k, dx, dy, d });
      if (d > max) max = d;
      sum += d;
    }
    const byArm = {};
    for (const side of ['L', 'R']) {
      const rs = rows.filter((r) => r.arm === side);
      if (rs.length) {
        byArm[side] = {
          mean: rs.reduce((s, r) => s + r.d, 0) / rs.length,
          max: Math.max.apply(null, rs.map((r) => r.d)),
          dx: rs.reduce((s, r) => s + r.dx, 0) / rs.length,
          dy: rs.reduce((s, r) => s + r.dy, 0) / rs.length,
        };
      }
    }
    return { rows, max, mean: rows.length ? sum / rows.length : 0, byArm };
  }
  CryoSim.offsetReport = offsetReport;

  /* Node 调参用 ASCII 预览 */
  CryoSim.asciiPreview = function (dsId, t, smoothNm) {
    const cfg = DATASETS[dsId];
    const data = generateDataset(cfg);
    let field = data.raw;
    if (smoothNm > 0) field = blurFieldNm(field, cfg, smoothNm);
    const a = analyze(field, data, t, false);
    const step = Math.max(1, Math.round(cfg.nx / 78));
    const lines = [];
    for (let j = 0; j < cfg.ny; j += step) {
      let line = '';
      for (let i = 0; i < cfg.nx; i += step) {
        const k = j * cfg.nx + i;
        if (a.mainMask && a.mainMask[k]) line += '#';
        else if (field[k] >= t * 0.6) line += '+';
        else if (field[k] > 0.25) line += '.';
        else line += ' ';
      }
      lines.push(line.replace(/\s+$/, ''));
    }
    return lines.join('\n');
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CryoSim;
  else global.CryoSim = CryoSim;
})(typeof window !== 'undefined' ? window : globalThis);
