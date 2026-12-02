/* ============================================================
 * app.js — 观察器主程序：状态 / 播放循环 / 控件接线 / 面板联动
 * ============================================================ */
(function () {
  'use strict';

  var MD = window.MotionData;
  var Sk = window.Skeleton;
  var Obs = window.ObserverStage;
  var Insp = window.ObserverInspector;

  if (!window.fabric || !MD || !Sk || !Obs || !Insp) {
    document.body.insertAdjacentHTML('afterbegin',
      '<div style="padding:24px;color:#fca5a5;font-family:sans-serif">依赖加载失败：请确认 assets/fabric.min.js 与 js/ 下脚本完整。</div>');
    return;
  }

  /* ---------------- 状态（支持 URL 参数，便于自动化验证） ---------------- */
  var params = new URLSearchParams(location.search);
  var initialT = parseFloat(params.get('t'));
  var state = {
    frame: isNaN(initialT) ? 0 : Math.max(0, Math.min(MD.FRAMES - 1, initialT * MD.FPS)),
    playing: params.get('play') !== '0',
    speed: 1,
    loop: true,
    preset: params.get('preset') === 'B' ? 'B' : 'A',
    mode: params.get('mode') === 'simple' ? 'simple' : 'full',
    selected: params.get('sel') || 'wrist',
    scrubbing: false,
    options: {
      showSource: true,
      showGhost: true,
      showTrails: true,
      showArcs: true,
      showLabels: true
    }
  };

  /* 模式切换时把选中关节映射到新模式中存在的节点 */
  function mapSelectionForMode(id, modeId) {
    var ids = Sk.MODES[modeId].nodes.map(function (n) { return n.id; });
    if (ids.indexOf(id) >= 0) return id;
    if (modeId === 'simple') return (id === 'tip') ? 'ftip' : 'wrist';
    return (id === 'ftip') ? 'tip' : 'wrist';
  }
  state.selected = mapSelectionForMode(state.selected, state.mode);

  /* ---------------- DOM ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var stageWrap = $('stageWrap');
  var scrub = $('scrub');
  var btnPlay = $('btnPlay');
  var iconPlay = $('iconPlay');
  var iconPause = $('iconPause');
  var phaseStrip = $('phaseStrip');
  var presetList = $('presetList');
  var cmpRows = $('cmpRows');
  var contribList = $('contribList');

  scrub.max = String(MD.FRAMES - 1);
  $('frameTotal').textContent = String(MD.FRAMES - 1);
  $('timeDur').textContent = MD.DURATION.toFixed(2);

  /* ---------------- 舞台与检视器 ---------------- */
  var stage = new Obs.Stage(stageWrap, $('fabricStage'), $('trailLayer'));
  stage.rebuildMode(state.mode);

  var inspector = Insp.create($('inspectorPanel'), {
    onSelect: function (id) { selectJoint(id); },
    onSeek: function (f) { state.frame = f; render(); }
  });
  inspector.setSelection(state.mode, state.selected, Sk.PRESETS[state.preset].color);

  /* 轨迹缓存（按手指模式）与 A/B 分歧统计 */
  var trailCache = {};
  function getTrails(modeId) {
    if (!trailCache[modeId]) {
      trailCache[modeId] = Sk.computeTrajectories(modeId, MD.sampleLocal, MD.FRAMES, MD.FPS);
    }
    return trailCache[modeId];
  }
  var trails = getTrails(state.mode);
  var divAB = Sk.divergence(trails.A, trails.B);
  $('statMax').textContent = divAB.max.toFixed(1) + ' px @' + (divAB.maxFrame / MD.FPS).toFixed(2) + 's';

  /* ---------------- 预设卡片 ---------------- */
  var RATIO_CELLS = [
    { key: 'upperarm', label: '上臂' },
    { key: 'forearm', label: '前臂' },
    { key: 'finger1', label: '近指' },
    { key: 'finger2', label: '中指' },
    { key: 'finger3', label: '远指' },
    { key: 'fingerS', label: '单指' }
  ];
  var RATIO_DOMAIN = 1.6; // 比例条定义域

  Object.keys(Sk.PRESETS).forEach(function (key) {
    var p = Sk.PRESETS[key];
    var card = document.createElement('button');
    card.type = 'button';
    card.className = 'preset-card' + (key === state.preset ? ' active' : '');
    card.dataset.preset = key;
    card.style.setProperty('--pc', p.color);
    card.setAttribute('aria-pressed', key === state.preset ? 'true' : 'false');
    var cells = RATIO_CELLS.map(function (c) {
      var r = p.ratios[c.key];
      return '<div class="ratio-cell">' +
        '<div class="rb-name">' + c.label + '</div>' +
        '<div class="ratio-track">' +
          '<div class="ratio-fill" style="width:' + (r / RATIO_DOMAIN * 100).toFixed(1) + '%"></div>' +
          '<div class="ratio-ref" style="left:' + (1 / RATIO_DOMAIN * 100).toFixed(1) + '%" title="源比例 1.0"></div>' +
        '</div>' +
        '<div class="ratio-val">' + r.toFixed(2) + '</div>' +
      '</div>';
    }).join('');
    card.innerHTML =
      '<div class="preset-top">' +
        '<span class="preset-chip"></span>' +
        '<span class="preset-name">' + p.name + '</span>' +
        '<span class="preset-tag">' + p.tag + '</span>' +
      '</div>' +
      '<p class="preset-desc">' + p.desc + '</p>' +
      '<div class="ratio-bars">' + cells + '</div>';
    card.addEventListener('click', function () { setPreset(key); });
    presetList.appendChild(card);
  });

  function syncPresetCards() {
    presetList.querySelectorAll('.preset-card').forEach(function (c) {
      var on = c.dataset.preset === state.preset;
      c.classList.toggle('active', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function setPreset(key) {
    if (!Sk.PRESETS[key]) return;
    state.preset = key;
    syncPresetCards();
    inspector.setSelection(state.mode, state.selected, Sk.PRESETS[key].color);
    render();
  }

  /* ---------------- 相位刻度 ---------------- */
  MD.PHASES.forEach(function (ph) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'phase-tick';
    btn.textContent = ph.name;
    var center = (ph.t0 + ph.t1) / 2;
    btn.style.left = (center / MD.DURATION * 100).toFixed(2) + '%';
    btn.title = '跳到 ' + ph.name + '（' + ph.t0.toFixed(1) + 's）';
    btn.dataset.t0 = String(ph.t0);
    btn.addEventListener('click', function () {
      state.frame = ph.t0 * MD.FPS;
      render();
    });
    phaseStrip.appendChild(btn);
  });

  /* ---------------- 对比面板行与贡献分解 ---------------- */
  var CMP_DEFS = [
    { key: 'source', name: '源骨架', color: Sk.COLORS.source },
    { key: 'A', name: '预设 A', color: Sk.PRESETS.A.color },
    { key: 'B', name: '预设 B', color: Sk.PRESETS.B.color }
  ];
  cmpRows.innerHTML = CMP_DEFS.map(function (d) {
    return '<div class="cmp-row">' +
      '<span class="cmp-swatch" style="background:' + d.color + '"></span>' +
      '<span class="cmp-name">' + d.name + '</span>' +
      '<span class="cmp-coord" id="cmpCoord-' + d.key + '">–</span>' +
    '</div>';
  }).join('');

  function buildContrib() {
    var mode = Sk.MODES[state.mode];
    var rows = mode.segments.map(function (s) {
      var rA = Sk.PRESETS.A.ratios[s.id];
      var rB = Sk.PRESETS.B.ratios[s.id];
      return { name: s.name, rA: rA, rB: rB, dL: s.sourceLen * (rB - rA) };
    });
    var maxAbs = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.dL); }));
    contribList.innerHTML = rows.map(function (r) {
      var w = Math.max(3, Math.abs(r.dL) / maxAbs * 100);
      return '<div class="contrib-row" title="比例 ' + r.rA.toFixed(2) + ' → ' + r.rB.toFixed(2) + '；ΔL 为两预设骨长差">' +
        '<span class="contrib-name">' + r.name + '</span>' +
        '<span class="contrib-track"><span class="contrib-fill" style="width:' + w.toFixed(1) + '%"></span></span>' +
        '<span class="contrib-dl">ΔL ' + (r.dL >= 0 ? '+' : '') + r.dL.toFixed(1) + '</span>' +
      '</div>';
    }).join('');
    $('cmpModeTag').textContent = state.mode === 'full' ? '完整三节手指' : '简化单节手指';
    $('cmpNote').textContent = state.mode === 'full'
      ? 'Δtip = Σ ΔLₖ·uₖ：两预设旋转完全相同，每段比例差沿该段当前方向贡献位移，逐级合成到指尖；柱条为各段骨长差 |ΔLₖ|。'
      : '简化模式下手指合并为单节（比例 ' + Sk.PRESETS.A.ratios.fingerS.toFixed(2) + ' → ' + Sk.PRESETS.B.ratios.fingerS.toFixed(2) + '）；上臂、前臂的比例贡献与肩肘腕层级和完整模式完全一致。';
  }
  buildContrib();

  /* ---------------- 选择关节 ---------------- */
  function selectJoint(id) {
    if (!id) return;
    state.selected = id;
    inspector.setSelection(state.mode, id, Sk.PRESETS[state.preset].color);
    render();
  }

  /* Fabric 画布点击 / 悬停命中（设计坐标最近邻） */
  stage.fc.on('mouse:down', function (opt) {
    if (!opt.e) return;
    var p = stage.fc.getPointer(opt.e);
    var pose = Sk.buildPose(MD.sampleLocal(state.frame / MD.FPS), state.mode, state.preset);
    var id = stage.hitTest(p.x, p.y, pose);
    if (id) selectJoint(id);
  });
  stage.fc.on('mouse:move', function (opt) {
    if (!opt.e || opt.e.pointerType === 'touch') return;
    var p = stage.fc.getPointer(opt.e);
    var pose = Sk.buildPose(MD.sampleLocal(state.frame / MD.FPS), state.mode, state.preset);
    stage.setHoverCursor(!!stage.hitTest(p.x, p.y, pose));
  });

  /* ---------------- 播放控制 ---------------- */
  function updatePlayButton() {
    iconPlay.hidden = state.playing;
    iconPause.hidden = !state.playing;
    btnPlay.setAttribute('aria-label', state.playing ? '暂停' : '播放');
  }
  function togglePlay() {
    state.playing = !state.playing;
    updatePlayButton();
  }
  btnPlay.addEventListener('click', togglePlay);
  $('btnHome').addEventListener('click', function () { state.frame = 0; render(); });
  $('btnEnd').addEventListener('click', function () {
    state.frame = MD.FRAMES - 1; state.playing = false; updatePlayButton(); render();
  });
  function stepFrame(delta) {
    state.playing = false; updatePlayButton();
    state.frame = Math.max(0, Math.min(MD.FRAMES - 1, Math.round(state.frame) + delta));
    render();
  }
  $('btnStepBack').addEventListener('click', function () { stepFrame(-1); });
  $('btnStepFwd').addEventListener('click', function () { stepFrame(1); });

  $('speedSel').addEventListener('change', function (e) { state.speed = parseFloat(e.target.value); });
  $('loopChk').addEventListener('change', function (e) { state.loop = e.target.checked; });

  /* 时间轴拖拽：拖动期间暂停自动推进 */
  scrub.addEventListener('input', function () {
    state.frame = parseInt(scrub.value, 10);
    render();
  });
  scrub.addEventListener('pointerdown', function () { state.scrubbing = true; });
  window.addEventListener('pointerup', function () { state.scrubbing = false; });
  window.addEventListener('pointercancel', function () { state.scrubbing = false; });

  /* 键盘快捷键（表单控件内不拦截，避免与原生行为冲突） */
  window.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(tag)) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
    else if (e.code === 'Home') { e.preventDefault(); state.frame = 0; render(); }
    else if (e.code === 'End') { e.preventDefault(); state.frame = MD.FRAMES - 1; render(); }
  });

  /* ---------------- 模式与显示开关 ---------------- */
  $('fingerSeg').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    setMode(btn.dataset.mode);
  });
  function setMode(modeId) {
    if (modeId === state.mode) return;
    state.mode = modeId;
    state.selected = mapSelectionForMode(state.selected, modeId);
    document.querySelectorAll('#fingerSeg button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.mode === modeId);
    });
    trails = getTrails(modeId);
    divAB = Sk.divergence(trails.A, trails.B);
    $('statMax').textContent = divAB.max.toFixed(1) + ' px @' + (divAB.maxFrame / MD.FPS).toFixed(2) + 's';
    stage.rebuildMode(modeId);
    inspector.setSelection(modeId, state.selected, Sk.PRESETS[state.preset].color);
    buildContrib();
    render();
  }

  [['optSource', 'showSource'], ['optGhost', 'showGhost'], ['optTrails', 'showTrails'],
   ['optArcs', 'showArcs'], ['optLabels', 'showLabels']].forEach(function (pair) {
    $(pair[0]).addEventListener('change', function (e) {
      state.options[pair[1]] = e.target.checked;
      render();
    });
  });

  /* ---------------- 尺寸自适应 ---------------- */
  var resizeQueued = false;
  function queueResize() {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(function () { resizeQueued = false; stage.resize(); });
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(queueResize).observe(stageWrap);
  }
  window.addEventListener('resize', queueResize);
  window.addEventListener('load', function () { stage.resize(); });

  /* ---------------- 每帧渲染 ---------------- */
  var phaseBtns = Array.prototype.slice.call(phaseStrip.querySelectorAll('.phase-tick'));

  function render() {
    var t = state.frame / MD.FPS;
    var loc = MD.sampleLocal(t);
    var poseSource = Sk.buildPose(loc, state.mode, 'source');
    var poseA = Sk.buildPose(loc, state.mode, 'A');
    var poseB = Sk.buildPose(loc, state.mode, 'B');

    var tipA = poseA.nodes[poseA.nodes.length - 1];
    var tipB = poseB.nodes[poseB.nodes.length - 1];
    var tipS = poseSource.nodes[poseSource.nodes.length - 1];
    var dAB = Math.hypot(tipA.x - tipB.x, tipA.y - tipB.y);

    stage.render({
      poses: { source: poseSource, A: poseA, B: poseB },
      preset: state.preset,
      selectedId: state.selected,
      frameFloat: state.frame,
      trails: trails,
      opt: state.options,
      deltaAB: dAB
    });

    var activePose = state.preset === 'A' ? poseA : poseB;
    inspector.sync(state.frame, activePose);

    // 时间轴 / HUD
    var frameInt = Math.round(state.frame);
    scrub.value = String(frameInt);
    scrub.style.setProperty('--p', (state.frame / (MD.FRAMES - 1) * 100).toFixed(2) + '%');
    $('timeCur').textContent = t.toFixed(2);
    $('frameCur').textContent = String(frameInt);
    var ph = MD.phaseAt(t);
    $('phaseName').textContent = ph.name;
    phaseBtns.forEach(function (b) {
      var t0 = parseFloat(b.dataset.t0);
      b.classList.toggle('current', Math.abs(t - t0) < 0.9 || (t >= t0 && t < t0 + 1.2));
    });
    $('hudDelta').textContent = 'Δ A→B ' + Math.round(dAB) + ' px';
    var selNode = activePose.nodes.filter(function (n) { return n.id === state.selected; })[0];
    $('hudSel').textContent = '选中：' + (selNode ? selNode.name : state.selected);

    // 对比面板实时坐标
    $('cmpCoord-source').textContent = '(' + Math.round(tipS.x) + ', ' + Math.round(tipS.y) + ')';
    $('cmpCoord-A').textContent = '(' + Math.round(tipA.x) + ', ' + Math.round(tipA.y) + ')';
    $('cmpCoord-B').textContent = '(' + Math.round(tipB.x) + ', ' + Math.round(tipB.y) + ')';
    $('statDelta').textContent = Math.round(dAB) + ' px';
  }

  /* ---------------- 主循环 ---------------- */
  var lastTs = null;
  function tick(ts) {
    if (lastTs == null) lastTs = ts;
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (state.playing && !state.scrubbing) {
      state.frame += dt * MD.FPS * state.speed;
      if (state.frame >= MD.FRAMES - 1) {
        if (state.loop) {
          state.frame = state.frame % (MD.FRAMES - 1);
        } else {
          state.frame = MD.FRAMES - 1;
          state.playing = false;
          updatePlayButton();
        }
      }
    }
    render();
    requestAnimationFrame(tick);
  }

  updatePlayButton();
  render();
  requestAnimationFrame(tick);

  /* 调试 / 自动化钩子 */
  window.ObserverApp = {
    state: state, stage: stage,
    selectJoint: selectJoint, setPreset: setPreset, setMode: setMode,
    seek: function (f) { state.frame = f; render(); }
  };
})();
