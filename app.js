/* ============================================================
 * 手语手势重叠判定实验室
 * Konva 实现：触发区 / 手部标记 / 重叠裁决 / 拖拽缩放 / 实时读数
 * 判定：位置覆盖 + 手势类型（简化为选择）+ 匹配度分级 + 层级 + 距离
 * ============================================================ */
(function () {
  'use strict';

  if (!window.Konva) {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div style="position:fixed;inset:0;display:grid;place-items:center;background:#060a15;color:#ffb443;font:16px sans-serif;z-index:99;padding:24px;text-align:center">Konva 库未能加载（vendor/konva.min.js）。请通过本地静态服务器或检查 vendor 目录后刷新。</div>'
    );
    throw new Error('Konva global not found');
  }

  var Konva = window.Konva;

  /* ---------------- 常量与手势定义 ---------------- */
  var WORLD_W = 1000;
  var WORLD_H = 640;
  var R_MIN = 82;
  var R_MAX = 230;
  var HANDLE_HIT = 34; // 逻辑坐标下的手柄命中半径（放大触控目标）

  var GESTURES = [
    { id: 'hello', name: '你好', full: '你好 · 挥手致意', emoji: '👋', family: 'palm', color: '#39e1ff', key: '1' },
    { id: 'thanks', name: '谢谢', full: '谢谢 · 平掌前送', emoji: '✋', family: 'palm', color: '#ffb443', key: '2' },
    { id: 'love', name: '爱', full: '爱 · 我爱你手势', emoji: '🤟', family: 'love', color: '#ff5c9d', key: '3' },
    { id: 'one', name: '数字一', full: '数字 1 · 食指伸出', emoji: '☝️', family: 'point', color: '#9d7bff', key: '4' }
  ];
  var GMAP = {};
  GESTURES.forEach(function (g) { GMAP[g.id] = g; });

  // 手势匹配度：完全一致 1；同手形族 0.5（模拟简化识别中的形近）；否则 0.08
  function matchDegree(a, b) {
    if (a === b) return 1;
    var ga = GMAP[a], gb = GMAP[b];
    if (ga && gb && ga.family === gb.family) return 0.5;
    return 0.08;
  }

  // 三个预置对照触发区（刻意两两相交并形成三重重叠点 X）
  // prio = 区域层级，数值越大越靠上、重叠裁决中越优先（A 顶层 L3 / B 中层 L2 / C 底层 L1）
  var PRESET_ZONES = [
    { id: 'z-a', name: 'A · 你好对照区', gestureId: 'hello', x: 290, y: 262, r: 156, prio: 3 },
    { id: 'z-b', name: 'B · 谢谢对照区', gestureId: 'thanks', x: 548, y: 262, r: 156, prio: 2 },
    { id: 'z-c', name: 'C · 爱对照区', gestureId: 'love', x: 419, y: 432, r: 150, prio: 1 }
  ];

  // 导览动线站点（均在对应区内或三重重叠点）
  var ST = {
    start: { x: 110, y: 560 },
    s1: { x: 290, y: 330 },   // A 区内下部
    x: { x: 415, y: 300 },    // A/B/C 三重重叠点
    s2: { x: 548, y: 330 },   // B 区内下部
    s3: { x: 419, y: 488 }    // C 区内下部
  };
  var GUIDE_ROUTE = [ST.start, ST.s1, ST.x, ST.s2, ST.x, ST.s3];
  var GUIDE_PINS = [
    { p: ST.s1, n: '1', color: GMAP.hello.color },
    { p: ST.x, n: '2', color: '#dce8ff' },
    { p: ST.s2, n: '3', color: GMAP.thanks.color },
    { p: ST.s3, n: '4', color: GMAP.love.color }
  ];

  var DEMO_SCRIPT = [
    { k: 'gesture', g: 'hello', ms: 480, step: 0 },
    { k: 'move', to: ST.start, ms: 260, step: 0 },
    { k: 'move', to: ST.s1, ms: 1500, step: 0 },
    { k: 'wait', ms: 460, step: 0 },
    { k: 'move', to: ST.x, ms: 1150, step: 1 },
    { k: 'wait', ms: 300, step: 1 },
    { k: 'gesture', g: 'thanks', ms: 780, step: 1 },
    { k: 'wait', ms: 320, step: 1 },
    { k: 'move', to: ST.s2, ms: 1250, step: 2 },
    { k: 'wait', ms: 460, step: 2 },
    { k: 'move', to: ST.x, ms: 1150, step: 2 },
    { k: 'gesture', g: 'love', ms: 780, step: 3 },
    { k: 'wait', ms: 320, step: 3 },
    { k: 'move', to: ST.s3, ms: 1150, step: 3 },
    { k: 'wait', ms: 1050, step: 3 },
    { k: 'end' }
  ];

  /* ---------------- 运行状态 ---------------- */
  var zones = [];
  var selectedGesture = 'hello';
  var hand = { x: ST.x.x, y: ST.x.y }; // 初始停在三重重叠点，首帧即展示裁决
  var view = { s: 1, ox: 0, oy: 0, cw: 0, ch: 0 };
  var interaction = null; // {type:'drag'|'resize', zone, dx, dy}
  var demo = { on: false, i: 0, seg: null, segStart: 0, from: null };
  var effectiveId = null;
  var zoneSeq = 100;

  /* ---------------- DOM ---------------- */
  var wrap = document.getElementById('stage-wrap');
  var gestureSelector = document.getElementById('gesture-selector');
  var zoneListEl = document.getElementById('zone-list');
  var logEl = document.getElementById('event-log');
  var activeNameEl = document.getElementById('active-name');
  var activeDotEl = document.getElementById('active-dot');
  var activeMetaEl = document.getElementById('active-meta');
  var activeReasonEl = document.getElementById('active-reason');
  var activeCardEl = document.getElementById('active-card');
  var btnDemo = document.getElementById('btn-demo');
  var demoBadge = document.getElementById('demo-badge');
  var guideStepEls = Array.prototype.slice.call(document.querySelectorAll('#guide-steps li'));

  /* ---------------- 工具 ---------------- */
  function hexToRgba(hex, a) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function zoneById(id) {
    for (var i = 0; i < zones.length; i++) if (zones[i].id === id) return zones[i];
    return null;
  }
  function nowTime() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /* ---------------- 事件流日志 ---------------- */
  function addLog(text, kind) {
    kind = kind || 'info';
    var li = document.createElement('li');
    li.className = 'log-' + kind;
    var t = document.createElement('span');
    t.className = 'log-time';
    t.textContent = nowTime();
    var s = document.createElement('span');
    s.textContent = text;
    li.appendChild(t);
    li.appendChild(s);
    logEl.insertBefore(li, logEl.firstChild);
    while (logEl.children.length > 26) logEl.removeChild(logEl.lastChild);
  }

  /* ---------------- 手势选择器 ---------------- */
  function buildGestureSelector() {
    GESTURES.forEach(function (g) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'g-btn';
      b.dataset.gesture = g.id;
      b.setAttribute('aria-pressed', 'false');
      b.style.setProperty('--gc', g.color);
      b.style.setProperty('--gc-soft', hexToRgba(g.color, 0.16));
      b.innerHTML =
        '<span class="g-key">' + g.key + '</span>' +
        '<span class="g-emoji" aria-hidden="true">' + g.emoji + '</span>' +
        '<span class="g-name">' + g.name + '</span>';
      b.title = g.full + '（快捷键 ' + g.key + '）';
      b.addEventListener('click', function () {
        stopDemo();
        selectGesture(g.id);
      });
      gestureSelector.appendChild(b);
    });
  }
  function syncGestureButtons() {
    Array.prototype.forEach.call(gestureSelector.children, function (b) {
      var on = b.dataset.gesture === selectedGesture;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function selectGesture(id, silent) {
    if (!GMAP[id]) return;
    selectedGesture = id;
    syncGestureButtons();
    syncHandStyle();
    evaluate({ silent: !!silent });
  }

  /* ---------------- Konva 舞台 ---------------- */
  var stage = new Konva.Stage({
    container: wrap,
    width: wrap.clientWidth || 900,
    height: wrap.clientHeight || 576
  });
  var layer = new Konva.Layer({ listening: false });
  stage.add(layer);

  var world = new Konva.Group();
  layer.add(world);

  var guideGroup = new Konva.Group();
  var zoneRoot = new Konva.Group();
  var pinGroup = new Konva.Group();
  var linkRoot = new Konva.Group();
  var handRoot = new Konva.Group();
  world.add(guideGroup);
  world.add(zoneRoot);
  world.add(pinGroup);
  world.add(linkRoot);
  world.add(handRoot);

  // 导览动线
  var routePoints = [];
  GUIDE_ROUTE.forEach(function (p) { routePoints.push(p.x, p.y); });
  guideGroup.add(new Konva.Line({
    points: routePoints,
    stroke: 'rgba(196, 218, 255, 0.55)',
    strokeWidth: 2,
    dash: [12, 10],
    lineCap: 'round',
    lineJoin: 'round'
  }));
  // 路径节点小点
  var seen = {};
  GUIDE_ROUTE.forEach(function (p) {
    var key = p.x + ',' + p.y;
    if (seen[key]) return;
    seen[key] = 1;
    guideGroup.add(new Konva.Circle({ x: p.x, y: p.y, radius: 4, fill: '#dce8ff', opacity: 0.85 }));
  });
  var startLabel = new Konva.Text({
    x: ST.start.x - 35, y: ST.start.y + 16, width: 70,
    text: '起点', fontSize: 13, fill: '#94a6cf', align: 'center', fontStyle: 'bold'
  });
  guideGroup.add(startLabel);

  // 编号站 pin（画在区域之上，保证可见）
  GUIDE_PINS.forEach(function (pin) {
    var pg = new Konva.Group({ x: pin.p.x, y: pin.p.y });
    pg.add(new Konva.Circle({
      radius: 16, fill: 'rgba(8, 15, 34, 0.92)', stroke: pin.color, strokeWidth: 2.5,
      shadowColor: pin.color, shadowBlur: 10
    }));
    pg.add(new Konva.Text({
      text: pin.n, fontSize: 16, fontStyle: 'bold', fill: '#ffffff',
      width: 32, x: -16, y: -9, align: 'center'
    }));
    pinGroup.add(pg);
  });

  // 手部标记
  var handGroup = new Konva.Group({ x: hand.x, y: hand.y });
  var handPulse = new Konva.Circle({ radius: 30, stroke: '#ffffff', strokeWidth: 2, opacity: 0.5 });
  var handGlow = new Konva.Circle({ radius: 27, fill: GMAP[selectedGesture].color, opacity: 0.22, shadowColor: GMAP[selectedGesture].color, shadowBlur: 34 });
  var handRing = new Konva.Circle({ radius: 24, fill: 'rgba(255,255,255,0.14)', stroke: '#ffffff', strokeWidth: 2.5 });
  var handEmoji = new Konva.Text({
    text: GMAP[selectedGesture].emoji, fontSize: 30, width: 44, x: -22, y: -19, align: 'center'
  });
  var handLabel = new Konva.Text({
    text: '手部标记', fontSize: 12, fontStyle: 'bold', fill: '#d6e4ff',
    width: 84, x: -42, y: 31, align: 'center'
  });
  handGroup.add(handPulse, handGlow, handRing, handEmoji, handLabel);
  handRoot.add(handGroup);

  function syncHandStyle() {
    var g = GMAP[selectedGesture];
    handEmoji.text(g.emoji);
    handGlow.fill(g.color);
    handGlow.shadowColor(g.color);
  }

  /* ---------------- 触发区节点与面板行 ---------------- */
  function buildZoneNode(z) {
    var color = GMAP[z.gestureId].color;
    var g = new Konva.Group({ x: z.x, y: z.y });

    var pulse = new Konva.Circle({ radius: z.r, stroke: color, strokeWidth: 2, opacity: 0 });
    var body = new Konva.Circle({
      radius: z.r, fill: hexToRgba(color, 0.1), stroke: color, strokeWidth: 2.4,
      shadowColor: color, shadowBlur: 0, shadowOpacity: 0.9
    });
    var ring = new Konva.Circle({ radius: z.r - 9, stroke: color, strokeWidth: 1.4, dash: [5, 7], opacity: 0.2 });

    var emoji = new Konva.Text({
      text: GMAP[z.gestureId].emoji, fontSize: 42, width: 72, x: -36, y: -26, align: 'center', opacity: 0.92
    });

    // 顶部名称标签（左侧内嵌层级 chip；位置略低于环顶，避开中央重叠点的导览 pin）
    var tag = new Konva.Group({ y: -z.r + 52 });
    var tagBg = new Konva.Rect({
      x: -108, y: -14, width: 216, height: 28, cornerRadius: 14,
      fill: 'rgba(5, 11, 26, 0.82)', stroke: color, strokeWidth: 1.2
    });
    var tagText = new Konva.Text({
      text: z.name + ' ' + GMAP[z.gestureId].emoji,
      fontSize: 14, fontStyle: 'bold', fill: '#eef4ff',
      width: 182, x: -82, y: -8.5, align: 'center'
    });
    var layerBadge = new Konva.Group({ x: -91, y: 0 });
    var layerCircle = new Konva.Circle({ radius: 11.5, fill: '#0a1328', stroke: color, strokeWidth: 2 });
    var layerText = new Konva.Text({
      text: 'L' + z.prio, fontSize: 10.5, fontStyle: 'bold', fill: color,
      width: 23, x: -11.5, y: -6.5, align: 'center'
    });
    layerBadge.add(layerCircle, layerText);
    tag.add(tagBg, tagText, layerBadge);

    // 右下环上计数徽章
    var countBadge = new Konva.Group({ x: z.r * 0.7, y: z.r * 0.7 });
    var countCircle = new Konva.Circle({ radius: 16, fill: '#0a1328', stroke: color, strokeWidth: 2.4, shadowColor: color, shadowBlur: 8 });
    var countText = new Konva.Text({
      text: '0', fontSize: 16, fontStyle: 'bold', fill: '#ffffff',
      width: 32, x: -16, y: -9, align: 'center'
    });
    countBadge.add(countCircle, countText);

    // 底部状态胶囊（仅生效区显示）
    var status = new Konva.Group({ y: z.r - 27, visible: false });
    var statusBg = new Konva.Rect({
      x: -78, y: -13, width: 156, height: 26, cornerRadius: 13,
      fill: 'rgba(5, 11, 26, 0.85)', stroke: color, strokeWidth: 1.6
    });
    var statusText = new Konva.Text({
      text: '生效中', fontSize: 13, fontStyle: 'bold', fill: '#f2f7ff',
      width: 156, x: -78, y: -7, align: 'center'
    });
    status.add(statusBg, statusText);

    // 右侧缩放手柄
    var handle = new Konva.Group({ x: z.r, y: 0 });
    var handleOuter = new Konva.Circle({ radius: 11, fill: '#f4f8ff', stroke: color, strokeWidth: 3 });
    var handleInner = new Konva.Circle({ radius: 3.6, fill: color });
    handle.add(handleOuter, handleInner);

    g.add(pulse, body, ring, emoji, tag, countBadge, status, handle);
    zoneRoot.add(g);

    // 手部→中心距离连线与中点读数
    var linkLine = new Konva.Line({
      points: [hand.x, hand.y, z.x, z.y], stroke: color, strokeWidth: 1.6,
      dash: [6, 6], opacity: 0.1
    });
    var linkLabelG = new Konva.Group({ visible: false });
    var linkBg = new Konva.Rect({ x: -22, y: -10, width: 44, height: 20, cornerRadius: 10, fill: 'rgba(5,11,26,0.82)', stroke: color, strokeWidth: 1 });
    var linkText = new Konva.Text({ text: '0', fontSize: 12, fontStyle: 'bold', fill: color, width: 44, x: -22, y: -7, align: 'center' });
    linkLabelG.add(linkBg, linkText);
    linkRoot.add(linkLine, linkLabelG);

    z.node = {
      g: g, pulse: pulse, body: body, ring: ring, emoji: emoji,
      tag: tag, tagBg: tagBg, tagText: tagText,
      layerBadge: layerBadge, layerCircle: layerCircle, layerText: layerText,
      countBadge: countBadge, countCircle: countCircle, countText: countText,
      status: status, statusBg: statusBg, statusText: statusText,
      handle: handle, handleOuter: handleOuter, handleInner: handleInner,
      linkLine: linkLine, linkLabelG: linkLabelG, linkBg: linkBg, linkText: linkText
    };
  }

  function layoutZoneNode(z) {
    var n = z.node;
    n.g.position({ x: z.x, y: z.y });
    n.pulse.radius(z.r);
    n.body.radius(z.r);
    n.ring.radius(z.r - 9);
    n.tag.y(-z.r + 52);
    n.countBadge.position({ x: z.r * 0.7, y: z.r * 0.7 });
    n.status.y(z.r - 27);
    n.handle.position({ x: z.r, y: 0 });
  }

  function styleZoneNode(z) {
    var color = GMAP[z.gestureId].color;
    var n = z.node;
    n.body.stroke(color);
    n.body.fill(hexToRgba(color, 0.1));
    n.body.shadowColor(color);
    n.ring.stroke(color);
    n.emoji.text(GMAP[z.gestureId].emoji);
    n.tagBg.stroke(color);
    n.tagText.text(z.name + ' ' + GMAP[z.gestureId].emoji);
    n.layerText.fill(color);
    n.layerCircle.stroke(color);
    n.countCircle.stroke(color);
    n.statusBg.stroke(color);
    n.handleOuter.stroke(color);
    n.handleInner.fill(color);
    n.linkLine.stroke(color);
    n.linkBg.stroke(color);
    n.linkText.fill(color);
    if (z.ui) {
      z.ui.row.style.setProperty('--zc', color);
      z.ui.row.style.setProperty('--zc-soft', hexToRgba(color, 0.15));
      z.ui.select.value = z.gestureId;
    }
  }

  function buildZoneRow(z) {
    var color = GMAP[z.gestureId].color;
    var li = document.createElement('li');
    li.className = 'zone-row';
    li.dataset.zoneId = z.id;
    li.style.setProperty('--zc', color);
    li.style.setProperty('--zc-soft', hexToRgba(color, 0.15));
    li.innerHTML =
      '<div class="z-head">' +
        '<span class="z-dot"></span>' +
        '<span class="z-name"></span>' +
        '<span class="z-prio" data-ref="prio">L1</span>' +
        '<span class="z-tools">' +
          '<button type="button" class="mini" data-act="up" title="提高层级（向上覆盖）" aria-label="提高 ' + z.name + ' 层级">▲</button>' +
          '<button type="button" class="mini" data-act="down" title="降低层级" aria-label="降低 ' + z.name + ' 层级">▼</button>' +
          '<button type="button" class="mini danger" data-act="del" title="删除该触发区" aria-label="删除 ' + z.name + '">✕</button>' +
        '</span>' +
      '</div>' +
      '<div class="z-gesture"><select data-act="gesture" aria-label="' + z.name + ' 绑定的手势"></select></div>' +
      '<div class="z-metrics">' +
        '<div class="metric"><span class="m-label">触发次数</span><span class="m-count" data-ref="count">0</span></div>' +
        '<div class="metric"><span class="m-label">距中心距离</span><span class="m-dist" data-ref="dist">—</span></div>' +
        '<div class="metric"><span class="m-label">当前状态</span><span class="m-state st-out" data-ref="state">未覆盖</span></div>' +
      '</div>' +
      '<div class="z-bar"><i data-ref="bar"></i></div>';
    li.querySelector('.z-name').textContent = z.name;
    var sel = li.querySelector('select');
    GESTURES.forEach(function (g) {
      var opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.emoji + ' ' + g.name;
      sel.appendChild(opt);
    });
    sel.value = z.gestureId;
    zoneListEl.appendChild(li);
    z.ui = {
      row: li,
      prio: li.querySelector('[data-ref="prio"]'),
      count: li.querySelector('[data-ref="count"]'),
      dist: li.querySelector('[data-ref="dist"]'),
      state: li.querySelector('[data-ref="state"]'),
      bar: li.querySelector('[data-ref="bar"]'),
      select: sel
    };
  }

  /* ---------------- 区域集合管理 ---------------- */
  // 按 prio 重排 Konva 节点（prio 小的先画在底层，大的在上层）；面板行保持 zones 数组顺序
  // 注意：Konva 的 node.remove() 是“把自己从父容器移除”，没有 parent.remove(child) 用法
  function refreshLayersAndOrder() {
    var byPrioAsc = zones.slice().sort(function (a, b) { return a.prio - b.prio; });
    byPrioAsc.forEach(function (z) {
      if (z.node) {
        z.node.g.remove();      // 先把区域组从 zoneRoot 摘除
        zoneRoot.add(z.node.g); // 再按层级升序重新追加（越后越在上层）
      }
    });
  }
  // 从上到下（命中测试）顺序
  function zonesTopFirst() {
    return zones.slice().sort(function (a, b) { return b.prio - a.prio; });
  }

  function loadPreset() {
    stopDemo(false);
    // 销毁旧区域节点与旧距离连线，清空面板行
    if (zoneRoot.children) zoneRoot.destroyChildren();
    if (linkRoot.children) linkRoot.destroyChildren();
    zoneListEl.innerHTML = '';
    zones = [];
    zoneSeq = 100;
    PRESET_ZONES.forEach(function (spec) {
      var z = {
        id: spec.id, name: spec.name, gestureId: spec.gestureId,
        x: spec.x, y: spec.y, r: spec.r, prio: spec.prio,
        count: 0, flash: 0, _qual: false, _cur: null, node: null, ui: null
      };
      zones.push(z);
      buildZoneNode(z);
      layoutZoneNode(z);
      styleZoneNode(z);
      buildZoneRow(z);
    });
    refreshLayersAndOrder();
    effectiveId = null;
    evaluate({ silent: true });
  }

  function resetCounts() {
    zones.forEach(function (z) { z.count = 0; z.flash = 0; z._qual = false; });
    evaluate({ silent: true });
  }

  function addZone() {
    zoneSeq += 1;
    var idx = zones.length;
    var g = GESTURES[idx % GESTURES.length];
    var maxPrio = zones.reduce(function (m, z) { return Math.max(m, z.prio); }, 0);
    var z = {
      id: 'z-user-' + zoneSeq,
      name: '自定义区 ' + zoneSeq,
      gestureId: g.id,
      x: clamp(470 + ((idx % 3) - 1) * 70, 120, WORLD_W - 120),
      y: clamp(300 + (idx % 2) * 80, 120, WORLD_H - 120),
      r: 128,
      prio: maxPrio + 1,
      count: 0, flash: 0, _qual: false, _cur: null, node: null, ui: null
    };
    zones.push(z);
    buildZoneNode(z);
    layoutZoneNode(z);
    styleZoneNode(z);
    buildZoneRow(z);
    refreshLayersAndOrder();
    addLog('新增触发区「' + z.name + '」绑定手势 ' + g.emoji + g.name + '，位于最上层（层级 L' + z.prio + '）', 'info');
    evaluate();
    return z;
  }

  function removeZone(z) {
    var idx = zones.indexOf(z);
    if (idx < 0) return;
    if (z.node) z.node.g.destroy();
    // 连线节点在 linkRoot 中，单独销毁
    if (z.node && z.node.linkLine) { z.node.linkLine.destroy(); z.node.linkLabelG.destroy(); }
    if (z.ui) z.ui.row.remove();
    zones.splice(idx, 1);
    refreshLayersAndOrder();
    addLog('已删除触发区「' + z.name + '」，覆盖关系重算', 'info');
    evaluate();
  }

  function moveLayer(z, dir) {
    // 在层级排序中与相邻层级交换 prio（dir=+1 上移一层，dir=-1 下移一层）
    var sorted = zones.slice().sort(function (a, b) { return a.prio - b.prio; });
    var i = sorted.indexOf(z);
    var j = i + dir;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    var other = sorted[j];
    var tmpPrio = z.prio;
    z.prio = other.prio;
    other.prio = tmpPrio;
    refreshLayersAndOrder();
    addLog('层级调整：「' + z.name + '」→ L' + z.prio + '（' + (dir > 0 ? '上移，重叠时同级匹配下优先生效' : '下移') + '）', 'switch');
    evaluate();
  }

  // 面板事件委托：层级 / 删除 / 重绑手势
  zoneListEl.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn) return;
    var row = e.target.closest('.zone-row');
    var z = row ? zoneById(row.dataset.zoneId) : null;
    if (!z) return;
    var act = btn.dataset.act;
    if (act === 'up') moveLayer(z, 1);
    else if (act === 'down') moveLayer(z, -1);
    else if (act === 'del') removeZone(z);
  });
  zoneListEl.addEventListener('change', function (e) {
    var sel = e.target.closest ? e.target.closest('select[data-act="gesture"]') : null;
    if (!sel) return;
    var row = e.target.closest('.zone-row');
    var z = row ? zoneById(row.dataset.zoneId) : null;
    if (!z || !GMAP[sel.value]) return;
    z.gestureId = sel.value;
    styleZoneNode(z);
    addLog('「' + z.name + '」绑定手势改为 ' + GMAP[sel.value].emoji + GMAP[sel.value].name + '，判定即时更新', 'info');
    evaluate();
  });

  /* ---------------- 坐标映射（逻辑世界 ↔ 舞台 CSS 像素） ---------------- */
  function resizeStage() {
    var cw = wrap.clientWidth || WORLD_W;
    var ch = wrap.clientHeight || Math.round(WORLD_H * cw / WORLD_W);
    stage.size({ width: cw, height: ch });
    var s = Math.min(cw / WORLD_W, ch / WORLD_H);
    view.s = s;
    view.ox = (cw - WORLD_W * s) / 2;
    view.oy = (ch - WORLD_H * s) / 2;
    view.cw = cw; view.ch = ch;
    world.scale({ x: s, y: s });
    world.position({ x: view.ox, y: view.oy });
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeStage).observe(wrap);
  }
  window.addEventListener('resize', resizeStage);

  function pointerToLogical(e) {
    var rect = wrap.getBoundingClientRect();
    var cx, cy;
    if (e.touches && e.touches.length) { cx = e.touches[0].clientX; cy = e.touches[0].clientY; }
    else if (e.changedTouches && e.changedTouches.length) { cx = e.changedTouches[0].clientX; cy = e.changedTouches[0].clientY; }
    else { cx = e.clientX; cy = e.clientY; }
    var cssX = cx - rect.left;
    var cssY = cy - rect.top;
    return { x: (cssX - view.ox) / view.s, y: (cssY - view.oy) / view.s };
  }
  function viewToClient(lx, ly) {
    var rect = wrap.getBoundingClientRect();
    return { x: rect.left + view.ox + lx * view.s, y: rect.top + view.oy + ly * view.s };
  }

  function hitHandle(p) {
    var top = zonesTopFirst();
    for (var k = 0; k < top.length; k++) {
      var z = top[k];
      var hx = z.x + z.r, hy = z.y;
      if (Math.hypot(p.x - hx, p.y - hy) <= HANDLE_HIT) return z;
    }
    return null;
  }
  function hitZone(p) {
    var top = zonesTopFirst();
    for (var i = 0; i < top.length; i++) {
      var z = top[i];
      if (Math.hypot(p.x - z.x, p.y - z.y) <= z.r) return z;
    }
    return null;
  }

  function setHand(p) {
    hand.x = clamp(p.x, 0, WORLD_W);
    hand.y = clamp(p.y, 0, WORLD_H);
  }

  /* ---------------- 指针交互（原生 Pointer Events，坐标全部自行换算） ---------------- */
  wrap.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (demo.on) stopDemo(true);
    try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    var p = pointerToLogical(e);
    setHand(p);
    var hz = hitHandle(p);
    if (hz) {
      interaction = { type: 'resize', zone: hz };
      wrap.style.cursor = 'nwse-resize';
    } else {
      var z = hitZone(p);
      if (z) {
        interaction = { type: 'drag', zone: z, dx: p.x - z.x, dy: p.y - z.y };
        wrap.style.cursor = 'grabbing';
      }
    }
    evaluate();
  });

  wrap.addEventListener('pointermove', function (e) {
    var p = pointerToLogical(e);
    if (interaction) {
      var z = interaction.zone;
      if (interaction.type === 'drag') {
        z.x = clamp(p.x - interaction.dx, 34, WORLD_W - 34);
        z.y = clamp(p.y - interaction.dy, 34, WORLD_H - 34);
        layoutZoneNode(z);
      } else {
        z.r = clamp(Math.hypot(p.x - z.x, p.y - z.y), R_MIN, R_MAX);
        layoutZoneNode(z);
      }
      setHand(p);
      evaluate();
    } else if (!demo.on) {
      setHand(p);
      // 悬停光标提示
      if (hitHandle(p)) wrap.style.cursor = 'nwse-resize';
      else if (hitZone(p)) wrap.style.cursor = 'grab';
      else wrap.style.cursor = 'default';
      evaluate();
    }
  });

  function endInteraction(e) {
    if (!interaction) return;
    var z = interaction.zone;
    if (interaction.type === 'drag') {
      addLog('移动「' + z.name + '」至 (' + Math.round(z.x) + ', ' + Math.round(z.y) + ')，覆盖关系已重算', 'info');
    } else {
      addLog('调整「' + z.name + '」半径为 ' + Math.round(z.r) + '，覆盖范围已重算', 'info');
    }
    interaction = null;
    wrap.style.cursor = 'default';
    try { if (e && e.pointerId != null) wrap.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    evaluate();
  }
  wrap.addEventListener('pointerup', endInteraction);
  wrap.addEventListener('pointercancel', endInteraction);

  /* ---------------- 核心裁决引擎 ---------------- */
  function comparator(a, b) {
    if (b.md !== a.md) return b.md - a.md;          // 手势匹配度高者优先
    if (b.z.prio !== a.z.prio) return b.z.prio - a.z.prio; // 层级高者优先
    return a.d - b.d;                                 // 再比中心距离（近者优先）
  }

  function reasonFor(c, inside) {
    var z = c.z;
    var g = GMAP[selectedGesture];
    if (c.md === 1) {
      var exact = inside.filter(function (x) { return x.md === 1; });
      if (exact.length > 1) {
        return '手部位于 ' + inside.length + ' 个重叠区内，其中 ' + exact.length +
          ' 个区绑定了当前手势「' + g.name + '」（匹配度 100%）；按区域层级裁决，L' + z.prio +
          ' 最高者「' + z.name + '」生效。';
      }
      return '位置在「' + z.name + '」内，且当前手势「' + g.emoji + g.name + '」与该区绑定类型完全匹配' +
        (inside.length > 1 ? '；重叠的 ' + inside.length + ' 个区中本区匹配度最高，层级 L' + z.prio + '。' : '，双条件同时成立，触发计数。');
    }
    return '手部虽覆盖 ' + inside.length + ' 个区，但当前手势「' + g.emoji + g.name +
      '」与这些区均未完全匹配（最高匹配度 ' + Math.round(c.md * 100) + '%）；按层级暂示 L' + z.prio +
      ' 的「' + z.name + '」为生效区，但不满足触发条件、不计数。';
  }

  function evaluate(opts) {
    opts = opts || {};
    var silent = !!opts.silent;
    var g = GMAP[selectedGesture];

    var cov = zones.map(function (z) {
      var d = Math.hypot(hand.x - z.x, hand.y - z.y);
      var inside = d <= z.r;
      var md = matchDegree(selectedGesture, z.gestureId);
      var c = { z: z, d: d, inside: inside, md: md, qual: inside && md === 1 };
      z._cur = c;
      return c;
    });
    var inside = cov.filter(function (c) { return c.inside; });
    var eff = inside.length ? inside.slice().sort(comparator)[0] : null;

    // 计数：每个区“位置+类型”条件的上升沿 +1（连续停留不重复计）
    cov.forEach(function (c) {
      var z = c.z;
      if (c.qual && !z._qual && !silent) {
        z.count += 1;
        z.flash = 1;
        addLog('✔ 触发「' + z.name + '」：手势 ' + g.emoji + g.name + ' 匹配，计数 +1 → ' + z.count, 'trigger');
      }
      z._qual = c.qual;
    });

    // 生效区切换事件
    var effId = eff ? eff.z.id : null;
    if (!silent && effectiveId !== effId) {
      if (effectiveId) {
        var oldZ = zoneById(effectiveId);
        if (eff) {
          addLog('生效切换：' + (oldZ ? oldZ.name : effectiveId) + ' → ' + eff.z.name +
            '（' + switchWhy(eff, inside) + '）', 'switch');
        } else {
          addLog('生效切换：' + (oldZ ? oldZ.name : effectiveId) + ' → 无覆盖（手部离开所有触发区）', 'switch');
        }
      } else if (eff) {
        addLog('当前生效：' + eff.z.name + '（' + switchWhy(eff, inside) + '）', 'switch');
      }
    }
    effectiveId = effId;

    renderDecision(cov, inside, eff);
  }

  function switchWhy(eff, inside) {
    if (eff.md === 1) {
      var exact = inside.filter(function (c) { return c.md === 1; });
      return exact.length > 1 ? '同手势匹配，层级 L' + eff.z.prio + ' 胜出' : '位置与类型双匹配';
    }
    return '无完全匹配，层级 L' + eff.z.prio + ' 兜底';
  }

  /* ---------------- 渲染：Konva 节点 + DOM 读数 ---------------- */
  function setTextIfChanged(el, v) {
    var s = String(v);
    // Konva Text 节点用 .text() 更新；普通 DOM 元素用 textContent
    if (el && typeof el.text === 'function' && typeof el.getClassName === 'function' && el.getClassName() === 'Text') {
      if (el.text() !== s) el.text(s);
    } else if (el.textContent !== s) {
      el.textContent = s;
    }
  }

  function renderDecision(cov, inside, eff) {
    var effColor = eff ? GMAP[eff.z.gestureId].color : '#5b6b92';

    // 手部
    handGroup.position({ x: hand.x, y: hand.y });
    var pulseK = (Math.sin(performance.now() / 260) + 1) / 2;
    handPulse.radius(28 + pulseK * 9);
    handPulse.opacity(0.55 * (1 - pulseK) + 0.12);

    // 各区视觉与面板
    cov.forEach(function (c) {
      var z = c.z, n = z.node;
      var isEff = eff && eff.z.id === z.id;
      var color = GMAP[z.gestureId].color;

      var bodyAlpha = isEff ? 0.27 : c.qual ? 0.18 : c.inside ? 0.13 : 0.08;
      n.body.fill(hexToRgba(color, bodyAlpha));
      n.body.strokeWidth(isEff && c.md === 1 ? 4.5 : c.qual ? 3.5 : c.inside ? 3 : 2.3);
      n.body.shadowBlur(isEff ? 28 : c.qual ? 20 : c.inside ? 10 : 0);
      n.ring.opacity(c.inside ? 0.38 : 0.18);
      n.countCircle.fill(isEff ? color : '#0a1328');
      n.countText.fill(isEff ? '#08111f' : '#ffffff');
      setTextIfChanged(n.countText, z.count);

      if (isEff) {
        n.status.visible(true);
        if (c.md === 1) {
          n.statusBg.stroke(color);
          n.statusBg.fill('rgba(5,11,26,0.88)');
          n.statusText.fill('#f2f7ff');
          n.statusText.text('★ 生效中 · ' + GMAP[selectedGesture].name + '匹配');
        } else {
          n.statusBg.stroke('#ffc24b');
          n.statusBg.fill('rgba(44,30,6,0.9)');
          n.statusText.fill('#ffd98a');
          n.statusText.text('★ 生效中 · 手势不匹配');
        }
      } else {
        n.status.visible(false);
      }

      // 距离连线与中点标签
      n.linkLine.points([hand.x, hand.y, z.x, z.y]);
      n.linkLine.opacity(c.inside ? 0.55 : 0.1);
      n.linkLabelG.position({ x: (hand.x + z.x) / 2, y: (hand.y + z.y) / 2 });
      n.linkLabelG.visible(c.inside);
      setTextIfChanged(n.linkText, String(Math.round(c.d)));

      // 面板行
      if (z.ui) {
        var row = z.ui;
        row.row.classList.toggle('is-effective', !!isEff);
        row.row.classList.toggle('is-trigger', !!c.qual && !isEff);
        setTextIfChanged(row.count, z.count);
        setTextIfChanged(row.dist, Math.round(c.d) + ' px');
        setTextIfChanged(row.prio, 'L' + z.prio);
        setTextIfChanged(n.layerText, 'L' + z.prio);
        var st = row.state;
        if (isEff && c.md === 1) {
          st.className = 'm-state st-eff';
          setTextIfChanged(st, '★ 当前生效');
        } else if (c.qual) {
          st.className = 'm-state st-match';
          setTextIfChanged(st, '类型匹配');
        } else if (c.inside) {
          st.className = 'm-state st-cover';
          setTextIfChanged(st, '覆盖 · 匹配' + Math.round(c.md * 100) + '%');
        } else {
          st.className = 'm-state st-out';
          setTextIfChanged(st, '未覆盖');
        }
        var prox = c.inside ? clamp(1 - c.d / z.r, 0.06, 1) : 0;
        row.bar.style.width = (prox * 100).toFixed(1) + '%';
      }
    });

    // 顶部生效读数卡
    activeCardEl.classList.toggle('is-live', !!eff);
    activeCardEl.style.setProperty('--eff-color', effColor);
    if (eff) {
      var c = eff, z = c.z, g = GMAP[z.gestureId];
      activeDotEl.style.background = g.color;
      activeDotEl.style.boxShadow = '0 0 12px ' + g.color;
      setTextIfChanged(activeNameEl, z.name);
      setTextIfChanged(activeMetaEl,
        '绑定手势 ' + g.emoji + ' ' + g.name + ' ｜ 匹配度 ' + Math.round(c.md * 100) +
        '% ｜ 层级 L' + z.prio + ' ｜ 距中心 ' + Math.round(c.d) + ' px ｜ 半径 ' + Math.round(z.r));
      setTextIfChanged(activeReasonEl, reasonFor(c, inside));
    } else {
      activeDotEl.style.background = '#5b6b92';
      activeDotEl.style.boxShadow = 'none';
      setTextIfChanged(activeNameEl, '无生效区域');
      setTextIfChanged(activeMetaEl, '手部不在任何触发圆内（所有距离均大于半径）');
      setTextIfChanged(activeReasonEl, '移动手部标记进入任一圆形触发区；选择与该区绑定的手势即可触发计数。');
    }
  }

  /* ---------------- 自动巡览 ---------------- */
  function setStep(i) {
    guideStepEls.forEach(function (li, idx) {
      li.classList.toggle('active', idx === i);
      li.classList.toggle('done', i >= 0 && idx < i);
    });
  }
  function startDemo() {
    if (demo.on) return;
    loadPreset();                 // 巡览基于预置三对照区的标准布局
    resetCounts();
    selectGesture('hello', true);
    hand.x = ST.start.x; hand.y = ST.start.y;
    demo.on = true;
    demo.i = 0;
    demo.seg = null;
    btnDemo.classList.add('running');
    btnDemo.querySelector('.btn-label').textContent = '停止巡览';
    btnDemo.querySelector('.btn-ico').textContent = '■';
    demoBadge.hidden = false;
    setStep(0);
    addLog('自动巡览开始：布局与计数已复位，沿 ①→②→③ 动线依次经过三个对照区', 'demo');
    evaluate({ silent: true });
  }
  function stopDemo(logIt) {
    if (!demo.on) return;
    demo.on = false;
    demo.seg = null;
    btnDemo.classList.remove('running');
    btnDemo.querySelector('.btn-label').textContent = '自动巡览';
    btnDemo.querySelector('.btn-ico').textContent = '▶';
    demoBadge.hidden = true;
    setStep(-1);
    if (logIt !== false) addLog('巡览停止，已切换为手动操作（可拖拽区域或切换手势）', 'demo');
  }
  function finishDemo() {
    demo.on = false;
    demo.seg = null;
    btnDemo.classList.remove('running');
    btnDemo.querySelector('.btn-label').textContent = '自动巡览';
    btnDemo.querySelector('.btn-ico').textContent = '▶';
    demoBadge.hidden = true;
    setStep(3);
    addLog('巡览完成：三个对照区均已按「位置 + 类型」触发，重叠处切换已演示；可继续手动实验', 'demo');
  }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  function advanceDemo(ts) {
    if (!demo.seg) {
      demo.seg = DEMO_SCRIPT[demo.i];
      demo.segStart = ts;
      demo.from = { x: hand.x, y: hand.y };
      // 巡览中的手势切换走非静默评估：切换导致的匹配上升沿要正常计数与记录
      if (demo.seg.k === 'gesture') selectGesture(demo.seg.g);
    }
    var seg = demo.seg;
    if (!seg || seg.k === 'end') { finishDemo(); return; }
    var el = ts - demo.segStart;
    if (seg.step != null) setStep(seg.step);
    if (seg.k === 'move') {
      var t = clamp(el / seg.ms, 0, 1);
      var e = easeInOut(t);
      hand.x = demo.from.x + (seg.to.x - demo.from.x) * e;
      hand.y = demo.from.y + (seg.to.y - demo.from.y) * e;
      if (t >= 1) { demo.i += 1; demo.seg = null; }
    } else {
      if (el >= seg.ms) { demo.i += 1; demo.seg = null; }
    }
    evaluate();
  }

  /* ---------------- 主循环（脉冲动画 + 巡览推进 + 重绘） ---------------- */
  function frame(ts) {
    requestAnimationFrame(frame);
    // 区域脉冲环与计数徽章弹跳
    zones.forEach(function (z, i) {
      if (!z.node) return;
      var phase = ts / 420 + i * 1.7;
      var k = (Math.sin(phase) + 1) / 2;
      var cur = z._cur;
      var hot = cur && (cur.qual || (effectiveId === z.id));
      z.node.pulse.radius(z.r + 5 + k * 12);
      z.node.pulse.opacity(hot ? 0.45 * (1 - k) + 0.06 : 0.1 * (1 - k));
      if (z.flash > 0) z.flash = Math.max(0, z.flash - 0.025);
      var pop = 1 + z.flash * 0.22;
      z.node.countBadge.scale({ x: pop, y: pop });
    });
    if (demo.on) advanceDemo(ts);
    layer.batchDraw();
  }

  /* ---------------- 按钮与快捷键 ---------------- */
  btnDemo.addEventListener('click', function () {
    if (demo.on) stopDemo(true);
    else startDemo();
  });
  document.getElementById('btn-reset-counts').addEventListener('click', function () {
    stopDemo(false);
    resetCounts();
    addLog('所有触发区计数已清零（当前覆盖状态重新武装，需再次进入才计数）', 'info');
  });
  document.getElementById('btn-reset-layout').addEventListener('click', function () {
    loadPreset();
    addLog('已恢复预置的三个对照触发区（A/B/C 重叠布局、层级与手势绑定）', 'info');
  });
  document.getElementById('btn-add-zone').addEventListener('click', function () {
    stopDemo(false);
    addZone();
  });
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key >= '1' && e.key <= '4') {
      var g = GESTURES[parseInt(e.key, 10) - 1];
      if (g) { stopDemo(); selectGesture(g.id); }
    } else if (e.key === 'Escape' && demo.on) {
      stopDemo(true);
    } else if (e.code === 'Space' && tag !== 'BUTTON') {
      e.preventDefault();
      if (demo.on) stopDemo(true); else startDemo();
    }
  });

  /* ---------------- 对外调试 / 自动化钩子 ---------------- */
  window.Exhibit = {
    getState: function () {
      return {
        gesture: selectedGesture,
        hand: { x: Math.round(hand.x), y: Math.round(hand.y) },
        demoRunning: demo.on,
        effectiveId: effectiveId,
        zones: zones.map(function (z) {
          var c = z._cur || { d: Math.hypot(hand.x - z.x, hand.y - z.y), inside: false, md: matchDegree(selectedGesture, z.gestureId), qual: false };
          return {
            id: z.id, name: z.name, gesture: z.gestureId,
            x: Math.round(z.x), y: Math.round(z.y), r: Math.round(z.r),
            prio: z.prio, count: z.count,
            distance: Math.round(c.d), inside: c.inside, match: c.md, qualifies: c.qual
          };
        })
      };
    },
    selectGesture: function (id) { stopDemo(); selectGesture(id); },
    startDemo: startDemo,
    stopDemo: function () { stopDemo(true); },
    resetCounts: function () { stopDemo(false); resetCounts(); },
    resetLayout: function () { loadPreset(); },
    addZone: addZone,
    moveHand: function (x, y) { setHand({ x: x, y: y }); evaluate(); },
    viewToClient: viewToClient
  };

  /* ---------------- 启动 ---------------- */
  buildGestureSelector();
  syncGestureButtons();
  resizeStage();
  loadPreset();                 // 内部会 silent evaluate
  syncHandStyle();
  addLog('展项就绪：已布置 A/B/C 三个对照触发区（含三重重叠点），选择手势后移动手部标记', 'info');
  addLog('提示：点击「自动巡览」可观看完整的重叠判定切换演示', 'demo');
  requestAnimationFrame(frame);
})();
