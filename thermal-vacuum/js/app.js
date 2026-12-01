/*
 * app.js — Babylon.js 场景、交互、云图与 UI 编排
 * 几何/热工计算全部来自 thermal.js(TVThermal),本文件只负责渲染与事件。
 */
(function () {
  'use strict';
  const TV = window.TVThermal;
  const { SPEC, CAGE, FIELD, DEG } = TV;

  /* ================= 状态 ================= */
  const state = {
    power: new Array(CAGE.ZONES).fill(0),
    alpha: 0.85, eps: 0.85, tenvC: 20,
    rot: 0,
    selected: null,          // { localP:[x,y,z], localN:[...], mesh:'side'|'cap', theta, y }
    field: null,
    colorMode: 'q',          // 'q' 热流 | 'T' 温度
    autoRange: true,
    showRays: false,
    presetName: '自定义'
  };
  // 预置工况(功率 W)
  const PRESET_A = (() => { const p = new Array(CAGE.ZONES).fill(0); p[0] = 1800; return p; })();
  const PRESET_B = (() => { const p = new Array(CAGE.ZONES).fill(0); [0, 2, 4, 6].forEach(i => p[i] = 1400); return p; })();

  /* ================= Babylon 引擎与场景 ================= */
  const canvas = document.getElementById('renderCanvas');
  const engine = new BABYLON.Engine(canvas, true, { stencil: true, disableWebGL2Support: false });
  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0.055, 0.07, 0.095, 1);

  // Babylon ArcRotateCamera: pos=(r·cosα·cosβ, r·sinβ, r·sinα·cosβ),水平侧视 β=90°;
  // α=+90° 时相机位于 +Z,正对 0 号分区中心(热工 φ=0,通电工况的热面一侧)。
  const camera = new BABYLON.ArcRotateCamera('cam', Math.PI / 2, Math.PI / 2, 6.2,
    new BABYLON.Vector3(0, 0, 0), scene);
  camera.attachControl(canvas, true);
  camera.lowerRadiusLimit = 2.6; camera.upperRadiusLimit = 14;
  camera.upperBetaLimit = Math.PI * 0.92; camera.lowerBetaLimit = Math.PI * 0.08;
  camera.wheelDeltaPercentage = 0.015;

  const hemi = new BABYLON.HemisphericLight('hemi', new BABYLON.Vector3(0, 1, 0), scene);
  hemi.intensity = 0.55;
  const dir = new BABYLON.DirectionalLight('dir', new BABYLON.Vector3(-0.6, -0.8, -0.5), scene);
  dir.intensity = 0.7;

  // 统一热工世界节点:其下所有网格直接使用 thermal.js 的坐标约定
  // (方位 φ: x=r·sinφ, z=r·cosφ)。需要整体换观察方位时只改这一个节点。
  const worldRoot = new BABYLON.TransformNode('worldRoot', scene);

  /* ================= 试件(可旋转,挂在 pivot 节点下) =================
   * 试件顶点在 specimenRoot 局部空间即热工坐标 (x=r·sinθ, z=r·cosθ);
   * 拾取时把命中点逆变换回该局部空间,得到的就是 thermal.js 需要的坐标。
   */
  const specimenRoot = new BABYLON.TransformNode('specimenRoot', scene);
  specimenRoot.parent = worldRoot;

  const cylMat = new BABYLON.StandardMaterial('cylMat', scene);
  cylMat.specularColor = new BABYLON.Color3(0.15, 0.15, 0.15);
  // 顶点色云图:关闭光照,让顶点色直接作为最终颜色,保证云图清晰可辨
  cylMat.disableLighting = true;
  cylMat.emissiveColor = new BABYLON.Color3(1, 1, 1);
  cylMat.backFaceCulling = false;   // 双面渲染兜底,配合显式法线

  // 自定义圆柱:顶点严格按热工约定生成 (x=r·sinθ, y, z=r·cosθ),
  // 与 FIELD 网格 (NTH×NY) 一一对应,云图逐顶点着色无歧义。
  function buildSpecimenCylinder() {
    const nth = FIELD.NTH, ny = FIELD.NY;
    const positions = [], indices = [], uvs = [];
    for (let j = 0; j <= nth; j++) {
      const theta = (j / nth) * 2 * Math.PI;
      const sx = Math.sin(theta), cz = Math.cos(theta);
      for (let k = 0; k <= ny; k++) {
        const y = -SPEC.H / 2 + (k / ny) * SPEC.H;
        positions.push(SPEC.R * sx, y, SPEC.R * cz);
        uvs.push(j / nth, k / ny);
      }
    }
    const row = ny + 1;
    for (let j = 0; j < nth; j++) {
      for (let k = 0; k < ny; k++) {
        const a = j * row + k, b = (j + 1) * row + k, c = b + 1, d = a + 1;
        // 向外法线绕序(θ 沿 +x→-z 递增,需反向于默认四边形绕序)
        indices.push(a, d, b, b, d, c);
      }
    }
    const normals = [];
    BABYLON.VertexData.ComputeNormals(positions, indices, normals);
    const custom = new BABYLON.Mesh('cyl', scene);
    const vd = new BABYLON.VertexData();
    vd.positions = positions; vd.indices = indices; vd.uvs = uvs; vd.normals = normals;
    vd.applyToMesh(custom);
    custom.parent = specimenRoot;
    custom.isPickable = true;
    custom.metadata = { kind: 'specimen' };
    custom.material = cylMat;
    return custom;
  }
  const cyl = buildSpecimenCylinder();

  // 上下端面(圆盘,热工坐标;仅用于拾取与着色,几何上贴合圆柱)
  const capMat = new BABYLON.StandardMaterial('capMat', scene);
  capMat.disableLighting = true;
  function buildCap(top) {
    const nth = FIELD.NTH, nr = 8;
    const yv = top ? SPEC.H / 2 : -SPEC.H / 2;
    const positions = [0, yv, 0], indices = [], uvs = [0.5, 0.5];
    for (let ir = 1; ir <= nr; ir++) {
      const r = SPEC.R * ir / nr;
      for (let j = 0; j < nth; j++) {
        const theta = (j / nth) * 2 * Math.PI;
        positions.push(r * Math.sin(theta), yv, r * Math.cos(theta));
        uvs.push(0.5 + 0.5 * (r / SPEC.R) * Math.sin(theta), 0.5 + 0.5 * (r / SPEC.R) * Math.cos(theta));
      }
    }
    for (let j = 0; j < nth; j++) {
      const j2 = (j + 1) % nth;
      if (top) indices.push(0, 1 + j2, 1 + j);
      else indices.push(0, 1 + j, 1 + j2);
    }
    for (let ir = 1; ir < nr; ir++) {
      const r0 = 1 + (ir - 1) * nth, r1 = 1 + ir * nth;
      for (let j = 0; j < nth; j++) {
        const j2 = (j + 1) % nth;
        const a = r0 + j, b = r0 + j2, c = r1 + j, d = r1 + j2;
        if (top) indices.push(a, b, d, a, d, c);
        else indices.push(a, d, b, a, c, d);
      }
    }
    const capNormals = [];
    BABYLON.VertexData.ComputeNormals(positions, indices, capNormals);
    const m = new BABYLON.Mesh(top ? 'capTop' : 'capBot', scene);
    const vd = new BABYLON.VertexData();
    vd.positions = positions; vd.indices = indices; vd.uvs = uvs; vd.normals = capNormals;
    vd.applyToMesh(m);
    m.parent = specimenRoot;
    m.isPickable = true;
    m.metadata = { kind: 'specimen', cap: top ? 1 : -1 };
    m.material = capMat;
    return m;
  }
  buildCap(true); buildCap(false);

  // 试件表面场网格可视化用的顶点色缓冲(柱面)
  let cylColorBuffer = null;
  function ensureCylinderColors() {
    const mesh = cyl;
    const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const count = positions.length / 3;
    const colors = new Float32Array(count * 4);
    // 关键:updatable=true,否则后续 updateVerticesData 会静默失败
    mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors, true, false);
    mesh.useVertexColors = true;
    // 顶点色经自发光通道输出,不受光照影响;漫反射置黑避免重复调制
    cylMat.disableLighting = true;
    cylMat.emissiveColor = new BABYLON.Color3(1, 1, 1);
    cylMat.diffuseColor = new BABYLON.Color3(0, 0, 0);
    cylColorBuffer = colors;
  }

  /* ================= 加热笼分区(自定义弧形面片,热工坐标) ================= */
  const zoneMeshes = [];
  const zoneMats = [];
  function buildCagePanel(i) {
    const nArc = 16, nH = 4;
    const pc = TV.zoneCenter(i);
    const positions = [], indices = [], uvs = [];
    for (let ja = 0; ja <= nArc; ja++) {
      const phi = pc - CAGE.PANEL_HALF_SPAN + (ja / nArc) * 2 * CAGE.PANEL_HALF_SPAN;
      const sx = Math.sin(phi), cz = Math.cos(phi);
      for (let kh = 0; kh <= nH; kh++) {
        const y = -CAGE.H / 2 + (kh / nH) * CAGE.H;
        positions.push(CAGE.R * sx, y, CAGE.R * cz);
        uvs.push(ja / nArc, kh / nH);
      }
    }
    const row = nH + 1;
    for (let ja = 0; ja < nArc; ja++) {
      for (let kh = 0; kh < nH; kh++) {
        const a = ja * row + kh, b = (ja + 1) * row + kh, c = b + 1, d = a + 1;
        // 双面渲染,两组绕序都写入
        indices.push(a, b, d, b, c, d);
        indices.push(a, d, b, b, d, c);
      }
    }
    const m = new BABYLON.Mesh('zone' + i, scene);
    const vd = new BABYLON.VertexData();
    vd.positions = positions; vd.indices = indices; vd.uvs = uvs;
    vd.applyToMesh(m);
    m.parent = worldRoot;
    m.isPickable = false;
    const mat = new BABYLON.StandardMaterial('zoneMat' + i, scene);
    mat.diffuseColor = new BABYLON.Color3(0.18, 0.19, 0.22);
    mat.emissiveColor = new BABYLON.Color3(0.05, 0.02, 0.0);
    mat.alpha = 0.22;                 // 高透明,避免多层叠加糊住内部云图
    mat.backFaceCulling = false;
    m.material = mat;
    zoneMeshes.push(m);
    zoneMats.push(mat);
  }
  function buildCage() { for (let i = 0; i < CAGE.ZONES; i++) buildCagePanel(i); }
  buildCage();

  /* ================= 遮挡结构(与 thermal.js 同源) ================= */
  const frameMat = new BABYLON.StandardMaterial('frameMat', scene);
  frameMat.diffuseColor = new BABYLON.Color3(0.45, 0.48, 0.52);
  frameMat.emissiveColor = new BABYLON.Color3(0.08, 0.09, 0.1);
  const boxMat = new BABYLON.StandardMaterial('boxMat', scene);
  boxMat.diffuseColor = new BABYLON.Color3(0.35, 0.3, 0.28);
  boxMat.emissiveColor = new BABYLON.Color3(0.07, 0.05, 0.04);

  function buildFrameMeshes() {
    TV.OCCLUDERS.forEach((occ, idx) => {
      if (occ[0] === 0) {
        const [, bx, by, bz, ax, ay, az, r, len] = occ;
        const m = BABYLON.MeshBuilder.CreateCylinder('occ' + idx, {
          height: len, diameter: r * 2, tessellation: 10
        }, scene);
        const dirV = new BABYLON.Vector3(ax, ay, az);
        m.rotationQuaternion = BABYLON.Quaternion.FromUnitVectorsToRef(
          BABYLON.Axis.Y, dirV, new BABYLON.Quaternion());
        m.position = new BABYLON.Vector3(bx + ax * len / 2, by + ay * len / 2, bz + az * len / 2);
        m.parent = worldRoot;
        m.material = frameMat;
        m.isPickable = false;
      } else {
        const mn = new BABYLON.Vector3(occ[1], occ[2], occ[3]);
        const mx = new BABYLON.Vector3(occ[4], occ[5], occ[6]);
        const size = mx.subtract(mn);
        const m = BABYLON.MeshBuilder.CreateBox('box' + idx, {
          width: size.x, height: size.y, depth: size.z
        }, scene);
        m.position = mn.add(mx).scale(0.5);
        m.parent = worldRoot;
        m.material = boxMat;
        m.isPickable = false;
      }
    });
  }
  buildFrameMeshes();

  // 真空舱壁(半透明外壳,提示试验空间)
  const chamber = BABYLON.MeshBuilder.CreateCylinder('chamber', {
    height: 4.2, diameter: 5.2, tessellation: 64,
    sideOrientation: BABYLON.Mesh.BACKSIDE
  }, scene);
  const chamberMat = new BABYLON.StandardMaterial('chamberMat', scene);
  chamberMat.diffuseColor = new BABYLON.Color3(0.12, 0.16, 0.22);
  chamberMat.emissiveColor = new BABYLON.Color3(0.03, 0.05, 0.08);
  chamberMat.alpha = 0.12;
  chamber.material = chamberMat;
  chamber.isPickable = false;
  chamber.parent = worldRoot;

  /* ================= 选定点标记与判定射线 ================= */
  const marker = BABYLON.MeshBuilder.CreateSphere('marker', { diameter: 0.07 }, scene);
  const markerMat = new BABYLON.StandardMaterial('markerMat', scene);
  markerMat.emissiveColor = new BABYLON.Color3(0.2, 0.9, 1);
  markerMat.diffuseColor = new BABYLON.Color3(0, 0, 0);
  marker.material = markerMat;
  marker.isPickable = false; marker.visibility = 0;
  marker.parent = worldRoot;

  let rayGroup = null;
  const rayMatGreen = new BABYLON.StandardMaterial('rayGreen', scene);
  rayMatGreen.emissiveColor = new BABYLON.Color3(0.2, 1, 0.45);
  rayMatGreen.disableLighting = true;
  const rayMatRed = new BABYLON.StandardMaterial('rayRed', scene);
  rayMatRed.emissiveColor = new BABYLON.Color3(1, 0.25, 0.2);
  rayMatRed.disableLighting = true;

  function clearRays() {
    if (rayGroup) { rayGroup.dispose(); rayGroup = null; }
  }

  // 在两点之间放一根细圆柱(热工世界坐标),遮挡红、通透绿
  function rayCylinderBetween(a, b, mat) {
    const va = new BABYLON.Vector3(a[0], a[1], a[2]);
    const vb = new BABYLON.Vector3(b[0], b[1], b[2]);
    const dir = vb.subtract(va);
    const len = dir.length();
    const m = BABYLON.MeshBuilder.CreateCylinder('ray', {
      height: len, diameter: 0.012, tessellation: 6
    }, scene);
    m.position = va.add(vb).scale(0.5);
    m.rotationQuaternion = BABYLON.Quaternion.FromUnitVectorsToRef(
      BABYLON.Axis.Y, dir.normalize(), new BABYLON.Quaternion());
    m.material = mat; m.isPickable = false;
    m.parent = rayGroup;
  }

  function showJudgementRays(localP, localN, result) {
    clearRays();
    if (!state.showRays) return;
    rayGroup = new BABYLON.TransformNode('rayGroup', scene);
    rayGroup.parent = worldRoot;
    const pg = result.globalP;
    const nPhi = 6, nY = 4;
    for (let i = 0; i < CAGE.ZONES; i++) {
      if (state.power[i] <= 0) continue;
      const pc = TV.zoneCenter(i);
      const dPhi = (2 * CAGE.PANEL_HALF_SPAN) / nPhi;
      for (let ip = 0; ip < nPhi; ip += 2) {
        const phi = pc - CAGE.PANEL_HALF_SPAN + (ip + 0.5) * dPhi;
        const hx = CAGE.R * Math.sin(phi), hz = CAGE.R * Math.cos(phi);
        for (let iy = 0; iy < nY; iy += 3) {
          const hy = -CAGE.H / 2 + (iy + 0.5) * (CAGE.H / nY);
          const s = [hx - pg[0], hy - pg[1], hz - pg[2]];
          const blocked = TV.isBlocked(pg[0], pg[1], pg[2], s[0], s[1], s[2]);
          rayCylinderBetween(pg, [hx, hy, hz], blocked ? rayMatRed : rayMatGreen);
        }
      }
    }
  }

  /* ================= 云图着色 ================= */
  let colorRange = { min: 0, max: 1 };
  function recalcRange() {
    if (!state.field) return;
    if (state.autoRange) {
      const vals = state.colorMode === 'q' ? [state.field.qmin, state.field.qmax]
        : [state.field.Tmin - 273.15, state.field.Tmax - 273.15];
      colorRange.min = vals[0]; colorRange.max = Math.max(vals[1], vals[0] + 1e-6);
    }
  }
  const tmpColor = [0, 0, 0];
  function valueAt(j, k) {
    const idx = j * FIELD.NY + k;
    return state.colorMode === 'q' ? state.field.q[idx] : state.field.T[idx] - 273.15;
  }
  function paintCylinder() {
    if (!cylColorBuffer || !state.field) return;
    recalcRange();
    const mesh = cyl;
    const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    // 圆柱局部坐标 -> 场网格 (theta, y) 双线性邻近着色
    for (let v = 0; v < positions.length / 3; v++) {
      const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
      let theta = Math.atan2(x, z);
      if (theta < 0) theta += 2 * Math.PI;
      const j = Math.round(theta / (2 * Math.PI) * FIELD.NTH) % FIELD.NTH;
      const yNorm = (y + SPEC.H / 2) / SPEC.H;
      const k = Math.max(0, Math.min(FIELD.NY - 1, Math.round(yNorm * FIELD.NY - 0.5)));
      const val = valueAt(j, k);
      const t = (val - colorRange.min) / (colorRange.max - colorRange.min);
      TV.rampColor(t, tmpColor);
      cylColorBuffer[v * 4] = tmpColor[0];
      cylColorBuffer[v * 4 + 1] = tmpColor[1];
      cylColorBuffer[v * 4 + 2] = tmpColor[2];
      cylColorBuffer[v * 4 + 3] = 1;
    }
    mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind, cylColorBuffer);
  }
  function paintCaps() {
    if (!state.field) return;
    // 端面用对应 cap 代表值单色
    for (const top of [true, false]) {
      const cap = scene.getMeshByName(top ? 'capTop' : 'capBot');
      const val = top ? state.field.caps[0] : state.field.caps[1];
      const t = ((state.colorMode === 'q' ? val.q : val.T - 273.15) - colorRange.min)
        / (colorRange.max - colorRange.min);
      TV.rampColor(t, tmpColor);
      cap.material.emissiveColor = new BABYLON.Color3(tmpColor[0], tmpColor[1], tmpColor[2]);
    }
  }
  function paintCage() {
    for (let i = 0; i < CAGE.ZONES; i++) {
      const frac = state.power[i] / CAGE.PMAX;
      // 通电分区:黑橙 -> 亮橙黄;断电:冷灰
      zoneMats[i].emissiveColor = new BABYLON.Color3(0.15 + 0.85 * frac, 0.05 + 0.55 * frac, 0.02 * (1 - frac));
      zoneMats[i].diffuseColor = new BABYLON.Color3(0.2 + 0.5 * frac, 0.18 + 0.3 * frac, 0.15);
    }
  }

  /* ================= 二维展开云图 + 色标 ================= */
  const unfold = document.getElementById('unfoldCanvas');
  const uctx = unfold.getContext('2d');
  const barCv = document.getElementById('barCanvas');
  const bctx = barCv.getContext('2d');
  function drawUnfold() {
    const W = unfold.width, H = unfold.height;
    uctx.clearRect(0, 0, W, H);
    if (!state.field) { uctx.fillStyle = '#222'; uctx.fillRect(0, 0, W, H); return; }
    recalcRange();
    const cw = W / FIELD.NTH, ch = H / FIELD.NY;
    for (let j = 0; j < FIELD.NTH; j++) {
      for (let k = 0; k < FIELD.NY; k++) {
        const val = valueAt(j, k);
        const t = (val - colorRange.min) / (colorRange.max - colorRange.min);
        TV.rampColor(t, tmpColor);
        uctx.fillStyle = `rgb(${tmpColor[0] * 255 | 0},${tmpColor[1] * 255 | 0},${tmpColor[2] * 255 | 0})`;
        // 展开图纵轴:上=y 正
        uctx.fillRect(j * cw, H - (k + 1) * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
    // 选定点在展开图上的十字标记
    if (state.selected && state.selected.mesh === 'side') {
      const jx = (state.selected.theta / (2 * Math.PI)) * W;
      const ky = (1 - (state.selected.y + SPEC.H / 2) / SPEC.H) * H;
      uctx.strokeStyle = '#fff'; uctx.lineWidth = 1.5;
      uctx.beginPath();
      uctx.moveTo(jx - 7, ky); uctx.lineTo(jx + 7, ky);
      uctx.moveTo(jx, ky - 7); uctx.lineTo(jx, ky + 7);
      uctx.stroke();
    }
    // 轴标注
    uctx.fillStyle = 'rgba(255,255,255,.75)'; uctx.font = '10px sans-serif';
    uctx.fillText('θ=0°', 4, H - 4);
    uctx.fillText('θ=360°', W - 42, H - 4);
    uctx.save(); uctx.translate(8, 14); uctx.fillText('y=+1.2m', 0, 0); uctx.restore();
    drawColorBar();
  }
  function drawColorBar() {
    const W = barCv.width, H = barCv.height;
    bctx.clearRect(0, 0, W, H);
    const grad = bctx.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 20; i++) {
      TV.rampColor(i / 20, tmpColor);
      grad.addColorStop(i / 20, `rgb(${tmpColor[0] * 255 | 0},${tmpColor[1] * 255 | 0},${tmpColor[2] * 255 | 0})`);
    }
    bctx.fillStyle = grad; bctx.fillRect(60, 6, W - 120, 22);
    bctx.fillStyle = 'rgba(255,255,255,.85)'; bctx.font = '11px sans-serif';
    const unit = state.colorMode === 'q' ? 'W/m²' : '°C';
    const name = state.colorMode === 'q' ? '净吸收热流 q' : '平衡温度 T';
    bctx.fillText(`${name}  ${colorRange.min.toFixed(1)} ${unit}`, 64, 50);
    const mid = (colorRange.min + colorRange.max) / 2;
    bctx.fillText(`${mid.toFixed(1)}`, W / 2 - 20, 50);
    bctx.fillText(`${colorRange.max.toFixed(1)} ${unit}`, W - 130, 50);
    bctx.fillText('低', 64, 22); bctx.fillText('高', W - 70, 22);
  }

  /* ================= 计算调度(粗算即时、精算空闲) ================= */
  let fineTimer = null;
  function scheduleCompute(mode) {
    clearTimeout(fineTimer);
    const run = () => {
      state.field = TV.computeField(state.power, state.alpha, state.eps, state.tenvC,
        state.rot, mode);
      paintCylinder(); paintCaps(); drawUnfold();
      if (state.selected) refreshSelectedPoint(false);
      if (mode === 'coarse') {
        fineTimer = setTimeout(() => scheduleCompute('fine'), 220);
      }
    };
    if (mode === 'fine') run();
    else requestAnimationFrame(run);
  }

  /* ================= 选定点逻辑 ================= */
  function pickSurface(pickInfo) {
    const picked = pickInfo.pickedMesh;
    if (!picked || picked.metadata?.kind !== 'specimen') return;
    // 命中点转换到试件局部坐标(考虑 specimenRoot 旋转)
    const world = pickInfo.pickedPoint;
    const local = BABYLON.Vector3.TransformCoordinates(world,
      specimenRoot.getWorldMatrix().clone().invert());
    let localP, localN, kind, theta = 0, yv = local.y;
    if (picked.metadata.cap) {
      kind = 'cap';
      localP = [local.x, local.y, local.z];
      localN = [0, picked.metadata.cap, 0];
    } else {
      kind = 'side';
      const r = Math.hypot(local.x, local.z);
      localP = [local.x, local.y, local.z];
      localN = [local.x / r, 0, local.z / r];
      theta = Math.atan2(local.x, local.z);
      if (theta < 0) theta += 2 * Math.PI;
    }
    state.selected = { localP, localN, mesh: kind, theta, y: yv };
    marker.visibility = 1;
    // local 即试件局部(热工)坐标;标记挂在 worldRoot 下,需加上试件旋转
    const gp = TV.rotY(local.x, local.y, local.z, state.rot, [0, 0, 0]);
    marker.position.set(gp[0], gp[1], gp[2]);
    refreshSelectedPoint(true);
  }

  function refreshSelectedPoint(rebuildRays) {
    if (!state.selected) return;
    const r = TV.computePoint(state.selected.localP, state.selected.localN,
      state.power, state.alpha, state.eps, state.tenvC, state.rot);
    // 标记跟随旋转
    const gp = r.globalP;
    marker.position.set(gp[0], gp[1], gp[2]);
    updatePointPanel(r);
    updateCompare();
    if (rebuildRays) showJudgementRays(state.selected.localP, state.selected.localN, r);
    else if (state.showRays) showJudgementRays(state.selected.localP, state.selected.localN, r);
  }

  /* ================= UI 面板 ================= */
  const zoneControls = document.getElementById('zoneControls');
  function buildZoneUI() {
    for (let i = 0; i < CAGE.ZONES; i++) {
      const row = document.createElement('div');
      row.className = 'zone-row';
      row.innerHTML =
        `<span class="zname" style="color:hsl(${200 + i * 18},70%,65%)">Z${i}</span>` +
        `<input type="range" min="0" max="${CAGE.PMAX}" step="10" value="0" data-z="${i}">` +
        `<span class="zpwr" id="zpwr${i}">0 W</span>`;
      zoneControls.appendChild(row);
    }
    zoneControls.querySelectorAll('input[type=range]').forEach(sl => {
      sl.addEventListener('input', () => {
        const i = +sl.dataset.z;
        state.power[i] = +sl.value;
        document.getElementById('zpwr' + i).textContent = sl.value + ' W';
        state.presetName = '自定义';
        document.querySelectorAll('.btn.preset').forEach(b => b.classList.remove('active'));
        paintCage(); scheduleCompute('coarse');
      });
    });
  }
  buildZoneUI();

  function syncSliders() {
    zoneControls.querySelectorAll('input[type=range]').forEach((sl, i) => {
      sl.value = state.power[i];
      document.getElementById('zpwr' + i).textContent = state.power[i] + ' W';
    });
  }
  function setPower(arr, name, btn) {
    state.power = arr.slice();
    state.presetName = name;
    syncSliders(); paintCage(); scheduleCompute('coarse');
    document.querySelectorAll('.btn.preset').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.getElementById('hudMode').textContent = '当前工况:' + name;
  }

  function updatePointPanel(r) {
    const info = document.getElementById('pointInfo');
    const s = state.selected;
    const posTxt = s.mesh === 'side'
      ? `柱面点 θ=${(s.theta / DEG).toFixed(1)}°, y=${s.y.toFixed(3)} m`
      : `端面点 y=${s.y.toFixed(3)} m`;
    info.classList.remove('dim');
    info.innerHTML =
      `<div style="margin-bottom:6px">${posTxt}</div>` +
      `<div style="color:var(--fg-dim);font-size:11px">局部坐标 (${s.localP.map(v => v.toFixed(3)).join(', ')}) m</div>`;
    const tb = document.querySelector('#zoneTable tbody');
    tb.innerHTML = '';
    for (let i = 0; i < CAGE.ZONES; i++) {
      const fr = r.fac.raw[i], fe = r.fac.eff[i];
      const block = fr > 1e-9 ? (1 - fe / fr) * 100 : 0;
      const tr = document.createElement('tr');
      tr.innerHTML =
        `<td>Z${i}</td><td>${state.power[i]}</td>` +
        `<td>${fr.toFixed(4)}</td><td>${fe.toFixed(4)}</td>` +
        `<td style="color:${block > 0.5 ? 'var(--warn)' : 'inherit'}">${block.toFixed(1)}%</td>`;
      tb.appendChild(tr);
    }
    document.getElementById('pointSummary').innerHTML =
      `<div class="row"><span class="kv">无遮挡入射热流 q₀</span><b>${r.fl.qRaw.toFixed(1)} W/m²</b></div>` +
      `<div class="row"><span class="kv">净吸收热流 q_net(扣遮挡)</span><b style="color:var(--accent2)">${r.fl.qEff.toFixed(1)} W/m²</b></div>` +
      `<div class="row"><span class="kv">综合遮挡率</span><b>${(r.blockRate * 100).toFixed(1)} %</b></div>` +
      `<div class="row"><span class="kv">辐射平衡温度</span><b>${r.TeqC.toFixed(1)} °C (${r.Teq.toFixed(1)} K)</b></div>`;
    document.getElementById('hudPoint').textContent =
      `q_net=${r.fl.qEff.toFixed(1)} W/m² · T=${r.TeqC.toFixed(1)}°C · 遮挡 ${(r.blockRate * 100).toFixed(1)}%`;
  }

  // 同位置 A/B 工况对比(保持当前几何朝向与选定点,只换功率)
  function evalPresetAtPoint(powerArr) {
    const rr = TV.computePoint(state.selected.localP, state.selected.localN,
      powerArr, state.alpha, state.eps, state.tenvC, state.rot);
    return { q: rr.fl.qEff, Tc: rr.TeqC };
  }
  function updateCompare() {
    if (!state.selected) return;
    const a = evalPresetAtPoint(PRESET_A), b = evalPresetAtPoint(PRESET_B);
    const cur = { q: null, Tc: null };
    const rc = TV.computePoint(state.selected.localP, state.selected.localN,
      state.power, state.alpha, state.eps, state.tenvC, state.rot);
    cur.q = rc.fl.qEff; cur.Tc = rc.TeqC;
    const rows = [
      ['cmpA', a, a.Tc], ['cmpB', b, b.Tc], ['cmpCur', cur, cur.Tc]
    ];
    for (const [id, v] of rows) {
      const tr = document.getElementById(id);
      tr.cells[1].textContent = v.q.toFixed(1);
      tr.cells[2].textContent = v.Tc.toFixed(1) + ' °C';
      const dT = v.Tc - a.Tc;
      tr.cells[3].textContent = (id === 'cmpA' ? '基准' : (dT >= 0 ? '+' : '') + dT.toFixed(1) + ' °C');
      tr.cells[3].style.color = Math.abs(dT) < 0.05 ? 'inherit' : (dT > 0 ? 'var(--warn)' : 'var(--good)');
    }
  }

  /* ================= 参数滑块 ================= */
  document.getElementById('slAlpha').addEventListener('input', e => {
    state.alpha = +e.target.value;
    document.getElementById('valAlpha').textContent = (+e.target.value).toFixed(2);
    scheduleCompute('coarse');
  });
  document.getElementById('slEps').addEventListener('input', e => {
    state.eps = +e.target.value;
    document.getElementById('valEps').textContent = (+e.target.value).toFixed(2);
    scheduleCompute('coarse');
  });
  document.getElementById('slTenv').addEventListener('input', e => {
    state.tenvC = +e.target.value;
    document.getElementById('valTenv').textContent = e.target.value + ' °C';
    scheduleCompute('coarse');
  });
  const slRot = document.getElementById('slRot');
  slRot.addEventListener('input', e => {
    setRotation(+e.target.value * DEG);
  });
  function setRotation(rad) {
    state.rot = rad;
    specimenRoot.rotation.y = rad;
    document.getElementById('valRot').textContent = (rad / DEG).toFixed(1) + '°';
    if (+slRot.value !== +(rad / DEG).toFixed(1)) slRot.value = rad / DEG;
    scheduleCompute('coarse');
  }
  document.getElementById('ckRays').addEventListener('change', e => {
    state.showRays = e.target.checked;
    if (!state.showRays) clearRays();
    else if (state.selected) refreshSelectedPoint(true);
  });
  document.getElementById('ckAuto').addEventListener('change', e => {
    state.autoRange = e.target.checked;
    drawUnfold(); paintCylinder(); paintCaps();
  });
  document.getElementById('ckCage').addEventListener('change', e => {
    zoneMeshes.forEach(m => m.setEnabled(e.target.checked));
  });
  function setColorMode(mode) {
    state.colorMode = mode;
    document.getElementById('modeQ').classList.toggle('active', mode === 'q');
    document.getElementById('modeT').classList.toggle('active', mode === 'T');
    drawUnfold(); paintCylinder(); paintCaps();
  }
  document.getElementById('modeQ').addEventListener('click', () => setColorMode('q'));
  document.getElementById('modeT').addEventListener('click', () => setColorMode('T'));

  /* ================= 顶部按钮 ================= */
  document.getElementById('btnPresetA').addEventListener('click', e =>
    setPower(PRESET_A, 'A · 单区通电(Z0=1800W)', e.target));
  document.getElementById('btnPresetB').addEventListener('click', e =>
    setPower(PRESET_B, 'B · 多区通电(Z0/2/4/6 各1400W)', e.target));
  document.getElementById('btnOff').addEventListener('click', () =>
    setPower(new Array(CAGE.ZONES).fill(0), '全部断电', null));
  document.getElementById('btnResetView').addEventListener('click', () => {
    camera.alpha = Math.PI / 2; camera.beta = Math.PI / 2; camera.radius = 6.2;
  });

  /* ================= 指针交互:点击选点 / 拖动旋转试件 ================= */
  let dragging = false, dragMoved = false, lastPointerX = 0, downButton = 0;
  let pointerOnSpecimen = false;

  scene.onPointerObservable.add((info) => {
    const evt = info.event;
    switch (info.type) {
      case BABYLON.PointerEventTypes.POINTERMOVE: {
        if (dragging) {
          const dx = evt.clientX - lastPointerX;
          if (Math.abs(dx) > 0) {
            dragMoved = true;
            let deg = state.rot / DEG + dx * 0.4;
            deg = Math.max(-180, Math.min(180, deg));
            setRotation(deg * DEG);
            lastPointerX = evt.clientX;
          }
        } else {
          const pick = scene.pick(scene.pointerX, scene.pointerY);
          pointerOnSpecimen = !!(pick.hit && pick.pickedMesh?.metadata?.kind === 'specimen');
          canvas.style.cursor = pointerOnSpecimen ? 'grab' : 'default';
        }
        break;
      }
      case BABYLON.PointerEventTypes.POINTERDOWN: {
        const pick = scene.pick(scene.pointerX, scene.pointerY);
        if (pick.hit && pick.pickedMesh?.metadata?.kind === 'specimen') {
          dragging = true; dragMoved = false;
          lastPointerX = evt.clientX; downButton = evt.button;
          canvas.style.cursor = 'grabbing';
          camera.detachCameraControl = true;   // 屏蔽相机,接管为试件旋转
        }
        break;
      }
      case BABYLON.PointerEventTypes.POINTERUP: {
        if (dragging) {
          const wasClick = !dragMoved && downButton === 0;
          dragging = false;
          camera.detachCameraControl = false;
          canvas.style.cursor = pointerOnSpecimen ? 'grab' : 'default';
          if (wasClick) {
            const pick = scene.pick(scene.pointerX, scene.pointerY);
            if (pick.hit && pick.pickedMesh?.metadata?.kind === 'specimen') pickSurface(pick);
          }
          // 静止后精算
          scheduleCompute('fine');
        }
        break;
      }
    }
  });

  /* ================= 渲染循环与自适应 ================= */
  engine.runRenderLoop(() => scene.render());
  window.addEventListener('resize', () => engine.resize());

  // 初始:默认载入工况 A,做一次全场计算
  setPower(PRESET_A, 'A · 单区通电(Z0=1800W)', document.getElementById('btnPresetA'));
  ensureCylinderColors();
  scheduleCompute('fine');
  document.getElementById('hudPoint').textContent = '未选定点 · 点击试件表面';
})();
