/*
 * AVScene — Babylon scene, interaction (drag / depth / click-select),
 * per-frame binding evaluation and HUD state pushing.
 */
(function (global) {
  'use strict';
  const B = global.BABYLON;
  const M = global.AVModel;
  const Builder = global.AVBuilder;

  const CONTACT_OFFSET = 0.12;   // CDR centre sits this far above a hit surface
  const FREE_SHELL_R = 5.7;      // ray->sphere radius when dragging over background
  const CAM_POS = new B.Vector3(0, 4.1, 11.6);
  const CAM_TARGET = new B.Vector3(0, 0.1, 0);
  const INITIAL_ROOT = new B.Vector3(3.1, 0.25, 4.9);

  class BindingScene {
    constructor(canvas, ui) {
      this.canvas = canvas;
      this.ui = ui;
      this.mutCounts = { groove: 0, dome: 0, spike: 0 };
      this.best = { groove: null, dome: null, spike: null };
      this.lift = 0;
      this.selected = false;
      this.time = 0;
      this.lastBest = null;
      this.lastResults = [];
      this.lastBend = { bendL: 0.06, bendR: 0.06, loadL: 0.06, loadR: 0.06 };
      this.abTarget = this._initialRoot();
      this.abTargetQ = null;
      this.drag = {
        active: false, moved: false,
        downClientX: 0, downClientY: 0, lastClientX: 0, lastClientY: 0,
        startT: 0, pointerX: window.innerWidth / 2, pointerY: window.innerHeight / 2,
        mode: null, epId: null,
      };
      this._init();
    }

    /* ---------------- setup ---------------- */
    _init() {
      const canvas = this.canvas;
      this.engine = new B.Engine(canvas, true, {
        antialias: true, stencil: true, adaptToDeviceRatio: true,
        powerPreference: 'high-performance',
      });
      this.scene = new B.Scene(this.engine);
      this.scene.clearColor = new B.Color4(0.016, 0.024, 0.055, 1);

      this.camera = new B.ArcRotateCamera('cam', -Math.PI / 2, 1.12, 12.8,
        CAM_TARGET.clone(), this.scene);
      this.camera.setPosition(CAM_POS.clone());
      this.camera.minZ = 0.1;
      this.camera.maxZ = 100;
      this.camera.lowerRadiusLimit = 7.2;
      this.camera.upperRadiusLimit = 18;
      this.camera.lowerBetaLimit = 0.32;
      this.camera.upperBetaLimit = 1.52;
      this.camera.panningSensibility = 0;
      this.camera.wheelPrecision = 26;
      this.camera.attachControl(canvas, true);

      // lights (warm key + soft cool fill; kept balanced so epitope hues stay true)
      const hemi = new B.HemisphericLight('hemi', new B.Vector3(0.25, 1, 0.35), this.scene);
      hemi.intensity = 0.5;
      hemi.diffuse = new B.Color3(0.68, 0.74, 0.95);
      hemi.groundColor = new B.Color3(0.03, 0.05, 0.14);
      const key = new B.DirectionalLight('key', new B.Vector3(-0.45, -0.78, -0.55), this.scene);
      key.intensity = 1.08; key.diffuse = new B.Color3(1, 0.94, 0.84);
      const fill = new B.DirectionalLight('fill', new B.Vector3(0.7, -0.35, 0.55), this.scene);
      fill.intensity = 0.34; fill.diffuse = new B.Color3(0.42, 0.62, 1);
      const camLight = new B.PointLight('cam-light', new B.Vector3(0, 3.2, 8.2), this.scene);
      camLight.intensity = 0.22; camLight.range = 26; camLight.diffuse = new B.Color3(0.92, 0.95, 1);

      try {
        this.glow = new B.GlowLayer('glow', this.scene, { blurKernelSize: 22, mainTextureFixedSize: 1024 });
        this.glow.intensity = 0.42;
      } catch (e) { this.glow = null; }

      // world
      this.virus = Builder.buildVirus(this.scene);
      this.eps = {};
      M.EPITOPES.forEach((def) => {
        this.eps[def.id] = Builder.buildEpitope(this.scene, def, 0);
      });
      this.rig = Builder.createAntibody(this.scene);
      this.rig.root.position.copyFrom(this.abTarget);
      const hint0 = new B.Vector3(1, 0, 0);
      this.abTargetQ = this._basisQuatForRoot(this.abTarget, hint0);
      this.rig.root.rotationQuaternion = this.abTargetQ.clone();
      this.rig.root.computeWorldMatrix(true);

      this._bindInput();
      window.addEventListener('resize', () => {
        this.engine.resize();
        this._updateCameraFit();
      });
      this._updateCameraFit();

      this.lastT = performance.now();
      this.engine.runRenderLoop(() => {
        try {
          this._frame();
        } catch (err) {
          this._frameErrors = (this._frameErrors || 0) + 1;
          if (this._frameErrors <= 3) console.error('[AV] frame error', err);
        }
      });

      this._exposeDebug();
      this._applyHashDemo();
    }

    /* ---------------- orientation helpers ---------------- */
    _quatForAxes(X, Y, Z) {
      const m = new B.Matrix();
      B.Matrix.FromXYZAxesToRef(X, Y, Z, m);
      const q = new B.Quaternion();
      B.Quaternion.FromRotationMatrixToRef(m, q);
      return q;
    }
    _basisQuatForRoot(rootPos, hint) {
      const d = rootPos.clone().normalize().scale(-1); // local +Z -> toward virus centre
      let X = hint ? hint.clone() : new B.Vector3(1, 0, 0);
      X.subtractInPlace(d.scale(B.Vector3.Dot(X, d)));
      if (X.lengthSquared() < 1e-6) {
        X = new B.Vector3(1, 0, 0).subtract(d.scale(B.Vector3.Dot(new B.Vector3(1, 0, 0), d)));
      }
      X.normalize();
      const Y = B.Vector3.Cross(d, X);
      Y.normalize();
      return this._quatForAxes(X, Y, d);
    }
    _epBabylonFrame(ep) {
      return {
        n: new B.Vector3(ep.frame.n.x, ep.frame.n.y, ep.frame.n.z),
        t1: new B.Vector3(ep.frame.t1.x, ep.frame.t1.y, ep.frame.t1.z),
        t2: new B.Vector3(ep.frame.t2.x, ep.frame.t2.y, ep.frame.t2.z),
        B: new B.Vector3(ep.frame.B.x, ep.frame.B.y, ep.frame.B.z),
      };
    }

    /* ---------------- input ---------------- */
    _bindInput() {
      const canvas = this.canvas;
      this.scene.onPointerObservable.add((pi) => {
        const x = this.scene.pointerX, y = this.scene.pointerY;
        if (pi.type === B.PointerEventTypes.POINTERDOWN) {
          this._onPointerDown(pi.event, x, y);
        } else if (pi.type === B.PointerEventTypes.POINTERMOVE) {
          this.drag.pointerX = x; this.drag.pointerY = y;
          this.drag.lastClientX = pi.event.clientX; this.drag.lastClientY = pi.event.clientY;
          if (this.drag.active) {
            if (Math.hypot(pi.event.clientX - this.drag.downClientX,
                           pi.event.clientY - this.drag.downClientY) > 7) {
              this.drag.moved = true;
            }
          } else {
            this._updateHover(x, y);
          }
        } else if (pi.type === B.PointerEventTypes.POINTERUP) {
          this._onPointerUp();
        }
      });

      // keyboard: Esc deselect, R reset view
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.setSelected(false);
        if (e.key === 'r' || e.key === 'R') this.resetView();
      });
    }

    _pickAb(x, y) {
      return this.scene.pick(x, y, (m) => m.metadata && (m.metadata.abHit || m.metadata.abPart));
    }

    _onPointerDown(ev, x, y) {
      const pick = this._pickAb(x, y);
      if (!pick || !pick.hit) return;
      this.drag.active = true;
      this.drag.moved = false;
      this.drag.downClientX = ev.clientX; this.drag.downClientY = ev.clientY;
      this.drag.lastClientX = ev.clientX; this.drag.lastClientY = ev.clientY;
      this.drag.startT = performance.now();
      this.drag.pointerX = x; this.drag.pointerY = y;
      this.canvas.classList.add('grabbing');
      try { this.camera.detachControl(); } catch (e) { /* noop */ }
      this._updateDragTarget();
    }

    _onPointerUp() {
      if (!this.drag.active) return;
      const wasClick = !this.drag.moved && (performance.now() - this.drag.startT) < 600;
      this.drag.active = false;
      this.drag.mode = null;
      this.canvas.classList.remove('grabbing');
      try { this.camera.attachControl(this.canvas, true); } catch (e) { /* noop */ }
      if (wasClick) this.setSelected(!this.selected);
    }

    _updateHover(x, y) {
      if (this.drag.active) return;
      const pick = this._pickAb(x, y);
      this.canvas.classList.toggle('hover-ab', !!(pick && pick.hit));
    }

    _raySphere(ray, center, radius) {
      const oc = ray.origin.subtract(center);
      const b = B.Vector3.Dot(oc, ray.direction);
      const c = B.Vector3.Dot(oc, oc) - radius * radius;
      const disc = b * b - c;
      if (disc < 0) return null;
      const t = -b - Math.sqrt(disc);
      if (t < 0) return null;
      return ray.origin.add(ray.direction.scale(t));
    }

    // Nearest-epitope magnetic assist for the background shell drag.
    _assistAnchor(A) {
      const nA = A.clone().normalize();
      let best = null;
      for (const def of M.EPITOPES) {
        const ep = this.eps[def.id];
        const n = this._epBabylonFrame(ep).n;
        const ang = Math.acos(Math.max(-1, Math.min(1, B.Vector3.Dot(nA, n))));
        if (!best || ang < best.ang) best = { def, ep, ang, n };
      }
      const hintWorld = new B.Vector3(best.ep.frame.t1.x, best.ep.frame.t1.y, best.ep.frame.t1.z);
      if (best.ang < 0.5) {
        const k = M.smoothstep(0.5, 0.12, best.ang);
        const nEff = B.Vector3.Lerp(nA, best.n, 0.55 * k).normalize();
        const params = best.ep.params;
        const dockRs = M.R_VIRUS + M.idealWMid(best.def, params) + M.CDR.reach;
        const Rs = A.length();
        const RsEff = Rs < dockRs + 0.7 ? B.Vector3.Lerp(new B.Vector3(Rs, 0, 0), new B.Vector3(dockRs, 0, 0), 0.85 * k).x : Rs;
        return { pos: nEff.scale(RsEff), hint: hintWorld };
      }
      return { pos: A.clone(), hint: new B.Vector3(1, 0, 0) };
    }

    _updateDragTarget() {
      const x = this.drag.pointerX, y = this.drag.pointerY;
      const ray = this.scene.createPickingRay(x, y, B.Matrix.Identity(), this.camera);

      // 1) direct hit on virus body / epitope -> surface-follow docking
      const pick = this.scene.pick(x, y, (m) => m.metadata && (m.metadata.virusBody || m.metadata.epId));
      if (pick && pick.hit && pick.pickedPoint) {
        let frame, epId = null;
        if (pick.pickedMesh.metadata.epId) {
          epId = pick.pickedMesh.metadata.epId;
          frame = this._epBabylonFrame(this.eps[epId]);
        } else {
          const nV = pick.pickedPoint.clone().normalize();
          const mf = M.frameFromNormal({ x: nV.x, y: nV.y, z: nV.z });
          frame = {
            n: new B.Vector3(mf.n.x, mf.n.y, mf.n.z),
            t1: new B.Vector3(mf.t1.x, mf.t1.y, mf.t1.z),
            t2: new B.Vector3(mf.t2.x, mf.t2.y, mf.t2.z),
            B: new B.Vector3(mf.B.x, mf.B.y, mf.B.z),
          };
        }
        const n = frame.n;
        const d = n.scale(-1);
        // NOTE: the lift/distance offset is applied uniformly in _frame so the
        // slider works both while dragging and on a parked/docked antibody.
        const rootTarget = pick.pickedPoint.clone().add(n.scale(CONTACT_OFFSET + M.CDR.reach));
        const Y = B.Vector3.Cross(d, frame.t1);
        Y.normalize();
        this.abTarget.copyFrom(rootTarget);
        this.abTargetQ = this._quatForAxes(frame.t1, Y, d);
        this.drag.mode = 'surface';
        this.drag.epId = epId;
        return;
      }

      // 2) background -> interaction shell around the virus
      const A = this._raySphere(ray, B.Vector3.Zero(), FREE_SHELL_R);
      if (A) {
        const a = this._assistAnchor(A);
        this.abTarget.copyFrom(a.pos);
        this.abTargetQ = this._basisQuatForRoot(this.abTarget, a.hint);
        this.drag.mode = 'shell';
        this.drag.epId = null;
      }
    }

    /* ---------------- public actions (UI / debug) ---------------- */
    setLift(v) { this.lift = Math.max(0, Math.min(1, v)); }

    setSelected(on) {
      this.selected = !!on;
      this.rig.setSelectedVisual(this.selected);
      if (this.selected && this.lastBest && this.lastBest.force < 10) {
        this.ui.toast('抗体尚未与表位形成强结合：把两个 CDR 顶端对准凸起后再点击查看力传导');
      }
    }

    mutate(id) {
      const def = M.EPITOPES.find((d) => d.id === id);
      if (!def) return;
      this.mutCounts[id] = (this.mutCounts[id] + 1) % 4; // 0..3 cycle (3 -> original)
      const old = this.eps[id];
      Builder.disposeEpitope(old);
      const ep = Builder.buildEpitope(this.scene, def, this.mutCounts[id]);
      this.eps[id] = ep;
      this.best[id] = null;
      const label = M.mutationLabel(def, this.mutCounts[id]);
      if (this.mutCounts[id] === 0) this.ui.toast(`<b>${def.name}</b> 已还原为原始构型`);
      else this.ui.toast(`<b>${def.name}</b> 发生突变：${label} — 原匹配点结合力下降，请重新寻找对位点`);
    }

    resetAll() {
      M.EPITOPES.forEach((def) => {
        this.mutCounts[def.id] = 0;
        Builder.disposeEpitope(this.eps[def.id]);
        this.eps[def.id] = Builder.buildEpitope(this.scene, def, 0);
        this.best[def.id] = null;
      });
      this.lift = 0;
      this.ui.setLift(0);
      this.setSelected(false);
      const home = this._initialRoot();
      this.abTarget.copyFrom(home);
      this.abTargetQ = this._basisQuatForRoot(home, new B.Vector3(1, 0, 0));
      this.rig.root.position.copyFrom(home);
      this.rig.root.rotationQuaternion = this.abTargetQ.clone();
      this.resetView();
      this.ui.toast('实验已重置：三种原始表位、最佳纪录与抗体位置均已恢复');
    }

    resetView() {
      this.camera.setPosition(CAM_POS.clone());
      this.camera.target = CAM_TARGET.clone();
      this._updateCameraFit();
    }

    // Home pose for the antibody; pull it toward centre on narrow portrait
    // screens so the whole Y stays inside the narrow horizontal frustum.
    _initialRoot() {
      const w = this.canvas.clientWidth || global.innerWidth;
      const h = this.canvas.clientHeight || global.innerHeight;
      const aspect = w / Math.max(1, h);
      if (aspect < 0.75) return new B.Vector3(2.0, 0.15, 4.3);
      if (aspect < 1.1) return new B.Vector3(2.6, 0.2, 4.7);
      return INITIAL_ROOT.clone();
    }

    // Portrait / narrow screens have a narrow horizontal frustum: widen FOV and
    // pull the camera back so the whole virus + antibody stage stays in frame.
    _updateCameraFit() {
      const w = this.canvas.clientWidth || global.innerWidth;
      const h = this.canvas.clientHeight || global.innerHeight;
      const aspect = w / Math.max(1, h);
      if (aspect < 0.75) {
        this.camera.fov = 1.08;
        this.camera.radius = 15.6;
      } else if (aspect < 1.1) {
        this.camera.fov = 0.95;
        this.camera.radius = 13.6;
      } else {
        this.camera.fov = 0.8;
        // radius is the one derived from CAM_POS (~12.3); leave it alone.
      }
    }

    // Debug / screenshot helper: snap antibody to the canonical dock pose of an ep.
    debugDock(id, mut) {
      const def = M.EPITOPES.find((d) => d.id === id);
      if (!def) return;
      if (mut != null) {
        this.mutCounts[id] = mut;
        Builder.disposeEpitope(this.eps[id]);
        this.eps[id] = Builder.buildEpitope(this.scene, def, mut);
        this.best[id] = null;
      }
      const ep = this.eps[id];
      const frame = ep.frame;
      const wMid = M.idealWMid(def, ep.params);
      const pose = M.dockPose(frame, { ox: 0, oy: 0, wMid, roll: 0 });
      this.abTarget.set(pose.root.x, pose.root.y, pose.root.z);
      const X = new B.Vector3(pose.axes.X.x, pose.axes.X.y, pose.axes.X.z);
      const Y = new B.Vector3(pose.axes.Y.x, pose.axes.Y.y, pose.axes.Y.z);
      const Z = new B.Vector3(pose.axes.Z.x, pose.axes.Z.y, pose.axes.Z.z);
      this.abTargetQ = this._quatForAxes(X, Y, Z);
      this.rig.root.position.copyFrom(this.abTarget);
      this.rig.root.rotationQuaternion = this.abTargetQ.clone();
      this.rig.root.computeWorldMatrix(true);
    }

    _exposeDebug() {
      const self = this;
      global.__av = {
        app: self,
        dockTo: (id, mut) => self.debugDock(id, mut),
        mutate: (id) => self.mutate(id),
        reset: () => self.resetAll(),
        select: (v) => self.setSelected(v),
        setLift: (v) => self.setLift(v),
        state: () => ({
          mutCounts: Object.assign({}, self.mutCounts),
          best: Object.assign({}, self.best),
          lastBest: self.lastBest ? { epId: self.lastBest.epId, force: self.lastBest.force } : null,
          root: { x: self.rig.root.position.x, y: self.rig.root.position.y, z: self.rig.root.position.z },
        }),
      };
    }

    _applyHashDemo() {
      const h = global.location.hash.replace(/^#/, '');
      if (!h) return;
      const params = new URLSearchParams(h);
      if (params.get('dock')) this.debugDock(params.get('dock'), params.get('mut') ? parseInt(params.get('mut'), 10) : 0);
      if (params.get('mut')) { /* handled via dock mut for screenshots */ }
      if (params.get('select') === '1') setTimeout(() => this.setSelected(true), 400);
      if (params.get('toast')) setTimeout(() => this.ui.toast(params.get('toast')), 300);
    }

    /* ---------------- per-frame ---------------- */
    _poseFromRig() {
      const root = this.rig.root;
      root.computeWorldMatrix(true);
      const pL = this.rig.cdrPadL.getAbsolutePosition();
      const pR = this.rig.cdrPadR.getAbsolutePosition();
      this.rig.cdrPadL.computeWorldMatrix(true);
      this.rig.cdrPadR.computeWorldMatrix(true);
      const wL = this.rig.cdrPadL.getAbsolutePosition();
      const wR = this.rig.cdrPadR.getAbsolutePosition();
      const mid = B.Vector3.Center(wL, wR);
      const zAxis = B.Vector3.TransformNormal(B.Axis.Z, root.getWorldMatrix()).normalize();
      const toM = (p) => ({ x: p.x, y: p.y, z: p.z });
      return { cdrL: toM(wL), cdrR: toM(wR), cdrMid: toM(mid), bindDir: toM(zAxis) };
    }

    _updateEpAnim(ep, dt) {
      ep.spawnT = Math.min(1, ep.spawnT + dt * 2.6);
      const t = ep.spawnT;
      const ease = 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2); // elastic-ish
      const s = 0.55 + 0.45 * Math.max(0.001, ease);
      ep.root.scaling.setAll(s);
      ep.flashT = Math.min(1, ep.flashT + dt * 1.8);
      const flash = Math.max(0, 1 - ep.flashT);
      ep.matMain.emissiveIntensity = 0.78 + flash * 1.4;
    }

    _project(worldPos) {
      const engine = this.engine;
      const vp = this.camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
      const proj = B.Vector3.Project(worldPos, B.Matrix.Identity(), this.scene.getTransformMatrix(), vp);
      const cw = this.canvas.clientWidth || global.innerWidth;
      const ch = this.canvas.clientHeight || global.innerHeight;
      const rw = engine.getRenderWidth(), rh = engine.getRenderHeight();
      const x = (proj.x / rw) * cw;
      const y = (proj.y / rh) * ch;
      const toP = worldPos.subtract(this.camera.position);
      const fwd = this.camera.getForwardRay().direction;
      const inFront = B.Vector3.Dot(toP, fwd) > 0;
      return { x, y, visible: inFront };
    }

    _frame() {
      const now = performance.now();
      let dt = (now - this.lastT) / 1000;
      this.lastT = now;
      dt = Math.min(dt, 0.05);
      this.time += dt;

      if (this.drag.active) this._updateDragTarget();

      // smooth antibody root motion + orientation (scalar damping; this Babylon
      // build's Vector3 has no instance lerp). The lift slider shifts the root
      // outward along the approach radial, pulling the CDRs off the epitope.
      const root = this.rig.root;
      const liftW = this.lift * 1.7;
      const targetLen = Math.hypot(this.abTarget.x, this.abTarget.y, this.abTarget.z) || 1;
      const tx = this.abTarget.x + (this.abTarget.x / targetLen) * liftW;
      const ty = this.abTarget.y + (this.abTarget.y / targetLen) * liftW;
      const tz = this.abTarget.z + (this.abTarget.z / targetLen) * liftW;
      const posK = 1 - Math.exp(-dt * 16);
      root.position.x += (tx - root.position.x) * posK;
      root.position.y += (ty - root.position.y) * posK;
      root.position.z += (tz - root.position.z) * posK;
      if (this.abTargetQ) {
        if (!root.rotationQuaternion) root.rotationQuaternion = this.abTargetQ.clone();
        root.rotationQuaternion = B.Quaternion.Slerp(root.rotationQuaternion, this.abTargetQ, 1 - Math.exp(-dt * 14));
      }

      // rig bend / flow (uses previous frame's load; damped inside)
      this.rig.update(dt, {
        bendL: this.lastBend.bendL, bendR: this.lastBend.bendR,
        loadL: this.lastBend.loadL, loadR: this.lastBend.loadR,
        selected: this.selected,
        forceNorm: this.lastBest ? this.lastBest.force / 100 : 0,
      });

      // evaluate binding from the real CDR pad world positions
      const pose = this._poseFromRig();
      const all = M.scoreAll({ mutCounts: this.mutCounts }, pose);
      this.lastResults = all.results;
      this.lastBest = all.best;
      for (const r of all.results) {
        if (this.best[r.epId] == null || r.force > this.best[r.epId]) this.best[r.epId] = r.force;
      }
      this.lastBend = {
        bendL: all.best.cdrLoad.bendL, bendR: all.best.cdrLoad.bendR,
        loadL: all.best.cdrLoad.L, loadR: all.best.cdrLoad.R,
      };

      // epitope spawn/flash animation + active glow
      for (const id in this.eps) {
        const ep = this.eps[id];
        this._updateEpAnim(ep, dt);
        const live = all.results.find((r) => r.epId === id);
        if (live && live.force > 12) {
          ep.matMain.emissiveIntensity = Math.max(ep.matMain.emissiveIntensity, 0.78 + (live.force / 100) * 0.4 + Math.sin(this.time * 5) * 0.06);
        }
      }

      this._pushHud();
      this.scene.render();
    }

    _pushHud() {
      const frame = { chips: {}, cards: {}, label: null, sel: null };

      // epitope chips above each bump
      for (const def of M.EPITOPES) {
        const ep = this.eps[def.id];
        const anchor = ep.root.position.add(
          new B.Vector3(ep.frame.n.x, ep.frame.n.y, ep.frame.n.z).scale(ep.params.apex + 0.42)
        );
        const p = this._project(anchor);
        frame.chips[def.id] = { x: p.x, y: p.y, visible: p.visible, opacity: 1 };
      }

      // force label anchored near the antibody
      if (this.lastBest) {
        const def = M.EPITOPES.find((d) => d.id === this.lastBest.epId);
        const anchor = this.rig.root.position.add(new B.Vector3(0, 1.75, 0));
        const p = this._project(anchor);
        const flip = p.y < 150;
        frame.label = {
          x: Math.max(100, Math.min(this.canvas.clientWidth - 100, p.x)),
          y: flip ? p.y + 10 : Math.max(120, p.y),
          flip,
          visible: p.visible,
          force: this.lastBest.force,
          area: this.lastBest.area,
          shape: this.lastBest.shape,
          color: def.color,
          epName: this.lastBest.force > 4 ? def.name : '拖动抗体靠近表位',
        };
      }

      // cards
      for (const def of M.EPITOPES) {
        const r = this.lastResults.find((x) => x.epId === def.id);
        const mut = this.mutCounts[def.id];
        frame.cards[def.id] = {
          force: r ? r.force : 0,
          best: this.best[def.id],
          mut,
          mutLabel: M.mutationLabel(def, mut).replace(/^突变 [αβγ] · /, ''),
          active: !!this.lastBest && this.lastBest.epId === def.id && this.lastBest.force > 8,
        };
      }

      // selection card
      if (this.selected && this.lastBest) {
        const def = M.EPITOPES.find((d) => d.id === this.lastBest.epId);
        const r = this.lastBest;
        frame.sel = {
          open: true,
          epName: def.name + (this.mutCounts[def.id] ? '（突变体）' : ''),
          color: def.color,
          force: r.force, area: r.area, shape: r.shape, dev: r.deviation,
          bendL: r.cdrLoad.bendL, bendR: r.cdrLoad.bendR,
          contact: `${r.bestContact.L} / ${r.bestContact.R}`,
        };
      }

      this.ui.render(frame);
    }
  }

  global.AVScene = BindingScene;
})(window);
