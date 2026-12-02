/* ============================================================
 * inspector.js — 关节传递检视面板
 * ------------------------------------------------------------
 * 点击任意关节后：
 *  - 顶部大读数显示该关节的【累计朝向角 θ】（从肩根沿链逐级
 *    累加所有局部相对旋转）与【本级相对旋转 δ】；
 *  - 链梯从肩到选中关节逐行列出 δ → θ 的传递算式，行可点击
 *    以改选祖先关节；
 *  - 底部 SVG 曲线为该关节累计角的全片变化，播放头/圆点随画面
 *    同步，点击或拖拽曲线可跳转时间轴。
 * ============================================================ */
(function (global) {
  'use strict';

  var Sk = global.Skeleton;
  var MD = global.MotionData;
  var SUBS = ['₀', '₁', '₂', '₃', '₄', '₅'];

  function signed(v, digits) {
    var d = digits == null ? 1 : digits;
    return (v >= 0 ? '+' : '') + v.toFixed(d) + '°';
  }
  function plain(v, digits) {
    var d = digits == null ? 1 : digits;
    return v.toFixed(d) + '°';
  }

  function createInspector(panel, callbacks) {
    var $ = function (sel) { return panel.querySelector(sel); };
    var els = {
      dot: $('#inspDot'),
      name: $('#inspName'),
      role: $('#inspRole'),
      theta: $('#inspTheta'),
      delta: $('#inspDelta'),
      norm: $('#inspNorm'),
      ladder: $('#chainLadder'),
      sparkNow: $('#sparkNow'),
      sparkPath: $('#sparkPath'),
      sparkArea: $('#sparkArea'),
      sparkHead: $('#sparkHead'),
      sparkDot: $('#sparkDot'),
      sparkSvg: $('#sparkSvg')
    };

    var modeId = null;
    var selectedId = null;
    var rowRefs = [];
    var series = null;
    var yMin = 0, yMax = 1;
    var seeking = false;

    /* ---------- 链梯 ---------- */
    function buildLadder() {
      var mode = Sk.MODES[modeId];
      var idx = Sk.nodeIndex(modeId, selectedId);
      els.ladder.innerHTML = '';
      rowRefs = [];

      for (var j = 0; j <= idx; j++) {
        (function (j) {
          var node = mode.nodes[j];
          var isTip = !!node.endpoint;
          var row = document.createElement('button');
          row.type = 'button';
          row.className = 'ladder-row' + (node.id === selectedId ? ' active' : '');
          row.setAttribute('data-node', node.id);
          row.innerHTML =
            '<span class="ladder-rail"><span class="ladder-dot"></span></span>' +
            '<span class="ladder-body">' +
              '<span class="ladder-top"><span class="ladder-name">' + node.name + '</span>' +
                '<span class="ladder-role">' + node.role + '</span></span>' +
              '<span class="ladder-math">' +
                '<span class="lm-d"></span><span class="lm-sep">→</span><span class="lm-t"></span>' +
              '</span>' +
            '</span>';
          row.addEventListener('click', function () {
            if (callbacks && callbacks.onSelect) callbacks.onSelect(node.id);
          });
          els.ladder.appendChild(row);
          rowRefs[j] = {
            delta: row.querySelector('.lm-d'),
            theta: row.querySelector('.lm-t')
          };
        })(j);
      }
    }

    /* ---------- 累计角曲线 ---------- */
    function buildSpark() {
      series = Sk.cumulativeSeries(modeId, selectedId, MD.sampleLocal, MD.FRAMES, MD.FPS);
      yMin = Infinity; yMax = -Infinity;
      for (var i = 0; i < series.length; i++) {
        if (series[i] < yMin) yMin = series[i];
        if (series[i] > yMax) yMax = series[i];
      }
      if (yMax - yMin < 1e-6) { yMax += 1; yMin -= 1; }
      var pad = (yMax - yMin) * 0.14;
      yMin -= pad; yMax += pad;

      var W = 320, H = 80, top = 8, bottom = 10;
      function yOf(v) { return top + (H - top - bottom) * (1 - (v - yMin) / (yMax - yMin)); }
      var d = '';
      for (var f = 0; f < series.length; f++) {
        var x = f / (series.length - 1) * W;
        var y = yOf(series[f]);
        d += (f === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1) + ' ';
      }
      els.sparkPath.setAttribute('d', d);
      els.sparkArea.setAttribute('d', d + 'L' + W + ' ' + H + ' L0 ' + H + ' Z');
      els.sparkHead.setAttribute('y1', '3');
      els.sparkHead.setAttribute('y2', H - 3);
      updateSparkHead(0);
    }

    function yOfSeries(v) {
      var H = 80, top = 8, bottom = 10;
      return top + (H - top - bottom) * (1 - (v - yMin) / (yMax - yMin));
    }

    function updateSparkHead(frameFloat) {
      if (!series) return;
      var W = 320;
      var f = Math.max(0, Math.min(MD.FRAMES - 1, frameFloat));
      var x = f / (MD.FRAMES - 1) * W;
      var i0 = Math.floor(f), i1 = Math.min(series.length - 1, i0 + 1);
      var frac = f - i0;
      var v = series[i0] * (1 - frac) + series[i1] * frac;
      var y = yOfSeries(v);
      els.sparkHead.setAttribute('x1', x.toFixed(1));
      els.sparkHead.setAttribute('x2', x.toFixed(1));
      els.sparkDot.setAttribute('cx', x.toFixed(1));
      els.sparkDot.setAttribute('cy', y.toFixed(1));
    }

    /* ---------- 选择 / 模式切换 ---------- */
    function setSelection(newModeId, nodeId, presetColor) {
      modeId = newModeId;
      selectedId = nodeId;
      var mode = Sk.MODES[modeId];
      var idx = Sk.nodeIndex(modeId, nodeId);
      var node = mode.nodes[idx];
      els.name.textContent = node.name;
      els.role.textContent = node.role;
      if (presetColor) els.dot.style.background = presetColor;
      els.dot.style.boxShadow = '0 0 10px ' + (presetColor || '#22d3ee');
      buildLadder();
      buildSpark();
    }

    /* ---------- 每帧同步读数 ---------- */
    function sync(frameFloat, pose) {
      if (!pose || !modeId) return;
      var mode = Sk.MODES[modeId];
      var idx = Sk.nodeIndex(modeId, selectedId);
      var segCount = mode.segments.length;
      var segIdx = Math.min(idx, segCount - 1);
      var thetaNow = pose.segments[segIdx].theta;
      var deltaNow = (idx < segCount) ? pose.segments[idx].delta : null;

      els.theta.textContent = thetaNow.toFixed(1);
      els.delta.textContent = deltaNow == null ? '末端' : signed(deltaNow);
      var norm = ((thetaNow % 360) + 360) % 360;
      els.norm.textContent = '归一化朝向 ' + norm.toFixed(1) + '°';
      els.sparkNow.textContent = plain(thetaNow);

      // 链梯各行
      for (var j = 0; j < rowRefs.length; j++) {
        var ref = rowRefs[j];
        if (!ref) continue;
        if (j < segCount) {
          var s = pose.segments[j];
          if (j === 0) {
            ref.delta.textContent = '基准 θ' + SUBS[0] + ' = ' + plain(s.theta);
          } else {
            ref.delta.textContent = 'δ' + SUBS[j] + ' = ' + signed(s.delta);
          }
          ref.theta.textContent = 'θ' + SUBS[j] + ' = ' + plain(s.theta);
        } else {
          ref.delta.textContent = '末端节点';
          ref.theta.textContent = 'θ' + SUBS[segCount - 1] + ' = ' + plain(pose.segments[segCount - 1].theta);
        }
      }
      updateSparkHead(frameFloat);
    }

    /* ---------- 曲线拖拽寻帧 ---------- */
    function fractionFromEvent(e) {
      var rect = els.sparkSvg.getBoundingClientRect();
      var frac = (e.clientX - rect.left) / rect.width;
      return Math.max(0, Math.min(1, frac));
    }
    els.sparkSvg.addEventListener('pointerdown', function (e) {
      seeking = true;
      els.sparkSvg.setPointerCapture(e.pointerId);
      if (callbacks && callbacks.onSeek) callbacks.onSeek(fractionFromEvent(e) * (MD.FRAMES - 1));
      e.preventDefault();
    });
    els.sparkSvg.addEventListener('pointermove', function (e) {
      if (!seeking) return;
      if (callbacks && callbacks.onSeek) callbacks.onSeek(fractionFromEvent(e) * (MD.FRAMES - 1));
    });
    function endSeek(e) { seeking = false; try { els.sparkSvg.releasePointerCapture(e.pointerId); } catch (_) {} }
    els.sparkSvg.addEventListener('pointerup', endSeek);
    els.sparkSvg.addEventListener('pointercancel', endSeek);

    return { setSelection: setSelection, sync: sync };
  }

  global.ObserverInspector = { create: createInspector };
})(typeof window !== 'undefined' ? window : globalThis);
