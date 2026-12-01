/*
 * 车辆沿岸边引道驶上门桥 —— 几何转向 / 碰擦演示
 * PixiJS 7 + pixi-viewport 5 (UMD 全局: PIXI / window.pixi_viewport.Viewport)
 *
 * 几何约定: 世界单位 = 米; 屏幕坐标 y 向下; 航向角 theta 与 Pixi rotation 同约定
 * (theta=0 朝 +x; 正角向 +y/屏幕下方, 即车辆右方)。
 * 车辆 = 后轴中心为根的自行车模型:
 *   前后轴间距 L; 车身朝向 = 前后轴连线 (car.rotation = theta);
 *   前轮转角 delta -> 后轴转弯半径 R = L / tan(delta);
 *   路径引导转角 deltaPath = atan(L * kappa(s)) (kappa 为预置路线曲率);
 *   叠加温和航向/横距反馈与用户转向偏置; 四轮位置由刚体变换精确算出。
 * 接触: 四个车轮圆 vs 护栏胶囊线段 / 桥面边缘线段, 每物理子步检测, 首次接触即停车并标记。
 */
(() => {
  'use strict';

  const PIXI = window.PIXI;
  const VPNS = window.pixi_viewport;
  const errBox = document.getElementById('errOverlay');
  function fatal(msg) {
    if (errBox) { errBox.hidden = false; errBox.textContent = '演示初始化失败:\n' + msg; }
    console.error(msg);
  }
  if (!PIXI) { fatal('PixiJS 未加载 (vendor/pixi.min.js)。请通过本地文件或静态服务器打开 index.html。'); return; }
  if (!VPNS || !VPNS.Viewport) { fatal('pixi-viewport 未加载 (vendor/viewport.min.js)。'); return; }
  const Viewport = VPNS.Viewport;

  // ---------------- 常量 ----------------
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const wrapPi = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

  const WHEELBASE = 2.7;     // 前后轴间距 m
  const TRACK = 0.88;        // 轮心到车身轴线的半轮距 m
  const WHEEL_R = 0.34;      // 车轮圆(示意)碰撞半径 m
  const BODY_HW = 0.98;      // 车体半宽 m
  const BODY_REAR = -1.0;    // 车尾相对后轴 x
  const BODY_FRONT = 3.65;   // 车头相对后轴 x
  const DECK_HW = 1.9;       // 桥面半宽 (桥宽 3.8m, 明显窄于 7m 引道)
  const RAIL_Y = 1.95;       // 护栏中心线横向位置
  const RAIL_R = 0.10;       // 护栏梁碰撞半径
  const BRIDGE_X0 = 0, BRIDGE_X1 = 56;
  const ROUTE_DS = 0.5;
  const START_S = 2.0;
  const PHYS_H = 1 / 120;    // 物理固定步长
  const STEER_RATE = 3.2;    // 前轮转角速率限制 rad/s
  const K_HEAD = 1.1;        // 航向误差反馈增益
  const K_CROSS = 0.14;      // 横距反馈增益 rad/m
  const MIN_SCALE = 4.5, MAX_SCALE = 34;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);

  // ---------------- 预置路线 (平面 + 纵断面) ----------------
  // 本地分段: 直线 / 圆弧(R, 有符号转角 phi, 坡度 grade)。
  // 建好后刚体归一化: 使引道终点(=桥头=桥轴线起点)位于 (0,0) 且切向朝 +x。
  function buildRoute() {
    const segs = [
      { t: 'line', len: 22, grade: -0.02 },                                  // 岸上直道
      { t: 'arc', R: 10, phi: 100 * D2R, grade: -0.08 },                     // 急弯 1 (R10, 陡降)
      { t: 'line', len: 9, grade: -0.05 },                                  // 弯间短直
      { t: 'arc', R: 13, phi: -110 * D2R, grade: -0.07 },                   // 急弯 2 (反向 S, R13)
      { t: 'line', len: 14, grade: -0.03 },                                  // 接桥直段(末段渐变窄)
    ];
    const raw = [];
    let x = 0, y = 0, th = 0, s = 0, z = 0;
    raw.push({ x, y, th, s, z, kappa: 0 });
    for (const seg of segs) {
      const len = seg.t === 'arc' ? seg.R * Math.abs(seg.phi) : seg.len;
      const kappa = seg.t === 'arc' ? Math.sign(seg.phi) / seg.R : 0;
      const n = Math.max(1, Math.round(len / ROUTE_DS)), h = len / n;
      for (let i = 0; i < n; i++) {
        const thm = th + kappa * h / 2;
        x += Math.cos(thm) * h; y += Math.sin(thm) * h;
        th += kappa * h; s += h; z += seg.grade * h;
        raw.push({ x, y, th, s, z, kappa });
      }
    }
    const E = raw[raw.length - 1], a = -E.th, ca = Math.cos(a), sa = Math.sin(a), z0 = E.z;
    const samples = raw.map((p) => {
      const dx = p.x - E.x, dy = p.y - E.y;
      return { x: dx * ca - dy * sa, y: dx * sa + dy * ca, th: wrapPi(p.th - E.th), s: p.s, z: p.z - z0, kappa: p.kappa };
    });
    const S_APP = samples[samples.length - 1].s;
    // 桥轴线 (z=0 水平) + 对岸引道 (缓升)
    let last = samples[samples.length - 1];
    let cx = last.x, cy = last.y, cth = last.th, cs = last.s, cz = last.z;
    const append = (len, grade, kappa) => {
      const n = Math.max(1, Math.round(len / ROUTE_DS)), h = len / n;
      for (let i = 0; i < n; i++) {
        const thm = cth + kappa * h / 2;
        cx += Math.cos(thm) * h; cy += Math.sin(thm) * h;
        cth += kappa * h; cs += h; cz += grade * h;
        samples.push({ x: cx, y: cy, th: wrapPi(cth), s: cs, z: cz, kappa });
      }
    };
    append(BRIDGE_X1 - BRIDGE_X0, 0, 0);          // 桥面 56m
    append(22, 0.06, 0);                           // 对岸引道
    return { samples, S_APP, S_BE: S_APP + (BRIDGE_X1 - BRIDGE_X0), S_END: samples[samples.length - 1].s };
  }
  const ROUTE = buildRoute();
  const samples = ROUTE.samples;

  function sampleAtS(s) {
    if (s <= samples[0].s) return samples[0];
    if (s >= samples[samples.length - 1].s) return samples[samples.length - 1];
    let lo = 0, hi = samples.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (samples[m].s <= s) lo = m; else hi = m; }
    const A = samples[lo], B = samples[hi];
    const t = (s - A.s) / ((B.s - A.s) || 1);
    return {
      x: lerp(A.x, B.x, t), y: lerp(A.y, B.y, t), th: lerp(A.th, B.th, t),
      z: lerp(A.z, B.z, t), kappa: lerp(A.kappa, B.kappa, t), s,
    };
  }
  // 任意点到路线的最近投影 (线段级), 返回弧长/高程/切向/最近点/距离
  function projectToRoute(px, py) {
    let best = null, bestD2 = Infinity;
    for (let i = 0; i < samples.length - 1; i++) {
      const A = samples[i], B = samples[i + 1];
      const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy;
      let t = ((px - A.x) * dx + (py - A.y) * dy) / L2;
      t = clamp(t, 0, 1);
      const qx = A.x + dx * t, qy = A.y + dy * t;
      const d2 = (px - qx) ** 2 + (py - qy) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = {
          d: Math.sqrt(d2), qx, qy,
          s: A.s + (B.s - A.s) * t,
          z: lerp(A.z, B.z, t),
          th: lerp(A.th, B.th, t),
        };
      }
    }
    return best;
  }
  // 路面半宽: 岸上引道 7m -> 末端 12m 渐变到桥宽 3.8m; 桥面恒定; 对岸再放宽
  function halfWAt(s) {
    if (s < ROUTE.S_APP - 12) return 3.5;
    if (s < ROUTE.S_APP) return lerp(3.5, DECK_HW, (s - (ROUTE.S_APP - 12)) / 12);
    if (s <= ROUTE.S_BE) return DECK_HW;
    if (s < ROUTE.S_BE + 12) return lerp(DECK_HW, 3.5, (s - ROUTE.S_BE) / 12);
    return 3.5;
  }

  // 护栏/桥缘碰撞线段
  const RAILS = [
    { ax: BRIDGE_X0, ay: -RAIL_Y, bx: BRIDGE_X1, by: -RAIL_Y, name: '左护栏' },
    { ax: BRIDGE_X0, ay: RAIL_Y, bx: BRIDGE_X1, by: RAIL_Y, name: '右护栏' },
  ];
  const EDGES = [
    { ax: BRIDGE_X0, ay: -DECK_HW, bx: BRIDGE_X1, by: -DECK_HW, name: '左桥缘' },
    { ax: BRIDGE_X0, ay: DECK_HW, bx: BRIDGE_X1, by: DECK_HW, name: '右桥缘' },
  ];
  function pointSeg(px, py, g) {
    const dx = g.bx - g.ax, dy = g.by - g.ay, L2 = dx * dx + dy * dy;
    let t = ((px - g.ax) * dx + (py - g.ay) * dy) / L2;
    t = clamp(t, 0, 1);
    const qx = g.ax + dx * t, qy = g.ay + dy * t;
    return { d: Math.hypot(px - qx, py - qy), qx, qy };
  }

  // 岸线 (屏幕坐标, 上→下): 西岸(引道所在岸) / 东岸(对岸)
  const WEST_SHORE = [
    [-20, -150], [-13, -90], [-8, -55], [-4.5, -32], [-2.6, -18], [-1.3, -8],
    [-0.4, -2], [0, 0.6], [0.9, 4.5], [2.2, 11], [4.2, 22], [7.5, 45], [13, 80], [19, 150],
  ];
  const EAST_SHORE = [
    [51, -150], [54, -90], [56.5, -55], [58, -32], [58.6, -18], [59.1, -8],
    [59.5, -1], [59.8, 1], [60.4, 6], [61.5, 15], [63.5, 30], [67, 55], [71, 90], [77, 150],
  ];
  function shoreXAt(shore, y) {
    for (let i = 0; i < shore.length - 1; i++) {
      const [x0, y0] = shore[i], [x1, y1] = shore[i + 1];
      if (y >= Math.min(y0, y1) && y <= Math.max(y0, y1)) {
        const t = (y - y0) / ((y1 - y0) || 1);
        return lerp(x0, x1, t);
      }
    }
    return shore[y < 0 ? 0 : shore.length - 1][0];
  }
  function mulberry32(seed) {
    return function () {
      let t = (seed += 0x6D2B79F5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------- DOM ----------------
  const $ = (id) => document.getElementById(id);
  const els = {
    stage: $('stage'),
    titleCard: $('titleCard'),
    statusPill: $('statusPill'), clock: $('clockText'),
    speedRange: $('speedRange'), speedKmh: $('speedKmh'), speedMs: $('speedMs'),
    steerRange: $('steerRange'), steerDeg: $('steerDeg'), steerLabel: $('steerLabel'), steerHint: $('steerHint'),
    modeSeg: $('steerMode'),
    btnPlay: $('btnPlay'), btnReset: $('btnReset'),
    camLocal: $('camLocal'), camFull: $('camFull'), camFollow: $('camFollow'),
    chkGeo: $('chkGeo'), chkTrail: $('chkTrail'),
    panel: $('controlPanel'), btnCollapse: $('btnCollapse'),
    chip: $('carChip'), chipSpeed: $('chipSpeed'), chipSteer: $('chipSteer'), chipR: $('chipR'),
    chipGap: $('chipGap'), chipGapWrap: $('chipGapWrap'),
    contactTag: $('contactTag'),
    banner: $('hitBanner'), bannerTitle: document.querySelector('#hitBanner .hit-title'),
    hitDetail: $('hitDetail'), btnHitReset: $('btnHitReset'),
    profilePanel: $('profilePanel'),
    profileCanvas: $('profileCanvas'), pitchDeg: $('pitchDeg'), gradePct: $('gradePct'), pitchState: $('pitchState'),
    eventLog: $('eventLog'),
  };

  // ---------------- 仿真状态 ----------------
  const S = {
    mode: 'auto',          // 'auto' 路径引导+偏置 | 'manual' 手动转角
    speedCmd: 2.2,         // m/s
    trimDeg: 0,            // 自动模式转向偏置 °
    manualDeg: 0,          // 手动模式前轮转角 °
    running: true,
    crashed: false,
    finished: false,
    t: 0,
    rear: { x: 0, y: 0 },
    theta: 0,
    delta: 0,
    sProg: START_S,
    wheelSpin: 0,
    pitch: 0, grade: 0, zR: 0, zF: 0,
    contact: null,
    follow: false,
    showGeo: true, showTrail: true,
  };
  function placeAtStart() {
    const p = sampleAtS(START_S);
    S.rear.x = p.x; S.rear.y = p.y; S.theta = p.th;
    S.delta = 0; S.sProg = START_S; S.wheelSpin = 0;
    S.t = 0; S.pitch = 0; S.grade = 0; S.contact = null;
  }
  placeAtStart();

  // 四轮世界坐标 (与渲染一致的刚体变换)
  function wheelWorlds() {
    const c = Math.cos(S.theta), sn = Math.sin(S.theta);
    const mk = (axleX, side, name) => ({
      name, axleX, side,
      x: S.rear.x + axleX * c - side * TRACK * sn,
      y: S.rear.y + axleX * sn + side * TRACK * c,
    });
    return [mk(0, -1, '左后轮'), mk(0, 1, '右后轮'), mk(WHEELBASE, -1, '左前轮'), mk(WHEELBASE, 1, '右前轮')];
  }
  // 每个子步的碰撞检测; 返回首次接触信息
  function detectCollision() {
    for (const w of wheelWorlds()) {
      for (const rail of RAILS) {
        const q = pointSeg(w.x, w.y, rail);
        if (q.d <= WHEEL_R + RAIL_R) {
          const inv = q.d > 1e-6 ? 1 / q.d : 0;
          return {
            kind: 'guardrail', wheel: w.name, rail: rail.name,
            x: q.qx, y: q.qy, qx: q.qx, qy: q.qy,
            cx: q.qx + (w.x - q.qx) * RAIL_R * inv,
            cy: q.qy + (w.y - q.qy) * RAIL_R * inv,
          };
        }
      }
      for (const e of EDGES) {
        const q = pointSeg(w.x, w.y, e);
        if (q.d <= WHEEL_R) {
          return { kind: 'edge', wheel: w.name, rail: e.name, x: q.qx, y: q.qy, qx: q.qx, qy: q.qy, cx: q.qx, cy: q.qy };
        }
      }
    }
    return null;
  }
  // 每帧读数用: 车轮外缘到护栏面的最小净距
  function measureGap() {
    let best = Infinity, info = null;
    for (const w of wheelWorlds()) {
      for (const rail of RAILS) {
        const q = pointSeg(w.x, w.y, rail);
        const gap = q.d - WHEEL_R - RAIL_R;
        if (gap < best) { best = gap; info = { wheel: w.name, rail: rail.name, x: q.qx, y: q.qy }; }
      }
    }
    return { gap: best, info };
  }

  function stepPhysics(h) {
    const pr = projectToRoute(S.rear.x, S.rear.y);
    S.sProg = pr.s;
    let target;
    if (S.mode === 'auto') {
      const path = sampleAtS(pr.s);
      const dPath = Math.atan(WHEELBASE * path.kappa);           // 由路径曲率/转弯半径反推前轮角
      const headErr = wrapPi(path.th - S.theta);
      const nx = -Math.sin(path.th), ny = Math.cos(path.th);
      const eCross = (S.rear.x - pr.qx) * nx + (S.rear.y - pr.qy) * ny; // >0 在路线右侧
      const dCorr = K_HEAD * headErr - K_CROSS * eCross;
      target = dPath + dCorr + S.trimDeg * D2R;
      // 坡度由高程剖面差分得到 (用于读数/剖面)
      const pA = sampleAtS(clamp(pr.s - 1, 0, ROUTE.S_END));
      const pB = sampleAtS(clamp(pr.s + 1, 0, ROUTE.S_END));
      S.grade = (pB.z - pA.z) / Math.max(0.001, pB.s - pA.s);
    } else {
      target = S.manualDeg * D2R;
      S.grade = 0;
    }
    // 转向速率限制 (模拟转向机构)
    S.delta += clamp(target - S.delta, -STEER_RATE * h, STEER_RATE * h);
    const v = S.speedCmd;
    const yawRate = (v * Math.tan(S.delta)) / WHEELBASE;        // 自行车模型横摆
    const thm = S.theta + yawRate * h / 2;
    S.rear.x += Math.cos(thm) * v * h;
    S.rear.y += Math.sin(thm) * v * h;
    S.theta = wrapPi(S.theta + yawRate * h);
    S.wheelSpin += (v * h) / WHEEL_R;
    S.t += h;

    // 车身俯仰: 前后轴接地点高程差 / 轴距
    const c = Math.cos(S.theta), sn = Math.sin(S.theta);
    const fx = S.rear.x + WHEELBASE * c, fy = S.rear.y + WHEELBASE * sn;
    const zR = projectToRoute(S.rear.x, S.rear.y).z;
    const zF = projectToRoute(fx, fy).z;
    S.zR = zR; S.zF = zF;
    S.pitch = Math.atan2(zF - zR, WHEELBASE);

    const hit = detectCollision();
    if (hit) { handleContact(hit); return; }
    if (S.sProg >= ROUTE.S_END - 0.5) handleFinish();
  }

  // ---------------- Pixi 应用 / 视口 ----------------
  const stageEl = els.stage;
  let VW = stageEl.clientWidth || window.innerWidth;
  let VH = stageEl.clientHeight || window.innerHeight;
  const app = new PIXI.Application({
    width: VW, height: VH,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
    antialias: true,
    backgroundColor: 0x0a1622,
    backgroundAlpha: 1,
    powerPreference: 'high-performance',
  });
  stageEl.appendChild(app.view);
  app.view.setAttribute('aria-label', '车辆引道门桥三维俯视演示画布');

  const viewport = new Viewport({
    screenWidth: VW, screenHeight: VH,
    worldWidth: 420, worldHeight: 320,
    events: app.renderer.events,
    ticker: app.ticker,
  });
  app.stage.addChild(viewport);
  const world = new PIXI.Container();
  viewport.addChild(world);
  viewport.drag({ threshold: 6 });
  viewport.pinch();
  viewport.clampZoom({ minScale: MIN_SCALE, maxScale: MAX_SCALE });

  // 以光标为锚点的滚轮缩放 (viewports 自带 wheel 未启用, 自行实现)
  app.view.addEventListener('wheel', (e) => {
    e.preventDefault();
    cancelCamTween(); setFollow(false); syncFollowBtn();
    const rect = app.view.getBoundingClientRect();
    const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
    const before = viewport.toWorld(sx, sy);
    const step = e.deltaMode === 1 ? 0.05 : 0.0013;
    const ns = clamp(viewport.scale.x * Math.exp(-e.deltaY * step), MIN_SCALE, MAX_SCALE);
    viewport.scale.set(ns);
    viewport.position.set(sx - before.x * ns, sy - before.y * ns);
  }, { passive: false });
  app.view.addEventListener('pointerdown', () => { cancelCamTween(); setFollow(false); syncFollowBtn(); }, true);

  // ---------------- 场景构建 ----------------
  const gLand = new PIXI.Graphics();
  const gTrees = new PIXI.Graphics();
  const gWater = new PIXI.Graphics();
  const gWaves = new PIXI.Graphics();
  const gShore = new PIXI.Graphics();
  const gStruct = new PIXI.Graphics();
  const gRoad = new PIXI.Graphics();
  const gRail = new PIXI.Graphics();
  const gProps = new PIXI.Container();
  const trailGs = {
    RL: new PIXI.Graphics(), RR: new PIXI.Graphics(), FL: new PIXI.Graphics(), FR: new PIXI.Graphics(),
  };
  const gGeo = new PIXI.Graphics();
  const gMarkers = new PIXI.Container();
  world.addChild(gLand, gTrees, gWater, gWaves, gShore, gStruct, gRoad, gRail, gProps,
    trailGs.RL, trailGs.RR, trailGs.FL, trailGs.FR, gGeo, gMarkers);

  const FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",system-ui,sans-serif';

  // 地图文字标注: 放在 app.stage 的屏幕空间层 (不随视口缩放, 始终清晰), 每帧投影锚点
  const labelLayer = new PIXI.Container();
  app.stage.addChild(labelLayer);
  const screenLabels = [];
  function makeLabel(text, x, y, fontSize, color, opts = {}) {
    const t = new PIXI.Text(text, {
      fontFamily: FONT, fontSize, fontWeight: '800', fill: color, resolution: DPR,
      stroke: opts.stroke === undefined ? 0x0a1622 : opts.stroke,
      strokeThickness: opts.strokeThickness ?? 3, lineJoin: 'round', align: 'center',
    });
    t.anchor.set(0.5);
    t.alpha = opts.alpha === undefined ? 0.92 : opts.alpha;
    labelLayer.addChild(t);
    screenLabels.push({ t, wx: x, wy: y });
    return t;
  }
  function updateScreenLabels() {
    for (const e of screenLabels) {
      const p = viewport.toScreen(e.wx, e.wy);
      e.t.position.set(p.x, p.y);
      e.t.visible = p.x > -160 && p.x < VW + 160 && p.y > -60 && p.y < VH + 60;
    }
  }
  // 世界空间文字: 以大字号栅格化再缩放到目标米制尺寸, 避免小字被放大成糊块
  const WORLD_TEXT_BASE = 48;
  function worldText(parent, text, worldSize, x, y, color, strokeColor = 0x2a2100) {
    const t = new PIXI.Text(text, {
      fontFamily: FONT, fontSize: WORLD_TEXT_BASE, fontWeight: '900', fill: color, resolution: DPR,
      stroke: strokeColor, strokeThickness: 6, lineJoin: 'round',
    });
    t.anchor.set(0.5);
    t.position.set(x, y);
    t.scale.set(worldSize / WORLD_TEXT_BASE);
    parent.addChild(t);
    return t;
  }

  // 陆地底色 + 田块
  gLand.beginFill(0x6f9457); gLand.drawRect(-240, -240, 480, 480); gLand.endFill();
  const patches = [
    { x: -80, y: -72, rx: 30, ry: 20, c: 0x7fa663 },
    { x: -96, y: -28, pts: [[-118, -44], [-84, -52], [-62, -30], [-70, -8], [-104, -6]], c: 0x63854d },
    { x: -42, y: 62, rx: 36, ry: 22, c: 0x7ba05f },
    { x: -86, y: 92, rx: 27, ry: 18, c: 0x63854d },
    { x: 96, y: -34, rx: 27, ry: 20, c: 0x7fa663 },
    { x: 102, y: 42, rx: 32, ry: 23, c: 0x688a4f },
    { x: 92, y: -92, rx: 30, ry: 18, c: 0xb3a06a },
    { x: -100, y: 120, rx: 34, ry: 16, c: 0xb3a06a },
  ];
  for (const p of patches) {
    gLand.beginFill(p.c, 0.85);
    if (p.pts) { gLand.moveTo(p.pts[0][0], p.pts[0][1]); for (let i = 1; i < p.pts.length; i++) gLand.lineTo(p.pts[i][0], p.pts[i][1]); gLand.closePath(); }
    else gLand.drawEllipse(p.x, p.y, p.rx, p.ry);
    gLand.endFill();
  }

  // 树木 (确定性随机 + 避开路线与水面)
  const rnd = mulberry32(20261202);
  const treeZones = [
    { x0: -118, x1: -60, y0: -120, y1: 120 },
    { x0: -62, x1: -8, y0: -118, y1: -54 },
    { x0: 66, x1: 122, y0: -120, y1: 120 },
    { x0: -118, x1: -30, y0: 34, y1: 122 },
  ];
  const treeColors = [0x3f6b3a, 0x4a7a41, 0x568a48, 0x356033];
  let trees = 0, guard = 0;
  while (trees < 78 && guard++ < 2000) {
    const z = treeZones[Math.floor(rnd() * treeZones.length)];
    const tx = lerp(z.x0, z.x1, rnd()), ty = lerp(z.y0, z.y1, rnd());
    const wp = projectToRoute(tx, ty);
    if (wp.d < 7.5) continue;
    if (tx > shoreXAt(WEST_SHORE, ty) - 2.5 && tx < shoreXAt(EAST_SHORE, ty) + 2.5) continue;
    const r = 0.85 + rnd() * 0.85;
    const col = treeColors[Math.floor(rnd() * treeColors.length)];
    gTrees.beginFill(0x2c4d29, 0.5); gTrees.drawCircle(tx + 0.18, ty + 0.22, r * 1.05); gTrees.endFill();
    gTrees.beginFill(col); gTrees.drawCircle(tx, ty, r); gTrees.endFill();
    gTrees.beginFill(0x6fa05a, 0.7); gTrees.drawCircle(tx - r * 0.25, ty - r * 0.28, r * 0.45); gTrees.endFill();
    trees++;
  }

  // 水面 (两岸之间的河带)
  gWater.beginFill(0x2b6a97);
  gWater.moveTo(WEST_SHORE[0][0], WEST_SHORE[0][1]);
  for (const [x, y] of WEST_SHORE) gWater.lineTo(x, y);
  for (let i = EAST_SHORE.length - 1; i >= 0; i--) gWater.lineTo(EAST_SHORE[i][0], EAST_SHORE[i][1]);
  gWater.closePath(); gWater.endFill();
  // 水面深色中带
  gWater.beginFill(0x245a82, 0.5);
  gWater.moveTo(-6, -150);
  for (const [, y] of WEST_SHORE) { const x = shoreXAt(WEST_SHORE, y) + 9; gWater.lineTo(x, y); }
  for (let i = EAST_SHORE.length - 1; i >= 0; i--) { const [x, y] = EAST_SHORE[i]; gWater.lineTo(x - 9, y); }
  gWater.closePath(); gWater.endFill();

  // 岸线沙滩描边
  function strokeShore(shore, width, color, alpha) {
    gShore.lineStyle(width, color, alpha);
    gShore.moveTo(shore[0][0], shore[0][1]);
    for (const [x, y] of shore) gShore.lineTo(x, y);
  }
  strokeShore(WEST_SHORE, 0.9, 0xcdbb8e, 0.9);
  strokeShore(EAST_SHORE, 0.9, 0xcdbb8e, 0.9);
  strokeShore(WEST_SHORE, 0.28, 0xf0e4c4, 0.9);
  strokeShore(EAST_SHORE, 0.28, 0xf0e4c4, 0.9);

  // 水波 (每帧重绘的细线)
  const waveLines = [];
  for (let i = 0; i < 16; i++) {
    const wy = -130 + i * 17 + (rnd() * 6 - 3);
    const wx0 = shoreXAt(WEST_SHORE, wy) + 3 + rnd() * 6;
    const wx1 = shoreXAt(EAST_SHORE, wy) - 3 - rnd() * 6;
    waveLines.push({ y: wy, x0: wx0, x1: wx1, ph: rnd() * 6.28, amp: 0.35 + rnd() * 0.3 });
  }
  function drawWaves(time) {
    gWaves.clear();
    gWaves.lineStyle(0.09, 0xbfe3ff, 0.22);
    for (const w of waveLines) {
      const segs = 26;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const x = lerp(w.x0, w.x1, t);
        const y = w.y + Math.sin(t * 9 + time * 1.1 + w.ph) * w.amp;
        if (i === 0) gWaves.moveTo(x, y); else gWaves.lineTo(x, y);
      }
    }
  }

  // 门桥结构: 浮筒 + 两端桥台
  for (const px of [10, 28, 46]) {
    gStruct.beginFill(0x5d6675); gStruct.drawRoundedRect(px - 3.4, -2.35, 6.8, 4.7, 0.5); gStruct.endFill();
    gStruct.lineStyle(0.1, 0x39414f, 0.9); gStruct.drawRoundedRect(px - 3.4, -2.35, 6.8, 4.7, 0.5);
    gStruct.lineStyle(0.08, 0x7d8798, 0.8);
    for (let rx = -2; rx <= 2; rx += 2) { gStruct.moveTo(px + rx, -2.2); gStruct.lineTo(px + rx, 2.2); }
  }
  for (const ax of [BRIDGE_X0, BRIDGE_X1]) {
    gStruct.beginFill(0xa7adb9); gStruct.drawRect(ax - 1.5, -2.75, 3.0, 5.5); gStruct.endFill();
    gStruct.lineStyle(0.12, 0x666e7d, 1); gStruct.drawRect(ax - 1.5, -2.75, 3.0, 5.5);
    gStruct.lineStyle(0.07, 0x7d8493, 0.9);
    for (let hy = -2; hy <= 2; hy += 1) { gStruct.moveTo(ax - 1.4, hy); gStruct.lineTo(ax + 1.4, hy); }
  }

  // 路面缎带 (整条路线, 宽度随位置变化)
  function buildRibbon(g, s0, s1, halfWFn, color, alpha) {
    const pts = samples.filter((p) => p.s >= s0 - 0.01 && p.s <= s1 + 0.01);
    if (pts.length < 2) return;
    g.beginFill(color, alpha);
    const right = [], left = [];
    for (const p of pts) {
      const hw = halfWFn(p.s);
      const nx = -Math.sin(p.th), ny = Math.cos(p.th); // +n = 车辆右侧
      right.push([p.x + nx * hw, p.y + ny * hw]);
      left.push([p.x - nx * hw, p.y - ny * hw]);
    }
    g.moveTo(right[0][0], right[0][1]);
    for (let i = 1; i < right.length; i++) g.lineTo(right[i][0], right[i][1]);
    for (let i = left.length - 1; i >= 0; i--) g.lineTo(left[i][0], left[i][1]);
    g.closePath(); g.endFill();
  }
  buildRibbon(gRoad, 0, ROUTE.S_END, halfWAt, 0x3a414c, 1);
  // 桥面铺装略亮
  buildRibbon(gRoad, ROUTE.S_APP, ROUTE.S_BE, () => DECK_HW - 0.04, 0x454c59, 1);

  // 两侧边线 (随宽度)
  function strokeEdges(g, inset, width, color, alpha) {
    for (const sign of [1, -1]) {
      g.lineStyle(width, color, alpha);
      let started = false;
      for (const p of samples) {
        const hw = Math.max(0.2, halfWAt(p.s) - inset);
        const nx = -Math.sin(p.th), ny = Math.cos(p.th);
        const x = p.x + sign * nx * hw, y = p.y + sign * ny * hw;
        if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y);
      }
    }
  }
  strokeEdges(gRoad, 0.16, 0.13, 0xe9edf5, 0.92);
  // 中央虚线
  gRoad.lineStyle(0.13, 0xeef2f8, 0.8);
  for (let s = 1.5; s < ROUTE.S_END - 1; s += 5.2) {
    const a = sampleAtS(s), b = sampleAtS(Math.min(s + 2.6, ROUTE.S_END));
    gRoad.moveTo(a.x, a.y); gRoad.lineTo(b.x, b.y);
  }
  // 急弯导向箭头 (黄色 Chevron)
  function chevron(s, size = 1.1) {
    const p = sampleAtS(s);
    const c = Math.cos(p.th), sn = Math.sin(p.th);
    const pt = (lx, ly) => [p.x + lx * c - ly * sn, p.y + lx * sn + ly * c];
    gRoad.lineStyle(0.24, 0xffd166, 0.95);
    for (const off of [-1.6, 0, 1.6]) {
      const [x1, y1] = pt(off - size * 0.5, -size * 0.7);
      const [x2, y2] = pt(off + size * 0.5, 0);
      const [x3, y3] = pt(off - size * 0.5, size * 0.7);
      gRoad.moveTo(x1, y1); gRoad.lineTo(x2, y2); gRoad.lineTo(x3, y3);
    }
  }
  chevron(30.5); chevron(60.5);

  // 护栏 (立柱 + 横梁 + 端头柱)
  for (const sign of [1, -1]) {
    const ry = sign * RAIL_Y;
    gRail.lineStyle(0.36, 0x14181f, 0.5);
    gRail.moveTo(BRIDGE_X0, ry + 0.05); gRail.lineTo(BRIDGE_X1, ry + 0.05);
    for (let x = BRIDGE_X0; x <= BRIDGE_X1 + 0.01; x += 2.8) {
      gRail.beginFill(0x707887); gRail.drawRect(x - 0.13, ry - 0.13, 0.26, 0.26); gRail.endFill();
    }
    gRail.lineStyle(0.22, 0xe2e7f0, 1);
    gRail.moveTo(BRIDGE_X0, ry); gRail.lineTo(BRIDGE_X1, ry);
    gRail.lineStyle(0.06, 0x8a93a5, 0.9);
    gRail.moveTo(BRIDGE_X0, ry); gRail.lineTo(BRIDGE_X1, ry);
    for (const ex of [BRIDGE_X0, BRIDGE_X1]) {
      gRail.beginFill(0xffb020); gRail.drawCircle(ex, ry, 0.34); gRail.endFill();
      gRail.lineStyle(0.08, 0x5c3d05, 1); gRail.drawCircle(ex, ry, 0.34);
      gRail.beginFill(0xf4f6fa); gRail.drawCircle(ex, ry, 0.14); gRail.endFill();
    }
  }

  // 标志牌
  function addSign(s, offsetN, title, sub) {
    const p = sampleAtS(s);
    const nx = -Math.sin(p.th), ny = Math.cos(p.th);
    const sx = p.x + nx * offsetN, sy = p.y + ny * offsetN;
    const c = new PIXI.Container(); c.position.set(sx, sy);
    const g = new PIXI.Graphics();
    g.beginFill(0x000000, 0.25); g.drawEllipse(0.15, 0.2, 1.5, 0.5); g.endFill();
    g.beginFill(0x8b93a1); g.drawRect(-0.09, -0.2, 0.18, 1.1); g.endFill();
    g.beginFill(0xf5b301); g.drawRoundedRect(-1.35, -1.55, 2.7, 1.5, 0.18); g.endFill();
    g.lineStyle(0.1, 0x2a2100, 1); g.drawRoundedRect(-1.35, -1.55, 2.7, 1.5, 0.18);
    c.addChild(g);
    const t1 = worldText(c, title, 0.66, 0, -1.18, 0x241c00, 0x8a6a00);
    if (sub) worldText(c, sub, 0.42, 0, -0.6, 0x3a2c00, 0xf5b301);
    gProps.addChild(c);
  }
  addSign(15, 4.8, '急弯', 'R10/13');
  addSign(6, -4.6, '窄桥', '宽3.8m');
  addSign(10, 4.6, '窄桥', '限速慢行');

  // 地图文字标注 (屏幕空间, 坐标为世界锚点)
  makeLabel('岸上引道 · 急弯段', -42, -49.5, 15, 0xd6e8c8);
  makeLabel('渡场门桥 · 窄桥面 3.8m · 双侧护栏', 30, -5.2, 14, 0xe9f0fa);
  makeLabel('水面', 30, 17, 26, 0x9fd0f5, { stroke: 0x123a55, alpha: 0.5 });
  makeLabel('水面', 52, -23, 22, 0x9fd0f5, { stroke: 0x123a55, alpha: 0.42 });
  makeLabel('对岸引道', 88, 8, 15, 0xd6e8c8);

  // 轨迹线样式 (持久增量绘制)
  const trailStyleCfg = {
    RL: [0.14, 0xffd166, 0.95], RR: [0.14, 0xff9f1c, 0.95],
    FL: [0.09, 0x7ae0ff, 0.7], FR: [0.09, 0x4cc9f0, 0.7],
  };
  function initTrail(g, width, color, alpha) { g.lineStyle(width, color, alpha); }
  for (const k of Object.keys(trailGs)) initTrail(trailGs[k], ...trailStyleCfg[k]);
  const trailLast = { RL: null, RR: null, FL: null, FR: null };
  const trailKeyOf = { '左后轮': 'RL', '右后轮': 'RR', '左前轮': 'FL', '右前轮': 'FR' };
  function clearTrails() {
    for (const k of Object.keys(trailGs)) {
      trailGs[k].clear();
      initTrail(trailGs[k], ...trailStyleCfg[k]);
      trailLast[k] = null;
    }
  }

  // ---------------- 车辆 ----------------
  function buildCar() {
    const root = new PIXI.Container();
    const shadow = new PIXI.Graphics();
    shadow.beginFill(0x000000, 0.3); shadow.drawEllipse(WHEELBASE / 2 + 0.1, 0, 2.55, 1.3); shadow.endFill();
    root.addChild(shadow);

    const body = new PIXI.Graphics();
    // 车体主矩形 (允许矩形车体)
    body.beginFill(0xd84a33);
    body.drawRoundedRect(BODY_REAR, -BODY_HW, BODY_FRONT - BODY_REAR, BODY_HW * 2, 0.32);
    body.endFill();
    body.lineStyle(0.07, 0x611d13, 0.95);
    body.drawRoundedRect(BODY_REAR, -BODY_HW, BODY_FRONT - BODY_REAR, BODY_HW * 2, 0.32);
    // 引擎盖 / 后备箱分缝
    body.lineStyle(0.06, 0x9c3120, 0.9);
    body.moveTo(2.55, -0.9); body.lineTo(2.55, 0.9);
    body.moveTo(-0.55, -0.9); body.lineTo(-0.55, 0.9);
    // 座舱玻璃
    body.beginFill(0x1f2c42); body.drawRoundedRect(0.72, -0.8, 1.72, 1.6, 0.24); body.endFill();
    body.lineStyle(0.06, 0x0c1420, 0.9); body.drawRoundedRect(0.72, -0.8, 1.72, 1.6, 0.24);
    // 车顶
    body.beginFill(0xc23d29); body.drawRoundedRect(0.98, -0.66, 1.2, 1.32, 0.18); body.endFill();
    // 挡风玻璃高光
    body.beginFill(0x9fd8ef, 0.35); body.drawRoundedRect(2.18, -0.72, 0.22, 1.44, 0.08); body.endFill();
    // 前灯 / 尾灯
    body.beginFill(0xfff0b8);
    body.drawRoundedRect(BODY_FRONT - 0.14, -0.74, 0.16, 0.36, 0.06);
    body.drawRoundedRect(BODY_FRONT - 0.14, 0.38, 0.16, 0.36, 0.06);
    body.endFill();
    body.beginFill(0xff5252);
    body.drawRect(BODY_REAR - 0.02, -0.74, 0.14, 0.32);
    body.drawRect(BODY_REAR - 0.02, 0.42, 0.14, 0.32);
    body.endFill();
    root.addChild(body);

    const wheels = [];
    const wheelDefs = [
      { x: 0, y: -TRACK, name: '左后轮', front: false },
      { x: 0, y: TRACK, name: '右后轮', front: false },
      { x: WHEELBASE, y: -TRACK, name: '左前轮', front: true },
      { x: WHEELBASE, y: TRACK, name: '右前轮', front: true },
    ];
    for (const wd of wheelDefs) {
      const pivot = new PIXI.Container();
      pivot.position.set(wd.x, wd.y);
      const spin = new PIXI.Container();
      const wg = new PIXI.Graphics();
      wg.beginFill(0x14171e); wg.drawCircle(0, 0, WHEEL_R); wg.endFill();
      wg.lineStyle(0.05, 0x000000, 0.7); wg.drawCircle(0, 0, WHEEL_R);
      wg.beginFill(0xb9c2cf); wg.drawCircle(0, 0, WHEEL_R * 0.42); wg.endFill();
      wg.beginFill(0x2b313c); wg.drawCircle(0, 0, WHEEL_R * 0.16); wg.endFill();
      // 方向辐条: 随滚动旋转; 前轮整体再随 delta 转向
      wg.lineStyle(0.09, 0xe9eef7, 0.95); wg.moveTo(0, 0); wg.lineTo(WHEEL_R * 0.8, 0);
      spin.addChild(wg);
      pivot.addChild(spin);
      root.addChild(pivot);
      wheels.push({ pivot, spin, name: wd.name, front: wd.front });
    }
    world.addChild(root);
    return { root, wheels };
  }
  const car = buildCar();

  // 接触标记 (脉冲环 + 标签)
  const pulseRings = [];
  function clearMarkers() {
    gMarkers.removeChildren().forEach((c) => c.destroy({ children: true }));
    pulseRings.length = 0;
    if (els.contactTag) els.contactTag.hidden = true;
  }
  function addContactMarker(info) {
    const m = new PIXI.Container();
    m.position.set(info.x, info.y);
    const ring = new PIXI.Graphics();
    ring.lineStyle(0.26, 0xff3b30, 1); ring.drawCircle(0, 0, 0.95);
    ring.lineStyle(0.12, 0xff8a80, 0.9); ring.drawCircle(0, 0, 0.55);
    ring.beginFill(0xff3b30, 0.28); ring.drawCircle(0, 0, 0.5); ring.endFill();
    m.addChild(ring);
    pulseRings.push({ g: ring, t0: performance.now() });
    const cross = new PIXI.Graphics();
    cross.lineStyle(0.16, 0xffffff, 0.95);
    cross.moveTo(-1.25, 0); cross.lineTo(-0.55, 0); cross.moveTo(0.55, 0); cross.lineTo(1.25, 0);
    cross.moveTo(0, -1.25); cross.lineTo(0, -0.55); cross.moveTo(0, 0.55); cross.lineTo(0, 1.25);
    m.addChild(cross);
    gMarkers.addChild(m);
  }

  // ---------------- 相机 ----------------
  const FRAME = { x0: -64, y0: -52, x1: 90, y1: 16 };
  // 程序化镜头的屏幕锚点: 落在左侧可视区中心, 避开右侧 324px 控制台
  function safeAnchor() { return { x: (VW - 336) / 2, y: VH / 2 }; }
  function transformFor(cx, cy, s, ax, ay) { return { x: ax - cx * s, y: ay - cy * s, s }; }
  let camTween = null;
  function startCamTween(worldTo, dur = 0.9, anchor) {
    const a = anchor || safeAnchor();
    camTween = {
      t: 0, dur,
      from: { x: viewport.position.x, y: viewport.position.y, s: viewport.scale.x },
      to: transformFor(worldTo.x, worldTo.y, worldTo.s, a.x, a.y),
    };
  }
  function cancelCamTween() { camTween = null; }
  function frameView(instant) {
    const a = safeAnchor();
    const s = clamp(
      Math.min((VW - 360) / (FRAME.x1 - FRAME.x0), (VH - 24) / (FRAME.y1 - FRAME.y0)) * 0.99,
      MIN_SCALE, MAX_SCALE
    );
    const cx = (FRAME.x0 + FRAME.x1) / 2, cy = (FRAME.y0 + FRAME.y1) / 2;
    if (instant) {
      const p = transformFor(cx, cy, s, a.x, a.y);
      viewport.scale.set(p.s); viewport.position.set(p.x, p.y);
    } else {
      startCamTween({ x: cx, y: cy, s }, 0.9, a);
    }
  }
  function setFollow(on) {
    S.follow = on;
    els.camFollow.classList.toggle('on', on);
    els.camFollow.textContent = '跟随车辆：' + (on ? '开' : '关');
    if (on) cancelCamTween();
  }
  function syncFollowBtn() { /* 按钮态由 setFollow 统一维护 */ }
  function updateCamera(dt) {
    if (camTween) {
      camTween.t += dt;
      const k = clamp(camTween.t / camTween.dur, 0, 1);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const f = camTween.from, t = camTween.to;
      viewport.scale.set(lerp(f.s, t.s, e));
      viewport.position.set(lerp(f.x, t.x, e), lerp(f.y, t.y, e));
      if (k >= 1) camTween = null;
    } else if (S.follow) {
      const c = viewport.center;
      const k = 1 - Math.exp(-dt * 3.2);
      viewport.moveCenter(lerp(c.x, S.rear.x, k), lerp(c.y, S.rear.y, k));
    }
  }
  els.camLocal.addEventListener('click', () => { setFollow(false); startCamTween({ x: 7, y: -3.5, s: 19 }, 0.8); });
  els.camFull.addEventListener('click', () => { setFollow(false); frameView(false); });
  els.camFollow.addEventListener('click', () => setFollow(!S.follow));

  // ---------------- 事件 / 日志 / 横幅 ----------------
  function logEvent(text, type = 'info') {
    const li = document.createElement('li');
    li.className = 'log-' + type;
    const mm = Math.floor(S.t / 60), ss = (S.t % 60).toFixed(1).padStart(4, '0');
    li.innerHTML = `<span class="log-time">${mm}:${ss}</span>${text}`;
    const empty = els.eventLog.querySelector('.log-empty');
    if (empty) empty.remove();
    els.eventLog.prepend(li);
    while (els.eventLog.children.length > 7) els.eventLog.removeChild(els.eventLog.lastChild);
  }
  function resetLog() {
    els.eventLog.innerHTML = '<li class="log-empty">尚无接触 — 让车沿急弯引道驶上窄桥，或用右侧实验预设。</li>';
  }
  function showBanner(kind, title, detail) {
    els.banner.hidden = false;
    els.banner.className = 'hit-banner ' + kind;
    els.bannerTitle.textContent = title;
    els.hitDetail.textContent = detail;
  }
  function hideBanner() { els.banner.hidden = true; }

  function handleContact(info) {
    S.crashed = true; S.running = false; S.contact = info;
    addContactMarker(info);
    els.contactTag.textContent = `接触点① ${info.wheel} ↔ ${info.rail}（x=${info.x.toFixed(1)} m）`;
    els.contactTag.hidden = false;
    const kmh = (S.speedCmd * 3.6).toFixed(1);
    const deg = (S.delta * R2D).toFixed(1);
    const where = info.kind === 'guardrail'
      ? `桥头/桥面坐标 x = ${info.x.toFixed(1)} m（${info.rail}线段）`
      : `桥面边缘坐标 x = ${info.x.toFixed(1)} m`;
    const text =
      `首次接触：${info.wheel} 压到${info.rail}\n` +
      `${where}\n` +
      `时刻 t = ${S.t.toFixed(1)} s · 车速 ${kmh} km/h · 前轮转角 δ = ${deg}°\n` +
      `车辆已立即停车，红色脉冲标记为接触点。可复位后减小转向偏置或调整车速重试。`;
    showBanner('hit', '⚠ ' + info.wheel + ' 蹭到' + info.rail + ' — 已停车并标出接触点', text);
    logEvent(`<b>${info.wheel}</b> ↔ ${info.rail}，x=${info.x.toFixed(1)}m，δ=${deg}°，v=${kmh}km/h`, 'hit');
    els.statusPill.className = 'pill pill-hit';
    els.statusPill.textContent = '碰撞停车 · 已标记接触点';
    els.btnPlay.textContent = '▶ 复位并开始';
    setFollow(false);
    startCamTween({ x: info.x, y: info.y, s: Math.max(viewport.scale.x, 17) }, 0.7);
  }
  function handleFinish() {
    S.finished = true; S.running = false;
    logEvent('车辆沿引道安全通过窄桥，驶上对岸引道。', 'ok');
    showBanner('ok', '✔ 已安全通过门桥',
      `全程未发生轮胎/车体与护栏接触。\n` +
      `用时 t = ${S.t.toFixed(1)} s；可加大转向偏置（或切手动）观察轮子先蹭护栏的位置。`);
    els.statusPill.className = 'pill pill-ok';
    els.statusPill.textContent = '已安全通过门桥';
    els.btnPlay.textContent = '▶ 再跑一次';
  }

  function resetRun(autoplay = true) {
    placeAtStart();
    S.crashed = false; S.finished = false;
    clearMarkers();
    hideBanner();
    resetLog();
    clearTrails();
    gGeo.clear();
    acc = 0;
    S.running = autoplay;
    els.btnPlay.textContent = S.running ? '⏸ 暂停' : '▶ 开始';
    els.statusPill.className = 'pill pill-run';
    els.statusPill.textContent = S.mode === 'auto' ? '运行中 · 路径引导' : '运行中 · 手动驾驶';
    syncCarTransform();
  }

  // ---------------- UI 接线 ----------------
  function setMode(mode) {
    S.mode = mode;
    els.modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    if (mode === 'auto') {
      els.steerRange.min = '-12'; els.steerRange.max = '12'; els.steerRange.step = '0.5';
      els.steerRange.value = String(S.trimDeg);
      els.steerLabel.textContent = '转向微调（叠加在循迹转角上）';
      els.steerHint.textContent = '自动模式：δ = 路径曲率转角 atan(L·κ) + 航向/横距修正 + 此偏置。偏置 ±6° 以上会在桥头蹭栏。';
      els.statusPill.textContent = S.running ? '运行中 · 路径引导' : els.statusPill.textContent;
    } else {
      S.manualDeg = clamp(S.delta * R2D, -32, 32);
      els.steerRange.min = '-32'; els.steerRange.max = '32'; els.steerRange.step = '0.5';
      els.steerRange.value = String(Math.round(S.manualDeg * 2) / 2);
      els.steerLabel.textContent = '前轮转角 δ（直接控制）';
      els.steerHint.textContent = '手动模式：滑杆直接设定前轮转角，自行车模型实时积分；需自己顺着急弯打方向。';
      if (S.running) { els.statusPill.className = 'pill pill-run'; els.statusPill.textContent = '运行中 · 手动驾驶'; }
    }
    updateSteerReadout();
  }
  function updateSteerReadout() {
    if (S.mode === 'auto') els.steerDeg.textContent = (parseFloat(els.steerRange.value) || 0).toFixed(1);
    else els.steerDeg.textContent = (parseFloat(els.steerRange.value) || 0).toFixed(1);
  }
  els.modeSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode]');
    if (b) setMode(b.dataset.mode);
  });
  els.steerRange.addEventListener('input', () => {
    const v = parseFloat(els.steerRange.value);
    if (S.mode === 'auto') S.trimDeg = v; else S.manualDeg = v;
    updateSteerReadout();
  });
  els.speedRange.addEventListener('input', () => {
    S.speedCmd = parseFloat(els.speedRange.value);
    els.speedKmh.textContent = (S.speedCmd * 3.6).toFixed(1);
    els.speedMs.textContent = `(${S.speedCmd.toFixed(2)} m/s)`;
  });
  document.querySelectorAll('#speedPresets button').forEach((b) => {
    b.addEventListener('click', () => {
      const v = parseFloat(b.dataset.v);
      S.speedCmd = v; els.speedRange.value = String(v);
      els.speedKmh.textContent = (v * 3.6).toFixed(1);
      els.speedMs.textContent = `(${v.toFixed(2)} m/s)`;
    });
  });
  // 实验预设: 复位 + 设定偏置 + 自动运行
  document.querySelectorAll('[data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      const kind = b.dataset.preset;
      setMode('auto');
      if (kind === 'safe') S.trimDeg = 0;
      if (kind === 'hitR') S.trimDeg = 7;
      if (kind === 'hitL') S.trimDeg = -7;
      els.steerRange.value = String(S.trimDeg);
      updateSteerReadout();
      resetRun(true);
      logEvent(`实验预设：${b.textContent.trim()}（转向偏置 ${S.trimDeg > 0 ? '+' : ''}${S.trimDeg}°）`, 'info');
    });
  });
  els.btnPlay.addEventListener('click', () => {
    if (S.crashed || S.finished) { resetRun(true); return; }
    S.running = !S.running;
    els.btnPlay.textContent = S.running ? '⏸ 暂停' : '▶ 继续';
    els.statusPill.className = 'pill ' + (S.running ? 'pill-run' : 'pill-pause');
    els.statusPill.textContent = S.running
      ? (S.mode === 'auto' ? '运行中 · 路径引导' : '运行中 · 手动驾驶')
      : '已暂停';
  });
  els.btnReset.addEventListener('click', () => resetRun(true));
  els.btnHitReset.addEventListener('click', () => resetRun(true));
  els.chkGeo.addEventListener('change', () => { S.showGeo = els.chkGeo.checked; if (!S.showGeo) gGeo.clear(); });
  els.chkTrail.addEventListener('change', () => { S.showTrail = els.chkTrail.checked; if (!S.showTrail) clearTrails(); });
  els.btnCollapse.addEventListener('click', () => {
    els.panel.classList.toggle('collapsed');
    els.btnCollapse.textContent = els.panel.classList.contains('collapsed') ? '+' : '−';
  });
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (e.code === 'Space' && tag !== 'INPUT' && tag !== 'BUTTON' && tag !== 'TEXTAREA') { e.preventDefault(); els.btnPlay.click(); }
    if (e.key === 'r' || e.key === 'R') { if (tag !== 'INPUT') resetRun(true); }
  });
  if (window.innerWidth < 760) { els.panel.classList.add('collapsed'); els.btnCollapse.textContent = '+'; }

  // ---------------- 纵断面/侧视剖面 Canvas ----------------
  const pctx = els.profileCanvas.getContext('2d');
  let profW = 600, profH = 138;
  function resizeProfile() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = els.profileCanvas.getBoundingClientRect();
    profW = Math.max(280, r.width); profH = Math.max(90, r.height);
    els.profileCanvas.width = Math.round(profW * dpr);
    els.profileCanvas.height = Math.round(profH * dpr);
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const profRO = new ResizeObserver(resizeProfile);
  profRO.observe(els.profileCanvas);
  resizeProfile();

  function drawProfile() {
    const ctx = pctx, w = profW, h = profH;
    ctx.clearRect(0, 0, w, h);
    const split = w * 0.56;
    // ---- 左: 路线纵断面 ----
    const x0 = 34, x1 = split - 12, yTop = 12, yBot = h - 24;
    const zMax = 4.8, zMin = -0.9;
    const X = (s) => x0 + (s / ROUTE.S_END) * (x1 - x0);
    const Y = (z) => yBot - ((z - zMin) / (zMax - zMin)) * (yBot - yTop);
    // 背景
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(x0, yTop, x1 - x0, yBot - yTop);
    // 水体 (z<0 区域)
    ctx.fillStyle = 'rgba(43,106,151,0.55)';
    ctx.fillRect(x0, Y(0), x1 - x0, yBot - Y(0));
    // 陆地填充
    ctx.beginPath();
    ctx.moveTo(X(0), yBot);
    for (const p of samples) ctx.lineTo(X(p.s), Y(p.z));
    ctx.lineTo(X(ROUTE.S_END), yBot); ctx.closePath();
    ctx.fillStyle = 'rgba(111,148,87,0.5)'; ctx.fill();
    // 高程线
    ctx.beginPath();
    samples.forEach((p, i) => { const px = X(p.s), py = Y(p.z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.strokeStyle = '#d8c9a3'; ctx.lineWidth = 2; ctx.stroke();
    // 桥面段高亮
    ctx.beginPath();
    ctx.moveTo(X(ROUTE.S_APP), Y(0)); ctx.lineTo(X(ROUTE.S_BE), Y(0));
    ctx.strokeStyle = '#e9f0fa'; ctx.lineWidth = 3.5; ctx.stroke();
    // 刻度
    ctx.font = '10px ' + FONT; ctx.fillStyle = '#94a8bf'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const z of [0, 2, 4]) { ctx.fillText(z + 'm', x0 - 6, Y(z)); ctx.strokeStyle = 'rgba(148,168,191,0.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, Y(z)); ctx.lineTo(x1, Y(z)); ctx.stroke(); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText('起点(岸上)', X(0), yBot + 6);
    ctx.fillText('桥头', X(ROUTE.S_APP), yBot + 6);
    ctx.fillText('桥尾', X(ROUTE.S_BE), yBot + 6);
    ctx.fillText('对岸', X(ROUTE.S_END), yBot + 6);
    // 车辆位置标记
    const cxp = X(clamp(S.sProg, 0, ROUTE.S_END));
    ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(cxp, yTop); ctx.lineTo(cxp, yBot); ctx.stroke(); ctx.setLineDash([]);
    const carZ = sampleAtS(clamp(S.sProg, 0, ROUTE.S_END)).z;
    ctx.fillStyle = '#4cc9f0'; ctx.beginPath(); ctx.moveTo(cxp, Y(carZ) - 7); ctx.lineTo(cxp - 5, Y(carZ) + 1); ctx.lineTo(cxp + 5, Y(carZ) + 1); ctx.closePath(); ctx.fill();
    if (S.contact) {
      const cs = ROUTE.S_APP + S.contact.x;
      ctx.fillStyle = '#ff4d42'; ctx.beginPath(); ctx.arc(X(clamp(cs, 0, ROUTE.S_END)), Y(0), 4.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#94a8bf'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('纵断面 z(s) · 竖向示意放大', x0, yTop - 2);

    // ---- 右: 放大侧视车身俯仰 ----
    const vx0 = split + 14, vx1 = w - 10;
    const vcX = (vx0 + vx1) / 2, vcY = h * 0.60;
    const WB = clamp((vx1 - vx0) * 0.42, 96, 150);
    const WR = 15;
    // 水平参考
    ctx.strokeStyle = 'rgba(231,238,248,0.18)'; ctx.lineWidth = 1; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(vx0, vcY); ctx.lineTo(vx1, vcY); ctx.stroke(); ctx.setLineDash([]);
    // 坡道/地面 + 车辆 (整体按真实俯仰角旋转)
    ctx.save();
    ctx.translate(vcX, vcY);
    ctx.rotate(-S.pitch);
    // 地面线 (随坡度)
    ctx.strokeStyle = '#8a93a5'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-WB / 2 - 46, WR + 2); ctx.lineTo(WB / 2 + 46, WR + 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(233,237,245,0.5)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-WB / 2 - 46, WR + 2); ctx.lineTo(WB / 2 + 46, WR + 2); ctx.stroke();
    // 车轮
    for (const wx of [-WB / 2, WB / 2]) {
      ctx.fillStyle = '#14171e'; ctx.beginPath(); ctx.arc(wx, 0, WR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#b9c2cf'; ctx.beginPath(); ctx.arc(wx, 0, WR * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#e9eef7'; ctx.lineWidth = 2.5;
      const spinA = S.wheelSpin * 0.6;
      ctx.beginPath(); ctx.moveTo(wx, 0); ctx.lineTo(wx + Math.cos(spinA) * WR * 0.75, Math.sin(spinA) * WR * 0.75); ctx.stroke();
    }
    // 车体侧影 (矩形 + 座舱)
    const bx0 = -WB / 2 - WB * 0.30, bx1 = WB / 2 + WB * 0.34;
    const by0 = -WR - 27, by1 = -WR + 3;
    const rr = 9;
    ctx.fillStyle = '#d84a33';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx0, by0, bx1 - bx0, by1 - by0, rr) : ctx.rect(bx0, by0, bx1 - bx0, by1 - by0);
    ctx.fill();
    ctx.strokeStyle = '#611d13'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#1f2c42';
    const cabX = -WB * 0.05, cabW = WB * 0.52;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(cabX, by0 + 5, cabW, 15, 6) : ctx.rect(cabX, by0 + 5, cabW, 15);
    ctx.fill();
    // 俯仰角弧
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, -S.pitch, S.pitch > 0); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#94a8bf'; ctx.font = '10px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText('车身侧视（按前后轴高差真实俯仰，角度未夸大）', vcX, h - 14);
  }

  // ---------------- 每帧渲染同步 ----------------
  function syncCarTransform() {
    car.root.position.set(S.rear.x, S.rear.y);
    car.root.rotation = S.theta;
    for (const w of car.wheels) {
      if (w.front) w.pivot.rotation = S.delta;
      w.spin.rotation = S.wheelSpin;
    }
  }
  function updateTrails() {
    if (!S.showTrail) return;
    const worlds = wheelWorlds();
    for (const w of worlds) {
      const key = trailKeyOf[w.name];
      const g = trailGs[key];
      const last = trailLast[key];
      if (!last) { trailLast[key] = { x: w.x, y: w.y }; continue; }
      if (Math.hypot(w.x - last.x, w.y - last.y) > 0.02) {
        g.moveTo(last.x, last.y); g.lineTo(w.x, w.y);
        trailLast[key] = { x: w.x, y: w.y };
      }
    }
  }
  function drawGeoOverlay() {
    gGeo.clear();
    if (!S.showGeo) return;
    const c = Math.cos(S.theta), sn = Math.sin(S.theta);
    const fx = S.rear.x + WHEELBASE * c, fy = S.rear.y + WHEELBASE * sn;
    // 车身轴线
    gGeo.lineStyle(0.08, 0xffffff, 0.28);
    gGeo.moveTo(S.rear.x - 0.6 * c, S.rear.y - 0.6 * sn); gGeo.lineTo(fx + 0.5 * c, fy + 0.5 * sn);
    // 前轮转角弧 + 车轮方向线
    if (Math.abs(S.delta) > 0.004) {
      gGeo.lineStyle(0.1, 0xffd166, 0.95);
      gGeo.arc(fx, fy, 1.05, S.theta, S.theta + S.delta, S.delta < 0);
      gGeo.lineStyle(0.08, 0xffd166, 0.8);
      gGeo.moveTo(fx, fy);
      gGeo.lineTo(fx + 1.5 * Math.cos(S.theta + S.delta), fy + 1.5 * Math.sin(S.theta + S.delta));
      // 瞬时转向中心 IC = 后轴 + (L/tanδ) * 右法向 n
      const Rr = WHEELBASE / Math.tan(S.delta);
      const nx = -sn, ny = c;
      const icx = S.rear.x + Rr * nx, icy = S.rear.y + Rr * ny;
      gGeo.lineStyle(0.09, 0x4cc9f0, 0.55);
      gGeo.moveTo(S.rear.x, S.rear.y); gGeo.lineTo(icx, icy);
      gGeo.beginFill(0x4cc9f0, 0.9); gGeo.drawCircle(icx, icy, 0.28); gGeo.endFill();
      gGeo.lineStyle(0.08, 0x06222f, 1); gGeo.drawCircle(icx, icy, 0.28);
    }
  }
  // 浮动 DOM 卡片(随车 chip / 接触点标签)的避障定位: 优先锚点上方, 与固定卡片冲突则放下方
  function placeFloating(el, ax, ay) {
    const w = el.offsetWidth || 180, h = el.offsetHeight || 90;
    const cards = [els.titleCard, els.panel, els.profilePanel].map((c) => c.getBoundingClientRect());
    const hitsCard = (l, t, r, b) => cards.some((c) => l < c.right + 8 && r > c.left - 8 && t < c.bottom + 8 && b > c.top - 8);
    const cx = clamp(ax, w / 2 + 8, VW - w / 2 - 8);
    const candidates = [
      { top: ay - 16 - h, below: false },
      { top: ay + 24, below: true },
    ];
    let chosen = null;
    for (const cand of candidates) {
      const l = cx - w / 2, r = cx + w / 2, t = cand.top, b = cand.top + h;
      if (t < 8 || b > VH - 8 || l < 8 || r > VW - 8) continue;
      if (hitsCard(l, t, r, b)) continue;
      chosen = cand; break;
    }
    if (!chosen) chosen = { top: clamp(ay - 16 - h, 8, Math.max(8, VH - h - 8)), below: false };
    el.style.transform = `translate(${cx - w / 2}px, ${chosen.top}px)`;
    el.classList.toggle('below', chosen.below);
  }
  function updateChip() {
    const p = viewport.toScreen(S.rear.x, S.rear.y);
    const offscreen = p.x < -40 || p.x > VW + 40 || p.y < -40 || p.y > VH + 40;
    if (offscreen) {
      // 车辆不在视野内(如用户把镜头推到渡场局部): 读数卡停靠到标题卡下方
      const tr = els.titleCard.getBoundingClientRect();
      els.chip.classList.add('docked');
      els.chip.style.transform = `translate(12px, ${Math.round(tr.bottom + 10)}px)`;
    } else {
      els.chip.classList.remove('docked');
      placeFloating(els.chip, p.x, p.y);
    }
    els.chip.classList.toggle('faded', S.crashed || S.finished);
    if (S.contact && !els.contactTag.hidden) {
      const cp = viewport.toScreen(S.contact.x, S.contact.y);
      placeFloating(els.contactTag, cp.x, cp.y);
    }
    const dispV = (S.running && !S.crashed && !S.finished) ? S.speedCmd : 0;
    els.chipSpeed.textContent = (dispV * 3.6).toFixed(1);
    const deg = S.delta * R2D;
    els.chipSteer.textContent = (deg >= 0 ? '+' : '') + deg.toFixed(1) + '°';
    els.chipR.textContent = Math.abs(S.delta) > 0.004 ? (WHEELBASE / Math.tan(S.delta)).toFixed(2) + ' m' : '∞';
    const { gap } = measureGap();
    els.chipGap.textContent = (gap >= 0 ? gap.toFixed(2) : '0.00') + ' m';
    els.chipGapWrap.classList.toggle('gap-warn', gap >= 0 && gap <= 0.3);
    els.chipGapWrap.classList.toggle('gap-bad', gap < 0);
    // 剖面读数
    els.pitchDeg.textContent = (S.pitch * R2D >= 0 ? '+' : '') + (S.pitch * R2D).toFixed(2) + '°';
    const gp = S.grade * 100;
    els.gradePct.textContent = (gp >= 0 ? '+' : '') + gp.toFixed(1) + '%';
    const ps = els.pitchState;
    ps.className = 'pitch-state ' + (S.pitch < -0.004 ? 'down' : S.pitch > 0.004 ? 'up' : '');
    ps.textContent = S.pitch < -0.004 ? '车头下沉（下坡）' : S.pitch > 0.004 ? '车头抬升（上坡）' : '近水平';
    els.clock.textContent = `t = ${S.t.toFixed(1)} s`;
  }
  function updateMarkerPulse(now) {
    for (const r of pulseRings) {
      const k = ((now - r.t0) / 1000) % 1.4 / 1.4;
      r.g.scale.set(1 + k * 1.7);
      r.g.alpha = 1 - k * 0.85;
    }
  }

  // ---------------- 主循环 ----------------
  let lastNow = performance.now();
  let acc = 0;
  function frame() {
    const now = performance.now();
    let dt = (now - lastNow) / 1000;
    lastNow = now;
    dt = clamp(dt, 0, 0.05);

    let stepped = false;
    if (S.running && !S.crashed && !S.finished) {
      acc += dt;
      let n = 0;
      while (acc >= PHYS_H && n < 12) {
        stepPhysics(PHYS_H);
        acc -= PHYS_H; n++; stepped = true;
        if (S.crashed || S.finished) { acc = 0; break; }
      }
      if (n >= 12) acc = 0;
    }
    syncCarTransform();
    if (stepped) updateTrails();
    drawGeoOverlay();
    drawWaves(now / 1000);
    updateCamera(dt);
    updateMarkerPulse(now);
    updateChip();
    updateScreenLabels();
    drawProfile();
  }
  app.ticker.add(frame);

  // ---------------- 尺寸 ----------------
  function onResize() {
    const w = stageEl.clientWidth || window.innerWidth;
    const h = stageEl.clientHeight || window.innerHeight;
    if (w === VW && h === VH) return;
    VW = w; VH = h;
    app.renderer.resize(w, h);
    viewport.resize(w, h);
    resizeProfile();
  }
  window.addEventListener('resize', onResize);
  if (window.ResizeObserver) new ResizeObserver(onResize).observe(stageEl);

  // ---------------- 启动参数 (便于演示/测试) ----------------
  const params = new URLSearchParams(location.search);
  if (params.has('mode') && ['auto', 'manual'].includes(params.get('mode'))) setMode(params.get('mode'));
  if (params.has('speed')) {
    const v = clamp(parseFloat(params.get('speed')) || 2.2, 0, 8);
    S.speedCmd = v; els.speedRange.value = String(v);
    els.speedKmh.textContent = (v * 3.6).toFixed(1);
    els.speedMs.textContent = `(${v.toFixed(2)} m/s)`;
  }
  if (params.has('trim')) {
    const v = clamp(parseFloat(params.get('trim')) || 0, -12, 12);
    S.trimDeg = v; if (S.mode === 'auto') { els.steerRange.value = String(v); updateSteerReadout(); }
  }
  resetLog();
  setMode('auto');
  if (params.get('view') === 'local') {
    const a = safeAnchor();
    const p = transformFor(7, -3.5, 19, a.x, a.y);
    viewport.scale.set(p.s); viewport.position.set(p.x, p.y);
  } else {
    frameView(true);
  }
  resetRun(true);
  // 暴露最小调试句柄
  window.__DEMO = { S, viewport, ROUTE, resetRun, setMode };
})();
