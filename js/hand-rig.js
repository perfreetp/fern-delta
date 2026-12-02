/* ============================================================
 * HandRig —— 简化骨骼绑定的手掌/手指模型（Babylon.js TransformNode 层级）
 *
 * 层级（以一根普通手指为例）：
 *   root(摆放) → wrist(朝向四元数)
 *     → mcpSplay(Rz 外展) → mcpBend(Rx 弯曲)
 *         ├─ 关节球 / 高亮晕 / 近节骨段
 *         └─ pipSplay → pipBend → … → dipBend → 远节骨段 + 指尖
 *
 * 每个可点选关节的旋转都是【纯轴四元数】，因此角度回读
 *   bend   = 2·atan2(q.x, q.w)   （绕局部 X）
 *   spread = 2·atan2(q.z, q.w)   （绕局部 Z，位于上层 splay 节点）
 * 父关节节点的变换通过场景图自动级联到所有子关节与骨段。
 * ============================================================ */
(function (global) {
  "use strict";
  const B = global.BABYLON;
  const D = global.SIGN_DATA;
  const RAD = Math.PI / 180;

  function hexToColor(hex, scale) {
    const c = B.Color3.FromHexString(hex);
    return scale ? c.scale(scale) : c;
  }

  function makeStandardMaterial(scene, name, hex, emissiveScale, opts) {
    const m = new B.StandardMaterial(name, scene);
    const base = B.Color3.FromHexString(hex);
    m.diffuseColor = base;
    m.specularColor = new B.Color3(0.12, 0.12, 0.14);
    m.emissiveColor = base.scale(emissiveScale == null ? 0.05 : emissiveScale);
    if (opts && opts.disableLighting) m.disableLighting = true;
    if (opts && opts.alpha != null) m.alpha = opts.alpha;
    return m;
  }

  /**
   * 创建一只手的骨骼 rig。
   * @param {BABYLON.Scene} scene
   * @param {object} opts { tag:'A'|'B', skin:'#e8b48f', labelColor:'#46d6ff' }
   */
  function createHandRig(scene, opts) {
    opts = opts || {};
    const tag = opts.tag || "A";
    const skinHex = opts.skin || "#e7b28d";
    const palmHex = opts.palm || "#d9a07c";
    const nailHex = "#f6d9c8";

    const rig = {
      tag,
      scene,
      joints: {},          // id -> { id, bend, splay, sphere, sphereMat, halo, haloMat, r, name }
      pickMeshes: [],      // 所有可点选网格
      axisMats: [],        // 手腕三轴材质（选中手腕时高亮）
      label: null,
      blob: null
    };

    /* ---------- 根节点（对比模式左右摆放） ---------- */
    rig.root = new B.TransformNode("handRoot_" + tag, scene);
    rig.root.position = new B.Vector3(0, 0, 0);

    /* ---------- 手腕节点：朝向旋转的轴心（绕手腕 Y 轴为主） ---------- */
    rig.wrist = new B.TransformNode("wrist_" + tag, scene);
    rig.wrist.parent = rig.root;
    rig.wrist.position = B.Vector3.Zero();
    rig.wrist.rotationQuaternion = B.Quaternion.Identity();

    const skinMat = makeStandardMaterial(scene, "skin_" + tag, skinHex, 0.03);
    const palmMat = makeStandardMaterial(scene, "palm_" + tag, palmHex, 0.025);
    const nailMat = makeStandardMaterial(scene, "nail_" + tag, nailHex, 0.08);
    rig.skinMat = skinMat;

    /* 前臂残段（手腕下方），点选 = 选手腕 */
    const arm = B.MeshBuilder.CreateCylinder("forearm_" + tag, {
      height: 1.55, diameterTop: 0.40, diameterBottom: 0.52, tessellation: 16
    }, scene);
    arm.material = skinMat;
    arm.parent = rig.wrist;
    arm.position = new B.Vector3(0, -0.78, 0);
    arm.metadata = { jointId: "wrist", rigTag: tag };
    rig.pickMeshes.push(arm);

    /* 手腕关节球 */
    const wristBall = B.MeshBuilder.CreateSphere("wristBall_" + tag, { diameter: 0.52, segments: 16 }, scene);
    wristBall.material = skinMat;
    wristBall.parent = rig.wrist;
    wristBall.metadata = { jointId: "wrist", rigTag: tag };
    rig.pickMeshes.push(wristBall);

    /* 手腕轴指示：X 红 / Y 绿（手腕旋转主轴）/ Z 蓝 */
    const axisDefs = [
      { axis: B.Axis.X, hex: "#ff5d6c", rot: [0, 0, Math.PI / 2], pos: [0.52, 0, 0] },
      { axis: B.Axis.Y, hex: "#57d98a", rot: [0, 0, 0],            pos: [0, 0.52, 0] },
      { axis: B.Axis.Z, hex: "#5aa7ff", rot: [Math.PI / 2, 0, 0],  pos: [0, 0, 0.52] }
    ];
    axisDefs.forEach((d, i) => {
      const line = B.MeshBuilder.CreateCylinder("wristAxis_" + tag + "_" + i, {
        height: 0.95, diameter: 0.045, tessellation: 8
      }, scene);
      const m = makeStandardMaterial(scene, "axisMat_" + tag + "_" + i, d.hex, 0.75, { disableLighting: true });
      m.metadata = { baseHex: d.hex };
      line.material = m;
      line.parent = rig.wrist;
      line.rotation.set(d.rot[0], d.rot[1], d.rot[2]);
      line.position = new B.Vector3(d.pos[0], d.pos[1], d.pos[2]);
      line.isPickable = false;
      rig.axisMats.push(m);
    });

    /* 手腕旋转环（绿色环面法向 = Y，标示手腕转轴） */
    const wristRing = B.MeshBuilder.CreateTorus("wristRing_" + tag, {
      diameter: 0.78, thickness: 0.035, tessellation: 28
    }, scene);
    const ringMat = makeStandardMaterial(scene, "wristRingMat_" + tag, "#57d98a", 0.9, { disableLighting: true });
    wristRing.material = ringMat;
    wristRing.parent = rig.wrist;
    wristRing.rotation.x = Math.PI / 2;   // 环面转到 XZ 平面，孔轴沿 Y
    wristRing.position.y = 0.02;
    wristRing.isPickable = false;
    rig.wristRingMat = ringMat;

    /* ---------- 简化手掌网格：压扁椭球（允许简化，旋转关系由骨骼层级保证） ---------- */
    const palm = B.MeshBuilder.CreateSphere("palmMesh_" + tag, { diameter: 1, segments: 24 }, scene);
    palm.scaling = new B.Vector3(1.72, 2.02, 0.42);   // 宽 X / 长 Y / 厚 Z
    palm.material = palmMat;
    palm.parent = rig.wrist;
    palm.position = new B.Vector3(0, 1.02, 0);        // 掌底约在 y=0.01，掌顶约 y=2.03
    palm.metadata = { jointId: "wrist", rigTag: tag }; // 点手掌 = 查看手腕朝向
    rig.pickMeshes.push(palm);

    /* ---------- 关节高亮晕（挂在弯曲节点原点，随关节移动但不被旋转带偏位置） ---------- */
    function makeHalo(jid, r) {
      const hm = new B.StandardMaterial("haloMat_" + jid + "_" + tag, scene);
      hm.diffuseColor = B.Color3.Black();
      hm.specularColor = B.Color3.Black();
      hm.emissiveColor = B.Color3.FromHexString("#ffd84d");
      hm.disableLighting = true;
      hm.alpha = 0.0;
      const halo = B.MeshBuilder.CreateSphere("halo_" + jid + "_" + tag, {
        diameter: r * 3.6, segments: 18
      }, scene);
      halo.material = hm;
      halo.isPickable = false;
      halo.setEnabled(false);
      return { halo, hm };
    }

    /* ---------- 构建一根手指（3 关节 / 3 骨段） ---------- */
    function buildChain(cfg, isThumb) {
      let parentNode = rig.wrist;
      let mountNode = null;

      if (isThumb) {
        // 拇指固定安装节点：把整条拇指链的 +Y 斜向 -X 上方
        mountNode = new B.TransformNode("thumbMount_" + tag, scene);
        mountNode.parent = rig.wrist;
        mountNode.position = new B.Vector3(cfg.base[0], cfg.base[1], cfg.base[2] || 0);
        mountNode.rotationQuaternion = B.Quaternion.RotationAxis(B.Axis.Z, cfg.tiltZ * RAD);
        parentNode = mountNode;
      }

      cfg.jointNames.forEach((jname, k) => {
        const jid = cfg.id + "_" + jname;

        // 外展节点（仅第一关节有动画外展；其余恒等，保留统一结构）
        const splay = new B.TransformNode("splay_" + jid + "_" + tag, scene);
        splay.parent = parentNode;
        if (k === 0) {
          if (isThumb) {
            splay.position = B.Vector3.Zero();
          } else {
            splay.position = new B.Vector3(cfg.root[0], cfg.root[1], cfg.root[2] || 0);
          }
        } else {
          splay.position = new B.Vector3(0, cfg.seg[k - 1], 0); // 位于上一骨段末端
        }
        splay.rotationQuaternion = B.Quaternion.Identity();

        // 弯曲铰链节点（本关节的主旋转）
        const bend = new B.TransformNode("bend_" + jid + "_" + tag, scene);
        bend.parent = splay;
        bend.position = B.Vector3.Zero();
        bend.rotationQuaternion = B.Quaternion.Identity();

        const r = cfg.r * (k === 0 ? 1.12 : k === 1 ? 1.0 : 0.92);

        // 关节球（可点选）
        const sphereMat = makeStandardMaterial(scene, "jointMat_" + jid + "_" + tag, skinHex, 0.03);
        const sphere = B.MeshBuilder.CreateSphere("joint_" + jid + "_" + tag, {
          diameter: r * 2.35, segments: 16
        }, scene);
        sphere.material = sphereMat;
        sphere.parent = bend;
        sphere.metadata = { jointId: jid, rigTag: tag };
        rig.pickMeshes.push(sphere);

        // 高亮晕
        const { halo, hm } = makeHalo(jid, r * 1.15);
        halo.parent = bend;

        // 本关节驱动的骨段（沿局部 +Y）
        const len = cfg.seg[k];
        const bone = B.MeshBuilder.CreateCylinder("bone_" + jid + "_" + tag, {
          height: len, diameter: r * 2.05, tessellation: 14
        }, scene);
        bone.material = skinMat;
        bone.parent = bend;
        bone.position = new B.Vector3(0, len / 2, 0);
        bone.metadata = { jointId: jid, rigTag: tag };
        rig.pickMeshes.push(bone);

        // 骨段两端的环状关节褶皱（细 torus，增加骨骼绑定观感，不可点选）
        const crease = B.MeshBuilder.CreateTorus("crease_" + jid + "_" + tag, {
          diameter: r * 2.02, thickness: r * 0.22, tessellation: 14
        }, scene);
        crease.material = sphereMat;
        crease.parent = bend;
        crease.rotation.x = Math.PI / 2;
        crease.position.y = len * 0.5;
        crease.isPickable = false;

        // 末节指尖（指甲），点选归属于最后一个关节
        if (k === cfg.jointNames.length - 1) {
          const tip = B.MeshBuilder.CreateSphere("tip_" + jid + "_" + tag, {
            diameter: r * 1.85, segments: 14
          }, scene);
          tip.scaling = new B.Vector3(1, 0.82, 0.72);
          tip.material = nailMat;
          tip.parent = bend;
          tip.position = new B.Vector3(0, len * 0.96, r * 0.18);
          tip.metadata = { jointId: jid, rigTag: tag };
          rig.pickMeshes.push(tip);
        }

        rig.joints[jid] = {
          id: jid, name: D.jointDisplayName(jid),
          bend, splay, sphere, sphereMat, halo, haloMat: hm, r,
          state: null
        };

        parentNode = bend; // 下一级挂在本弯曲节点下 → 父关节带动子级
      });
    }

    D.FINGERS.forEach(f => buildChain(f, false));
    buildChain(D.THUMB, true);

    /* ---------- 对比模式词条标签（Billboard 文字平面） ---------- */
    rig.labelTex = new B.DynamicTexture("labelTex_" + tag, { width: 512, height: 160 }, scene, false);
    rig.labelTex.hasAlpha = true;
    rig.labelTex.gammaSpace = false; // 文字颜色按绘制值直通
    const labelMat = new B.StandardMaterial("labelMat_" + tag, scene);
    labelMat.diffuseTexture = rig.labelTex;
    labelMat.emissiveTexture = rig.labelTex;
    labelMat.disableLighting = true;
    labelMat.useAlphaFromDiffuseTexture = true;
    rig.label = B.MeshBuilder.CreatePlane("rigLabel_" + tag, { width: 2.9, height: 0.91 }, scene);
    rig.label.material = labelMat;
    rig.label.parent = rig.root;
    rig.label.position = new B.Vector3(0, 4.12, 0);
    rig.label.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
    rig.label.isPickable = false;
    rig.label.setEnabled(false);
    rig.setLabel = function (text, colorHex) {
      const ctx = rig.labelTex.getContext();
      rig.labelTex.clear(new B.Color4(0, 0, 0, 0));
      ctx.font = "bold 62px 'Microsoft YaHei','Segoe UI',sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,.85)";
      ctx.shadowBlur = 16;
      ctx.fillStyle = colorHex || "#ffffff";
      ctx.fillText(text, 256, 82);
      rig.labelTex.update();
    };

    /* ---------- 接触阴影：两层半透明深色圆盘（跟随 root 摆放，确定性渲染） ---------- */
    function makeShadowDisc(diameter, alpha, y, zScale) {
      const m = new B.StandardMaterial("blobMat_" + tag + "_" + diameter, scene);
      m.diffuseColor = B.Color3.Black();
      m.emissiveColor = B.Color3.Black();
      m.specularColor = B.Color3.Black();
      m.alpha = alpha;
      const disc = B.MeshBuilder.CreateCylinder("blob_" + tag + "_" + diameter, {
        height: 0.012, diameter, tessellation: 28
      }, scene);
      disc.material = m;
      disc.parent = rig.root;
      disc.position = new B.Vector3(0, y, 0.12);
      disc.scaling.z = zScale;
      disc.isPickable = false;
      return disc;
    }
    makeShadowDisc(3.1, 0.14, -1.492, 0.72);  // 外层淡影
    rig.blob = makeShadowDisc(2.0, 0.22, -1.486, 0.70); // 内层实影

    /* ---------- 姿态应用 ---------- */
    /**
     * @param {object} q 采样结果：{ wrist: Quaternion, joints: { jid: { qBend, qSpread } } }
     */
    rig.applySample = function (sample) {
      rig.wrist.rotationQuaternion = sample.wrist;
      for (const id in rig.joints) {
        const j = rig.joints[id];
        const q = sample.joints[id];
        if (q) {
          j.bend.rotationQuaternion = q.qBend;
          if (q.qSpread) j.splay.rotationQuaternion = q.qSpread;
        }
      }
    };

    /* 从【实际节点四元数】回读角度 → 读数与画面严格同步。
       弯曲节点四元数是纯 X 轴旋转 q=(sin(θ/2),0,0,cos(θ/2))，
       故 θ = 2·atan2(q.x, q.w)；外展同理取 splay 节点的 q.z。 */
    rig.readBend = function (id) {
      if (id === "wrist") return null;
      const q = rig.joints[id].bend.rotationQuaternion;
      return 2 * Math.atan2(q.x, q.w) * 180 / Math.PI;
    };
    rig.readSpread = function (id) {
      if (id === "wrist") return 0;
      const q = rig.joints[id].splay.rotationQuaternion;
      return 2 * Math.atan2(q.z, q.w) * 180 / Math.PI;
    };

    /* 高亮状态：null | 'sel'（选中金） | 'diff'（差异橙） */
    rig._wristState = null;
    rig.setHighlight = function (id, state) {
      if (id === "wrist") {
        if (rig._wristState === state) return;
        rig._wristState = state;
        const col = state === "sel" ? "#ffe45c" : state === "diff" ? "#ff7a3c" : null;
        rig.axisMats.forEach(m => {
          m.emissiveColor = B.Color3.FromHexString(col || m.metadata.baseHex).scale(col ? 1.0 : 0.75);
        });
        rig.wristRingMat.emissiveColor = B.Color3.FromHexString(col || "#57d98a").scale(col ? 1.0 : 0.9);
        return;
      }
      const j = rig.joints[id];
      if (!j || j.state === state) return;
      j.state = state;
      if (!state) {
        j.halo.setEnabled(false);
        j.haloMat.alpha = 0;
        j.sphereMat.emissiveColor = hexToColor(skinHex, 0.06);
        j.halo.scaling.setAll(1);
      } else {
        const hex = state === "sel" ? "#ffd84d" : "#ff6a33";
        j.halo.setEnabled(true);
        j.haloMat.emissiveColor = B.Color3.FromHexString(hex);
        j.haloMat.alpha = state === "sel" ? 0.34 : 0.30;
        j.sphereMat.emissiveColor = B.Color3.FromHexString(hex).scale(0.42);
      }
    };

    /* 高亮呼吸脉冲（每帧调用） */
    rig.pulseHalos = function (timeSec) {
      for (const id in rig.joints) {
        const j = rig.joints[id];
        if (j.state) {
          const s = 1 + 0.10 * Math.sin(timeSec * 5.5 + id.length * 1.7);
          j.halo.scaling.setAll(s);
        }
      }
    };

    rig.setVisible = function (v) { rig.root.setEnabled(v); };
    rig.setPlacement = function (x, y) { rig.root.position.set(x, y || 0, 0); };

    /* 把关节世界坐标投影到浏览器客户端像素（供自动化点击校验 / 调试） */
    rig.projectJoint = function (id, camera) {
      const engine = rig.scene.getEngine();
      const canvasEl = engine.getRenderingCanvas();
      let world;
      if (id === "wrist") world = rig.wrist.getAbsolutePosition();
      else world = rig.joints[id].bend.getAbsolutePosition();
      const rw = engine.getRenderWidth(), rh = engine.getRenderHeight();
      const vpMatrix = camera.viewport.toGlobal(rw, rh);
      const proj = B.Vector3.Project(world, B.Matrix.Identity(), rig.scene.getTransformMatrix(), vpMatrix);
      const rect = canvasEl.getBoundingClientRect();
      return {
        x: rect.left + proj.x * (rect.width / rw),
        y: rect.top + proj.y * (rect.height / rh)
      };
    };

    return rig;
  }

  global.HandRig = { create: createHandRig };
})(window);
