/* ============================================================
 * motion-data.js — 内置手语风格动作的源骨架数据
 * ------------------------------------------------------------
 * 关键帧记录的是「每段骨骼的绝对方向角」，采用屏幕坐标系：
 *   0°   = 向右 (+x)
 *   顺时针为正（与 Fabric.js / Canvas 的角度方向一致）
 *   90°  = 向下，-90° = 向上，±180° = 向左
 *
 * 每条关键帧 p = [
 *   φ0 上臂方向（肩→肘）,
 *   φ1 前臂方向（肘→腕）,
 *   φ2 近节指骨方向（腕→指1）,
 *   φ3 中节指骨方向（指1→指2）,
 *   φ4 远节指骨方向（指2→指尖）,
 *   φs 简化单节手指方向（腕→指尖，简化模式使用）
 * ]
 *
 * 运行时换算为各关节的「局部相对旋转角」（即重定向时传递的关节角）：
 *   loc[0] = φ0            肩：相对固定基准轴(+X)的朝向
 *   loc[1] = wrap(φ1-φ0)   肘：前臂相对上臂的转角
 *   loc[2] = wrap(φ2-φ1)  腕：近节指骨相对前臂的转角
 *   loc[3] = wrap(φ3-φ2)  第一指节关节
 *   loc[4] = wrap(φ4-φ3)  第二指节关节
 *   loc[5] = wrap(φs-φ1)  简化单指相对前臂的等效转角
 * ============================================================ */
(function (global) {
  'use strict';

  var FPS = 30;
  var DURATION = 8;            // 秒
  var FRAMES = Math.round(DURATION * FPS); // 240 个采样帧（帧号 0..239）

  /* 动作分段（用于时间轴相位标记与 HUD 阶段名） */
  var PHASES = [
    { t0: 0.0,  t1: 1.5, name: '放松起势' },
    { t0: 1.5,  t1: 2.3, name: '抬臂' },
    { t0: 2.3,  t1: 4.3, name: '挥手致意（你好）' },
    { t0: 4.3,  t1: 7.2, name: '手语律动' },
    { t0: 7.2,  t1: 8.0, name: '回落收势' }
  ];

  /* 关键帧：时间(秒) + 6 个绝对方向角（度） */
  var KEYS = [
    { t: 0.00, p: [ 86, 80, 74, 58, 38, 66] },
    { t: 0.90, p: [ 88, 82, 76, 60, 40, 68] },
    { t: 1.50, p: [ 70, 66, 58, 40, 22, 50] },
    { t: 2.30, p: [-12, -2, -8,-22,-36,-18] },
    { t: 2.80, p: [-12,  2, 22, 18, 14, 20] },
    { t: 3.30, p: [-16, -6,-22,-42,-56,-30] },
    { t: 3.80, p: [-10,  0, 18, 14, 10, 16] },
    { t: 4.30, p: [ -6,  6,  0,-12,-24, -6] },
    { t: 4.90, p: [ 30, 74, 24, 12,  2, 18] },
    { t: 5.50, p: [ 10, 40, 10,  2, -6,  4] },
    { t: 6.00, p: [ 14, 46, 34, 20, 10, 28] },
    { t: 6.50, p: [  8, 34, -8,-20,-30,-14] },
    { t: 7.20, p: [ 40, 52, 40, 30, 20, 36] },
    { t: 8.00, p: [ 86, 80, 74, 58, 38, 66] }
  ];

  function wrapDeg(a) {
    return ((a + 180) % 360 + 360) % 360 - 180;
  }

  /* 三次 Hermite 插值（切线按秒斜率做中心差分），保证关键帧之间平滑 */
  function interpColumn(t, col) {
    var ks = KEYS, n = ks.length;
    if (t <= ks[0].t) return ks[0].p[col];
    if (t >= ks[n - 1].t) return ks[n - 1].p[col];
    var i = 0;
    while (i < n - 1 && t > ks[i + 1].t) i++;
    var k0 = ks[i], k1 = ks[i + 1];
    var h = k1.t - k0.t;
    var s = (t - k0.t) / h;
    var m0 = (i > 0)
      ? (k1.p[col] - ks[i - 1].p[col]) / (k1.t - ks[i - 1].t)
      : (k1.p[col] - k0.p[col]) / h;
    var m1 = (i + 2 < n)
      ? (ks[i + 2].p[col] - k0.p[col]) / (ks[i + 2].t - k0.t)
      : (k1.p[col] - k0.p[col]) / h;
    var s2 = s * s, s3 = s2 * s;
    var h00 = 2 * s3 - 3 * s2 + 1;
    var h10 = s3 - 2 * s2 + s;
    var h01 = -2 * s3 + 3 * s2;
    var h11 = s3 - s2;
    return h00 * k0.p[col] + h10 * h * m0 + h01 * k1.p[col] + h11 * h * m1;
  }

  /** 采样时刻 t(秒) 的 6 个绝对方向角 */
  function sampleAbsolute(t) {
    t = Math.max(0, Math.min(DURATION, t));
    var out = new Array(6);
    for (var c = 0; c < 6; c++) out[c] = interpColumn(t, c);
    return out;
  }

  /**
   * 采样时刻 t(秒) 的局部相对旋转角（关节角）数组：
   * [肩朝向, 肘相对, 腕相对, 指1关节, 指2关节, 简化指相对]
   */
  function sampleLocal(t) {
    var p = sampleAbsolute(t);
    return [
      p[0],
      wrapDeg(p[1] - p[0]),
      wrapDeg(p[2] - p[1]),
      wrapDeg(p[3] - p[2]),
      wrapDeg(p[4] - p[3]),
      wrapDeg(p[5] - p[1])
    ];
  }

  function phaseAt(t) {
    for (var i = 0; i < PHASES.length; i++) {
      if (t >= PHASES[i].t0 && t < PHASES[i].t1) return PHASES[i];
    }
    return PHASES[PHASES.length - 1];
  }

  var api = {
    FPS: FPS,
    DURATION: DURATION,
    FRAMES: FRAMES,
    KEYS: KEYS,
    PHASES: PHASES,
    wrapDeg: wrapDeg,
    sampleAbsolute: sampleAbsolute,
    sampleLocal: sampleLocal,
    phaseAt: phaseAt
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.MotionData = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
