/*
 * PathPlanner —— 手势路径偏移 / 避让的纯几何模块（不依赖 Babylon，可在 Node 中测试）
 *
 * 坐标约定：地面为 XZ 平面（y=0），Y 向上。
 * 手部标记简化为半径 rHand 的球，球心贴地高度 y = rHand；
 * 障碍球半径 rObs，球心高度 y = rObs。
 *
 * 两球相切的几何关系：
 *   球心 3D 距离平方 = 水平距离 d^2 + (rObs - rHand)^2
 *   相切时 = (rObs + rHand)^2
 *   => 水平排除半径 R_excl = sqrt((rObs+rHand)^2 - (rObs-rHand)^2)
 *                          = 2 * sqrt(rHand * rObs)
 * 规划时再叠加安全余量 delta，得到路径必须保持的水平安全半径 R = R_excl + delta。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PathPlanner = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  const HAND_RADIUS = 0.38;   // 手部球半径（米）
  const SAFETY_DELTA = 0.22;  // 规划安全余量（米）
  const PATH_X0 = -10;        // 原始直线路径起点 x
  const PATH_X1 = 10;         // 原始直线路径终点 x
  const PATH_SAMPLES = 361;   // 路径稠密采样数（间距约 5.5cm）

  /** 余弦凸包：|u|<=1 时 0.5(1+cos(pi u))，端点处函数值与一阶导数均为 0（C1 连续） */
  function cosineBump(u) {
    if (u <= -1 || u >= 1) return 0;
    return 0.5 * (1 + Math.cos(Math.PI * u));
  }

  /** 两贴地球的水平相切半径 + 安全余量 */
  function exclusionRadius(rObs, rHand = HAND_RADIUS, delta = SAFETY_DELTA) {
    return 2 * Math.sqrt(Math.max(0, rHand * rObs)) + delta;
  }

  /** 原始路径：沿 X 轴的直线（z=0），返回 [{x,z}, ...] */
  function buildBasePath(x0 = PATH_X0, x1 = PATH_X1, n = PATH_SAMPLES) {
    const pts = new Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      pts[i] = { x: x0 + (x1 - x0) * t, z: 0 };
    }
    return pts;
  }

  function polylineLength(pts) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) {
      L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }
    return L;
  }

  /** 累积弧长表 cum[i] = 从起点到 pts[i] 的长度 */
  function cumulativeLengths(pts) {
    const cum = new Array(pts.length);
    cum[0] = 0;
    for (let i = 1; i < pts.length; i++) {
      cum[i] = cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }
    return cum;
  }

  /** 按弧长 s 在折线上插值取点（匀速运动用），返回 {x,z} */
  function pointAtDistance(points, cum, s) {
    const L = cum[cum.length - 1];
    s = Math.max(0, Math.min(L, s));
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const seg = cum[lo + 1] - cum[lo];
    const t = seg > 1e-9 ? (s - cum[lo]) / seg : 0;
    const a = points[lo];
    const b = points[lo + 1] || a;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }

  /**
   * 球体最近距离判定：
   * 手部球心 (hx, rHand, hz)，障碍球心 (ox, rObs, oz)（均贴地）。
   * 返回球心距 centerDist 与两球表面净距 gap（<=0 即碰撞/相交）。
   */
  function sphereClearance(handXZ, obs, rHand = HAND_RADIUS) {
    const hy = rHand;
    const oy = obs.r;
    const centerDist = Math.hypot(handXZ.x - obs.x, hy - oy, handXZ.z - obs.z);
    return { centerDist, gap: centerDist - rHand - obs.r };
  }

  /** 沿原始路径稠密采样，求相对所有障碍的最小表面净距（用于“原始路径是否会碰撞”判定） */
  function basePathMinClearance(base, obstacles, rHand = HAND_RADIUS) {
    let minGap = Infinity;
    let hitId = null;
    for (const p of base) {
      for (const o of obstacles) {
        const g = sphereClearance(p, o, rHand).gap;
        if (g < minGap) { minGap = g; hitId = o.id; }
      }
    }
    return { minGap, hitId };
  }

  /**
   * 路径偏移规划（弹性带 + 几何约束投影）：
   *  1) 种子场：对每个障碍在路径法向（z）上叠加 C1 余弦凸包偏移，
   *     偏移方向取“远离障碍横向位置”的一侧；障碍正好压在路径上时取 preferSide。
   *  2) 迭代光顺（Laplacian）+ 安全圆硬投影：每个路径点到障碍中心的水平距离
   *     不得小于该障碍的安全半径 R，保证偏移路径连续且几何上不侵入碰撞区。
   *
   * @param {Array<{x:number,z:number}>} base 原始路径采样
   * @param {Array<{id:*,x:number,z:number,r:number}>} obstacles
   * @param {{rHand?:number,delta?:number,iterations?:number,preferSide?:number}} [opts]
   * @returns {{points:Array, cum:number[], length:number, baseLength:number, radii:Map}}
   */
  function planOffsetPath(base, obstacles, opts = {}) {
    const rHand = opts.rHand ?? HAND_RADIUS;
    const delta = opts.delta ?? SAFETY_DELTA;
    const iterations = opts.iterations ?? 64;
    const smoothLambda = opts.smoothLambda ?? 0.32;
    const preferSide = opts.preferSide ?? 1; // 居中障碍默认向 +Z（默认相机一侧）绕
    const N = base.length;

    const radii = new Map();
    for (const o of obstacles) radii.set(o.id, exclusionRadius(o.r, rHand, delta));

    const pts = base.map((p) => ({ x: p.x, z: p.z }));

    // ---- 阶段 1：平滑法向偏移种子 ----
    for (const o of obstacles) {
      const R = radii.get(o.id);
      const absLat = Math.abs(o.z); // 原始路径为 z=0 的直线
      let side;
      if (absLat < 0.35) side = preferSide;            // 正好挡在路径上：固定绕侧，避免抖动
      else side = o.z > 0 ? -1 : 1;                     // 否则向远离障碍的一侧偏移
      const amp = Math.max(0, R - absLat) + 0.02;      // 凸包顶点处到障碍的距离 >= R
      if (amp <= 0.02) continue;
      const halfWidth = R + 1.7;                        // 偏移影响的纵向半宽
      for (let i = 0; i < N; i++) {
        const u = (base[i].x - o.x) / halfWidth;
        const b = cosineBump(u);
        if (b !== 0) pts[i].z += side * amp * b;
      }
    }
    // 端点锁定：起终点始终与原始路径一致（拖拽钳制保证端点不落入安全圆）
    pts[0] = { x: base[0].x, z: base[0].z };
    pts[N - 1] = { x: base[N - 1].x, z: base[N - 1].z };

    const projectAll = (arr) => {
      for (let i = 1; i < N - 1; i++) {
        for (const o of obstacles) {
          const R = radii.get(o.id) + 0.004;
          const dx = arr[i].x - o.x;
          const dz = arr[i].z - o.z;
          const d = Math.hypot(dx, dz);
          if (d < R) {
            let ux, uz;
            if (d > 1e-6) { ux = dx / d; uz = dz / d; }
            else { ux = 0; uz = preferSide; }
            arr[i].x = o.x + ux * R;
            arr[i].z = o.z + uz * R;
          }
        }
      }
    };

    // ---- 阶段 2：光顺 + 投影迭代 ----
    for (let k = 0; k < iterations; k++) {
      const sm = pts.map((p) => ({ x: p.x, z: p.z }));
      for (let i = 1; i < N - 1; i++) {
        const ax = (pts[i - 1].x + pts[i + 1].x) * 0.5;
        const az = (pts[i - 1].z + pts[i + 1].z) * 0.5;
        sm[i].x = pts[i].x + (ax - pts[i].x) * smoothLambda;
        sm[i].z = pts[i].z + (az - pts[i].z) * smoothLambda;
      }
      for (let i = 0; i < N; i++) pts[i] = sm[i];
      // 迭代中再次锁定端点
      pts[0].x = base[0].x; pts[0].z = base[0].z;
      pts[N - 1].x = base[N - 1].x; pts[N - 1].z = base[N - 1].z;
      projectAll(pts);
    }
    // 收尾：多次纯投影，消除多障碍圆相互覆盖时的残余侵入
    for (let k = 0; k < 12; k++) projectAll(pts);

    const length = polylineLength(pts);
    const baseLength = polylineLength(base);
    return { points: pts, cum: cumulativeLengths(pts), length, baseLength, radii };
  }

  return {
    HAND_RADIUS,
    SAFETY_DELTA,
    PATH_X0,
    PATH_X1,
    PATH_SAMPLES,
    cosineBump,
    exclusionRadius,
    buildBasePath,
    polylineLength,
    cumulativeLengths,
    pointAtDistance,
    sphereClearance,
    basePathMinClearance,
    planOffsetPath,
  };
});
