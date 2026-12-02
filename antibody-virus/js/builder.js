/*
 * AVBuilder — constructs all Babylon meshes for the binding scene.
 * Geometry is driven by AVModel param objects, so mutation rebuilds the exact
 * shapes the scorer evaluates.
 */
(function (global) {
  'use strict';
  const B = global.BABYLON;
  const M = global.AVModel;

  function hexColor(hex) { return B.Color3.FromHexString(hex); }

  function standardMat(scene, name, hex, opts) {
    opts = opts || {};
    const mat = new B.StandardMaterial(name, scene);
    const c = hexColor(hex);
    mat.diffuseColor = c;
    mat.specularColor = opts.specular ? hexColor(opts.specular) : new B.Color3(0.55, 0.62, 0.85);
    mat.specularPower = opts.power != null ? opts.power : 48;
    if (opts.emissive) {
      mat.emissiveColor = hexColor(opts.emissive);
      mat.emissiveIntensity = opts.emissiveIntensity != null ? opts.emissiveIntensity : 1;
    } else {
      mat.emissiveColor = c.scale(opts.emissiveScale != null ? opts.emissiveScale : 0.18);
    }
    if (opts.alpha != null) mat.alpha = opts.alpha;
    if (opts.disableLighting) mat.disableLighting = true;
    return mat;
  }

  // Place a unit-height cylinder (axis +Y, centred at origin) between p0 and p1.
  // The cylinder's diameter is already baked into the mesh; only Y is stretched.
  const _q = new B.Quaternion();
  const _dir = new B.Vector3();
  const _mid = new B.Vector3();
  function placeSegment(mesh, p0, p1) {
    _dir.copyFrom(p1).subtractInPlace(p0);
    const len = _dir.length();
    if (len < 1e-5) return;
    _dir.scaleInPlace(1 / len);
    _mid.copyFrom(p0).addInPlace(p1).scaleInPlace(0.5);
    mesh.position.copyFrom(_mid);
    mesh.scaling.set(1, len, 1);
    B.Quaternion.FromUnitVectorsToRef(B.Axis.Y, _dir, _q);
    mesh.rotationQuaternion = _q.clone();
  }

  function tagAb(mesh) {
    mesh.metadata = Object.assign({}, mesh.metadata, { abPart: true });
    return mesh;
  }

  /* ---------------- virus body + decoration ---------------- */
  function buildVirus(scene) {
    const body = B.MeshBuilder.CreateSphere('virus-body', { diameter: M.R_VIRUS * 2, segments: 72 }, scene);
    const mat = standardMat(scene, 'virus-mat', '#4d63e8', {
      emissive: '#141d5c', emissiveIntensity: 0.4, specular: '#8fa8e8', power: 90,
    });
    // Fresnel rim glow
    try {
      mat.emissiveFresnelParameters = new B.FresnelParameters({
        isEnabled: true,
        color: new B.Color3(0.36, 0.62, 1.0),
        power: 2.4,
        bias: 0.12,
      });
    } catch (e) { /* fresnel optional */ }
    body.material = mat;
    body.metadata = { virusBody: true };

    // deterministic tiny surface nodules for texture
    let seed = 1234567;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const noduleMat = standardMat(scene, 'nodule-mat', '#3a4ec4', { emissiveScale: 0.12, power: 30 });
    const noduleMat2 = standardMat(scene, 'nodule-mat2', '#647ef5', { emissiveScale: 0.2, power: 40 });
    const nodules = [];
    for (let i = 0; i < 52; i++) {
      const u = rnd() * 2 - 1;
      const th = rnd() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const n = new B.Vector3(s * Math.cos(th), u, s * Math.sin(th));
      const r = 0.045 + rnd() * 0.085;
      const nb = B.MeshBuilder.CreateSphere('nodule', { diameter: r * 2, segments: 10 }, scene);
      nb.position = n.scale(M.R_VIRUS + r * 0.25);
      nb.scaling.set(1, 0.8 + rnd() * 0.5, 1);
      nb.material = rnd() > 0.5 ? noduleMat : noduleMat2;
      nb.metadata = { virusBody: true };
      nodules.push(nb);
    }

    // decorative orbit rings
    const rings = [];
    const ringMat = standardMat(scene, 'ring-mat', '#2c3f8f', { emissive: '#33458f', emissiveIntensity: 0.9, power: 20 });
    const ring1 = B.MeshBuilder.CreateTorus('ring1', { diameter: 6.9, thickness: 0.022, tessellation: 128 }, scene);
    ring1.material = ringMat; ring1.rotation.set(1.18, 0.2, 0.1); ring1.isPickable = false;
    const ring2 = B.MeshBuilder.CreateTorus('ring2', { diameter: 7.7, thickness: 0.016, tessellation: 128 }, scene);
    ring2.material = ringMat; ring2.rotation.set(0.55, 0.9, 0.4); ring2.isPickable = false;
    rings.push(ring1, ring2);

    return { body, nodules, rings, material: mat };
  }

  /* ---------------- epitope group (parametric) ---------------- */
  function buildEpitope(scene, def, mutCount) {
    const frame = M.epitopeFrame(def);
    const params = M.variantParams(def, mutCount);

    const root = new B.TransformNode('ep-' + def.id, scene);
    root.position = new B.Vector3(frame.B.x, frame.B.y, frame.B.z);
    const basis = new B.Matrix();
    B.Matrix.FromXYZAxesToRef(
      new B.Vector3(frame.t1.x, frame.t1.y, frame.t1.z),
      new B.Vector3(frame.t2.x, frame.t2.y, frame.t2.z),
      new B.Vector3(frame.n.x, frame.n.y, frame.n.z),
      basis
    );
    const basisQ = new B.Quaternion();
    B.Quaternion.FromRotationMatrixToRef(basis, basisQ);
    root.rotationQuaternion = basisQ;

    const matMain = standardMat(scene, 'ep-' + def.id + '-main-' + mutCount, def.color, {
      emissive: def.color, emissiveIntensity: 0.78, specular: '#8fa6e0', power: 90,
    });
    const matBase = standardMat(scene, 'ep-' + def.id + '-base-' + mutCount, def.colorDim, {
      emissive: def.colorDim, emissiveIntensity: 0.35, specular: '#6f86c8', power: 80,
    });

    const meshes = [];
    const tagEp = (m, role) => {
      m.metadata = { epId: def.id, epRole: role };
      m.parent = root;
      meshes.push(m);
      return m;
    };

    const prims = M.primitivesOf(params);
    for (const p of prims) {
      if (p.kind === 'ellipsoid') {
        const f = p.f;
        const mesh = B.MeshBuilder.CreateSphere('ep-' + def.id + '-' + p.role + (p.index != null ? p.index : ''),
          { diameter: 2, segments: 30 }, scene);
        mesh.position.set(f.cx, f.cy, f.cz);
        mesh.scaling.set(f.rx, f.ry, f.rz);
        mesh.material = p.role === 'base' ? matBase : matMain;
        tagEp(mesh, p.role);
      } else {
        // tapered bent spike: chain of frustum segments along the bend curve
        const s = p.f;
        const SEG = 4;
        const curve = (t) => ({
          x: s.cx + (s.bendX || 0) * t * t,
          y: s.cy + (s.bendY || 0) * t * t,
          z: s.cz + s.h * t,
          r: s.rBase + (s.rTip - s.rBase) * t,
        });
        for (let i = 0; i < SEG; i++) {
          const a = curve(i / SEG), c2 = curve((i + 1) / SEG);
          const seg = B.MeshBuilder.CreateCylinder('spike-seg', {
            height: 1, tessellation: 20,
            diameterBottom: Math.max(0.02, a.r * 2),
            diameterTop: Math.max(0.012, c2.r * 2),
          }, scene);
          seg.material = matMain;
          // cylinder +Y maps to p0->p1; bake length via Y scale
          const p0 = new B.Vector3(a.x, a.y, a.z);
          const p1 = new B.Vector3(c2.x, c2.y, c2.z);
          placeSegment(seg, p0, p1);
          tagEp(seg, 'spike');
        }
        const tip = curve(1);
        const tipSphere = B.MeshBuilder.CreateSphere('spike-tip', { diameter: Math.max(0.05, s.rTip * 3.2), segments: 14 }, scene);
        tipSphere.position.set(tip.x, tip.y, tip.z);
        tipSphere.material = matMain;
        tagEp(tipSphere, 'spike');
      }
    }

    return {
      id: def.id, def, mut: mutCount, params, frame,
      root, meshes, materials: [matMain, matBase], matMain,
      spawnT: 0, flashT: 0,
    };
  }

  function disposeEpitope(ep) {
    if (!ep) return;
    ep.meshes.forEach((m) => m.dispose(false, true));
    ep.materials.forEach((m) => m.dispose());
    ep.root.dispose();
  }

  /* ---------------- antibody Y rig ---------------- */
  const ARM_SEGS = 6;

  function createAntibody(scene) {
    const root = new B.TransformNode('antibody-root', scene);

    const matGold = standardMat(scene, 'ab-gold', '#f2b23e', {
      emissive: '#5a3a08', emissiveIntensity: 0.5, specular: '#fff1cf', power: 70,
    });
    const matGoldDark = standardMat(scene, 'ab-gold-dark', '#c87f1e', {
      emissive: '#3a2404', emissiveIntensity: 0.5, specular: '#ffd9a0', power: 50,
    });
    const matArmL = standardMat(scene, 'ab-arm-l', '#f6bd4f', {
      emissive: '#7a4d0a', emissiveIntensity: 0.55, specular: '#fff3d6', power: 70,
    });
    const matArmR = standardMat(scene, 'ab-arm-r', '#f6bd4f', {
      emissive: '#7a4d0a', emissiveIntensity: 0.55, specular: '#fff3d6', power: 70,
    });
    const matCdr = standardMat(scene, 'ab-cdr', '#ff5d8f', {
      emissive: '#ff2d78', emissiveIntensity: 0.9, specular: '#ffd6e4', power: 80,
    });
    const matPulse = new B.StandardMaterial('ab-pulse', scene);
    matPulse.diffuseColor = new B.Color3(1, 0.93, 0.72);
    matPulse.emissiveColor = new B.Color3(1, 0.85, 0.45);
    matPulse.emissiveIntensity = 2.1;
    matPulse.specularColor = B.Color3.Black();
    const matArrow = standardMat(scene, 'ab-arrow', '#34d399', {
      emissive: '#34d399', emissiveIntensity: 1.0, specular: '#ffffff', power: 60,
    });
    const matRing = standardMat(scene, 'ab-sel-ring', '#ffd166', {
      emissive: '#ffc24b', emissiveIntensity: 1.7, specular: '#ffffff', power: 60,
    });
    const matHit = new B.StandardMaterial('ab-hit', scene);
    matHit.alpha = 0;
    matHit.disableLighting = true;
    matHit.backFaceCulling = false;

    const allMeshes = [];
    const track = (m, mat) => { if (mat) m.material = mat; tagAb(m); allMeshes.push(m); return m; };

    // ---- stem (tail -> fork), two segments + tail knob + fork hub ----
    const stemPts = [
      new B.Vector3(0, 0, -1.46),
      new B.Vector3(0, 0, -0.74),
      new B.Vector3(0, 0, 0),
    ];
    const stemSegs = [];
    for (let i = 0; i < 2; i++) {
      const seg = B.MeshBuilder.CreateCylinder('stem-seg', { height: 1, diameter: 0.17, tessellation: 16 }, scene);
      seg.parent = root;
      placeSegment(seg, stemPts[i], stemPts[i + 1]);
      track(seg, matGold);
      stemSegs.push(seg);
    }
    const tailKnob = B.MeshBuilder.CreateSphere('tail-knob', { diameter: 0.24, segments: 18 }, scene);
    tailKnob.parent = root; tailKnob.position.copyFrom(stemPts[0]);
    track(tailKnob, matGoldDark);
    const forkHub = B.MeshBuilder.CreateSphere('fork-hub', { diameter: 0.3, segments: 20 }, scene);
    forkHub.parent = root; forkHub.position.copyFrom(stemPts[2]);
    track(forkHub, matGoldDark);

    // ---- arms: segmented chains whose joints are recomputed from bend ----
    function makeArm(side, matArm) {
      const segs = [];
      const joints = [];
      for (let i = 0; i < ARM_SEGS; i++) {
        const seg = B.MeshBuilder.CreateCylinder('arm-seg', { height: 1, diameter: 0.13, tessellation: 14 }, scene);
        seg.parent = root;
        track(seg, matArm);
        segs.push(seg);
      }
      for (let i = 0; i <= ARM_SEGS; i++) {
        const j = B.MeshBuilder.CreateSphere('arm-joint', { diameter: i === ARM_SEGS ? 0 : 0.15, segments: 12 }, scene);
        j.parent = root;
        if (i < ARM_SEGS) track(j, matGoldDark);
        else { j.dispose(); joints.push(null); continue; }
        joints.push(j);
      }
      // CDR pad at the tip
      const pad = B.MeshBuilder.CreateSphere('cdr-pad', { diameter: M.CDR.padRadius * 2.15, segments: 26 }, scene);
      pad.parent = root;
      pad.scaling.set(1, 0.82, 1.12);
      track(pad, matCdr);
      // force arrow at the CDR, pointing along local +Z (toward virus)
      const arrow = B.MeshBuilder.CreateCylinder('force-arrow', { height: 0.46, diameterTop: 0, diameterBottom: 0.2, tessellation: 18 }, scene);
      arrow.parent = root;
      arrow.rotation.x = Math.PI / 2; // cone apex (+Y) -> +Z
      arrow.material = matArrow;
      arrow.isPickable = false;
      arrow.setEnabled(false);
      allMeshes.push(arrow);
      return { side, mat: matArm, segs, joints, pad, arrow, jointPts: [] };
    }
    const armL = makeArm(-1, matArmL);
    const armR = makeArm(1, matArmR);

    // ---- invisible generous hit proxy ----
    const proxy = B.MeshBuilder.CreateSphere('ab-hit-proxy', { diameter: 3.5, segments: 20 }, scene);
    proxy.parent = root;
    proxy.position.set(0, 0, -0.12);
    proxy.material = matHit;
    proxy.metadata = { abHit: true };
    proxy.isPickable = true;

    // ---- selection halo ring (lies in the Y skeleton's local XZ plane) ----
    const selRing = B.MeshBuilder.CreateTorus('ab-sel-ring', { diameter: 3.7, thickness: 0.045, tessellation: 112 }, scene);
    selRing.parent = root;
    selRing.position.set(0, 0, -0.12);
    selRing.rotation.x = Math.PI / 2;
    selRing.material = matRing;
    selRing.isPickable = false;
    selRing.setEnabled(false);

    // ---- flow pulses travelling CDR -> fork -> stem tail ----
    const pulses = [];
    for (const route of ['L', 'R']) {
      for (let i = 0; i < 7; i++) {
        const p = B.MeshBuilder.CreateSphere('flow-pulse', { diameter: 0.16, segments: 12 }, scene);
        p.parent = root;
        p.material = matPulse;
        p.isPickable = false;
        p.setEnabled(false);
        pulses.push({ mesh: p, route, phase: i / 7 + (route === 'R' ? 0.07 : 0) });
      }
    }

    // ---- state ----
    const state = {
      bendL: 0.06, bendR: 0.06,      // smoothed current bend
      targetBendL: 0.06, targetBendR: 0.06,
      selected: false,
      forceNorm: 0,
      flowOn: false,
      time: 0,
      routes: { L: [], R: [] },
    };

    // Bezier arm joints for a given side and bend (local coords, Y-plane = 0)
    function armJointPoints(side, bend) {
      const P0 = new B.Vector3(0, 0, 0);
      const C = new B.Vector3(side * (0.30 + 0.34 * bend), 0, 0.56 - 0.16 * bend);
      const T = new B.Vector3(side * (M.CDR.gap / 2 - 0.06 * bend), 0, M.CDR.reach + 0.10 * bend);
      const pts = [];
      for (let i = 0; i <= ARM_SEGS; i++) {
        const t = i / ARM_SEGS;
        const a = (1 - t) * (1 - t), bb = 2 * (1 - t) * t, cc = t * t;
        pts.push(new B.Vector3(
          a * P0.x + bb * C.x + cc * T.x,
          0,
          a * P0.z + bb * C.z + cc * T.z
        ));
      }
      return pts;
    }

    function sampleRoute(points, u, out) {
      // points ordered tip -> tail; arc-length parametrised
      let total = 0;
      const segs = [];
      for (let i = 0; i < points.length - 1; i++) {
        const l = B.Vector3.Distance(points[i], points[i + 1]);
        segs.push(l); total += l;
      }
      let d = u * total;
      for (let i = 0; i < segs.length; i++) {
        if (d <= segs[i] || i === segs.length - 1) {
          const t = segs[i] > 1e-6 ? Math.min(1, d / segs[i]) : 0;
          B.Vector3.LerpToRef(points[i], points[i + 1], t, out);
          return out;
        }
        d -= segs[i];
      }
      return out.copyFrom(points[points.length - 1]);
    }
    const _sample = new B.Vector3();

    function update(dt, params) {
      params = params || {};
      state.time += dt;
      const k = 1 - Math.exp(-dt * 7); // bend smoothing
      state.bendL += ((params.bendL != null ? params.bendL : state.targetBendL) - state.bendL) * k;
      state.bendR += ((params.bendR != null ? params.bendR : state.targetBendR) - state.bendR) * k;
      state.forceNorm += ((params.forceNorm || 0) - state.forceNorm) * (1 - Math.exp(-dt * 6));
      state.selected = !!params.selected;
      state.flowOn = state.selected && state.forceNorm > 0.06;

      const arms = [{ arm: armL, bend: state.bendL, load: params.loadL != null ? params.loadL : state.bendL },
                    { arm: armR, bend: state.bendR, load: params.loadR != null ? params.loadR : state.bendR }];

      const routes = { L: [], R: [] };
      for (const { arm, bend, load } of arms) {
        const pts = armJointPoints(arm.side, bend);
        arm.jointPts = pts;
        for (let i = 0; i < ARM_SEGS; i++) placeSegment(arm.segs[i], pts[i], pts[i + 1]);
        for (let i = 1; i < ARM_SEGS; i++) arm.joints[i].position.copyFrom(pts[i]);
        // CDR pad at the tip
        arm.pad.position.copyFrom(pts[ARM_SEGS]);
        // material glow follows load + selection (kept restrained to avoid bloom wash)
        const glow = state.selected ? 0.35 + load * 0.85 : 0.32 + load * 0.4;
        arm.mat.emissiveIntensity = glow;
        matCdr.emissiveIntensity = 0.7 + state.forceNorm * 0.9 + (state.selected ? 0.35 : 0);
        // arrow
        const showArrow = state.selected && state.forceNorm > 0.06 && load > 0.08;
        arm.arrow.setEnabled(showArrow);
        if (showArrow) {
          arm.arrow.position.set(pts[ARM_SEGS].x, 0, pts[ARM_SEGS].z + 0.30);
          const s = 0.55 + load * 0.9;
          arm.arrow.scaling.set(1, s, 1);
          matArrow.emissiveIntensity = 0.9 + load * 0.9;
        }
        // route from CDR tip back through fork to stem tail
        const route = [pts[ARM_SEGS], pts[ARM_SEGS - 1], pts[ARM_SEGS - 2], pts[ARM_SEGS - 3],
                       pts[ARM_SEGS - 4], pts[ARM_SEGS - 5], pts[0], stemPts[1], stemPts[0]];
        routes[arm.side < 0 ? 'L' : 'R'] = route;
      }
      state.routes = routes;

      // stem glow with total force
      matGold.emissiveIntensity = state.selected ? 0.35 + state.forceNorm * 0.7 : 0.35;

      // selection ring pulse
      if (selRing.isEnabled()) {
        const rs = 1 + 0.025 * Math.sin(state.time * 4.2);
        selRing.scaling.setAll(rs);
        matRing.emissiveIntensity = 1.5 + 0.5 * Math.sin(state.time * 4.2);
      }

      // pulses
      const speed = 0.28 + state.forceNorm * 1.15;
      for (const p of pulses) {
        if (!state.flowOn) { p.mesh.setEnabled(false); continue; }
        p.mesh.setEnabled(true);
        const route = state.routes[p.route];
        const u = (state.time * speed + p.phase) % 1;
        sampleRoute(route, u, _sample);
        p.mesh.position.copyFrom(_sample);
        const sc = 0.7 + 0.55 * Math.sin(state.time * 9 + p.phase * 12);
        p.mesh.scaling.setAll(Math.max(0.35, sc));
      }
    }

    function setSelectedVisual(on) {
      // A halo ring frames the Y skeleton; the moving pulses + arm glow carry
      // the force-path story. (World-space mesh outlines were far too heavy.)
      selRing.setEnabled(!!on);
      if (!on) selRing.scaling.setAll(1);
    }

    return {
      root, proxy, allMeshes, armL, armR, pulses, selRing,
      cdrPadL: armL.pad, cdrPadR: armR.pad,
      update, setSelectedVisual,
      get bendL() { return state.bendL; },
      get bendR() { return state.bendR; },
    };
  }

  global.AVBuilder = { buildVirus, buildEpitope, disposeEpitope, createAntibody, placeSegment };
})(window);
