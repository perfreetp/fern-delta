/*
 * thermal.js — 热真空加热笼仿真核心计算(纯几何/热工,无 Babylon 依赖,可在 Node 下测试)
 *
 * 模型:
 *  - 试件:有限圆柱,半径 R,高 H,绕 Y 轴,位于原点
 *  - 加热笼:ZONES 个弧形分区(圆柱面片),半径 RCAGE,面向试件
 *  - 遮挡结构:立柱、上下环梁(有限圆柱段)、侧向设备盒(AABB),固定于笼架,不随试件旋转
 *
 * 角系数(微元 dA1 -> 分区微元 dA2,两微元均有向):
 *   dF12 = cosθ1·cosθ2 / (π·s²) · dA2 ,  cosθ1 = n1·(s/|s|), cosθ2 = n2·(-s/|s|)
 * 遮挡:对每条微元连线做射线-圆柱 / 射线-AABB 真实求交。
 */
(function (global) {
  'use strict';

  const DEG = Math.PI / 180;

  /* ---------------- 几何配置(app.js 中的网格须与此一致) ---------------- */
  const SPEC = { R: 1.0, H: 2.4 };
  const CAGE = {
    R: 1.7, H: 2.6,
    ZONES: 8,
    PANEL_HALF_SPAN: 20 * DEG,   // 每分区两侧各 20°,即张角 40°
    PANEL_GAP: 5 * DEG,          // 分区之间留 5° 缝隙
    PMAX: 2000                   // 单分区功率上限 W
  };
  const SIGMA = 5.670374419e-8;

  function zoneCenter(i) { return i * (2 * Math.PI / CAGE.ZONES); }
  function zoneArea() { return CAGE.R * (2 * CAGE.PANEL_HALF_SPAN) * CAGE.H; }

  /* ---------------- 遮挡结构(全局固定坐标系) ----------------
   * 真实加热笼的支撑框架位于试件(r=1.0)与加热面板(r=1.7)之间,才能在试件上投下阴影。
   * 圆柱段:[type=0, baseX,baseY,baseZ, axisX,axisY,axisZ(单位向量), radius, length]
   * 盒体:  [type=1, minX,minY,minZ, maxX,maxY,maxZ]
   * app.js 直接遍历该数组构建同源网格。
   */
  const FRAME = {
    POST_R: 1.30,        // 立柱所在半径(试件 1.0 与笼 1.7 之间)
    POST_RADIUS: 0.05,
    RING_R: 1.30,
    RING_RADIUS: 0.04,
    RING_Y: 1.32,        // 略超出试件端面(±1.2)
    BOX: { min: [-0.55, -0.65, -1.58], max: [0.55, 0.65, -1.28] }
  };
  function buildOccluders() {
    const list = [];
    const postH = CAGE.H + 0.2;

    // 8 根立柱,位于分区接缝方位(缝中心 = 分区中心 +22.5°)
    for (let i = 0; i < CAGE.ZONES; i++) {
      const phi = zoneCenter(i) + (Math.PI / CAGE.ZONES);
      const x = FRAME.POST_R * Math.sin(phi), z = FRAME.POST_R * Math.cos(phi);
      list.push([0, x, -postH / 2, z, 0, 1, 0, FRAME.POST_RADIUS, postH]);
    }
    // 上、下环梁:各用 16 段弦圆柱逼近圆环
    const SEG = 16;
    for (const y0 of [FRAME.RING_Y, -FRAME.RING_Y]) {
      for (let k = 0; k < SEG; k++) {
        const a1 = (k / SEG) * 2 * Math.PI, a2 = ((k + 1) / SEG) * 2 * Math.PI;
        const x1 = FRAME.RING_R * Math.sin(a1), z1 = FRAME.RING_R * Math.cos(a1);
        const x2 = FRAME.RING_R * Math.sin(a2), z2 = FRAME.RING_R * Math.cos(a2);
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        list.push([0, x1, y0, z1, dx / len, 0, dz / len, FRAME.RING_RADIUS, len]);
      }
    }
    // 侧向相邻设备盒(固定,位于 -Z 侧、试件与笼之间)
    const b = FRAME.BOX;
    list.push([1, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]]);
    for (const occ of list) if (occ[0] === 0) precomputeCylinder(occ);
    return list;
  }
  const OCCLUDERS = buildOccluders();

  /* ---------------- 坐标变换 ---------------- */
  // 试件绕 Y 轴旋转 rot:局部 -> 全局
  function rotY(x, y, z, rot, out) {
    const c = Math.cos(rot), s = Math.sin(rot);
    out[0] = c * x + s * z;
    out[1] = y;
    out[2] = -s * x + c * z;
    return out;
  }
  // 全局 -> 局部
  function rotYInv(x, y, z, rot, out) {
    const c = Math.cos(rot), s = Math.sin(rot);
    out[0] = c * x - s * z;
    out[1] = y;
    out[2] = s * x + c * z;
    return out;
  }

  // 试件局部坐标:柱面点(theta 方位角,y 高度)与端面点
  function sidePointLocal(theta, y, out) {
    out[0] = SPEC.R * Math.sin(theta);
    out[1] = y;
    out[2] = SPEC.R * Math.cos(theta);
    return out;
  }
  function sideNormalLocal(theta, out) {
    out[0] = Math.sin(theta); out[1] = 0; out[2] = Math.cos(theta); return out;
  }
  function capPointLocal(top, r, theta, out) {
    out[0] = r * Math.sin(theta);
    out[1] = top ? SPEC.H / 2 : -SPEC.H / 2;
    out[2] = r * Math.cos(theta);
    return out;
  }

  /* ---------------- 射线求交(全局坐标系) ---------------- */
  // 有限圆柱段:p = base + t·axis (0..len), 半径 cr
  // 预计算包围球(中点、半径平方),先做零开方剔除
  function precomputeCylinder(occ) {
    const bx = occ[1], by = occ[2], bz = occ[3];
    const ax = occ[4], ay = occ[5], az = occ[6], L = occ[8], r = occ[7];
    const cx = bx + ax * L / 2, cy = by + ay * L / 2, cz = bz + az * L / 2;
    const R2 = (L / 2 + r) * (L / 2 + r);
    occ[9] = cx; occ[10] = cy; occ[11] = cz; occ[12] = R2;
  }
  function rayCylinder(ox, oy, oz, dx, dy, dz, occ) {
    const bx = occ[1], by = occ[2], bz = occ[3];
    const ax = occ[4], ay = occ[5], az = occ[6];
    const cr = occ[7], len = occ[8];
    // 包围球剔除:射线到球心最近距离² > 球半径² 直接放弃(无需开方)
    const mx0 = ox - occ[9], my0 = oy - occ[10], mz0 = oz - occ[11];
    const d2 = dx * dx + dy * dy + dz * dz;
    const tc = -(mx0 * dx + my0 * dy + mz0 * dz);   // 最近点参数(未归一化)
    const c2 = mx0 * mx0 + my0 * my0 + mz0 * mz0;
    if (tc <= 0) { if (c2 > occ[12]) return false; }
    else {
      const closest2 = c2 - (tc * tc) / d2;
      if (closest2 > occ[12]) return false;
    }
    // v = d - (d·a)a ; w = (o-b) - ((o-b)·a)a
    const da = dx * ax + dy * ay + dz * az;
    const vx = dx - da * ax, vy = dy - da * ay, vz = dz - da * az;
    const mx = ox - bx, my = oy - by, mz = oz - bz;
    const ma = mx * ax + my * ay + mz * az;
    const wx = mx - ma * ax, wy = my - ma * ay, wz = mz - ma * az;
    const A = vx * vx + vy * vy + vz * vz;
    if (A < 1e-12) return false;
    const B = 2 * (wx * vx + wy * vy + wz * vz);
    const C = wx * wx + wy * wy + wz * wz - cr * cr;
    const disc = B * B - 4 * A * C;
    if (disc < 0) return false;
    const sq = Math.sqrt(disc);
    const t1 = (-B - sq) / (2 * A), t2 = (-B + sq) / (2 * A);
    const EPS = 1e-6;
    for (const t of [t1, t2]) {
      if (t <= EPS) continue;
      // 命中点的轴向参数 u = (o-b + t·d)·a
      const u = ma + t * da;
      if (u >= -cr * 0.5 && u <= len + cr * 0.5) return true;
    }
    return false;
  }

  // AABB(slab 法)
  function rayBox(ox, oy, oz, dx, dy, dz, occ) {
    let tmin = 0, tmax = Infinity;
    const EPS = 1e-6;
    for (let k = 0; k < 3; k++) {
      const o = k === 0 ? ox : (k === 1 ? oy : oz);
      const d = k === 0 ? dx : (k === 1 ? dy : dz);
      const bmin = occ[1 + k], bmax = occ[4 + k];
      if (Math.abs(d) < 1e-12) {
        if (o < bmin || o > bmax) return false;
      } else {
        let t1 = (bmin - o) / d, t2 = (bmax - o) / d;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return false;
      }
    }
    return tmax > EPS && tmin < tmax;
  }

  function isBlocked(ox, oy, oz, dx, dy, dz) {
    for (let i = 0; i < OCCLUDERS.length; i++) {
      const occ = OCCLUDERS[i];
      if (occ[0] === 0) { if (rayCylinder(ox, oy, oz, dx, dy, dz, occ)) return true; }
      else if (rayBox(ox, oy, oz, dx, dy, dz, occ)) return true;
    }
    return false;
  }

  /* ---------------- 空间哈希加速遮挡求交 ----------------
   * 把每个遮挡物注册进均匀体素网格;射线按 DDA 步进,只对当前体素内的物体求交,
   * 命中即退出。遮挡物全部在半径 ~1.35、高度 ~2.8 的区域内,30cm 体素约 10×10×10。
   */
  const HASH = { cell: 0.3, nx: 12, ny: 10, nz: 12, ox: -1.8, oy: -1.5, oz: -1.8 };
  function hashCell(ix, iy, iz) {
    if (ix < 0 || iy < 0 || iz < 0 || ix >= HASH.nx || iy >= HASH.ny || iz >= HASH.nz) return -1;
    return (ix * HASH.ny + iy) * HASH.nz + iz;
  }
  function worldToCell(x, y, z, out) {
    out[0] = Math.floor((x - HASH.ox) / HASH.cell);
    out[1] = Math.floor((y - HASH.oy) / HASH.cell);
    out[2] = Math.floor((z - HASH.oz) / HASH.cell);
    return out;
  }
  function buildSpatialHash() {
    const n = HASH.nx * HASH.ny * HASH.nz;
    const buckets = new Array(n);
    const tmp = [0, 0, 0];
    for (let id = 0; id < OCCLUDERS.length; id++) {
      const occ = OCCLUDERS[id];
      let mn, mx;
      if (occ[0] === 0) {
        // 圆柱段 AABB:base、base+axis·len 两点 ± radius
        const r = occ[7], L = occ[8];
        const x1 = occ[1], y1 = occ[2], z1 = occ[3];
        const x2 = x1 + occ[4] * L, y2 = y1 + occ[5] * L, z2 = z1 + occ[6] * L;
        mn = [Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.min(z1, z2) - r];
        mx = [Math.max(x1, x2) + r, Math.max(y1, y2) + r, Math.max(z1, z2) + r];
      } else {
        mn = [occ[1], occ[2], occ[3]]; mx = [occ[4], occ[5], occ[6]];
      }
      const c0 = worldToCell(mn[0], mn[1], mn[2], tmp);
      const c1 = worldToCell(mx[0], mx[1], mx[2], [0, 0, 0]);
      for (let ix = Math.max(0, c0[0]); ix <= Math.min(HASH.nx - 1, c1[0]); ix++)
        for (let iy = Math.max(0, c0[1]); iy <= Math.min(HASH.ny - 1, c1[1]); iy++)
          for (let iz = Math.max(0, c0[2]); iz <= Math.min(HASH.nz - 1, c1[2]); iz++) {
            const h = hashCell(ix, iy, iz);
            (buckets[h] || (buckets[h] = [])).push(id);
          }
    }
    return buckets;
  }
  const BUCKETS = buildSpatialHash();

  // DDA 射线遍历:沿射线逐体素检查候选遮挡物,任一命中即 true。
  // stamp 单调递增,用整数标记代替 Set,零分配、无需清理。
  let rayStamp = 0;
  const touched = new Int32Array(OCCLUDERS.length);
  function isBlockedFast(ox, oy, oz, dx, dy, dz) {
    const stamp = ++rayStamp;
    let ix = Math.floor((ox - HASH.ox) / HASH.cell);
    let iy = Math.floor((oy - HASH.oy) / HASH.cell);
    let iz = Math.floor((oz - HASH.oz) / HASH.cell);
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const inf = 1e30;
    const tDeltaX = Math.abs(dx) > 1e-12 ? HASH.cell / Math.abs(dx) : inf;
    const tDeltaY = Math.abs(dy) > 1e-12 ? HASH.cell / Math.abs(dy) : inf;
    const tDeltaZ = Math.abs(dz) > 1e-12 ? HASH.cell / Math.abs(dz) : inf;
    let tMaxX = Math.abs(dx) > 1e-12 ? (HASH.ox + (stepX > 0 ? ix + 1 : ix) * HASH.cell - ox) / dx : inf;
    let tMaxY = Math.abs(dy) > 1e-12 ? (HASH.oy + (stepY > 0 ? iy + 1 : iy) * HASH.cell - oy) / dy : inf;
    let tMaxZ = Math.abs(dz) > 1e-12 ? (HASH.oz + (stepZ > 0 ? iz + 1 : iz) * HASH.cell - oz) / dz : inf;
    for (let step = 0; step < 36; step++) {
      if (ix >= 0 && iy >= 0 && iz >= 0 && ix < HASH.nx && iy < HASH.ny && iz < HASH.nz) {
        const bucket = BUCKETS[hashCell(ix, iy, iz)];
        if (bucket) {
          for (let k = 0; k < bucket.length; k++) {
            const id = bucket[k];
            if (touched[id] === stamp) continue;
            touched[id] = stamp;
            const occ = OCCLUDERS[id];
            const hit = occ[0] === 0
              ? rayCylinder(ox, oy, oz, dx, dy, dz, occ)
              : rayBox(ox, oy, oz, dx, dy, dz, occ);
            if (hit) return true;
          }
        }
      }
      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) { ix += stepX; tMaxX += tDeltaX; }
        else { iz += stepZ; tMaxZ += tDeltaZ; }
      } else {
        if (tMaxY < tMaxZ) { iy += stepY; tMaxY += tDeltaY; }
        else { iz += stepZ; tMaxZ += tDeltaZ; }
      }
    }
    return false;
  }

  /* ---------------- 角系数积分 ----------------
   * 对分区 i 在张角与高度方向做 nPhi×nY 个面积微元,逐微元:
   *   计算 dF(真实微元角系数),并做连线遮挡求交。
   * 遮挡结构(立柱)角宽仅约 2°,粗网格会跨过,故每个微元再做 m×m 子采样;
   * 子采样点数随外层网格密度自适应(粗网格用更多子点,总射线数大致恒定)。
   * 返回 { raw[], eff[], rawSum, effSum }
   */
  function integratePoint(gx, gy, gz, nx, ny, nz, nPhi, nY, activeMask) {
    const raw = new Float64Array(CAGE.ZONES);
    const eff = new Float64Array(CAGE.ZONES);
    const dPhi = (2 * CAGE.PANEL_HALF_SPAN) / nPhi;
    const dY = CAGE.H / nY;
    const dA = CAGE.R * dPhi * dY;
    const invPi = 1 / Math.PI;
    const m = Math.max(2, Math.round(24 / nPhi));
    const subW = 1 / m;
    const subA = dA / (m * m);

    for (let i = 0; i < CAGE.ZONES; i++) {
      if (activeMask && !activeMask[i]) continue;
      // 半球剔除:点法线背向分区中心时,整个分区不可见,跳过全部几何计算
      const pc = zoneCenter(i);
      const hx0 = CAGE.R * Math.sin(pc), hz0 = CAGE.R * Math.cos(pc);
      const sx0 = hx0 - gx, sz0 = hz0 - gz;
      const d0 = Math.hypot(sx0, sz0);
      if ((nx * sx0 + nz * sz0) / d0 <= 0.02) continue;
      let sumRaw = 0, sumEff = 0;
      for (let ip = 0; ip < nPhi; ip++) {
        const phiC = pc - CAGE.PANEL_HALF_SPAN + (ip + 0.5) * dPhi;
        for (let iy = 0; iy < nY; iy++) {
          const yC = -CAGE.H / 2 + (iy + 0.5) * dY;
          for (let a = 0; a < m; a++) {
            const phi = phiC + (a - (m - 1) / 2) * (dPhi * subW);
            const sp = Math.sin(phi), cp = Math.cos(phi);
            const hx = CAGE.R * sp, hz = CAGE.R * cp;
            // 分区内法线(指向试件轴线)
            const hnx = -sp, hnz = -cp;
            for (let b = 0; b < m; b++) {
              const hy = yC + (b - (m - 1) / 2) * (dY * subW);
              const sx = hx - gx, sy = hy - gy, sz = hz - gz;
              const dist2 = sx * sx + sy * sy + sz * sz;
              const dist = Math.sqrt(dist2);
              const ux = sx / dist, uy = sy / dist, uz = sz / dist;
              const cos1 = nx * ux + ny * uy + nz * uz;       // 试件外法线与连线
              if (cos1 <= 1e-9) continue;
              const cos2 = -(hnx * ux + hnz * uz);            // 分区内法线与反向连线(-u)
              if (cos2 <= 1e-9) continue;
              const dF = (cos1 * cos2 * invPi / dist2) * subA;
              if (!isBlockedFast(gx, gy, gz, sx, sy, sz)) sumEff += dF;
              sumRaw += dF;
            }
          }
        }
      }
      raw[i] = sumRaw;
      eff[i] = sumEff;
    }
    let rawSum = 0, effSum = 0;
    for (let i = 0; i < CAGE.ZONES; i++) { rawSum += raw[i]; effSum += eff[i]; }
    return { raw, eff, rawSum, effSum };
  }

  /* ---------------- 热流 / 温度 ---------------- */
  // 由角系数与分区功率密度求热流(W/m²)。power: 每分区 W
  function fluxFromFactors(fac, power, alpha) {
    let qRaw = 0, qEff = 0;
    for (let i = 0; i < CAGE.ZONES; i++) {
      const e = power[i] / zoneArea();          // 分区辐射出射度 W/m²
      qRaw += fac.raw[i] * e;
      qEff += fac.eff[i] * e;
    }
    return { qRaw: alpha * qRaw, qEff: alpha * qEff };
  }

  // 辐射平衡温度(K):q_net = eps*sigma*(T^4 - Tenv^4)
  function equilibriumTemp(qNet, eps, tenvK) {
    const inside = tenvK * tenvK * tenvK * tenvK + qNet / (eps * SIGMA);
    return Math.pow(Math.max(inside, 0), 0.25);
  }

  /* ---------------- 全场网格(柱面展开) ----------------
   * 网格点 local(theta_j, y_k),旋转 rot 后在全局系下积分。
   * samples:'coarse' 拖拽中 | 'fine' 静止精算
   */
  const FIELD = { NTH: 60, NY: 18 };
  function computeField(power, alpha, eps, tenvC, rot, mode) {
    // 拖拽中用粗采样(配合自适应子采样保证遮挡不丢);静止后精算
    const nPhi = mode === 'fine' ? 12 : 6;
    const nY = mode === 'fine' ? 8 : 4;
    const tenvK = tenvC + 273.15;
    const N = FIELD.NTH * FIELD.NY;
    const q = new Float64Array(N);
    const T = new Float64Array(N);
    const effSum = new Float64Array(N);
    const rawSum = new Float64Array(N);
    const p = [0, 0, 0], n = [0, 0, 0], pg = [0, 0, 0], ng = [0, 0, 0];
    const activeMask = power.map(w => w > 0);
    let qmin = Infinity, qmax = -Infinity, Tmin = Infinity, Tmax = -Infinity;

    for (let j = 0; j < FIELD.NTH; j++) {
      const theta = (j / FIELD.NTH) * 2 * Math.PI;
      sidePointLocal(theta, 0, p); sideNormalLocal(theta, n);
      rotY(p[0], 0, p[2], rot, pg);
      rotY(n[0], 0, n[2], rot, ng);
      for (let k = 0; k < FIELD.NY; k++) {
        const y = -SPEC.H / 2 + (k + 0.5) * (SPEC.H / FIELD.NY);
        pg[1] = y;
        const fac = integratePoint(pg[0], pg[1], pg[2], ng[0], ng[1], ng[2], nPhi, nY, activeMask);
        const fl = fluxFromFactors(fac, power, alpha);
        const idx = j * FIELD.NY + k;
        q[idx] = fl.qEff;
        T[idx] = equilibriumTemp(fl.qEff, eps, tenvK);
        effSum[idx] = fac.effSum; rawSum[idx] = fac.rawSum;
        if (fl.qEff < qmin) qmin = fl.qEff;
        if (fl.qEff > qmax) qmax = fl.qEff;
        if (T[idx] < Tmin) Tmin = T[idx];
        if (T[idx] > Tmax) Tmax = T[idx];
      }
    }
    // 两个端面中心(各一个代表值)
    const caps = [];
    for (const top of [true, false]) {
      capPointLocal(top, 0, 0, p);
      rotY(p[0], p[1], p[2], rot, pg);
      const nlv = top ? 1 : -1;
      const fac = integratePoint(pg[0], pg[1], pg[2], 0, nlv, 0, nPhi, nY, activeMask);
      const fl = fluxFromFactors(fac, power, alpha);
      caps.push({ q: fl.qEff, T: equilibriumTemp(fl.qEff, eps, tenvK) });
    }
    return { q, T, qmin, qmax, Tmin, Tmax, caps, rot, mode };
  }

  // 单个选定点(高精度积分)。localP:[x,y,z] 局部坐标, localN 局部外法线
  function computePoint(localP, localN, power, alpha, eps, tenvC, rot) {
    const pg = rotY(localP[0], localP[1], localP[2], rot, [0, 0, 0]);
    const ng = rotY(localN[0], localN[1], localN[2], rot, [0, 0, 0]);
    const fac = integratePoint(pg[0], pg[1], pg[2], ng[0], ng[1], ng[2], 12, 10);
    const fl = fluxFromFactors(fac, power, alpha);
    const tenvK = tenvC + 273.15;
    const Teq = equilibriumTemp(fl.qEff, eps, tenvK);
    return {
      fac, fl,
      Teq,
      TeqC: Teq - 273.15,
      blockRate: fac.rawSum > 1e-12 ? 1 - fac.effSum / fac.rawSum : 0,
      globalP: pg, globalN: ng
    };
  }

  /* ---------------- 伪彩色标(viridis 风格 7 段) ---------------- */
  const RAMP = [
    [68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98],
    [253, 231, 37]
  ];
  function rampColor(t, out) {
    t = Math.max(0, Math.min(1, t));
    const seg = t * (RAMP.length - 1);
    const i = Math.min(RAMP.length - 2, Math.floor(seg));
    const f = seg - i;
    const a = RAMP[i], b = RAMP[i + 1];
    out[0] = (a[0] + (b[0] - a[0]) * f) / 255;
    out[1] = (a[1] + (b[1] - a[1]) * f) / 255;
    out[2] = (a[2] + (b[2] - a[2]) * f) / 255;
    return out;
  }

  global.TVThermal = {
    DEG, SPEC, CAGE, FRAME, SIGMA, FIELD,
    zoneCenter, zoneArea, OCCLUDERS,
    rotY, rotYInv, sidePointLocal, sideNormalLocal, capPointLocal,
    integratePoint, fluxFromFactors, equilibriumTemp,
    computeField, computePoint, rampColor,
    isBlocked, rayCylinder, rayBox, buildOccluders
  };
})(typeof window !== 'undefined' ? window : globalThis);
