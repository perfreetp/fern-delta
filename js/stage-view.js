/* ============================================================
 * stage-view.js — Fabric.js 二维骨骼舞台
 * ------------------------------------------------------------
 * - SkeletonLayer：一组 Fabric 对象（骨骼 Line / 关节 Circle /
 *   标签 Text），分别表示 源骨架 / 预设A目标 / 预设B目标。
 *   骨骼用绝对端点更新（Fabric Line 会自动重算尺寸与原点）。
 * - Stage：网格、躯干参考图、选中环；以及一个与 Fabric 画布
 *   精确对齐的 2D 覆盖层，负责轨迹、生长拖尾、旋转弧、
 *   A→B 偏差箭头与选中链高亮。
 * - 关节点击采用设计坐标系下的最近邻命中（阈值自适应缩放），
 *   同时检视器链梯行也可选择关节。
 * ============================================================ */
(function (global) {
  'use strict';

  var Sk = global.Skeleton;
  var fabric = global.fabric;

  function jointRadius(id) {
    switch (id) {
      case 'shoulder': return 10;
      case 'elbow': return 9;
      case 'wrist': return 8.5;
      case 'f1': return 7.5;
      case 'f2': return 7;
      default: return 7; // tip / ftip
    }
  }

  /* 标签相对关节的偏移（设计单位），避开骨骼走向 */
  function labelOffset(id) {
    switch (id) {
      case 'shoulder': return { dx: -6, dy: -22 };
      case 'elbow': return { dx: 0, dy: -20 };
      case 'wrist': return { dx: 0, dy: -20 };
      case 'f1': return { dx: 4, dy: -17 };
      case 'f2': return { dx: 6, dy: -16 };
      default: return { dx: 14, dy: 12 }; // tip
    }
  }

  function arcRadius(segIndex, modeId) {
    if (modeId === 'simple') return [27, 25, 21][segIndex] || 20;
    return [27, 25, 18, 16, 15][segIndex] || 15;
  }

  /* ---------------- 单个骨架层 ---------------- */
  function SkeletonLayer(fc, opts) {
    this.fc = fc;
    this.preset = opts.preset;           // 'source' | 'A' | 'B'
    this.color = opts.color;
    this.dashed = !!opts.dashed;
    this.withLabels = !!opts.withLabels;
    this.active = true;
    this.modeId = null;
    this.lines = [];
    this.joints = [];
    this.labels = [];
    this.byId = {};
  }

  SkeletonLayer.prototype.build = function (modeId) {
    this.clear();
    var self = this;
    var mode = Sk.MODES[modeId];
    this.modeId = modeId;
    var lens = Sk.lengthsFor(mode.segments, this.preset);

    mode.segments.forEach(function (seg, i) {
      var ln = new fabric.Line([0, 0, lens[i], 0], {
        stroke: self.color,
        strokeWidth: seg.width,
        strokeLineCap: 'round',
        strokeLineJoin: 'round',
        strokeDashArray: self.dashed ? [10, 8] : null,
        selectable: false,
        evented: false,
        objectCaching: false,
        opacity: self.active ? 1 : 0.5
      });
      ln._boneIndex = i;
      if (!self.dashed) {
        ln.shadow = new fabric.Shadow({ color: self.color, blur: 13, offsetX: 0, offsetY: 0, opacity: 0.32 });
      }
      self.fc.add(ln);
      self.lines.push(ln);
    });

    mode.nodes.forEach(function (n) {
      var r = jointRadius(n.id);
      var jc = new fabric.Circle({
        radius: r,
        originX: 'center',
        originY: 'center',
        fill: self.dashed ? 'rgba(10,17,32,0.92)' : self.color,
        stroke: self.dashed ? self.color : '#0a1120',
        strokeWidth: self.dashed ? 2 : 2.5,
        selectable: false,
        evented: false,
        objectCaching: false,
        opacity: self.active ? 1 : 0.55
      });
      jc.jointId = n.id;
      self.fc.add(jc);
      self.joints.push(jc);
      self.byId[n.id] = jc;

      if (self.withLabels) {
        var tb = new fabric.Text(n.short, {
          fontSize: 15,
          fontFamily: '"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif',
          fontWeight: '700',
          fill: self.dashed ? self.color : '#e6eeff',
          backgroundColor: 'rgba(7,12,24,0.55)',
          padding: 3,
          originX: 'center',
          originY: 'center',
          selectable: false,
          evented: false,
          objectCaching: false,
          opacity: self.active ? 0.95 : 0.5
        });
        tb.labelFor = n.id;
        self.fc.add(tb);
        self.labels.push(tb);
        self.byId[n.id + '__label'] = tb;
      }
    });
  };

  SkeletonLayer.prototype.update = function (pose) {
    for (var i = 0; i < pose.segments.length; i++) {
      var sp = pose.segments[i];
      this.lines[i].set({ x1: sp.x1, y1: sp.y1, x2: sp.x2, y2: sp.y2 });
    }
    for (var j = 0; j < pose.nodes.length; j++) {
      var n = pose.nodes[j];
      var c = this.byId[n.id];
      if (c) c.set({ left: n.x, top: n.y });
      var lab = this.byId[n.id + '__label'];
      if (lab) {
        var off = labelOffset(n.id);
        lab.set({ left: n.x + off.dx, top: n.y + off.dy });
      }
    }
  };

  SkeletonLayer.prototype.applyStyle = function (active, labelsOn) {
    this.active = active;
    this.lines.forEach(function (ln, i) {
      ln.set('opacity', active ? 1 : (this.dashed ? 0.85 : 0.5));
      ln.set('strokeWidth', (Sk.MODES[this.modeId].segments[i].width) * (active ? 1 : 0.72));
    }, this);
    this.joints.forEach(function (jc) {
      jc.set('opacity', active ? 1 : 0.6);
      jc.set('radius', jointRadius(jc.jointId) * (active ? 1 : 0.85));
      jc.set({ left: jc.left, top: jc.top }); // 半径变化后保持中心
    });
    this.labels.forEach(function (tb) {
      tb.set('visible', !!(active && labelsOn));
      tb.set('opacity', active ? 0.95 : 0.5);
    });
  };

  SkeletonLayer.prototype.setVisible = function (v) {
    this.lines.concat(this.joints).forEach(function (o) { o.set('visible', v); });
    this.labels.forEach(function (o) { o.set('visible', v && this.active); }, this);
  };

  SkeletonLayer.prototype.raise = function () {
    var order = this.lines.concat(this.joints, this.labels);
    order.forEach(function (o) { this.fc.bringToFront(o); }, this);
  };

  SkeletonLayer.prototype.clear = function () {
    var all = this.lines.concat(this.joints, this.labels);
    all.forEach(function (o) { this.fc.remove(o); }, this);
    this.lines = []; this.joints = []; this.labels = []; this.byId = {};
  };

  /* ---------------- 舞台 ---------------- */
  function Stage(hostEl, canvasEl, overlayEl) {
    this.host = hostEl;
    this.overlay = overlayEl;
    this.octx = overlayEl.getContext('2d');
    this.dpr = Math.max(1, global.devicePixelRatio || 1);
    this.scale = 1;
    this.ovSX = 1; this.ovSY = 1;

    this.fc = new fabric.Canvas(canvasEl, {
      backgroundColor: 'transparent',
      selection: false,
      preserveObjectStacking: true,
      enableRetinaScaling: true,
      stopContextMenu: true,
      fireRightClick: false
    });
    // 覆盖层放进 Fabric 包裹容器，保证与画布完全重合
    var wrapper = this.fc.wrapperEl;
    overlayEl.classList.add('trail-layer');
    overlayEl.style.position = 'absolute';
    overlayEl.style.left = '0';
    overlayEl.style.top = '0';
    overlayEl.style.width = '100%';
    overlayEl.style.height = '100%';
    overlayEl.style.pointerEvents = 'none';
    wrapper.appendChild(overlayEl);

    this._buildBackdrop();

    this.sourceLayer = new SkeletonLayer(this.fc, {
      preset: 'source', color: Sk.COLORS.source, dashed: true, withLabels: false
    });
    this.layerA = new SkeletonLayer(this.fc, {
      preset: 'A', color: Sk.PRESETS.A.color, dashed: false, withLabels: true
    });
    this.layerB = new SkeletonLayer(this.fc, {
      preset: 'B', color: Sk.PRESETS.B.color, dashed: false, withLabels: true
    });

    this.ring = new fabric.Circle({
      radius: 15, originX: 'center', originY: 'center',
      fill: 'rgba(248,250,252,0.05)',
      stroke: Sk.COLORS.select, strokeWidth: 3,
      selectable: false, evented: false, objectCaching: false,
      shadow: new fabric.Shadow({ color: 'rgba(248,250,252,0.9)', blur: 16, opacity: 0.8 })
    });
    this.fc.add(this.ring);

    this.resize();
  }

  /* 网格 + 躯干/头部参考图形（纯 Fabric，位于最底层） */
  Stage.prototype._buildBackdrop = function () {
    var self = this;
    var W = Sk.DESIGN_W, H = Sk.DESIGN_H;
    var gridObjs = [];
    for (var x = 0; x <= W; x += 50) {
      var major = x % 100 === 0;
      gridObjs.push(new fabric.Line([x, 0, x, H], {
        stroke: major ? 'rgba(148,163,184,0.10)' : 'rgba(148,163,184,0.055)',
        strokeWidth: 1, selectable: false, evented: false, objectCaching: false
      }));
    }
    for (var y = 0; y <= H; y += 50) {
      var maj = y % 100 === 0;
      gridObjs.push(new fabric.Line([0, y, W, y], {
        stroke: maj ? 'rgba(148,163,184,0.10)' : 'rgba(148,163,184,0.055)',
        strokeWidth: 1, selectable: false, evented: false, objectCaching: false
      }));
    }
    gridObjs.forEach(function (o) { self.fc.add(o); });

    var a = Sk.ANCHOR;
    var fig = [];
    // 头
    fig.push(new fabric.Circle({
      radius: 31, left: a.x - 58, top: a.y - 78, originX: 'center', originY: 'center',
      fill: 'rgba(148,163,184,0.07)', stroke: 'rgba(148,163,184,0.32)', strokeWidth: 2,
      selectable: false, evented: false, objectCaching: false
    }));
    // 躯干
    fig.push(new fabric.Line([a.x - 58, a.y - 46, a.x - 58, a.y + 150], {
      stroke: 'rgba(148,163,184,0.16)', strokeWidth: 26, strokeLineCap: 'round',
      selectable: false, evented: false, objectCaching: false
    }));
    // 躯干中轴
    fig.push(new fabric.Line([a.x - 58, a.y - 40, a.x - 58, a.y + 146], {
      stroke: 'rgba(148,163,184,0.28)', strokeWidth: 2, strokeLineCap: 'round',
      selectable: false, evented: false, objectCaching: false
    }));
    // 右肩斜坡 → 链根
    fig.push(new fabric.Line([a.x - 58, a.y - 40, a.x, a.y], {
      stroke: 'rgba(148,163,184,0.22)', strokeWidth: 11, strokeLineCap: 'round',
      selectable: false, evented: false, objectCaching: false
    }));
    // 左肩暗示
    fig.push(new fabric.Line([a.x - 58, a.y - 40, a.x - 116, a.y - 2], {
      stroke: 'rgba(148,163,184,0.14)', strokeWidth: 9, strokeLineCap: 'round',
      selectable: false, evented: false, objectCaching: false
    }));
    fig.forEach(function (o) { self.fc.add(o); });
  };

  Stage.prototype.resize = function () {
    var w = this.host.clientWidth || Sk.DESIGN_W;
    var h = Math.round(w * Sk.DESIGN_H / Sk.DESIGN_W);
    this.scale = w / Sk.DESIGN_W;
    this.fc.setDimensions({ width: w, height: h });
    this.fc.setViewportTransform([this.scale, 0, 0, h / Sk.DESIGN_H, 0, 0]);

    var ow = Math.round(w * this.dpr), oh = Math.round(h * this.dpr);
    if (this.overlay.width !== ow) this.overlay.width = ow;
    if (this.overlay.height !== oh) this.overlay.height = oh;
    this.ovSX = this.dpr * (w / Sk.DESIGN_W);
    this.ovSY = this.dpr * (h / Sk.DESIGN_H);
    this.fc.calcOffset();
    this.fc.requestRenderAll();
  };

  Stage.prototype.rebuildMode = function (modeId) {
    this.modeId = modeId;
    this.sourceLayer.build(modeId);
    this.layerA.build(modeId);
    this.layerB.build(modeId);
    // 选中环保持在最上层
    this.fc.bringToFront(this.ring);
  };

  /** 设计坐标 → 画布 CSS 像素点（供外部使用 Fabric 指针时参考） */
  Stage.prototype.toDesign = function (fabricPointer) {
    return { x: fabricPointer.x, y: fabricPointer.y }; // getPointer 已应用 VPT 逆变换
  };

  /** 最近邻关节命中，返回 node id 或 null */
  Stage.prototype.hitTest = function (dx, dy, pose) {
    var threshold = Math.max(24, 20 / this.scale); // 屏幕上至少约 20px 的触达半径
    var best = null, bestD = Infinity;
    pose.nodes.forEach(function (n) {
      var d = Math.hypot(n.x - dx, n.y - dy);
      if (d < bestD) { bestD = d; best = n.id; }
    });
    return bestD <= threshold ? best : null;
  };

  Stage.prototype.setHoverCursor = function (hit) {
    this.fc.upperCanvasEl.style.cursor = hit ? 'pointer' : 'default';
  };

  /* ---------------- 覆盖层绘制 ---------------- */
  Stage.prototype._drawTrajectoryPath = function (pts, upto, color, alpha, width, dash, glow) {
    var ctx = this.octx;
    if (!pts || pts.length < 2) return;
    var end = Math.min(pts.length, Math.max(2, upto | 0));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 10; }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < end; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.restore();
  };

  Stage.prototype._drawArc = function (cx, cy, r, a0Deg, deltaDeg, color, width, label) {
    var ctx = this.octx;
    var a0 = a0Deg * Math.PI / 180;
    var a1 = (a0Deg + deltaDeg) * Math.PI / 180;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, deltaDeg < 0);
    ctx.stroke();
    if (label) {
      var mid = (a0Deg + deltaDeg / 2) * Math.PI / 180;
      var lr = r + 20;
      var lx = cx + Math.cos(mid) * lr;
      var ly = cy + Math.sin(mid) * lr;
      var text = (deltaDeg >= 0 ? '+' : '') + deltaDeg.toFixed(1) + '°';
      ctx.font = '700 13px "Segoe UI","Microsoft YaHei",sans-serif';
      var tw = ctx.measureText(text).width;
      var pw = tw + 14, ph = 20;
      var px = Math.max(2, Math.min(Sk.DESIGN_W - pw - 2, lx - pw / 2));
      var py = Math.max(2, Math.min(Sk.DESIGN_H - ph - 2, ly - ph / 2));
      ctx.fillStyle = 'rgba(7,12,24,0.88)';
      ctx.strokeStyle = 'rgba(255,255,255,0.30)';
      ctx.lineWidth = 1;
      this._roundRect(ctx, px, py, pw, ph, 6);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5);
    }
    ctx.restore();
  };

  Stage.prototype._drawArrow = function (p0, p1, text) {
    var ctx = this.octx;
    var dx = p1.x - p0.x, dy = p1.y - p0.y;
    var d = Math.hypot(dx, dy);
    if (d < 8) return;
    var ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = 'rgba(226,232,240,0.85)';
    ctx.fillStyle = 'rgba(226,232,240,0.9)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // 箭头
    var ah = 13, aa = 0.5;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p1.x - ah * Math.cos(ang - aa), p1.y - ah * Math.sin(ang - aa));
    ctx.lineTo(p1.x - ah * Math.cos(ang + aa), p1.y - ah * Math.sin(ang + aa));
    ctx.closePath();
    ctx.fill();
    // 可选中点标签胶囊（默认不在箭头上放文字，避免与关节标签拥挤；Δ 读数在 HUD 与对比卡）
    if (text) {
      var mx = (p0.x + p1.x) / 2, my = (p0.y + p1.y) / 2;
      ctx.font = '700 14px "Segoe UI","Microsoft YaHei",sans-serif';
      var tw = ctx.measureText(text).width;
      var bw = tw + 16, bh = 22;
      var bx = Math.max(4, Math.min(Sk.DESIGN_W - bw - 4, mx - bw / 2));
      var by = Math.max(4, Math.min(Sk.DESIGN_H - bh - 4, my - bh - 14));
      ctx.fillStyle = 'rgba(7,12,24,0.88)';
      ctx.strokeStyle = 'rgba(226,232,240,0.35)';
      ctx.lineWidth = 1;
      this._roundRect(ctx, bx, by, bw, bh, 7);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
    }
    ctx.restore();
  };

  Stage.prototype._roundRect = function (ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  /**
   * 每帧渲染。args:
   *  poses {source,A,B}  当前帧三个 buildPose 结果
   *  preset 'A'|'B'      当前激活预设
   *  selectedId          选中关节 id
   *  frameFloat          播放头（帧，浮点）
   *  trails              computeTrajectories 结果
   *  opt                 显示开关
   *  deltaAB             当前 A/B 指尖距离
   */
  Stage.prototype.render = function (args) {
    var poses = args.poses, preset = args.preset, selectedId = args.selectedId;
    var opt = args.opt;

    // 1) Fabric 骨架层更新
    this.sourceLayer.update(poses.source);
    this.layerA.update(poses.A);
    this.layerB.update(poses.B);

    // 2) 层可见性 / 样式
    this.sourceLayer.setVisible(!!opt.showSource);
    var activeLayer = preset === 'A' ? this.layerA : this.layerB;
    var ghostLayer = preset === 'A' ? this.layerB : this.layerA;
    activeLayer.applyStyle(true, !!opt.showLabels);
    ghostLayer.applyStyle(false, false);
    ghostLayer.setVisible(!!opt.showGhost);
    // 选中关节自身的名称标签让位给选中环 + 检视器/HUD 读数，减少与角度胶囊的重叠
    var selectedLabel = activeLayer.byId[selectedId + '__label'];
    if (selectedLabel) selectedLabel.set('visible', false);
    // 激活层置顶，选中环再置顶
    activeLayer.raise();
    this.fc.bringToFront(this.ring);

    // 3) 选中环位置（取激活预设姿态中的节点）
    var activePose = poses[preset];
    var selNode = null;
    activePose.nodes.forEach(function (n) { if (n.id === selectedId) selNode = n; });
    if (selNode) {
      this.ring.set({ left: selNode.x, top: selNode.y, visible: true });
    } else {
      this.ring.set('visible', false);
    }

    // 4) 覆盖层
    var ctx = this.octx;
    ctx.setTransform(this.ovSX, 0, 0, this.ovSY, 0, 0);
    ctx.clearRect(0, 0, Sk.DESIGN_W, Sk.DESIGN_H);

    var trails = args.trails;
    var f = args.frameFloat;
    if (opt.showTrails && trails) {
      // 完整底轨（淡）
      this._drawTrajectoryPath(trails.source, trails.source.length, Sk.COLORS.source, 0.20, 2.2, [7, 8], false);
      this._drawTrajectoryPath(trails.A, trails.A.length, Sk.PRESETS.A.color, 0.22, 2.6, null, false);
      this._drawTrajectoryPath(trails.B, trails.B.length, Sk.PRESETS.B.color, 0.22, 2.6, null, false);
      // 已播放生长段（亮）
      var upto = Math.floor(f) + 1;
      this._drawTrajectoryPath(trails.source, upto, Sk.COLORS.source, 0.8, 2.6, [7, 8], false);
      this._drawTrajectoryPath(trails.A, upto, Sk.PRESETS.A.color, 0.95, 3.4, null, true);
      this._drawTrajectoryPath(trails.B, upto, Sk.PRESETS.B.color, 0.95, 3.4, null, true);
    }

    // 5) 选中链高亮（根 → 选中关节所控制的段）
    var modeId = this.modeId;
    var selIdx = Sk.nodeIndex(modeId, selectedId);
    var arcIdx = Math.max(0, Math.min(selIdx, activePose.segments.length - 1));
    if (selIdx >= 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (var i = 0; i <= arcIdx; i++) {
        var sp = activePose.segments[i];
        ctx.strokeStyle = 'rgba(255,255,255,0.13)';
        ctx.lineWidth = sp.width + 10;
        ctx.beginPath();
        ctx.moveTo(sp.x1, sp.y1);
        ctx.lineTo(sp.x2, sp.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6) 旋转弧（每个关节的本级相对旋转）
    if (opt.showArcs) {
      for (var k = 0; k < activePose.segments.length; k++) {
        var seg = activePose.segments[k];
        var node = activePose.nodes[seg.from];
        var a0 = k === 0 ? 0 : activePose.segments[k - 1].theta;
        var isSelArc = (k === arcIdx && selIdx >= 0);
        if (isSelArc) {
          this._drawArc(node.x, node.y, arcRadius(k, modeId), a0, seg.delta,
            'rgba(255,255,255,0.95)', 3, true);
        } else {
          this._drawArc(node.x, node.y, arcRadius(k, modeId), a0, seg.delta,
            preset === 'A' ? 'rgba(34,211,238,0.6)' : 'rgba(245,158,11,0.6)', 2, false);
        }
      }
      // 根关节基准轴参考线（+X）
      var root = activePose.nodes[0];
      ctx.save();
      ctx.strokeStyle = 'rgba(226,232,240,0.35)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(root.x + 12, root.y);
      ctx.lineTo(root.x + 34, root.y);
      ctx.stroke();
      ctx.restore();
    }

    // 7) A→B 末端偏差箭头（数值读数在 HUD 图例与对比卡中同步显示）
    if (args.deltaAB != null && args.deltaAB > 4) {
      var tipA = poses.A.nodes[poses.A.nodes.length - 1];
      var tipB = poses.B.nodes[poses.B.nodes.length - 1];
      this._drawArrow(tipA, tipB);
    }

    this.fc.requestRenderAll();
  };

  global.ObserverStage = { Stage: Stage, SkeletonLayer: SkeletonLayer };
})(typeof window !== 'undefined' ? window : globalThis);
