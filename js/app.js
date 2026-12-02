/* ============================================================
 * 手语词条成形观察器 —— 主应用
 * 负责：Babylon 场景、时间轴状态、四元数 Slerp 采样、
 *       点选拾取、关节读数、易混对对比、口型同步、UI 绑定
 * ============================================================ */
(function () {
  "use strict";

  const B = window.BABYLON;
  const D = window.SIGN_DATA;
  const RAD = Math.PI / 180;
  const $ = id => document.getElementById(id);

  if (!B) {
    const lt = $("loadText");
    if (lt) lt.textContent = "Babylon.js 未能加载（vendor/babylon.min.js 缺失），请通过本地服务器或直接打开 index.html 重试。";
    return;
  }

  /* ---------------- 全局状态 ---------------- */
  const state = {
    mode: "single",          // 'single' | 'compare'
    entryId: "hao",          // 单显模式当前词条
    kfView: "A",             // 对比模式左栏关键帧视图 A=好 / B=谢谢
    frame: 0,                // 浮点帧 0..TOTAL_FRAMES
    playing: true,
    speed: 1,
    loop: true,
    selected: null,          // 选中关节 id
    selectedSide: "A"        // 选中的是哪只 rig（A/B）
  };

  /* ---------------- 引擎 / 场景 / 相机 ---------------- */
  const canvas = $("renderCanvas");
  const engine = new B.Engine(canvas, true, {
    antialias: true,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance"
  });
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.027, 0.043, 0.071, 1); // #070b12
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.016;
  scene.fogColor = B.Color3.FromHexString("#070b12");

  const camera = new B.ArcRotateCamera(
    "mainCam", Math.PI / 2, 1.12, 9.6, new B.Vector3(0, 1.25, 0), scene
  );
  camera.fov = 0.82;
  camera.minZ = 0.1;
  camera.maxZ = 120;
  camera.lowerRadiusLimit = 4.5;
  camera.upperRadiusLimit = 24;
  camera.wheelDeltaPercentage = 0.012;
  camera.panningSensibility = 0;          // 禁用平移，避免把手拖出画面
  camera.angularSensibilityX = 900;
  camera.angularSensibilityY = 900;
  camera.attachControl(canvas, true);

  /* 相机取景预设。
     Babylon ArcRotateCamera 位置偏移实测为：
       x = r·sinβ·cosα，y = target.y + r·cosβ，z = r·sinβ·sinα
     故 alpha = π/2 时相机位于 +Z（掌面朝向一侧），beta≈1.12 为约 23° 俯角。
     注意：Babylon 左手系下世界 +X 投影到屏幕左侧，对比摆放时 A 放 +X、B 放 -X。 */
  const CAM_PRESETS = {
    single: { alpha: Math.PI / 2, beta: 1.12, radius: 9.6, tx: 0, ty: 1.25, tz: 0 },
    compare: { alpha: Math.PI / 2, beta: 1.10, radius: 12.8, tx: 0, ty: 1.55, tz: 0 }
  };
  let camTween = null;
  function frameCamera(mode, animate) {
    const to = CAM_PRESETS[mode];
    if (!animate) {
      camera.alpha = to.alpha; camera.beta = to.beta; camera.radius = to.radius;
      camera.target.set(to.tx, to.ty, to.tz);
      camTween = null;
      return;
    }
    camTween = {
      t: 0, dur: 0.55,
      from: { alpha: camera.alpha, beta: camera.beta, radius: camera.radius,
              tx: camera.target.x, ty: camera.target.y, tz: camera.target.z },
      to
    };
  }
  canvas.addEventListener("pointerdown", () => { camTween = null; });

  /* ---------------- 灯光（克制强度，避免 StandardMaterial 叠加过曝） ---------------- */
  const hemi = new B.HemisphericLight("hemi", new B.Vector3(0.35, 1, 0.45), scene);
  hemi.intensity = 0.72;
  hemi.groundColor = B.Color3.FromHexString("#1a2436");

  const keyLight = new B.DirectionalLight("key", new B.Vector3(-0.4, -0.85, -0.5), scene);
  keyLight.position = new B.Vector3(6, 10, 8);
  keyLight.intensity = 0.55;

  const fillLight = new B.DirectionalLight("fill", new B.Vector3(0.55, -0.35, 0.55), scene);
  fillLight.position = new B.Vector3(-6, 4, 6);
  fillLight.intensity = 0.18;

  const rimLight = new B.DirectionalLight("rim", new B.Vector3(0, -0.45, 1), scene);
  rimLight.position = new B.Vector3(0, 6, -9);
  rimLight.intensity = 0.26;

  /* ---------------- 地面：深色哑光平面 + 几何网格线 ----------------
     网格用 CreateLines 生成（不依赖 DynamicTexture 的色彩/上传行为，
     在任意 GL 后端与软件渲染下表现一致），配合雾向远处淡出。 */
  const groundMat = new B.StandardMaterial("groundMat", scene);
  groundMat.diffuseColor = B.Color3.FromHexString("#0a1120");
  groundMat.emissiveColor = B.Color3.FromHexString("#0a1120").scale(0.5);
  groundMat.specularColor = B.Color3.Black();
  const ground = B.MeshBuilder.CreateGround("ground", { width: 46, height: 46 }, scene);
  ground.position.y = -1.52;
  ground.material = groundMat;
  ground.isPickable = false;

  function buildGridLines(step, extent, y, hex, alpha) {
    const polylines = [];
    for (let i = -extent; i <= extent + 1e-6; i += step) {
      polylines.push([new B.Vector3(i, y, -extent), new B.Vector3(i, y, extent)]);
      polylines.push([new B.Vector3(-extent, y, i), new B.Vector3(extent, y, i)]);
    }
    const lines = B.MeshBuilder.CreateLines("gridLines_" + step, { points: polylines }, scene);
    lines.color = B.Color3.FromHexString(hex);
    lines.alpha = alpha;
    lines.isPickable = false;
    return lines;
  }
  buildGridLines(1, 23, -1.506, "#3d6aa8", 0.42);   // 细网格
  buildGridLines(5, 25, -1.500, "#86b8f5", 0.72);   // 主网格
  const centerCross = B.MeshBuilder.CreateLines("gridCenter", {
    points: [
      [new B.Vector3(-3, -1.496, 0), new B.Vector3(3, -1.496, 0)],
      [new B.Vector3(0, -1.496, -3), new B.Vector3(0, -1.496, 3)]
    ]
  }, scene);
  centerCross.color = B.Color3.FromHexString("#9fd4ff");
  centerCross.alpha = 0.8;
  centerCross.isPickable = false;

  /* ---------------- 两只手 rig（单显只用 A；对比 A=好 / B=谢谢） ---------------- */
  const rigA = window.HandRig.create(scene, { tag: "A", skin: "#e9b590", palm: "#daa37f", labelColor: "#46d6ff" });
  const rigB = window.HandRig.create(scene, { tag: "B", skin: "#e3ae88", palm: "#d49c78", labelColor: "#b79bff" });
  rigB.setVisible(false);
  rigA.setLabel("好  hǎo", "#46d6ff");
  rigB.setLabel("谢谢  xièxie", "#b79bff");

  /* ============================================================
   * 采样：关键帧分段 + 手型关节四元数 Slerp（含反极点保护）
   * ============================================================ */
  function findSegment(kfs, t) {
    if (t <= kfs[0].t) return [kfs[0], kfs[0], 0];
    for (let i = 0; i < kfs.length - 1; i++) {
      if (t >= kfs[i].t && t <= kfs[i + 1].t) {
        const span = kfs[i + 1].t - kfs[i].t || 1;
        return [kfs[i], kfs[i + 1], (t - kfs[i].t) / span];
      }
    }
    return [kfs[kfs.length - 1], kfs[kfs.length - 1], 0];
  }

  // 每个手型关键帧预计算每关节的纯轴四元数
  function keyframeQuats(kf) {
    if (kf._q) return kf._q;
    const joints = {};
    D.ALL_JOINT_IDS.forEach(id => {
      if (id === "wrist") return;
      const v = kf.pose[id] || { b: 0, s: 0 };
      joints[id] = {
        qb: B.Quaternion.RotationAxis(B.Axis.X, (v.b || 0) * RAD),
        qs: B.Quaternion.RotationAxis(B.Axis.Z, (v.s || 0) * RAD)
      };
    });
    kf._q = { joints };
    return kf._q;
  }

  // 反极点保护：点积为负时把目标四元数取反，保证走最短弧，杜绝翻转/绕远路
  function slerpSafe(a, b, u) {
    let qb = b;
    if (B.Quaternion.Dot(a, b) < 0) {
      qb = new B.Quaternion(-b.x, -b.y, -b.z, -b.w);
    }
    return B.Quaternion.Slerp(a, qb, u);
  }

  function lerp(a, b, u) { return a + (b - a) * u; }

  /** 采样某词条在归一化时间 t 的完整姿态 */
  function sampleEntry(entry, t) {
    const [ha, hb, hu] = findSegment(entry.hand, t);
    const qa = keyframeQuats(ha), qb = keyframeQuats(hb);
    const joints = {};
    D.ALL_JOINT_IDS.forEach(id => {
      if (id === "wrist") return;
      joints[id] = {
        qBend: slerpSafe(qa.joints[id].qb, qb.joints[id].qb, hu),
        qSpread: slerpSafe(qa.joints[id].qs, qb.joints[id].qs, hu)
      };
    });
    // 朝向：欧拉角关键帧线性插值后构造手腕四元数（角度都很小，无翻转风险）
    const [oa, ob, ou] = findSegment(entry.orient, t);
    const wristAngles = {
      pitch: lerp(oa.pitch, ob.pitch, ou),
      twist: lerp(oa.twist, ob.twist, ou),
      roll: lerp(oa.roll, ob.roll, ou)
    };
    const wrist = B.Quaternion.FromEulerAngles(
      wristAngles.pitch * RAD, wristAngles.twist * RAD, wristAngles.roll * RAD
    );
    // 口型：关键帧离散切换（取 t 之前最近的关键帧）
    let mouthKf = entry.mouth[0];
    for (const k of entry.mouth) if (t >= k.t - 1e-9) mouthKf = k;
    return { joints, wrist, wristAngles, mouth: mouthKf.shape, mouthNote: mouthKf.note || "" };
  }

  /* ---------------- 口型 SVG（5 种视位） ---------------- */
  const LIP = "#d96a7e", LIP_D = "#b84a60", DARK = "#3a1418", TONGUE = "#a84456";
  function mouthShapeSVG(shape) {
    switch (shape) {
      case "closed":
        return `<path d="M52 60 Q100 76 148 60" stroke="${LIP}" stroke-width="11" stroke-linecap="round" fill="none"/>
                <path d="M60 62 Q100 70 140 62" stroke="${LIP_D}" stroke-width="3.5" stroke-linecap="round" fill="none" opacity=".7"/>`;
      case "neutral":
        return `<ellipse cx="100" cy="62" rx="32" ry="15" fill="${LIP}"/>
                <ellipse cx="100" cy="63" rx="21" ry="7.5" fill="${DARK}"/>`;
      case "open":
        return `<ellipse cx="100" cy="62" rx="27" ry="32" fill="${LIP}"/>
                <ellipse cx="100" cy="64" rx="17" ry="24" fill="${DARK}"/>
                <ellipse cx="100" cy="80" rx="12" ry="7" fill="${TONGUE}"/>`;
      case "round":
        return `<ellipse cx="100" cy="62" rx="18" ry="23" fill="${LIP}"/>
                <ellipse cx="100" cy="63" rx="9.5" ry="14" fill="${DARK}"/>`;
      case "spread":
        return `<path d="M42 56 Q100 100 158 56" stroke="${LIP}" stroke-width="14" stroke-linecap="round" fill="none"/>
                <path d="M56 59 Q100 88 144 59" stroke="${DARK}" stroke-width="5" stroke-linecap="round" fill="none" opacity=".85"/>`;
      default:
        return mouthShapeSVG("neutral");
    }
  }
  function mountMouth(el, shape, label) {
    const g = el.querySelector(".mouth-dynamic");
    if (g && g.dataset.shape !== shape) {
      g.dataset.shape = shape;
      g.innerHTML = mouthShapeSVG(shape);
      const card = el.closest(".mouth-card");
      if (card) { card.classList.remove("pop"); void card.offsetWidth; card.classList.add("pop"); }
    }
    const lab = el.querySelector(".mouth-label");
    if (lab && label != null) lab.textContent = label;
  }

  /* ============================================================
   * UI：词条标签 / 关键帧列表 / 刻度
   * ============================================================ */
  const entryBtns = Array.from(document.querySelectorAll(".entry-btn"));
  function activeEntryIdForLists() {
    if (state.mode === "compare") return state.kfView === "A" ? D.CONFUSABLE_PAIR.a : D.CONFUSABLE_PAIR.b;
    return state.entryId;
  }

  function fillKeyframeLists() {
    const entry = D.ENTRY_BY_ID[activeEntryIdForLists()];
    const handUl = $("handKfs"), oriUl = $("oriKfs"), mouthUl = $("mouthKfs");

    handUl.innerHTML = entry.hand.map(k =>
      `<li class="kf-row" data-t="${k.t}">
         <span class="kf-t">${k.t.toFixed(2)}</span>
         <span class="kf-dot" style="background:${entry.color}"></span>
         <span class="kf-desc">${k.label}</span>
       </li>`).join("");
    oriUl.innerHTML = entry.orient.map(k =>
      `<li class="kf-row" data-t="${k.t}">
         <span class="kf-t">${k.t.toFixed(2)}</span>
         <span class="kf-dot" style="background:#c084fc"></span>
         <span class="kf-desc">${k.label} <em>扭转${k.twist}°</em></span>
       </li>`).join("");
    mouthUl.innerHTML = entry.mouth.map(k =>
      `<li class="kf-row" data-t="${k.t}">
         <span class="kf-t">${k.t.toFixed(2)}</span>
         <span class="kf-dot" style="background:#57d98a"></span>
         <span class="kf-desc">${D.MOUTH[k.shape].name} <em>${k.note || ""}</em></span>
       </li>`).join("");

    // 三条刻度泳道（手型/朝向/口型），圆点可点击跳转
    const lanes = [
      { cls: "lane-hand", color: "#46d6ff", kfs: entry.hand },
      { cls: "lane-ori", color: "#c084fc", kfs: entry.orient },
      { cls: "lane-mouth", color: "#57d98a", kfs: entry.mouth }
    ];
    $("tickTrack").innerHTML = lanes.map(l =>
      `<div class="tick-lane ${l.cls}">` + l.kfs.map(k =>
        `<button class="tick-dot" data-t="${k.t}" title="${l.cls} t=${k.t.toFixed(2)}"
           style="left:${(k.t * 100).toFixed(2)}%;background:${l.color}"></button>`).join("") + `</div>`
    ).join("");

    // 左栏词条说明
    $("entryNote").innerHTML =
      `<b style="color:${entry.color}">${entry.name} ${entry.pinyin}</b> · ${entry.gloss}<br>${entry.cslNote}`;

    // 对比视图 A/B 切换按钮状态
    document.querySelectorAll(".kf-view-btn").forEach(b =>
      b.classList.toggle("active", b.dataset.kfView === state.kfView));
  }

  /* 关键帧行 / 刻度点击 → 暂停并跳到该帧 */
  function seekToT(t) {
    state.playing = false;
    updatePlayBtn();
    state.frame = Math.round(t * D.TOTAL_FRAMES);
    $("timeline").value = state.frame;
  }
  $("kfLists").addEventListener("click", e => {
    const row = e.target.closest("[data-t]");
    if (row && row.classList.contains("kf-row")) seekToT(parseFloat(row.dataset.t));
  });
  $("tickTrack").addEventListener("click", e => {
    const dot = e.target.closest(".tick-dot");
    if (dot) seekToT(parseFloat(dot.dataset.t));
  });
  document.querySelectorAll(".kf-view-btn").forEach(b => {
    b.addEventListener("click", () => { state.kfView = b.dataset.kfView; fillKeyframeLists(); });
  });

  /* ---------------- 播放控制 ---------------- */
  const playBtn = $("playBtn");
  function updatePlayBtn() {
    playBtn.innerHTML = state.playing
      ? `<span class="ico-pause"><i></i><i></i></span> 暂停`
      : `<span class="ico-play"></span> 播放`;
    playBtn.classList.toggle("is-playing", state.playing);
  }
  function togglePlay() {
    if (!state.playing && state.frame >= D.TOTAL_FRAMES) state.frame = 0; // 末端按播放从头
    state.playing = !state.playing;
    updatePlayBtn();
  }
  playBtn.addEventListener("click", togglePlay);
  $("stepBackBtn").addEventListener("click", () => {
    state.playing = false; updatePlayBtn();
    state.frame = Math.max(0, Math.round(state.frame) - 1);
    $("timeline").value = state.frame;
  });
  $("stepFwdBtn").addEventListener("click", () => {
    state.playing = false; updatePlayBtn();
    state.frame = Math.min(D.TOTAL_FRAMES, Math.round(state.frame) + 1);
    $("timeline").value = state.frame;
  });
  $("speedSel").addEventListener("change", e => { state.speed = parseFloat(e.target.value); });
  $("loopBtn").addEventListener("click", () => {
    state.loop = !state.loop;
    $("loopBtn").classList.toggle("active", state.loop);
  });

  const timeline = $("timeline");
  timeline.addEventListener("pointerdown", () => { state.playing = false; updatePlayBtn(); });
  timeline.addEventListener("input", () => {
    state.playing = false; updatePlayBtn();
    state.frame = parseInt(timeline.value, 10);
  });

  window.addEventListener("keydown", e => {
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if (e.code === "Space" && tag !== "BUTTON") { e.preventDefault(); togglePlay(); }
    if (e.code === "ArrowLeft") { e.preventDefault(); $("stepBackBtn").click(); }
    if (e.code === "ArrowRight") { e.preventDefault(); $("stepFwdBtn").click(); }
  });

  /* ---------------- 词条切换 / 模式切换 ---------------- */
  const compareBtn = $("compareBtn");
  function setEntry(id) {
    state.entryId = id;
    if (state.mode === "compare") setMode("single", true);
    entryBtns.forEach(b => b.classList.toggle("active", b.dataset.entry === id));
    fillKeyframeLists();
    updateModeChip();
  }
  entryBtns.forEach(b => b.addEventListener("click", () => setEntry(b.dataset.entry)));
  $("resetCamBtn").addEventListener("click", () => frameCamera(state.mode, true));

  function setMode(mode, keepEntry) {
    state.mode = mode;
    compareBtn.classList.toggle("active", mode === "compare");
    $("diffCard").classList.toggle("hidden", mode !== "compare");
    $("mouthSingle").classList.toggle("hidden", mode === "compare");
    $("mouthCompare").classList.toggle("hidden", mode !== "compare");
    $("kfViewSwitch").classList.toggle("hidden", mode !== "compare");
    $("compareHintBar").classList.toggle("hidden", mode !== "compare");

    if (mode === "compare") {
      state.kfView = "A";
      entryBtns.forEach(b => b.classList.remove("active"));
      // alpha=π/2 正面相机下，Babylon 左手系把世界 +X 映射到屏幕左侧，
      // 因此 A（好）放 +X、B（谢谢）放 -X，使 A 在画面左、B 在画面右
      rigA.setPlacement(1.9, 0); rigB.setPlacement(-1.9, 0);
      rigB.setVisible(true);
      rigA.label.setEnabled(true); rigB.label.setEnabled(true);
      frameCamera("compare", true);
      buildDiffTable();
    } else {
      if (!keepEntry) state.entryId = state.entryId || "hao";
      entryBtns.forEach(b => b.classList.toggle("active", b.dataset.entry === state.entryId));
      rigA.setPlacement(0, 0);
      rigB.setVisible(false);
      rigA.label.setEnabled(false); rigB.label.setEnabled(false);
      frameCamera("single", true);
    }
    fillKeyframeLists();
    updateModeChip();
    renderInspector();
  }
  compareBtn.addEventListener("click", () => setMode(state.mode === "compare" ? "single" : "compare"));

  function updateModeChip() {
    const chip = $("modeChip");
    if (state.mode === "compare") {
      chip.innerHTML = `<span class="chip-dot" style="background:#ff7a45"></span>对比模式 · 好 <b>A</b> ↔ 谢谢 <b>B</b> · 同一时间轴`;
    } else {
      const e = D.ENTRY_BY_ID[state.entryId];
      chip.innerHTML = `<span class="chip-dot" style="background:${e.color}"></span>当前词条 · ${e.name} ${e.pinyin}`;
    }
  }

  /* ---------------- 关节点选（3D 拾取 + 快捷列表 + 对比表行） ---------------- */
  const pickPredicate = m => {
    if (!(m.metadata && m.metadata.jointId && m.isEnabled())) return false;
    // 排除所属 rig 根节点已隐藏的网格（单显模式下的 rigB）
    const tag = m.metadata.rigTag;
    const rig = tag === "B" ? rigB : rigA;
    return rig.root.isEnabled();
  };
  let downInfo = null;
  canvas.addEventListener("pointerdown", e => { downInfo = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerup", e => {
    if (!downInfo) return;
    const moved = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
    downInfo = null;
    if (moved > 7) return; // 拖拽旋转视角
    const pick = scene.pick(scene.pointerX, scene.pointerY, pickPredicate);
    if (pick && pick.hit && pick.pickedMesh && pick.pickedMesh.metadata) {
      selectJoint(pick.pickedMesh.metadata.jointId, pick.pickedMesh.metadata.rigTag || "A");
    }
  });
  canvas.addEventListener("pointermove", () => {
    if (canvas.style.cursor === "grabbing") return;
    const pick = scene.pick(scene.pointerX, scene.pointerY, pickPredicate);
    canvas.style.cursor = (pick && pick.hit) ? "pointer" : "grab";
  });

  function selectJoint(id, side) {
    if (!D.ALL_JOINT_IDS.includes(id)) return;
    state.selected = id;
    state.selectedSide = state.mode === "compare" ? (side === "B" ? "B" : "A") : "A";
    renderInspector();
    // 对比模式下差异表在右栏顶部；选中关节后把检查器就近滚动到可见位置
    const card = $("inspectorCard");
    if (card && state.mode === "compare") {
      requestAnimationFrame(() => card.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
  }

  /* 关节快捷 chips */
  $("jointChips").innerHTML = D.ALL_JOINT_IDS.map(id =>
    `<button class="joint-chip" data-joint="${id}" title="${D.jointDisplayName(id)}">${D.jointDisplayName(id).replace(" · ", "·")}</button>`
  ).join("");
  $("jointChips").addEventListener("click", e => {
    const c = e.target.closest(".joint-chip");
    if (c) selectJoint(c.dataset.joint, "A");
  });

  /* ---------------- 检查器 + 角度仪表 ---------------- */
  const gaugeArc = $("gaugeArc"), gaugeNeedle = $("gaugeNeedle");
  const GAUGE_LEN = Math.PI * 76; // 半圆周长

  function setGauge(frac) {
    const f = Math.max(0, Math.min(1, frac));
    gaugeArc.style.strokeDasharray = GAUGE_LEN.toFixed(2);
    gaugeArc.style.strokeDashoffset = (GAUGE_LEN * (1 - f)).toFixed(2);
    gaugeNeedle.setAttribute("transform", `rotate(${(-90 + 180 * f).toFixed(2)} 100 100)`);
  }

  function renderInspector() {
    const box = $("inspectorBody");
    const id = state.selected;
    document.querySelectorAll(".joint-chip").forEach(c =>
      c.classList.toggle("active", c.dataset.joint === id));
    if (!id) {
      box.innerHTML = `<p class="insp-empty">在画面中<b>点选任意手指关节或骨段</b>（也可点下方关节名），
        这里会显示该关节的弯曲角度，读数随时间轴画面同步变化。</p>`;
      $("gaugeWrap").classList.add("hidden");
      $("cmpBlock").classList.add("hidden");
      return;
    }
    $("gaugeWrap").classList.remove("hidden");
    const isWrist = id === "wrist";
    box.innerHTML = `
      <div class="insp-name">${D.jointDisplayName(id)}
        ${state.mode === "compare" ? `<span class="side-tag side-${state.selectedSide.toLowerCase()}">${state.selectedSide} 手</span>` : ""}
      </div>
      <div class="angle-big" id="inspAngle">--.-°</div>
      <div class="angle-caption" id="inspAngleCaption">${isWrist ? "绕手腕 Y 轴扭转角" : "弯曲角 · 关节局部 X 轴"}</div>
      <div class="kv"><span>${isWrist ? "俯仰 pitch（X）" : "外展角 · 局部 Z 轴"}</span><b id="inspExtra">--.-°</b></div>
      ${isWrist ? `<div class="kv"><span>滚转 roll（Z）</span><b id="inspRoll">--.-°</b></div>` : ""}
      <div class="hier-chain" id="inspChain"></div>`;
    $("cmpBlock").classList.toggle("hidden", state.mode !== "compare");
    setGauge(0);
  }

  function updateInspector(sampleA, sampleB) {
    const id = state.selected;
    if (!id) return;
    const rig = state.selectedSide === "B" && state.mode === "compare" ? rigB : rigA;
    let angle, extra, roll = null;
    if (id === "wrist") {
      const wa = (rig.tag === "B" && sampleB) ? sampleB.wristAngles : sampleA.wristAngles;
      angle = wa.twist; extra = wa.pitch; roll = wa.roll;
      setGauge((angle + 45) / 90);
    } else {
      angle = rig.readBend(id);
      extra = rig.readSpread(id);
      setGauge(angle / 120);
    }
    const elA = $("inspAngle"); if (elA) elA.textContent = angle.toFixed(1) + "°";
    const elE = $("inspExtra"); if (elE) elE.textContent = (extra >= 0 ? "+" : "") + extra.toFixed(1) + "°";
    const elR = $("inspRoll"); if (elR && roll != null) elR.textContent = (roll >= 0 ? "+" : "") + roll.toFixed(1) + "°";

    const chain = $("inspChain");
    if (chain && !chain.dataset.built) {
      chain.dataset.built = "1";
      chain.innerHTML = id === "wrist"
        ? "层级位置：<b>root → 手腕节点</b>（整条手臂与手型都在其下，朝向旋转带动全手）"
        : (() => {
            const [fid, jn] = id.split("_");
            const cfg = fid === D.THUMB.id ? D.THUMB : D.FINGERS.find(f => f.id === fid);
            const order = cfg.jointNames;
            const idx = order.indexOf(jn);
            const chainIds = ["wrist"]
              .concat(fid === "thumb" ? ["thumbMount"] : [])
              .concat(order.slice(0, idx + 1).map(j => fid + "_" + j));
            return "骨骼层级：" + chainIds.map((c, i) =>
              c === "wrist" ? "手腕" : c === "thumbMount" ? "拇指基座" : D.jointDisplayName(c).split("·")[1]
            ).join(" → ") + "　<span class='muted'>父关节旋转级联到全部子关节</span>";
          })();
    }
    // 对比块
    if (state.mode === "compare" && sampleB) {
      let aV, bV, aS = 0, bS = 0;
      if (id === "wrist") { aV = sampleA.wristAngles.twist; bV = sampleB.wristAngles.twist; }
      else { aV = rigA.readBend(id); bV = rigB.readBend(id); aS = rigA.readSpread(id); bS = rigB.readSpread(id); }
      const set = (pid, txt, color) => { const e = $(pid); if (e) { e.textContent = txt; if (color) e.style.color = color; } };
      set("cmpA", aV.toFixed(1) + "°", "#46d6ff");
      set("cmpB", bV.toFixed(1) + "°", "#b79bff");
      const d = bV - aV;
      set("cmpD", (d >= 0 ? "+" : "") + d.toFixed(1) + "°",
        Math.abs(d) > D.DIFF_THRESHOLD ? "#ff7a45" : "var(--fg)");
      const ds = bS - aS;
      set("cmpDS", (ds >= 0 ? "+" : "") + ds.toFixed(1) + "°",
        Math.abs(ds) > D.DIFF_THRESHOLD ? "#ff7a45" : "var(--fg)");
    }
  }

  /* ---------------- 对比差异表 ---------------- */
  const diffBody = $("diffBody");
  const diffRows = {};
  function buildDiffTable() {
    if (diffBody.children.length) return;
    diffBody.innerHTML = D.ALL_JOINT_IDS.map(id =>
      `<tr data-joint="${id}" class="diff-row">
         <td class="td-joint">${D.jointDisplayName(id)}</td>
         <td class="td-a">–</td><td class="td-b">–</td>
         <td class="td-d">–</td><td class="td-s">–</td>
       </tr>`).join("");
    D.ALL_JOINT_IDS.forEach(id => {
      const tr = diffBody.querySelector(`tr[data-joint="${id}"]`);
      diffRows[id] = {
        tr,
        a: tr.querySelector(".td-a"), b: tr.querySelector(".td-b"),
        d: tr.querySelector(".td-d"), s: tr.querySelector(".td-s")
      };
    });
    diffBody.addEventListener("click", e => {
      const tr = e.target.closest(".diff-row");
      if (tr) selectJoint(tr.dataset.joint, "A");
    });
  }

  let lastHotKey = "";
  function updateDiffTable(sA, sB) {
    const hot = [];
    D.ALL_JOINT_IDS.forEach(id => {
      const r = diffRows[id];
      let a, b, sa = 0, sb = 0;
      if (id === "wrist") {
        a = sA.wristAngles.twist; b = sB.wristAngles.twist;
      } else {
        a = rigA.readBend(id); b = rigB.readBend(id);
        sa = rigA.readSpread(id); sb = rigB.readSpread(id);
      }
      const dB = b - a, dS = sb - sa;
      const isHot = Math.abs(dB) > D.DIFF_THRESHOLD || Math.abs(dS) > D.DIFF_THRESHOLD;
      r.a.textContent = a.toFixed(1) + "°";
      r.b.textContent = b.toFixed(1) + "°";
      r.d.textContent = (dB >= 0 ? "+" : "") + dB.toFixed(1) + "°";
      r.s.textContent = id === "wrist" ? "—" : (dS >= 0 ? "+" : "") + dS.toFixed(1) + "°";
      r.tr.classList.toggle("hot", isHot);
      r.tr.classList.toggle("dim", !isHot);
      r.d.style.color = Math.abs(dB) > D.DIFF_THRESHOLD ? "#ff7a45" : "";
      r.s.style.color = Math.abs(dS) > D.DIFF_THRESHOLD ? "#ff7a45" : "";
      if (isHot) hot.push({ id, mag: Math.abs(dB) + Math.abs(dS) });
    });
    hot.sort((x, y) => y.mag - x.mag);
    const key = hot.map(h => h.id).join("|");
    if (key !== lastHotKey) {
      lastHotKey = key;
      $("diffSummary").innerHTML = hot.length
        ? `当前帧有 <b style="color:#ff7a45">${hot.length}</b> 个关节角度不同（阈值 ${D.DIFF_THRESHOLD}°）：` +
          hot.map(h => `<button class="hot-chip" data-joint="${h.id}">${D.jointDisplayName(h.id)} <em>Δ${(h.mag).toFixed(0)}°</em></button>`).join("")
        : `当前帧两词条手型一致（差异均 ≤ ${D.DIFF_THRESHOLD}°）`;
    }
    return new Set(hot.map(h => h.id));
  }
  $("diffSummary").addEventListener("click", e => {
    const c = e.target.closest(".hot-chip");
    if (c) selectJoint(c.dataset.joint, "A");
  });

  /* ---------------- 口型面板挂载 ---------------- */
  const mouthSingleEl = $("mouthSingleSvg");
  const mouthAEl = $("mouthSvgA"), mouthBEl = $("mouthSvgB");
  let lastSingleShape = null, lastAShape = null, lastBShape = null;

  /* ---------------- 尺寸自适应 ---------------- */
  const stageEl = $("stage");
  const ro = new ResizeObserver(() => engine.resize());
  ro.observe(stageEl);
  window.addEventListener("resize", () => engine.resize());

  /* ---------------- 主循环 ---------------- */
  let firstFrame = true;
  let lastSampleA = null, lastSampleB = null;

  engine.runRenderLoop(() => {
    const rawDt = engine.getDeltaTime() / 1000;
    const dt = Math.min(rawDt, 0.05);   // 模拟时间钳制，防止卡顿跳帧
    const nowSec = performance.now() / 1000;

    // 时间推进
    if (state.playing) {
      state.frame += dt * D.FPS * state.speed;
      if (state.frame >= D.TOTAL_FRAMES) {
        if (state.loop) state.frame = state.frame % D.TOTAL_FRAMES;
        else { state.frame = D.TOTAL_FRAMES; state.playing = false; updatePlayBtn(); }
      }
      timeline.value = String(Math.round(state.frame));
    }
    const t = state.frame / D.TOTAL_FRAMES;

    // 相机补间（用真实 dt，低帧率下也能按时完成）
    if (camTween) {
      camTween.t += rawDt;
      const u = Math.min(1, camTween.t / camTween.dur);
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; // easeInOutQuad
      const f = camTween.from, to = camTween.to;
      camera.alpha = lerp(f.alpha, to.alpha, e);
      camera.beta = lerp(f.beta, to.beta, e);
      camera.radius = lerp(f.radius, to.radius, e);
      camera.target.set(lerp(f.tx, to.tx, e), lerp(f.ty, to.ty, e), lerp(f.tz, to.tz, e));
      if (u >= 1) camTween = null;
    }

    // 采样 + 应用姿态
    let diffIds = null;
    if (state.mode === "compare") {
      const eA = D.ENTRY_BY_ID[D.CONFUSABLE_PAIR.a];
      const eB = D.ENTRY_BY_ID[D.CONFUSABLE_PAIR.b];
      lastSampleA = sampleEntry(eA, t);
      lastSampleB = sampleEntry(eB, t);
      rigA.applySample(lastSampleA);
      rigB.applySample(lastSampleB);
      diffIds = updateDiffTable(lastSampleA, lastSampleB);

      // 对比双口型
      if (lastSampleA.mouth !== lastAShape) {
        lastAShape = lastSampleA.mouth;
        mountMouth(mouthAEl, lastAShape, `A · ${D.ENTRY_BY_ID[D.CONFUSABLE_PAIR.a].name} ${D.MOUTH[lastAShape].name}`);
      }
      if (lastSampleB.mouth !== lastBShape) {
        lastBShape = lastSampleB.mouth;
        mountMouth(mouthBEl, lastBShape, `B · ${D.ENTRY_BY_ID[D.CONFUSABLE_PAIR.b].name} ${D.MOUTH[lastBShape].name}`);
      }
    } else {
      const e = D.ENTRY_BY_ID[state.entryId];
      lastSampleA = sampleEntry(e, t);
      lastSampleB = null;
      rigA.applySample(lastSampleA);

      // 单显口型
      if (lastSampleA.mouth !== lastSingleShape) {
        lastSingleShape = lastSampleA.mouth;
        mountMouth(mouthSingleEl, lastSingleShape, D.MOUTH[lastSingleShape].name);
        const badge = $("mouthBadge");
        badge.textContent = D.MOUTH[lastSingleShape].name;
        badge.classList.remove("flash"); void badge.offsetWidth; badge.classList.add("flash");
        $("mouthNote").textContent = lastSampleA.mouthNote || "";
      }
    }

    // 高亮（选中优先金色；其余差异关节橙色）
    [rigA, rigB].forEach(rig => {
      if (!rig.root.isEnabled()) return;
      D.ALL_JOINT_IDS.forEach(id => {
        let st = null;
        if (state.selected === id && rig.tag === state.selectedSide) st = "sel";
        else if (diffIds && diffIds.has(id)) st = "diff";
        rig.setHighlight(id, st);
      });
      rig.pulseHalos(nowSec);
    });

    // HUD 读数
    $("frameRead").textContent = `帧 ${Math.round(state.frame)} / ${D.TOTAL_FRAMES}`;
    $("pctRead").textContent = `${(t * 100).toFixed(0)}%`;
    $("timeRead").textContent = `${(state.frame / D.FPS).toFixed(2)}s / ${D.DURATION_SEC.toFixed(1)}s`;
    const wa = lastSampleA.wristAngles;
    $("wTwist").textContent = (wa.twist >= 0 ? "+" : "") + wa.twist.toFixed(1) + "°";
    $("wPitch").textContent = (wa.pitch >= 0 ? "+" : "") + wa.pitch.toFixed(1) + "°";
    $("wRoll").textContent = (wa.roll >= 0 ? "+" : "") + wa.roll.toFixed(1) + "°";

    updateInspector(lastSampleA, lastSampleB);

    scene.render();

    if (firstFrame) {
      firstFrame = false;
      const lm = $("loadMsg");
      lm.classList.add("done");
      setTimeout(() => { lm.style.display = "none"; }, 450);
    }
  });

  window.addEventListener("resize", () => engine.resize());

  /* ---------------- URL 预设参数（便于截图/自动化） ---------------- */
  (function applyUrlParams() {
    const p = new URLSearchParams(location.search);
    const entry = p.get("entry");
    if (entry && D.ENTRY_BY_ID[entry]) state.entryId = entry;
    if (p.get("mode") === "compare") state.mode = "compare";
    if (p.get("frame") != null) state.frame = Math.max(0, Math.min(D.TOTAL_FRAMES, parseFloat(p.get("frame")) || 0));
    if (p.get("play") === "0") state.playing = false;
    const sel = p.get("select");
    if (sel && D.ALL_JOINT_IDS.includes(sel)) { state.selected = sel; state.selectedSide = p.get("side") === "B" ? "B" : "A"; }
  })();

  /* ---------------- 初始化 UI 状态 ---------------- */
  entryBtns.forEach(b => b.classList.toggle("active", b.dataset.entry === state.entryId));
  updatePlayBtn();
  $("loopBtn").classList.add("active");
  fillKeyframeLists();
  updateModeChip();
  if (state.mode === "compare") setMode("compare");
  else renderInspector();
  timeline.value = String(Math.round(state.frame));
  if (!state.playing) updatePlayBtn();
  engine.resize();

  /* ---------------- 自动化 / 调试钩子（只读状态 + 操作入口） ---------------- */
  window.SignObserver = {
    state, D,
    seekFrame(f) { state.frame = f; timeline.value = String(Math.round(f)); },
    seekT(t) { seekToT(t); },
    setMode, selectJoint, setEntry, togglePlay,
    rigA, rigB, camera, scene, engine,
    sampleEntry, slerpSafe,
    project(tag, id) {
      const rig = tag === "B" ? rigB : rigA;
      return rig.projectJoint(id, camera);
    },
    getDiffIds(t) {
      const eA = D.ENTRY_BY_ID[D.CONFUSABLE_PAIR.a], eB = D.ENTRY_BY_ID[D.CONFUSABLE_PAIR.b];
      const a = sampleEntry(eA, t == null ? state.frame / D.TOTAL_FRAMES : t);
      const b = sampleEntry(eB, t == null ? state.frame / D.TOTAL_FRAMES : t);
      rigA.applySample(a); rigB.applySample(b);
      return updateDiffTable(a, b);
    }
  };
})();
