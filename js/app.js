/*
 * app.js —— 手势路径运动与避让观察器（Babylon.js 7）
 * 场景搭建、拖拽交互、实时规划、同步读数与 HUD。
 * 几何规划全部在 js/planner.js（PathPlanner）中完成。
 */
(function () {
  'use strict';

  // 诊断钩子：记录未捕获异常（无头验证用）
  window.__appErrors = [];
  window.addEventListener('error', (e) => {
    window.__appErrors.push({
      message: e.message,
      file: (e.filename || '').split('/').pop(),
      line: e.lineno, col: e.colno,
      stack: e.error && e.error.stack ? String(e.error.stack).split('\n').slice(0, 8).join('\n') : null,
    });
  });

  const B = window.BABYLON;
  const P = window.PathPlanner;
  if (!B || !P) {
    document.getElementById('loading').querySelector('.lt').textContent = '依赖加载失败：请确认 vendor/babylon.min.js 与 js/planner.js 存在';
    return;
  }

  // ---------------- 常量与预置布局 ----------------
  const HAND_R = P.HAND_RADIUS;      // 0.38
  const WARN_GAP = 0.35;             // 净距警戒阈值（米）
  const PATH_Y = 0.10;               // 路径管/线的显示高度
  const DRAG_X_LIMIT = 8.0;
  const DRAG_Z_LIMIT = 4.6;

  const PRESET = [
    { id: 'o1', label: '障碍 1 · 正中挡路', name: '障碍1（路径正中）', x: 0, z: 0, r: 0.90, color: '#ff5d6c' },
    { id: 'o2', label: '障碍 2', name: '障碍2', x: -5.2, z: 2.8, r: 0.62, color: '#a78bfa' },
    { id: 'o3', label: '障碍 3', name: '障碍3', x: 4.6, z: -2.4, r: 0.72, color: '#2dd4bf' },
    { id: 'o4', label: '障碍 4', name: '障碍4', x: -2.6, z: -1.7, r: 0.55, color: '#fbbf24' },
    { id: 'o5', label: '障碍 5', name: '障碍5', x: 7.0, z: 2.0, r: 0.50, color: '#f472b6' },
  ];

  const state = {
    playing: true,
    speed: 2.2,
    mode: 'avoid',          // 'avoid' | 'raw'
    dist: 0,                // 沿当前路径的弧长（米）
    dir: 1,                 // 折返方向
    hudState: 'safe',
  };

  // ---------------- DOM ----------------
  const $ = (id) => document.getElementById(id);
  const canvas = $('render');
  const labelsRoot = $('labels');
  const loadingEl = $('loading');
  const gapHero = $('gapHero');
  const gapVal = $('gapVal');
  const gapStatusTxt = $('gapStatusTxt');
  const nearestName = $('nearestName');
  const centerDistVal = $('centerDistVal');
  const modeNote = $('modeNote');
  const spark = $('spark');
  const sparkCtx = spark.getContext('2d');
  const obsListEl = $('obsList');
  const lenBaseEl = $('lenBase');
  const lenPlanEl = $('lenPlan');
  const lenDeltaEl = $('lenDelta');
  const barBase = $('barBase');
  const barPlan = $('barPlan');
  const barBaseNum = $('barBaseNum');
  const barPlanNum = $('barPlanNum');
  const playBtn = $('playBtn');
  const playIco = $('playIco');
  const playTxt = $('playTxt');
  const speedRange = $('speedRange');
  const speedVal = $('speedVal');
  const toastEl = $('toast');

  // ---------------- 引擎 / 场景 / 相机 ----------------
  const engine = new B.Engine(canvas, true, { antialias: true, stencil: true });
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.027, 0.043, 0.086, 1);
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogColor = new B.Color3(0.027, 0.043, 0.086);
  scene.fogDensity = 0.011;

  const camera = new B.ArcRotateCamera('mainCam', 0, 0.78, 18, new B.Vector3(0, 0.2, 0), scene);
  camera.attachControl(canvas, false);
  camera.inertia = 0.82;
  camera.wheelPrecision = 26;
  camera.pinchPrecision = 60;
  camera.lowerRadiusLimit = 7;
  camera.upperRadiusLimit = 48;
  camera.lowerBetaLimit = 0.14;
  camera.upperBetaLimit = 1.46;
  camera.panningSensibility = 900;
  camera.minZ = 0.1;
  camera.maxZ = 220;

  function frameCamera() {
    const W = canvas.clientWidth || window.innerWidth;
    const H = canvas.clientHeight || window.innerHeight;
    const aspect = W / Math.max(1, H);
    const tanV = Math.tan(camera.fov / 2);
    // alpha=-π/2：相机位于 -Z 侧，路径 X 轴在屏幕上左(起点 -10)→右(终点 +10)
    camera.alpha = -Math.PI / 2;
    camera.beta = 0.8;
    const rW = 11.4 / (tanV * aspect); // 横向容纳 x∈[-10.8,10.8]
    const rH = 6.4 / tanV;             // 纵向容纳地面纵深 z∈[-5.8,5.8]
    camera.radius = Math.max(18, Math.min(46, Math.max(rW, rH) * 1.08));
    camera.target.set(0, 0.2, 0);

    // 桌面宽屏：把路径中心对齐到左右面板之间的可视带中心，避免关键内容被面板压住
    const lp = $('readoutPanel').getBoundingClientRect();
    const cp = $('controlPanel').getBoundingClientRect();
    if (lp.left < W * 0.32 && cp.left > W * 0.68 && lp.width > 0 && cp.width > 0) {
      const clearL = lp.right + 10;
      const clearR = cp.left - 10;
      const bandCenter = (clearL + clearR) / 2;
      const pxPerWorldX = (2 * camera.radius * tanV * aspect) / W;
      const shiftWorld = (bandCenter - W / 2) * pxPerWorldX;
      camera.target.x = -shiftWorld; // 使世界原点 x=0 投影到可视带中心
    }
  }
  frameCamera();

  // ---------------- 灯光与阴影 ----------------
  const hemi = new B.HemisphericLight('hemi', new B.Vector3(0.25, 1, 0.35), scene);
  hemi.intensity = 0.85;
  hemi.diffuse = new B.Color3(0.82, 0.9, 1.0);
  hemi.groundColor = new B.Color3(0.10, 0.13, 0.22);

  const dirLight = new B.DirectionalLight('dir', new B.Vector3(-0.42, -1, -0.55), scene);
  dirLight.position = new B.Vector3(9, 17, 11);
  dirLight.intensity = 1.15;
  dirLight.diffuse = new B.Color3(1.0, 0.96, 0.9);
  dirLight.autoUpdateExtends = true;

  const shadowGen = new B.ShadowGenerator(2048, dirLight);
  shadowGen.useBlurExponentialShadowMap = true;
  shadowGen.blurKernel = 28;
  shadowGen.setDarkness(0.42);

  // ---------------- 地面网格（DynamicTexture 手绘） ----------------
  function makeGridTexture() {
    const tex = new B.DynamicTexture('gridTex', { width: 1024, height: 1024 }, scene, false);
    const ctx = tex.getContext();
    const S = 1024;
    ctx.fillStyle = '#0a1226';
    ctx.fillRect(0, 0, S, S);
    // 中心微亮
    const grad = ctx.createRadialGradient(S / 2, S / 2, 60, S / 2, S / 2, S * 0.72);
    grad.addColorStop(0, 'rgba(46,72,140,0.35)');
    grad.addColorStop(1, 'rgba(6,10,22,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    const minor = 51.2, major = 256;
    for (let i = 0; i <= S; i += minor) {
      const isMajor = Math.abs(i / major - Math.round(i / major)) < 0.01;
      ctx.strokeStyle = isMajor ? 'rgba(116,164,255,0.34)' : 'rgba(96,132,214,0.16)';
      ctx.lineWidth = isMajor ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(i + 0.5, 0); ctx.lineTo(i + 0.5, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i + 0.5); ctx.lineTo(S, i + 0.5); ctx.stroke();
    }
    tex.update();
    tex.wrapU = tex.wrapV = B.Texture.WRAP_ADDRESSMODE;
    tex.uScale = 2; tex.vScale = 2;
    return tex;
  }
  const ground = B.MeshBuilder.CreateGround('ground', { width: 48, height: 48, subdivisions: 1 }, scene);
  const groundMat = new B.StandardMaterial('groundMat', scene);
  groundMat.diffuseTexture = makeGridTexture();
  groundMat.specularColor = new B.Color3(0.02, 0.03, 0.06);
  groundMat.specularPower = 16;
  ground.material = groundMat;
  ground.receiveShadows = true;

  // 交互区域边界矩形
  const arenaPts = [
    new B.Vector3(-10.6, 0.05, -5.6), new B.Vector3(10.6, 0.05, -5.6),
    new B.Vector3(10.6, 0.05, 5.6), new B.Vector3(-10.6, 0.05, 5.6),
    new B.Vector3(-10.6, 0.05, -5.6),
  ];
  const arenaLine = B.MeshBuilder.CreateLines('arenaLine', { points: arenaPts }, scene);
  arenaLine.color = new B.Color3(0.30, 0.45, 0.85);
  arenaLine.alpha = 0.55;
  arenaLine.isPickable = false;

  // ---------------- 原始路径（虚线 LineSystem）+ 起终点 ----------------
  const basePath = P.buildBasePath(); // [{x,z}] x:-10..10 z=0
  const dashLines = [];
  const dashLen = 0.55, gapLen = 0.38, cycle = dashLen + gapLen;
  for (let x = P.PATH_X0; x < P.PATH_X1; x += cycle) {
    const x2 = Math.min(x + dashLen, P.PATH_X1);
    dashLines.push([
      new B.Vector3(x, PATH_Y - 0.02, 0),
      new B.Vector3(x2, PATH_Y - 0.02, 0),
    ]);
  }
  const baseLine = B.MeshBuilder.CreateLineSystem('basePathDashes', { lines: dashLines }, scene);
  baseLine.color = new B.Color3(0.42, 0.62, 1.0);
  baseLine.alpha = 0.95;
  baseLine.isPickable = false;

  function makeEndpointPad(x, colorHex) {
    const pad = B.MeshBuilder.CreateCylinder('pad_' + x, { diameter: 1.05, height: 0.1, tessellation: 40 }, scene);
    pad.position.set(x, 0.05, 0);
    const m = new B.StandardMaterial('padMat_' + x, scene);
    const c = B.Color3.FromHexString(colorHex);
    m.diffuseColor = c.scale(0.5);
    m.emissiveColor = c.scale(0.55);
    m.specularColor = new B.Color3(0.2, 0.2, 0.25);
    pad.material = m;
    pad.receiveShadows = true;
    shadowGen.addShadowCaster(pad);
    const ring = B.MeshBuilder.CreateTorus('padRing_' + x, { diameter: 1.28, thickness: 0.07, tessellation: 64 }, scene);
    ring.position.set(x, 0.11, 0);
    const rm = new B.StandardMaterial('padRingMat_' + x, scene);
    rm.emissiveColor = c;
    rm.diffuseColor = c.scale(0.4);
    ring.material = rm;
    ring.isPickable = false;
    return pad;
  }
  makeEndpointPad(P.PATH_X0, '#34d399'); // 起点 绿
  makeEndpointPad(P.PATH_X1, '#ff5d6c'); // 终点 红

  // ---------------- 标签层 ----------------
  const labels = []; // {el, getPos}
  function addTag(className, html, getPos) {
    const el = document.createElement('div');
    el.className = 'tag ' + className;
    el.innerHTML = html;
    labelsRoot.appendChild(el);
    const rec = { el, getPos };
    labels.push(rec);
    return rec;
  }
  addTag('tag-start', '<span class="dot" style="background:#34d399;color:#34d399"></span>起点 A', () => new B.Vector3(P.PATH_X0, 1.05, 0));
  addTag('tag-end', '<span class="dot" style="background:#ff5d6c;color:#ff5d6c"></span>终点 B', () => new B.Vector3(P.PATH_X1, 1.05, 0));

  // ---------------- 障碍球 ----------------
  let obstacleDragging = false;
  const obstacles = PRESET.map((def) => {
    const c = B.Color3.FromHexString(def.color);
    const mesh = B.MeshBuilder.CreateSphere('obs_' + def.id, { diameter: def.r * 2, segments: 40 }, scene);
    mesh.position.set(def.x, def.r, def.z);
    const mat = new B.StandardMaterial('obsMat_' + def.id, scene);
    mat.diffuseColor = c;
    mat.specularColor = new B.Color3(0.35, 0.38, 0.5);
    mat.specularPower = 72;
    mat.emissiveColor = c.scale(0.10);
    mesh.material = mat;
    mesh.metadata = { kind: 'obstacle', id: def.id };
    mesh.isPickable = true;
    shadowGen.addShadowCaster(mesh);

    // Babylon 7 的 CreateTorus 默认即平铺在 XZ 平面（环轴为 Y），无需旋转
    const R = P.exclusionRadius(def.r, HAND_R, P.SAFETY_DELTA);
    const ring = B.MeshBuilder.CreateTorus('safeRing_' + def.id, { diameter: 2 * R, thickness: 0.05, tessellation: 96 }, scene);
    ring.position.set(def.x, 0.05, def.z);
    const ringMat = new B.StandardMaterial('safeRingMat_' + def.id, scene);
    ringMat.emissiveColor = c.scale(0.9);
    ringMat.diffuseColor = c.scale(0.25);
    ringMat.alpha = 0.6;
    ring.material = ringMat;
    ring.isPickable = false;

    const disc = B.MeshBuilder.CreateDisc('safeDisc_' + def.id, { radius: R, tessellation: 72 }, scene);
    disc.rotation.x = -Math.PI / 2; // CreateDisc 默认在 XY 平面，旋转后平铺到 XZ
    disc.position.set(def.x, 0.018, def.z);
    const discMat = new B.StandardMaterial('safeDiscMat_' + def.id, scene);
    discMat.emissiveColor = c;
    discMat.diffuseColor = c;
    discMat.alpha = 0.07;
    discMat.disableLighting = true;
    disc.material = discMat;
    disc.isPickable = false;

    const tag = addTag(
      'tag-obstacle',
      `<span class="dot" style="background:${def.color};color:${def.color}"></span>${def.label}`,
      () => new B.Vector3(o.x, o.r * 2 + 0.62, o.z)
    );

    // HUD 行
    const row = document.createElement('div');
    row.className = 'obs-row';
    row.dataset.id = def.id;
    row.innerHTML =
      `<span class="dot" style="background:${def.color};box-shadow:0 0 8px ${def.color}"></span>` +
      `<span class="name">${def.name}</span>` +
      `<span class="rad">r=${def.r.toFixed(2)}</span>` +
      `<span class="gap">—</span>` +
      `<div class="obs-bar"><i style="background:${def.color}"></i></div>`;
    obsListEl.appendChild(row);
    const gapEl = row.querySelector('.gap');
    const barEl = row.querySelector('.obs-bar i');

    const o = Object.assign({}, def, {
      mesh, ring, disc, tagEl: tag.el, rowEl: row, gapEl, barEl,
      gap: Infinity, centerDist: Infinity, R,
    });
    tag.el.dataset.id = def.id;

    // 拖拽行为：水平面内拖动；关闭行为自带的插值移动，
    // 直接使用事件给出的“射线-拖拽平面交点”放置障碍（几何映射、无滞后）。
    // 库在拖拽开始时自动分离 ArcRotateCamera 控制、结束后自动恢复。
    const drag = new B.PointerDragBehavior({ dragPlaneNormal: B.Vector3.Up() });
    drag.moveAttached = false;
    drag.onDragStartObservable.add(() => {
      obstacleDragging = true;
      canvas.style.cursor = 'grabbing';
      toast('正在拖动 ' + def.name + '，路径实时重规划…');
    });
    drag.onDragObservable.add((ev) => {
      const p = ev.dragPlanePoint; // 射线与 y = r 水平面的交点
      const nx = Math.max(-DRAG_X_LIMIT, Math.min(DRAG_X_LIMIT, p.x));
      const nz = Math.max(-DRAG_Z_LIMIT, Math.min(DRAG_Z_LIMIT, p.z));
      mesh.position.set(nx, def.r, nz);
      o.x = nx; o.z = nz;
      ring.position.set(nx, 0.045, nz);
      disc.position.set(nx, 0.018, nz);
      planDirty = true;
    });
    drag.onDragEndObservable.add(() => {
      obstacleDragging = false;
      canvas.style.cursor = 'grab';
      planDirty = true;
      toast(def.name + ' 位置已更新，路径已重新规划');
    });
    mesh.addBehavior(drag);

    return o;
  });

  // 悬停光标
  scene.onPointerObservable.add((info) => {
    if (info.type !== B.PointerEventTypes.POINTERMOVE) return;
    if (obstacleDragging) return;
    const pick = scene.pick(scene.pointerX, scene.pointerY, (m) => m.metadata && m.metadata.kind === 'obstacle');
    canvas.style.cursor = pick && pick.hit ? 'grab' : 'default';
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------- 手部标记（球）+ 地面投影环 + 光源 ----------------
  const hand = B.MeshBuilder.CreateSphere('handMarker', { diameter: HAND_R * 2, segments: 40 }, scene);
  hand.position.set(P.PATH_X0, HAND_R, 0);
  const handMat = new B.StandardMaterial('handMat', scene);
  handMat.diffuseColor = new B.Color3(1.0, 0.78, 0.22);
  handMat.specularColor = new B.Color3(1, 0.95, 0.8);
  handMat.specularPower = 90;
  handMat.emissiveColor = new B.Color3(0.55, 0.38, 0.05);
  hand.material = handMat;
  hand.metadata = { kind: 'hand' };
  shadowGen.addShadowCaster(hand);

  const handRing = B.MeshBuilder.CreateTorus('handRing', { diameter: HAND_R * 2 + 0.42, thickness: 0.06, tessellation: 72 }, scene);
  handRing.position.set(P.PATH_X0, 0.05, 0);
  const handRingMat = new B.StandardMaterial('handRingMat', scene);
  handRingMat.emissiveColor = new B.Color3(1.0, 0.78, 0.22);
  handRingMat.diffuseColor = new B.Color3(0.6, 0.45, 0.1);
  handRing.material = handRingMat;
  handRing.isPickable = false;

  const handLight = new B.PointLight('handLight', new B.Vector3(P.PATH_X0, HAND_R + 0.7, 0), scene);
  handLight.diffuse = new B.Color3(1.0, 0.82, 0.45);
  handLight.intensity = 0.55;
  handLight.range = 9;

  addTag('tag-hand', '<span class="dot" style="background:#ffc93c;color:#ffc93c"></span>手部标记（球 r=0.38）',
    () => new B.Vector3(hand.position.x, hand.position.y + 0.85, hand.position.z));

  // ---------------- 最近距离测量连线（两球表面最近点之间） ----------------
  const connector = B.MeshBuilder.CreateCylinder('gapConnector', { height: 1, diameter: 0.075, tessellation: 12 }, scene);
  const connMat = new B.StandardMaterial('connMat', scene);
  connMat.emissiveColor = new B.Color3(0.2, 0.9, 0.6);
  connMat.diffuseColor = new B.Color3(0.1, 0.4, 0.28);
  connMat.specularColor = new B.Color3(0, 0, 0);
  connector.material = connMat;
  connector.rotationQuaternion = new B.Quaternion();
  connector.isPickable = false;

  function setCylinderBetween(mesh, a, b) {
    const dir = b.subtract(a);
    const len = dir.length();
    if (len < 1e-4) { mesh.setEnabled(false); return; }
    mesh.setEnabled($('chkConnector').checked);
    mesh.position.copyFrom(a).addInPlace(b).scaleInPlace(0.5);
    const axis = dir.scale(1 / len);
    B.Quaternion.FromUnitVectorsToRef(B.Vector3.Up(), axis, mesh.rotationQuaternion);
    mesh.scaling.set(1, len, 1); // 圆柱高=1，沿 Y 缩放为实际长度
  }

  // ---------------- 路径规划与路径网格 ----------------
  // 初始规划：居中障碍向默认相机一侧（-Z）绕行，保证避让点手部可见
  let plan = P.planOffsetPath(basePath, obstacles.map((o) => ({ id: o.id, x: o.x, z: o.z, r: o.r })), { preferSide: -1 });
  let planDirty = false;
  let planTube = null, planGlow = null;

  const planMat = new B.StandardMaterial('planTubeMat', scene);
  planMat.emissiveColor = new B.Color3(0.22, 0.92, 1.0);
  planMat.diffuseColor = new B.Color3(0.05, 0.35, 0.42);
  planMat.specularColor = new B.Color3(0.6, 0.9, 1.0);
  planMat.specularPower = 60;

  const glowMat = new B.StandardMaterial('planGlowMat', scene);
  glowMat.emissiveColor = new B.Color3(0.15, 0.85, 1.0);
  glowMat.diffuseColor = new B.Color3(0, 0, 0);
  glowMat.alpha = 0.15;
  glowMat.disableLighting = true;
  glowMat.backFaceCulling = false;

  function rebuildPlanTubes() {
    const vecs = plan.points.map((p) => new B.Vector3(p.x, PATH_Y + 0.02, p.z));
    if (planTube) { planTube.dispose(); planGlow.dispose(); }
    planGlow = B.MeshBuilder.CreateTube('planPathGlow', { path: vecs, radius: 0.21, tessellation: 12, cap: B.Mesh.CAP_ALL }, scene);
    planGlow.material = glowMat;
    planGlow.isPickable = false;
    planTube = B.MeshBuilder.CreateTube('planPathTube', { path: vecs, radius: 0.075, tessellation: 14, cap: B.Mesh.CAP_ALL }, scene);
    planTube.material = planMat;
    planTube.isPickable = false;
    applyLayerVisibility();
  }

  function replan() {
    // preferSide=-1：居中障碍向默认相机一侧（-Z，屏幕下方/前景）绕，
    // 保证手部在最近避让点位于障碍球前方、不被遮挡，便于观察绕行动作。
    plan = P.planOffsetPath(basePath, obstacles.map((o) => ({ id: o.id, x: o.x, z: o.z, r: o.r })), { preferSide: -1 });
    rebuildPlanTubes();
    updateLengthUI();
  }

  function activePath() {
    return state.mode === 'avoid'
      ? { points: plan.points, cum: plan.cum, length: plan.length }
      : { points: basePath, cum: P.cumulativeLengths(basePath), length: P.polylineLength(basePath) };
  }

  function updateLengthUI() {
    const L0 = plan.baseLength;
    const L1 = plan.length;
    const dL = L1 - L0;
    const pct = (dL / L0) * 100;
    lenBaseEl.textContent = L0.toFixed(2);
    lenPlanEl.textContent = L1.toFixed(2);
    lenDeltaEl.textContent = `+${dL.toFixed(2)} m（${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%）`;
    barBaseNum.textContent = L0.toFixed(2);
    barPlanNum.textContent = L1.toFixed(2);
    const maxL = Math.max(L0, L1) * 1.06;
    barBase.style.width = (L0 / maxL * 100).toFixed(1) + '%';
    barPlan.style.width = (L1 / maxL * 100).toFixed(1) + '%';
  }

  rebuildPlanTubes();
  updateLengthUI();

  // ---------------- 标签投影 ----------------
  const projVec = new B.Vector3();
  function updateLabels() {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const show = $('chkLabels').checked;
    labelsRoot.style.display = show ? '' : 'none';
    if (!show) return;
    for (const rec of labels) {
      const pos = rec.getPos();
      B.Vector3.ProjectToRef(pos, B.Matrix.Identity(), scene.getTransformMatrix(), camera.viewport, projVec);
      const behind = projVec.z < -0.25 || projVec.z > 1.25;
      const x = projVec.x * cw;
      const y = projVec.y * ch;
      if (behind || x < -120 || x > cw + 120 || y < -60 || y > ch + 60) {
        rec.el.style.opacity = '0';
      } else {
        rec.el.style.opacity = '1';
        rec.el.style.left = x.toFixed(1) + 'px';
        rec.el.style.top = y.toFixed(1) + 'px';
      }
    }
  }

  // ---------------- 距离历史火花图 ----------------
  const history = [];
  const HIST_MAX = 150; // 约 15s（10Hz）
  let sparkAcc = 0;
  function drawSpark(latestGap) {
    const W = spark.width, H = spark.height;
    sparkCtx.clearRect(0, 0, W, H);
    const gMin = -0.9, gMax = 1.7;
    const padT = 10, padB = 10;
    const yOf = (g) => H - padB - ((Math.max(gMin, Math.min(gMax, g)) - gMin) / (gMax - gMin)) * (H - padT - padB);
    // 碰撞零界线
    const y0 = yOf(0);
    sparkCtx.setLineDash([6, 6]);
    sparkCtx.strokeStyle = 'rgba(255,93,108,0.7)';
    sparkCtx.lineWidth = 2;
    sparkCtx.beginPath(); sparkCtx.moveTo(0, y0); sparkCtx.lineTo(W, y0); sparkCtx.stroke();
    // 警戒阈值
    const yw = yOf(WARN_GAP);
    sparkCtx.strokeStyle = 'rgba(251,191,36,0.35)';
    sparkCtx.lineWidth = 1.5;
    sparkCtx.beginPath(); sparkCtx.moveTo(0, yw); sparkCtx.lineTo(W, yw); sparkCtx.stroke();
    sparkCtx.setLineDash([]);
    if (history.length < 2) return;
    // 右锚定滚动：最新样本始终在右缘，历史向左排列，满 HIST_MAX 后滚动
    const X0 = 8, X1 = W - 8;
    const n = history.length;
    const xOf = (i) => X1 - ((n - 1 - i) / (HIST_MAX - 1)) * (X1 - X0);
    const col = state.hudState === 'collide' ? '#ff5d6c' : state.hudState === 'warn' ? '#fbbf24' : '#3ee6ff';
    // 填充
    sparkCtx.beginPath();
    sparkCtx.moveTo(xOf(0), H);
    history.forEach((g, i) => sparkCtx.lineTo(xOf(i), yOf(g)));
    sparkCtx.lineTo(xOf(history.length - 1), H);
    sparkCtx.closePath();
    const fg = sparkCtx.createLinearGradient(0, 0, 0, H);
    fg.addColorStop(0, col + '55');
    fg.addColorStop(1, col + '00');
    sparkCtx.fillStyle = fg;
    sparkCtx.fill();
    // 折线
    sparkCtx.beginPath();
    history.forEach((g, i) => { const x = xOf(i), y = yOf(g); i ? sparkCtx.lineTo(x, y) : sparkCtx.moveTo(x, y); });
    sparkCtx.strokeStyle = col;
    sparkCtx.lineWidth = 3;
    sparkCtx.lineJoin = 'round';
    sparkCtx.stroke();
    // 当前点
    const lx = xOf(history.length - 1), ly = yOf(latestGap);
    sparkCtx.beginPath(); sparkCtx.arc(lx, ly, 5, 0, Math.PI * 2);
    sparkCtx.fillStyle = '#fff'; sparkCtx.fill();
    sparkCtx.beginPath(); sparkCtx.arc(lx, ly, 8, 0, Math.PI * 2);
    sparkCtx.strokeStyle = col; sparkCtx.lineWidth = 2; sparkCtx.stroke();
  }

  // ---------------- HUD 同步 ----------------
  let nearest = null;
  function updateReadouts(dt, timeSec) {
    const path = activePath();
    const hp = P.pointAtDistance(path.points, path.cum, state.dist);
    hand.position.set(hp.x, HAND_R, hp.z);
    handRing.position.set(hp.x, 0.05, hp.z);
    handLight.position.set(hp.x, HAND_R + 0.7, hp.z);
    const pulse = 1 + 0.07 * Math.sin(timeSec * 4.2);
    handRing.scaling.x = pulse; // 环已平铺 XZ，在环面 X/Z 两轴脉冲
    handRing.scaling.z = pulse;

    // 各障碍几何距离
    nearest = null;
    for (const o of obstacles) {
      const r = P.sphereClearance(hp, o, HAND_R);
      o.gap = r.gap;
      o.centerDist = r.centerDist;
      if (!nearest || r.gap < nearest.gap) nearest = { o, gap: r.gap, centerDist: r.centerDist };

      // 行读数
      const g = o.gap;
      o.gapEl.textContent = (g < 0 ? '' : '') + g.toFixed(2);
      const cls = g <= 0 ? 'collide' : g < WARN_GAP ? 'warn' : 'safe';
      const col = cls === 'collide' ? '#ff5d6c' : cls === 'warn' ? '#fbbf24' : o.color;
      o.gapEl.style.color = cls === 'collide' ? '#ff8a94' : cls === 'warn' ? '#fcd34d' : '#7ef0c0';
      const pct = Math.max(0, Math.min(100, (g / 2.0) * 100));
      o.barEl.style.width = pct.toFixed(1) + '%';
      o.barEl.style.background = col;
      o.rowEl.classList.toggle('nearest', nearest && nearest.o.id === o.id);
      o.tagEl.classList.toggle('is-nearest', nearest && nearest.o.id === o.id);
    }

    // 主读数状态
    const ng = nearest.gap;
    state.hudState = ng <= 0 ? 'collide' : ng < WARN_GAP ? 'warn' : 'safe';
    gapHero.dataset.state = state.hudState;
    gapVal.textContent = ng.toFixed(2);
    gapStatusTxt.textContent = state.hudState === 'collide' ? '碰撞 · gap≤0'
      : state.hudState === 'warn' ? '接近 · 注意避让' : '安全 · 距离充足';
    nearestName.textContent = nearest.o.name;
    centerDistVal.textContent = nearest.centerDist.toFixed(2);
    modeNote.textContent = state.mode === 'raw' ? '｜当前：原始路径（不偏移）' : '｜当前：实时偏移路径';

    // 测量连线：两球表面最近点
    const H = hand.position;
    const O = nearest.o.mesh.position;
    const d = Math.max(1e-6, B.Vector3.Distance(H, O));
    const ux = (O.x - H.x) / d, uy = (O.y - H.y) / d, uz = (O.z - H.z) / d;
    const surfA = new B.Vector3(H.x + ux * HAND_R, H.y + uy * HAND_R, H.z + uz * HAND_R);
    const surfB = new B.Vector3(O.x - ux * nearest.o.r, O.y - uy * nearest.o.r, O.z - uz * nearest.o.r);
    setCylinderBetween(connector, surfA, surfB);
    const connCol = state.hudState === 'collide' ? new B.Color3(1, 0.36, 0.42)
      : state.hudState === 'warn' ? new B.Color3(0.98, 0.75, 0.22)
      : new B.Color3(0.2, 0.9, 0.6);
    connMat.emissiveColor = connCol;

    // 火花图采样（10Hz）
    sparkAcc += dt;
    if (sparkAcc >= 0.1) {
      sparkAcc = 0;
      history.push(ng);
      if (history.length > HIST_MAX) history.shift();
      drawSpark(ng);
    }
  }

  // ---------------- 图层可见性 ----------------
  function applyLayerVisibility() {
    baseLine.setEnabled($('chkBase').checked);
    const ringsOn = $('chkRings').checked;
    for (const o of obstacles) { o.ring.setEnabled(ringsOn); o.disc.setEnabled(ringsOn); }
    connector.setEnabled($('chkConnector').checked);
    scene.shadowsEnabled = $('chkShadow').checked;
  }

  // ---------------- UI 事件 ----------------
  function setPlaying(p) {
    state.playing = p;
    playIco.textContent = p ? '⏸' : '▶';
    playTxt.textContent = p ? '暂停' : '播放';
    playBtn.classList.toggle('primary', p);
  }
  playBtn.addEventListener('click', () => setPlaying(!state.playing));
  $('resetMotionBtn').addEventListener('click', () => {
    state.dist = 0; state.dir = 1; setPlaying(true); toast('手部标记已回到起点');
  });
  $('resetLayoutBtn').addEventListener('click', resetLayout);
  $('resetCamBtn').addEventListener('click', () => { frameCamera(); toast('视角已复位'); });

  speedRange.addEventListener('input', () => {
    state.speed = parseFloat(speedRange.value);
    speedVal.textContent = state.speed.toFixed(1) + ' m/s';
    const pct = ((state.speed - 0.6) / (5 - 0.6)) * 100;
    speedRange.style.setProperty('--fill', pct + '%');
  });
  speedRange.addEventListener('change', () => speedRange.blur());
  speedRange.style.setProperty('--fill', '36.4%');

  document.querySelectorAll('.seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.mode;
      document.querySelectorAll('.seg button').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      toast(state.mode === 'raw' ? '已切换到原始直线路径：可观察与正中障碍的碰撞' : '已切换到实时避让偏移路径');
    });
  });

  ['chkBase', 'chkPlan', 'chkRings', 'chkConnector', 'chkLabels', 'chkShadow'].forEach((id) => {
    $(id).addEventListener('change', applyLayerVisibility);
  });
  // 偏移路径开关（管 + 光晕）
  $('chkPlan').addEventListener('change', () => {
    const on = $('chkPlan').checked;
    if (planTube) planTube.setEnabled(on);
    if (planGlow) planGlow.setEnabled(on);
  });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'Space') {
      if (tag === 'BUTTON') return; // 让按钮自身的空格点击生效，避免双触发
      e.preventDefault(); setPlaying(!state.playing);
    } else if (e.key === 'r' || e.key === 'R') {
      state.dist = 0; state.dir = 1; setPlaying(true);
    } else if (e.key === 'l' || e.key === 'L') {
      resetLayout();
    }
  });

  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  function resetLayout() {
    PRESET.forEach((def, i) => {
      const o = obstacles[i];
      o.x = def.x; o.z = def.z; o.r = def.r;
      o.mesh.position.set(def.x, def.r, def.z);
      o.ring.position.set(def.x, 0.05, def.z);
      o.disc.position.set(def.x, 0.018, def.z);
    });
    state.dist = 0; state.dir = 1; setPlaying(true);
    planDirty = true;
    toast('已恢复预置布局：障碍 1 正好挡在路径中点');
  }

  window.addEventListener('resize', () => engine.resize());

  // ---------------- 主循环 ----------------
  let lastT = performance.now();
  let firstFrame = true;
  engine.runRenderLoop(() => {
    const now = performance.now();
    let dt = (now - lastT) / 1000;
    lastT = now;
    dt = Math.min(dt, 0.05);
    const timeSec = now / 1000;

    if (planDirty) { planDirty = false; replan(); }

    if (state.playing) {
      const L = activePath().length;
      state.dist += state.dir * state.speed * dt;
      if (state.dist >= L) { state.dist = L; state.dir = -1; }
      else if (state.dist <= 0) { state.dist = 0; state.dir = 1; }
    }

    updateReadouts(dt, timeSec);
    updateLabels();
    scene.render();

    if (firstFrame) {
      firstFrame = false;
      setTimeout(() => loadingEl.classList.add('hide'), 250);
    }
  });

  // ---------------- 调试 / 无头验证钩子 ----------------
  window.App = {
    B, scene, camera, engine, state, obstacles,
    getPlan: () => plan,
    activePath,
    replan,
    resetLayout,
    frameCamera,
    setMode(m) {
      state.mode = m;
      document.querySelectorAll('.seg button').forEach((b) => {
        const on = b.dataset.mode === m;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    },
    seek(s) { state.dist = s; },
    screenOfWorld(x, z, y = 0.1) {
      const p = B.Vector3.Project(new B.Vector3(x, y, z), B.Matrix.Identity(), scene.getTransformMatrix(), camera.viewport);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + p.x * r.width, y: r.top + p.y * r.height, z: p.z };
    },
    screenOfObstacle(id) {
      const o = obstacles.find((q) => q.id === id);
      return this.screenOfWorld(o.x, o.z, o.r);
    },
    snapshot() {
      return {
        mode: state.mode, playing: state.playing, speed: state.speed,
        dist: +state.dist.toFixed(3), dir: state.dir, hudState: state.hudState,
        planLength: +plan.length.toFixed(3), baseLength: +plan.baseLength.toFixed(3),
        minGap: nearest ? +nearest.gap.toFixed(3) : null,
        nearestId: nearest ? nearest.o.id : null,
        hand: { x: +hand.position.x.toFixed(3), y: +hand.position.y.toFixed(3), z: +hand.position.z.toFixed(3) },
        obstacles: obstacles.map((o) => ({ id: o.id, x: +o.x.toFixed(2), z: +o.z.toFixed(2), r: o.r, gap: +o.gap.toFixed(3) })),
      };
    },
  };
})();
