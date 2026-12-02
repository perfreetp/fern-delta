/* ============================================================
 * skeleton.js — 骨骼链模型 / 正向运动学 / 重定向比例预设 / 轨迹
 * ------------------------------------------------------------
 * 重定向规则（本观察器的核心约定）：
 *   1. 源骨架每个关节的「局部相对旋转」δ 原样传递给目标骨架
 *      （根节点肩相对固定基准轴 +X 的朝向也一致）；
 *   2. 每段骨骼的方向角由链上累计得到 θ_k = Σδ；
 *   3. 末端位置不沿用源坐标，而是用【目标骨骼长度】重新做 FK：
 *        p_{k+1} = p_k + L_target_k · (cos θ_k, sin θ_k)
 *   因此两组比例预设只改变骨骼长度，不改变任何旋转，
 *   末端轨迹的差异完全来自长度比例沿链的累积。
 * ============================================================ */
(function (global) {
  'use strict';

  var DEG = Math.PI / 180;

  /* Fabric 画布内部设计坐标系尺寸（CSS 会按容器缩放，指针由 Fabric 反变换） */
  var DESIGN_W = 1000;
  var DESIGN_H = 640;

  /* 肩根节点在设计坐标系中的位置（躯干右肩处） */
  var ANCHOR = { x: 320, y: 182 };

  var COLORS = {
    source: '#8fa0bd', // 源骨架：灰蓝虚线
    A: '#22d3ee',      // 预设 A：青
    B: '#f59e0b',      // 预设 B：琥珀
    select: '#f8fafc'  // 选中高亮：近白
  };

  /* ---------- 完整手指模式：肩→肘→腕→指1→指2→指尖（5 段，手指三节） ---------- */
  var FULL_NODES = [
    { id: 'shoulder', name: '肩',       short: '肩',   role: '根关节 · 链起点' },
    { id: 'elbow',    name: '肘',       short: '肘',   role: '肘关节' },
    { id: 'wrist',    name: '腕',       short: '腕',   role: '腕关节' },
    { id: 'f1',       name: '第一指节', short: '指1',  role: '近节 / 中节之间关节' },
    { id: 'f2',       name: '第二指节', short: '指2',  role: '中节 / 远节之间关节' },
    { id: 'tip',      name: '指尖',     short: '指尖', role: '远节末端（末端效应器）', endpoint: true }
  ];

  var FULL_SEGMENTS = [
    { id: 'upperarm', name: '上臂',     from: 0, to: 1, channel: 0, sourceLen: 150, width: 14 },
    { id: 'forearm',  name: '前臂',     from: 1, to: 2, channel: 1, sourceLen: 132, width: 12 },
    { id: 'finger1',  name: '近节指骨', from: 2, to: 3, channel: 2, sourceLen: 56,  width: 8 },
    { id: 'finger2',  name: '中节指骨', from: 3, to: 4, channel: 3, sourceLen: 44,  width: 7 },
    { id: 'finger3',  name: '远节指骨', from: 4, to: 5, channel: 4, sourceLen: 36,  width: 6 }
  ];

  /* ---------- 简化手指模式：手指三节合并为单节；肩肘腕层级不变 ---------- */
  var SIMPLE_NODES = [
    { id: 'shoulder', name: '肩',       short: '肩',   role: '根关节 · 链起点' },
    { id: 'elbow',    name: '肘',       short: '肘',   role: '肘关节' },
    { id: 'wrist',    name: '腕',       short: '腕',   role: '腕关节' },
    { id: 'ftip',     name: '指尖',     short: '指尖', role: '简化单节手指末端', endpoint: true }
  ];

  var SIMPLE_SEGMENTS = [
    { id: 'upperarm', name: '上臂',         from: 0, to: 1, channel: 0, sourceLen: 150, width: 14 },
    { id: 'forearm',  name: '前臂',         from: 1, to: 2, channel: 1, sourceLen: 132, width: 12 },
    { id: 'fingerS',  name: '手指（单节）', from: 2, to: 3, channel: 5, sourceLen: 108, width: 9 }
  ];

  var MODES = {
    full:   { id: 'full',   label: '完整三节', nodes: FULL_NODES,   segments: FULL_SEGMENTS },
    simple: { id: 'simple', label: '简化单节', nodes: SIMPLE_NODES, segments: SIMPLE_SEGMENTS }
  };

  /* ---------- 两组预置映射比例（目标长度 = 源长度 × ratio） ---------- */
  var PRESETS = {
    A: {
      id: 'A',
      name: '预设 A · 等比紧凑',
      tag: '统一 ×0.85',
      desc: '所有骨骼按同一比例缩短：旋转 1:1 传递，整条链绕肩点相似缩放，末端轨迹是源轨迹的等比缩影。',
      color: COLORS.A,
      ratios: { upperarm: 0.85, forearm: 0.85, finger1: 0.85, finger2: 0.85, finger3: 0.85, fingerS: 0.85 }
    },
    B: {
      id: 'B',
      name: '预设 B · 逐段比例',
      tag: '上臂 .95 / 前臂 1.15 / 指节 1.25–1.50',
      desc: '各段比例不同：近端略短、远端指节逐节加长。比例差沿链累加，越靠末端偏移越大，轨迹形状被改变。',
      color: COLORS.B,
      ratios: { upperarm: 0.95, forearm: 1.15, finger1: 1.25, finger2: 1.40, finger3: 1.50, fingerS: 1.30 }
    }
  };

  /** 取某预设（或 source）下各段的实际长度数组，顺序与 segments 对齐 */
  function lengthsFor(segments, presetId) {
    return segments.map(function (s) {
      if (presetId === 'source') return s.sourceLen;
      var r = PRESETS[presetId].ratios[s.id];
      return +(s.sourceLen * r).toFixed(2);
    });
  }

  /**
   * 正向运动学：给定局部关节角 loc[] 与段长度，计算每个节点坐标与每段方向。
   * 返回 { nodes:[{id,name,...,x,y}], segments:[{id,...,x1,y1,x2,y2,theta,delta,len,ux,uy}] }
   * theta 为累计（未归一化）绝对方向角，delta 为本级相对旋转。
   */
  function buildPose(loc, modeId, presetId) {
    var mode = MODES[modeId];
    var segs = mode.segments, nodes = mode.nodes;
    var lens = lengthsFor(segs, presetId);

    var pts = new Array(nodes.length);
    pts[0] = { x: ANCHOR.x, y: ANCHOR.y };

    var segOut = [];
    var cum = 0;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var delta = loc[s.channel];
      // 根段通道存的是相对基准轴的绝对朝向；其余通道是相对父段的转角
      cum = (i === 0) ? delta : cum + delta;
      var rad = cum * DEG;
      var ux = Math.cos(rad), uy = Math.sin(rad);
      var L = lens[i];
      var a = pts[s.from];
      var b = { x: a.x + ux * L, y: a.y + uy * L };
      pts[s.to] = b;
      segOut.push({
        id: s.id, name: s.name, from: s.from, to: s.to,
        width: s.width, sourceLen: s.sourceLen, len: L,
        delta: delta, theta: cum,
        x1: a.x, y1: a.y, x2: b.x, y2: b.y,
        ux: ux, uy: uy
      });
    }

    var nodeOut = nodes.map(function (n, i) {
      return { id: n.id, name: n.name, short: n.short, role: n.role, endpoint: !!n.endpoint,
               index: i, x: pts[i].x, y: pts[i].y };
    });

    return { mode: modeId, preset: presetId, nodes: nodeOut, segments: segOut, anchor: ANCHOR };
  }

  /** 节点在链中的序号；选中末端节点时返回最后一个段起始关节序号语义由调用方处理 */
  function nodeIndex(modeId, nodeId) {
    var nodes = MODES[modeId].nodes;
    for (var i = 0; i < nodes.length; i++) if (nodes[i].id === nodeId) return i;
    return -1;
  }

  /**
   * 计算整条 clip 的末端轨迹（三个配置：source / A / B）。
   * sampleLocal(t) 由 motion-data 提供，便于 Node 下注入。
   * 返回 { source:[{x,y}...], A:[...], B:[...], perFramePose? }
   */
  function computeTrajectories(modeId, sampleLocal, frameCount, fps) {
    var N = frameCount || 240;
    var F = fps || 30;
    var out = { source: [], A: [], B: [] };
    for (var f = 0; f < N; f++) {
      var t = f / F;
      var loc = sampleLocal(t);
      ['source', 'A', 'B'].forEach(function (cfg) {
        var pose = buildPose(loc, modeId, cfg);
        var tip = pose.nodes[pose.nodes.length - 1];
        out[cfg].push({ x: tip.x, y: tip.y });
      });
    }
    return out;
  }

  /** 两条轨迹逐帧距离统计：当前帧距离数组 + 全片最大值及其帧号 */
  function divergence(aPts, bPts) {
    var perFrame = new Array(aPts.length);
    var max = 0, maxFrame = 0;
    for (var i = 0; i < aPts.length; i++) {
      var d = Math.hypot(aPts[i].x - bPts[i].x, aPts[i].y - bPts[i].y);
      perFrame[i] = d;
      if (d > max) { max = d; maxFrame = i; }
    }
    return { perFrame: perFrame, max: max, maxFrame: maxFrame };
  }

  /**
   * A→B 末端偏差的沿链分解：
   * 两预设旋转完全相同 → 各段单位方向 u 相同，
   * Δtip = Σ (L_Bk − L_Ak)·u_k。
   * 返回每段贡献 {seg, dL, cx, cy, mag} 与合成向量 {x,y,mag}。
   */
  function contributionBreakdown(poseA, poseB) {
    var rows = poseA.segments.map(function (sa, i) {
      var sb = poseB.segments[i];
      var dL = sb.len - sa.len;
      return {
        id: sa.id, name: sa.name,
        lenA: sa.len, lenB: sb.len, dL: dL,
        ux: sa.ux, uy: sa.uy,
        cx: dL * sa.ux, cy: dL * sa.uy,
        mag: Math.abs(dL)
      };
    });
    var sum = rows.reduce(function (acc, r) {
      acc.x += r.cx; acc.y += r.cy; return acc;
    }, { x: 0, y: 0 });
    sum.mag = Math.hypot(sum.x, sum.y);
    return { rows: rows, sum: sum };
  }

  /** 生成某节点累计朝向在全片的序列（供检视器曲线） */
  function cumulativeSeries(modeId, nodeId, sampleLocal, frameCount, fps) {
    var N = frameCount || 240, F = fps || 30;
    var idx = nodeIndex(modeId, nodeId);
    var segs = MODES[modeId].segments;
    // 该节点对应的“离开该节点的段”序号；末端节点取最后一段
    var segIdx = Math.min(idx, segs.length - 1);
    var series = new Array(N);
    for (var f = 0; f < N; f++) {
      var loc = sampleLocal(f / F);
      var cum = 0;
      for (var i = 0; i <= segIdx; i++) {
        var d = loc[segs[i].channel];
        cum = (i === 0) ? d : cum + d;
      }
      series[f] = cum;
    }
    return series;
  }

  var api = {
    DESIGN_W: DESIGN_W, DESIGN_H: DESIGN_H, ANCHOR: ANCHOR, COLORS: COLORS,
    FULL_NODES: FULL_NODES, FULL_SEGMENTS: FULL_SEGMENTS,
    SIMPLE_NODES: SIMPLE_NODES, SIMPLE_SEGMENTS: SIMPLE_SEGMENTS,
    MODES: MODES, PRESETS: PRESETS,
    lengthsFor: lengthsFor, buildPose: buildPose, nodeIndex: nodeIndex,
    computeTrajectories: computeTrajectories, divergence: divergence,
    contributionBreakdown: contributionBreakdown, cumulativeSeries: cumulativeSeries
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Skeleton = api;
})(typeof window !== 'undefined' ? window : globalThis);
