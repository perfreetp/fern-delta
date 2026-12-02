/*
 * AVModel — antibody / virus epitope binding model (pure math, no Babylon).
 * Shared by the browser scene (window.AVModel) and the Node test harness.
 *
 * Coordinate conventions
 *  - Virus sphere centered at origin, radius R_VIRUS.
 *  - Each epitope has an outward frame (t1, t2, n): n = surface outward normal,
 *    t1 = preferred CDR-pair axis (horizontal tangent), t2 = n x t1 (up tangent).
 *  - Epitope local coordinates: B = R_VIRUS * n is the frame origin on the sphere;
 *    a point P has local coords (u = dot(P-B,t1), v = dot(P-B,t2), w = dot(P-B,n)).
 *    Epitope primitives live at w >= 0 (bulges outward).
 *  - Antibody local frame: binding axis is local +Z (CDR tips at z = CDR.reach),
 *    the two CDR pads sit at (±CDR.gap/2, 0, CDR.reach). The Y skeleton lies in the
 *    local XZ plane. World orientation maps local +Z -> bindDir (toward virus,
 *    roughly -n) and local +X -> CDR pair axis (roughly t1).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AVModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- vec3 helpers ---------------- */
  const V = {
    c: (x, y, z) => ({ x, y, z }),
    add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }),
    sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }),
    scale: (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s }),
    dot: (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
    cross: (a, b) => ({
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    }),
    len: (a) => Math.hypot(a.x, a.y, a.z),
    norm: (a) => {
      const l = Math.hypot(a.x, a.y, a.z) || 1;
      return { x: a.x / l, y: a.y / l, z: a.z / l };
    },
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z),
    clone: (a) => ({ x: a.x, y: a.y, z: a.z }),
    lerp: (a, b, t) => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    }),
  };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const gauss = (d, s) => Math.exp(-(d * d) / (2 * s * s));
  const TAU = Math.PI * 2;

  /* ---------------- constants ---------------- */
  const R_VIRUS = 2.2;
  const CDR = { gap: 0.62, padRadius: 0.17, reach: 1.06 };
  // Force reported on a 0..100 "binding index" scale (displayed as pN-ish value).
  const FORCE_SCALE = 1.06;
  // Intrinsic shape complementarity of each epitope morphology against the fixed
  // two-CDR Y footprint. The groove was designed for this antibody; the broad dome
  // is generic; the narrow spike can only engage one CDR.
  const KIND_COMPLEMENT = { groove: 1.0, dome: 0.62, spike: 0.68 };

  /* ---------------- epitope presets ---------------- */
  const EPITOPES = [
    {
      id: 'groove',
      name: '凹槽表位',
      tag: '双位点 · 高互补',
      color: '#34d399',       // emerald
      colorDim: '#0f766e',
      n: V.norm(V.c(-0.52, 0.30, 0.80)),
      base: {
        kind: 'groove',
        apex: 0.62,
        base: { cx: 0, cy: 0, cz: 0.08, rx: 0.52, ry: 0.42, rz: 0.14 },
        // two tall lobes centred under the two CDR pads (CDR half-gap = 0.31)
        lobes: [
          { cx: -0.32, cy: 0, cz: 0.30, rx: 0.21, ry: 0.19, rz: 0.30 },
          { cx: 0.32, cy: 0, cz: 0.30, rx: 0.21, ry: 0.19, rz: 0.30 },
        ],
      },
      // Curated mutation cycle: each step deliberately destroys the dual-site match.
      mutations: [
        {
          label: '突变 α · 位点拉宽',
          params: {
            kind: 'groove', apex: 0.55,
            base: { cx: 0, cy: 0, cz: 0.10, rx: 0.62, ry: 0.46, rz: 0.17 },
            lobes: [
              { cx: -0.48, cy: 0, cz: 0.27, rx: 0.20, ry: 0.18, rz: 0.27 },
              { cx: 0.48, cy: 0, cz: 0.24, rx: 0.17, ry: 0.16, rz: 0.24 },
            ],
          },
        },
        {
          label: '突变 β · 双峰融合',
          params: {
            kind: 'groove', apex: 0.58,
            base: { cx: 0, cy: 0, cz: 0.10, rx: 0.55, ry: 0.44, rz: 0.17 },
            lobes: [
              { cx: -0.15, cy: 0, cz: 0.29, rx: 0.17, ry: 0.17, rz: 0.30 },
              { cx: 0.15, cy: 0, cz: 0.29, rx: 0.17, ry: 0.17, rz: 0.30 },
              { cx: 0, cy: 0, cz: 0.31, rx: 0.25, ry: 0.19, rz: 0.28 },
            ],
          },
        },
        {
          label: '突变 γ · 高低错位',
          params: {
            kind: 'groove', apex: 0.72,
            base: { cx: 0, cy: 0, cz: 0.10, rx: 0.58, ry: 0.46, rz: 0.17 },
            lobes: [
              { cx: -0.30, cy: 0, cz: 0.37, rx: 0.22, ry: 0.20, rz: 0.36 },
              { cx: 0.30, cy: 0, cz: 0.17, rx: 0.15, ry: 0.14, rz: 0.16 },
            ],
          },
        },
      ],
    },
    {
      id: 'dome',
      name: '穹顶表位',
      tag: '宽接触面 · 形状一般',
      color: '#38bdf8',       // sky
      colorDim: '#0369a1',
      n: V.norm(V.c(0.55, -0.18, 0.82)),
      base: {
        kind: 'dome', apex: 0.81,
        base: { cx: 0, cy: 0, cz: 0.09, rx: 0.62, ry: 0.52, rz: 0.18 },
        dome: { cx: 0, cy: 0, cz: 0.31, rx: 0.47, ry: 0.41, rz: 0.50 },
      },
      mutations: [
        {
          label: '突变 α · 偏心缩小',
          params: {
            kind: 'dome', apex: 0.65,
            base: { cx: 0, cy: 0, cz: 0.09, rx: 0.58, ry: 0.48, rz: 0.18 },
            dome: { cx: 0.32, cy: 0.06, cz: 0.27, rx: 0.34, ry: 0.32, rz: 0.38 },
          },
        },
        {
          label: '突变 β · 压扁展宽',
          params: {
            kind: 'dome', apex: 0.46,
            base: { cx: 0, cy: 0, cz: 0.09, rx: 0.66, ry: 0.54, rz: 0.18 },
            dome: { cx: -0.05, cy: 0, cz: 0.18, rx: 0.62, ry: 0.50, rz: 0.27 },
          },
        },
        {
          label: '突变 γ · 收窄成丘',
          params: {
            kind: 'dome', apex: 0.98,
            base: { cx: 0, cy: 0, cz: 0.09, rx: 0.50, ry: 0.42, rz: 0.18 },
            dome: { cx: 0.05, cy: -0.03, cz: 0.36, rx: 0.24, ry: 0.22, rz: 0.62 },
          },
        },
      ],
    },
    {
      id: 'spike',
      name: '尖刺表位',
      tag: '高凸窄尖 · 单点接触',
      color: '#fbbf24',       // amber
      colorDim: '#b45309',
      n: V.norm(V.c(0.08, 0.72, 0.69)),
      base: {
        kind: 'spike', apex: 1.14,
        base: { cx: 0, cy: 0, cz: 0.10, rx: 0.30, ry: 0.28, rz: 0.16 },
        spike: { cx: 0, cy: 0, cz: 0.12, h: 1.02, rBase: 0.19, rTip: 0.025, bendX: 0, bendY: 0 },
      },
      mutations: [
        {
          label: '突变 α · 弯曲',
          params: {
            kind: 'spike', apex: 1.0,
            base: { cx: 0, cy: 0, cz: 0.10, rx: 0.30, ry: 0.28, rz: 0.16 },
            spike: { cx: 0, cy: 0, cz: 0.12, h: 0.88, rBase: 0.17, rTip: 0.03, bendX: 0.38, bendY: 0.12 },
          },
        },
        {
          label: '突变 β · 钝粗',
          params: {
            kind: 'spike', apex: 0.67,
            base: { cx: 0, cy: 0, cz: 0.10, rx: 0.38, ry: 0.34, rz: 0.18 },
            spike: { cx: 0, cy: 0, cz: 0.12, h: 0.55, rBase: 0.34, rTip: 0.12, bendX: 0, bendY: 0 },
          },
        },
        {
          label: '突变 γ · 短弯',
          params: {
            kind: 'spike', apex: 0.82,
            base: { cx: 0, cy: 0, cz: 0.10, rx: 0.30, ry: 0.28, rz: 0.16 },
            spike: { cx: 0, cy: 0, cz: 0.12, h: 0.70, rBase: 0.22, rTip: 0.04, bendX: -0.30, bendY: 0.25 },
          },
        },
      ],
    },
  ];

  // Build the (t1, t2, n, B) frame from an outward normal direction.
  function frameFromNormal(nIn) {
    const n = V.norm(V.clone(nIn));
    // t1 = horizontal tangent = normalize(cross(worldUp, n))
    let t1 = V.cross(V.c(0, 1, 0), n);
    if (V.len(t1) < 1e-4) t1 = V.c(1, 0, 0);
    t1 = V.norm(t1);
    const t2 = V.norm(V.cross(n, t1));
    const B = V.scale(n, R_VIRUS);
    return { n, t1, t2, B };
  }

  function epitopeFrame(def) {
    return frameFromNormal(def.n);
  }

  function cloneParams(p) {
    return JSON.parse(JSON.stringify(p));
  }

  // mutCount 0 = original; 1..3 = curated mutations (cycles back to 0 in the UI).
  function variantParams(def, mutCount) {
    if (!mutCount) return cloneParams(def.base);
    const m = def.mutations[mutCount - 1];
    return cloneParams(m.params);
  }
  function mutationLabel(def, mutCount) {
    if (!mutCount) return '原始构型';
    return def.mutations[mutCount - 1].label;
  }

  /* ---------------- antibody pose construction ---------------- */
  // Rodrigues rotation of v around unit axis k by angle a.
  function rotateAroundAxis(v, k, a) {
    const c = Math.cos(a), s = Math.sin(a);
    const kv = V.scale(k, V.dot(k, v));
    const kxv = V.cross(k, v);
    return V.add(V.add(V.scale(v, c), V.scale(kxv, s)), V.scale(kv, 1 - c));
  }

  /**
   * Canonical antibody pose relative to an epitope frame.
   * opts: { ox, oy (CDR-mid lateral offset along t1/t2), wMid (CDR mid axial coord),
   *         lift (extra outward gap), roll (spin around binding axis) }
   */
  function dockPose(frame, opts) {
    opts = opts || {};
    const roll = opts.roll || 0;
    const d = V.scale(frame.n, -1);              // local +Z (CDR direction) -> toward virus
    let Xw = rotateAroundAxis(frame.t1, d, roll);
    Xw = V.norm(Xw);
    const Zw = d;
    const Yw = V.norm(V.cross(Zw, Xw));          // preserves local triad handedness
    const wMid = opts.wMid != null ? opts.wMid : 0.62;
    const M = V.add(
      frame.B,
      V.add(
        V.scale(frame.t1, opts.ox || 0),
        V.add(V.scale(frame.t2, opts.oy || 0), V.scale(frame.n, wMid + (opts.lift || 0)))
      )
    );
    const root = V.sub(M, V.scale(Zw, CDR.reach));
    return {
      root,
      axes: { X: Xw, Y: Yw, Z: Zw },
      cdrL: V.add(M, V.scale(Xw, -CDR.gap / 2)),
      cdrR: V.add(M, V.scale(Xw, CDR.gap / 2)),
      cdrMid: M,
      bindDir: Zw,
      roll,
    };
  }

  // World pose from an arbitrary CDR-mid target point M and desired pair-axis hint.
  // Used by the scene when dragging directly over surface hit points.
  function poseFromCdrMid(frame, M, pairAxisHint, roll) {
    const d = V.scale(frame.n, -1);
    let Xw = pairAxisHint ? V.sub(pairAxisHint, V.scale(d, V.dot(pairAxisHint, d))) : frame.t1;
    if (V.len(Xw) < 1e-5) Xw = frame.t1;
    Xw = V.norm(Xw);
    if (roll) Xw = V.norm(rotateAroundAxis(Xw, d, roll));
    const Yw = V.norm(V.cross(d, Xw));
    const root = V.sub(M, V.scale(d, CDR.reach));
    return {
      root,
      axes: { X: Xw, Y: Yw, Z: d },
      cdrL: V.add(M, V.scale(Xw, -CDR.gap / 2)),
      cdrR: V.add(M, V.scale(Xw, CDR.gap / 2)),
      cdrMid: M,
      bindDir: d,
      roll: roll || 0,
    };
  }

  // Shell-drag pose: the antibody root (fork) sits at `root` on an interaction
  // sphere around the virus; local +Z points inward (-root dir) and the CDR pair
  // axis is aligned to pairAxisHint (usually the nearest epitope's t1).
  function poseFromRoot(root, pairAxisHint) {
    const d = V.norm(V.scale(root, -1));
    let Xw;
    if (pairAxisHint) Xw = V.sub(pairAxisHint, V.scale(d, V.dot(pairAxisHint, d)));
    else Xw = V.cross(V.c(0, 1, 0), d);
    if (V.len(Xw) < 1e-5) Xw = V.c(1, 0, 0);
    Xw = V.norm(Xw);
    const Yw = V.norm(V.cross(d, Xw));
    const mid = V.add(root, V.scale(d, CDR.reach));
    return {
      root: V.clone(root),
      axes: { X: Xw, Y: Yw, Z: d },
      cdrL: V.add(mid, V.scale(Xw, -CDR.gap / 2)),
      cdrR: V.add(mid, V.scale(Xw, CDR.gap / 2)),
      cdrMid: mid,
      bindDir: d,
      roll: 0,
    };
  }

  /* ---------------- scoring ---------------- */
  function toLocal(P, frame) {
    const r = V.sub(P, frame.B);
    return { u: V.dot(r, frame.t1), v: V.dot(r, frame.t2), w: V.dot(r, frame.n) };
  }

  // Contact strength between one CDR pad (sphere radius CDR.padRadius) and an
  // ellipsoid primitive. The ellipsoid is inflated by the pad radius (Minkowski
  // approximation); k is a smooth kernel over the normalized gap.
  function ellipsoidContact(c, f) {
    const rp = CDR.padRadius;
    const rx = f.rx + rp * 0.85, ry = f.ry + rp * 0.85, rz = f.rz + rp * 0.85;
    const q = Math.sqrt(
      Math.pow((c.u - f.cx) / rx, 2) +
      Math.pow((c.v - f.cy) / ry, 2) +
      Math.pow((c.w - f.cz) / rz, 2)
    );
    const k = Math.exp(-(Math.max(0, q - 1) ** 2) / (2 * 0.30 * 0.30));
    // patch-strength factor: a small feature presents a smaller contact patch,
    // but a CDR pad wrapping a feature still engages substantially (floor 0.5).
    const sizeF = clamp((f.rx * f.ry) / (0.22 * 0.22), 0.30, 1);
    return { k, q, patch: k * (0.5 + 0.5 * sizeF) };
  }

  // Contact against the tapered (possibly bent) cone/spike primitive.
  function spikeContact(c, s) {
    const rp = CDR.padRadius;
    const span = Math.max(1e-4, s.h);
    const t = clamp((c.w - s.cz) / span, 0, 1);
    const bendX = s.bendX || 0, bendY = s.bendY || 0;
    const sx = s.cx + bendX * t * t;
    const sy = s.cy + bendY * t * t;
    const rSec = s.rBase + (s.rTip - s.rBase) * t;
    const rho = Math.hypot(c.u - sx, c.v - sy);
    const axialOut = Math.max(0, s.cz - c.w, c.w - (s.cz + s.h));
    const qRad = rho / Math.max(0.02, rSec + rp * 0.9);
    const qAx = axialOut / (0.22 + rp);
    const q = Math.sqrt(qRad * qRad + qAx * qAx);
    const k = Math.exp(-(Math.max(0, q - 1) ** 2) / (2 * 0.30 * 0.30));
    const sizeF = clamp(rSec / 0.22, 0.25, 1);
    return { k, q, patch: k * (0.5 + 0.5 * sizeF), rSec, t };
  }

  function primitivesOf(params) {
    const list = [];
    if (params.base) list.push({ kind: 'ellipsoid', f: params.base, role: 'base' });
    if (params.kind === 'groove') {
      params.lobes.forEach((l, i) => list.push({ kind: 'ellipsoid', f: l, role: 'lobe', index: i }));
    } else if (params.kind === 'dome') {
      list.push({ kind: 'ellipsoid', f: params.dome, role: 'dome' });
    } else if (params.kind === 'spike') {
      list.push({ kind: 'spike', f: params.spike, role: 'spike' });
    }
    return list;
  }

  // Expected CDR-mid axial coordinate at a contact pose for a variant.
  function idealWMid(def, p) {
    if (p.kind === 'groove') {
      const top = Math.max(...p.lobes.map((l) => l.cz + l.rz * 0.78));
      return top + CDR.padRadius * 0.55;
    }
    if (p.kind === 'dome') return p.dome.cz + p.dome.rz * 0.72 + CDR.padRadius * 0.55;
    return p.spike.cz + p.spike.h * 0.72 + CDR.padRadius * 0.35;
  }

  /**
   * Score one antibody pose against one epitope variant.
   * pose: { cdrL, cdrR, cdrMid, bindDir } in world coords.
   * Returns detailed components; force is 0..100.
   */
  function scoreEpitope(def, params, frame, pose) {
    const lL = toLocal(pose.cdrL, frame);
    const lR = toLocal(pose.cdrR, frame);
    const lM = toLocal(pose.cdrMid, frame);
    const prims = primitivesOf(params);

    const contacts = { L: [], R: [] };
    for (const p of prims) {
      for (const side of ['L', 'R']) {
        const c = side === 'L' ? lL : lR;
        const res = p.kind === 'spike' ? spikeContact(c, p.f) : ellipsoidContact(c, p.f);
        contacts[side].push({ role: p.role, index: p.index, ...res });
      }
    }
    const best = (arr) => arr.reduce((a, b) => (b.patch > a.patch ? b : a), arr[0]);
    const bL = best(contacts.L);
    const bR = best(contacts.R);

    // ---- contact area index (0..1): mean patch strength of the two CDRs ----
    const areaRaw = (bL.patch + bR.patch) / 2;
    const area = clamp(areaRaw * 1.12, 0, 1);

    // ---- alignment index (0..1): lateral / axial / orientation deviation ----
    const lat = Math.hypot(lM.u, lM.v);
    const wIdeal = idealWMid(def, params);
    const wErr = lM.w - wIdeal;
    const oriDot = clamp(V.dot(pose.bindDir, V.scale(frame.n, -1)), -1, 1);
    const oriErr = Math.acos(oriDot);
    let align = clamp(
      gauss(lat, 0.34) * gauss(wErr, 0.40) * gauss(oriErr, 0.20),
      0, 1
    );
    // The narrow spike engages through ONE CDR, so midpoint-centred alignment is
    // the wrong reference: blend in best-CDR registration to the spike contact zone.
    if (params.kind === 'spike') {
      const s = params.spike;
      const tt = 0.78;
      const tipT = {
        u: s.cx + (s.bendX || 0) * tt * tt,
        v: s.cy + (s.bendY || 0) * tt * tt,
        w: s.cz + s.h * tt,
      };
      const dTip = Math.min(
        Math.hypot(lL.u - tipT.u, lL.v - tipT.v, (lL.w - tipT.w) * 0.8),
        Math.hypot(lR.u - tipT.u, lR.v - tipT.v, (lR.w - tipT.w) * 0.8)
      );
      const spikeAlign = clamp(gauss(dTip, 0.30) * gauss(oriErr, 0.20), 0, 1);
      align = clamp(0.30 * align + 0.70 * spikeAlign, 0, 1);
    }
    const devIndex = clamp(lat / 0.9 + Math.abs(wErr) / 1.1 + oriErr / 0.6, 0, 1);

    // ---- footprint geometry fit (0..1), morphology independent ----
    let geom = 0.5;
    const sepAlongT1 = Math.abs(V.dot(V.sub(pose.cdrR, pose.cdrL), frame.t1));

    if (params.kind === 'groove') {
      const lA = params.lobes[0], lB = params.lobes[1];
      const lobeDist = V.dist(V.c(lA.cx, lA.cy, lA.cz), V.c(lB.cx, lB.cy, lB.cz));
      const spacingFit = gauss(sepAlongT1 - lobeDist, 0.15);
      // CDR pads register against the upper contact zone of their same-side lobe
      const regOne = (c, lobe) => {
        const tx = lobe.cx, ty = lobe.cy, tz = lobe.cz + lobe.rz * 0.72;
        return gauss(Math.hypot(c.u - tx, c.v - ty, (c.w - tz) * 0.85), 0.24);
      };
      const regL = regOne(lL, lL.u <= (lA.cx + lB.cx) / 2 ? lA : lB);
      const regR = regOne(lR, lR.u >= (lA.cx + lB.cx) / 2 ? lB : lA);
      const reg = (regL + regR) / 2;
      const sizeFit = gauss((lA.rx + lB.rx) / 2 - CDR.padRadius * 1.15, 0.14);
      const symmetry = 1 - clamp(
        Math.abs(lA.cx + lB.cx) / 0.5 + Math.abs(lA.rx - lB.rx) / 0.25 + Math.abs(lA.cz - lB.cz) / 0.2,
        0, 1
      );
      geom = clamp(0.40 * spacingFit + 0.42 * reg + 0.10 * sizeFit + 0.08 * symmetry, 0, 1);
    } else if (params.kind === 'dome') {
      const d = params.dome;
      const maxOff = Math.max(Math.abs(lL.u - d.cx), Math.abs(lR.u - d.cx));
      const cover = smoothstep(d.rx * 1.25, d.rx * 0.55, maxOff);
      const bothContact = (bL.k + bR.k) / 2;
      const curvFit = gauss(d.rx - 0.47, 0.30);
      const centered = gauss(lM.u - d.cx, 0.35);
      geom = clamp(0.30 * cover + 0.34 * bothContact + 0.18 * curvFit + 0.18 * centered, 0, 1);
    } else {
      const s = params.spike;
      const bBest = bL.patch >= bR.patch ? bL : bR;
      const cBest = bL.patch >= bR.patch ? lL : lR;
      const tt = 0.78;
      const tipU = s.cx + (s.bendX || 0) * tt * tt;
      const tipV = s.cy + (s.bendY || 0) * tt * tt;
      const tipW = s.cz + s.h * tt;
      const tipReg = gauss(Math.hypot(cBest.u - tipU, cBest.v - tipV, (cBest.w - tipW) * 0.8), 0.26);
      const singleContact = bBest.k;
      const pairMiss = 1 - Math.min(bL.k, bR.k);
      const narrowFit = clamp(s.rBase / 0.20, 0.4, 1);
      geom = clamp(0.42 * tipReg + 0.30 * singleContact + 0.16 * (1 - pairMiss) + 0.12 * narrowFit, 0, 1);
    }

    // ---- shape match = morphology complementarity * footprint geometry ----
    const shape = clamp(KIND_COMPLEMENT[params.kind] * geom, 0, 1);

    // ---- combined force ----
    const forceNorm = clamp(
      Math.pow(area, 0.85) * Math.pow(shape, 1.02) * Math.pow(align, 0.9), 0, 1
    );
    const force = clamp(forceNorm * 100 * FORCE_SCALE, 0, 100);

    // per-arm load share (for the force-path visualization / bend)
    const loadL = clamp(bL.patch * geom * align, 0, 1);
    const loadR = clamp(bR.patch * geom * align, 0, 1);
    const loadSum = loadL + loadR || 1;

    return {
      epId: def.id,
      force,
      area: area * 100,
      shape: shape * 100,
      align: align * 100,
      deviation: devIndex * 100,
      gap: Math.max(0, lM.w - wIdeal),
      cdrLoad: {
        L: loadL / loadSum,
        R: loadR / loadSum,
        total: force / 100,
        bendL: clamp(loadL * 1.2, 0, 1),
        bendR: clamp(loadR * 1.2, 0, 1),
      },
      bestContact: {
        L: bL.role + (bL.index != null ? ':' + bL.index : ''),
        R: bR.role + (bR.index != null ? ':' + bR.index : ''),
      },
      local: { L: lL, R: lR, M: lM },
    };
  }

  // Score the same pose against every epitope; return sorted results + best.
  function scoreAll(state, pose) {
    const mutCounts = (state && state.mutCounts) || {};
    const results = EPITOPES.map((def) => {
      const mut = mutCounts[def.id] || 0;
      const params = variantParams(def, mut);
      const frame = epitopeFrame(def);
      return scoreEpitope(def, params, frame, pose);
    });
    results.sort((a, b) => b.force - a.force);
    return { results, best: results[0] };
  }

  return {
    V, clamp, smoothstep, gauss, TAU,
    R_VIRUS, CDR, FORCE_SCALE, KIND_COMPLEMENT,
    EPITOPES, epitopeFrame, frameFromNormal, variantParams, mutationLabel, cloneParams, idealWMid,
    dockPose, poseFromCdrMid, poseFromRoot, rotateAroundAxis,
    scoreEpitope, scoreAll, primitivesOf,
  };
});
