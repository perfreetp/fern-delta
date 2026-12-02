/* ============================================================
 * 手语词条成形观察器 —— 词条与骨骼数据
 * 坐标约定（手腕局部系）：
 *   +Y : 前臂 -> 手掌 -> 指尖 的延伸方向
 *   +Z : 掌面朝向（相机初始位于 +Z 一侧）
 *   +X : 小指侧方向（拇指位于 -X 侧）
 * 关节角度约定：
 *   b (bend 弯曲)  : 绕关节局部 X 轴，正角把骨段从 +Y 卷向 +Z（掌面）
 *   s (spread 外展): 绕掌面法向 Z 轴，Rz(+s) 把 +Y 带向 -X
 * ============================================================ */
(function (global) {
  "use strict";

  const FPS = 30;              // 时间轴帧率（仅用于帧号显示与步进）
  const TOTAL_FRAMES = 120;    // 全程 120 帧 = 4.0s
  const DURATION_SEC = TOTAL_FRAMES / FPS;
  const DIFF_THRESHOLD = 4;    // 对比差异阈值（度）

  /* ---------- 骨骼（手指链）配置 ---------- */
  // 每根手指：root 为 MCP 关节在手腕局部系的位置；seg 为三段骨长（近/中/远）；r 为骨半径
  const FINGERS = [
    { id: "index",  name: "食指",   root: [-0.55, 1.80, 0.02], r: 0.115, seg: [0.62, 0.50, 0.42] },
    { id: "middle", name: "中指",   root: [-0.19, 1.88, 0.00], r: 0.125, seg: [0.68, 0.55, 0.46] },
    { id: "ring",   name: "无名指", root: [ 0.19, 1.82, 0.00], r: 0.115, seg: [0.62, 0.50, 0.42] },
    { id: "pinky",  name: "小指",   root: [ 0.53, 1.72, 0.03], r: 0.095, seg: [0.50, 0.40, 0.34] }
  ];
  // 拇指：根部在掌侧（-X），mount 固定倾斜 tiltZ，使拇指链自然斜向上；
  // 拇指各关节仍使用统一的 Rx 弯曲约定（其局部 X 轴随 mount 倾斜，铰链关系正确）
  const THUMB = {
    id: "thumb", name: "拇指",
    base: [-0.80, 0.74, 0.06],
    tiltZ: 34,                 // 绕 Z 的固定安装倾角（度），Rz(+34) 把 +Y 带向 -X
    r: 0.14,
    seg: [0.58, 0.44, 0.36],  // 掌骨 / 近节 / 远节
    jointNames: ["cmc", "mcp", "ip"]
  };
  FINGERS.forEach(f => { f.jointNames = ["mcp", "pip", "dip"]; });

  const JOINT_CN = {
    wrist: "手腕（朝向轴）",
    mcp: "掌指关节 MCP",
    pip: "近端指间关节 PIP",
    dip: "远端指间关节 DIP",
    cmc: "腕掌关节 CMC",
    ip: "指间关节 IP"
  };

  // 全部可选关节 id（对比表 / 高亮 / 列表共用顺序）
  const ALL_JOINT_IDS = ["wrist"]
    .concat(THUMB.jointNames.map(j => "thumb_" + j))
    .concat(FINGERS.flatMap(f => f.jointNames.map(j => f.id + "_" + j)));

  function jointDisplayName(id) {
    if (id === "wrist") return "手腕";
    const [fid, jid] = id.split("_");
    const cfg = fid === THUMB.id ? THUMB : FINGERS.find(f => f.id === fid);
    const fname = cfg ? cfg.name : fid;
    return fname + " · " + (JOINT_CN[jid] || jid);
  }

  /* ---------- 口型（5 种视位，关键帧离散切换） ---------- */
  const MOUTH = {
    neutral: { name: "中性", cls: "m-neutral" },
    closed:  { name: "闭口", cls: "m-closed" },
    open:    { name: "张口", cls: "m-open" },
    round:   { name: "圆唇", cls: "m-round" },
    spread:  { name: "展唇", cls: "m-spread" }
  };

  /* ---------- 手型姿态构造工具 ---------- */
  // pose: { jointId: { b: 弯曲度, s: 外展度 } }，缺省 0
  function makePose(over) {
    const p = {};
    ALL_JOINT_IDS.forEach(id => { if (id !== "wrist") p[id] = { b: 0, s: 0 }; });
    Object.assign(p, over || {});
    return p;
  }
  const J = (b, s) => ({ b: b || 0, s: s || 0 });

  // 四指同曲的批量构造
  function fourFingers(o) {
    // o: { m, p, d, spreads:{index, middle, ring, pinky} }
    const sp = o.spreads || {};
    return {
      index_mcp:  J(o.m, sp.index ?? 0),
      index_pip:  J(o.p),
      index_dip:  J(o.d),
      middle_mcp: J(o.m, sp.middle ?? 0),
      middle_pip: J(o.p),
      middle_dip: J(o.d),
      ring_mcp:   J(o.m, sp.ring ?? 0),
      ring_pip:   J(o.p),
      ring_dip:   J(o.d),
      pinky_mcp:  J(o.m, sp.pinky ?? 0),
      pinky_pip:  J(o.p),
      pinky_dip:  J(o.d)
    };
  }

  /* 起始静息手型：自然微张（三个词条共用同一起始姿态，
     因此对比模式在 t=0 时两手型一致，差异随成形过程展开） */
  const POSE_RELAX = makePose({
    ...fourFingers({ m: 12, p: 17, d: 11, spreads: { index: 4, middle: -2, ring: -3, pinky: -6 } }),
    thumb_cmc: J(10), thumb_mcp: J(10), thumb_ip: J(8)
  });

  /* 词条 1：好 hǎo —— 握拳、拇指伸直向上（CSL：一手握拳，拇指伸出向上，微动） */
  const POSE_HAO_MID = makePose({
    ...fourFingers({ m: 58, p: 66, d: 56, spreads: { index: 6, middle: -2, ring: -2, pinky: -4 } }),
    thumb_cmc: J(18), thumb_mcp: J(14), thumb_ip: J(10)
  });
  const POSE_HAO_END = makePose({
    ...fourFingers({ m: 89, p: 97, d: 81, spreads: { index: 2, middle: 0, ring: -1, pinky: -3 } }),
    thumb_cmc: J(8), thumb_mcp: J(6), thumb_ip: J(4)   // 拇指基本伸直
  });

  /* 词条 2：谢谢 xièxie —— 同属“握拳伸拇指”家族，但拇指弯曲内收（指尖抵下颌），
     四指握拳略松，手腕带前俯 —— 与“好”构成初学者最易混淆的词条对 */
  const POSE_XIE_MID = makePose({
    ...fourFingers({ m: 56, p: 64, d: 54, spreads: { index: 5, middle: -2, ring: -2, pinky: -4 } }),
    thumb_cmc: J(22), thumb_mcp: J(30), thumb_ip: J(34)
  });
  const POSE_XIE_END = makePose({
    ...fourFingers({ m: 77, p: 84, d: 70, spreads: { index: 2, middle: 0, ring: -1, pinky: -2 } }),
    thumb_cmc: J(20), thumb_mcp: J(38), thumb_ip: J(52)  // 拇指明显钩曲
  });

  /* 词条 3：人 rén —— 食指、中指伸直分开成“人”字形，余指握拳，拇指收拢 */
  const POSE_REN_MID = makePose({
    index_mcp:  J(20, 12), index_pip: J(8), index_dip: J(4),
    middle_mcp: J(20, -6), middle_pip: J(8), middle_dip: J(4),
    ring_mcp:   J(58), ring_pip: J(68), ring_dip: J(58),
    pinky_mcp:  J(58), pinky_pip: J(68), pinky_dip: J(58),
    thumb_cmc: J(42), thumb_mcp: J(46), thumb_ip: J(40)
  });
  const POSE_REN_END = makePose({
    index_mcp:  J(5, 24),  index_pip: J(2),  index_dip: J(0),   // 食指伸直、大幅外展
    middle_mcp: J(5, -12), middle_pip: J(2), middle_dip: J(0), // 中指反向分开
    ring_mcp:   J(92), ring_pip: J(96), ring_dip: J(82),
    pinky_mcp:  J(92), pinky_pip: J(96), pinky_dip: J(82),
    thumb_cmc: J(54), thumb_mcp: J(56), thumb_ip: J(48)
  });

  /* ---------- 词条定义：每组关键帧都带归一化时间 t∈[0,1] ---------- */
  const ENTRIES = [
    {
      id: "hao",
      name: "好",
      pinyin: "hǎo",
      gloss: "good / well",
      color: "#46d6ff",
      cslNote: "中国手语：握拳，拇指伸直向上，可在胸前小幅微动。",
      hand: [
        { t: 0.00, pose: POSE_RELAX,    label: "起始 · 自然张开" },
        { t: 0.52, pose: POSE_HAO_MID,  label: "过渡 · 四指收拢" },
        { t: 1.00, pose: POSE_HAO_END,  label: "成形 · 握拳竖拇指" }
      ],
      orient: [
        { t: 0.00, pitch: 0,  twist: 0,   roll: 0,  label: "掌面朝前" },
        { t: 0.52, pitch: -4, twist: -9,  roll: 2,  label: "手腕微转" },
        { t: 1.00, pitch: -8, twist: -24, roll: 5,  label: "绕腕轴转到位" }
      ],
      mouth: [
        { t: 0.00, shape: "closed", note: "起势 · 闭口" },
        { t: 0.16, shape: "neutral", note: "h · 气声起音" },
        { t: 0.34, shape: "open",    note: "ǎ · 大开" },
        { t: 0.62, shape: "round",   note: "o · 圆唇收" },
        { t: 0.92, shape: "closed",  note: "收口" }
      ]
    },
    {
      id: "xie",
      name: "谢谢",
      pinyin: "xièxie",
      gloss: "thank you",
      color: "#b79bff",
      cslNote: "中国手语：握拳伸拇指，拇指尖抵下颌后向前移动（本观察器呈现其成形手型与朝向）。",
      hand: [
        { t: 0.00, pose: POSE_RELAX,    label: "起始 · 自然张开" },
        { t: 0.50, pose: POSE_XIE_MID,  label: "过渡 · 握拳、拇指收拢" },
        { t: 1.00, pose: POSE_XIE_END,  label: "成形 · 拇指钩曲" }
      ],
      orient: [
        { t: 0.00, pitch: 0,  twist: 0,  roll: 0,  label: "掌面朝前" },
        { t: 0.50, pitch: 8,  twist: 4,  roll: -2, label: "手腕前俯" },
        { t: 1.00, pitch: 17, twist: 12, roll: -5, label: "拇指朝向颌部" }
      ],
      mouth: [
        { t: 0.00, shape: "closed", label: "", note: "起势 · 闭口" },
        { t: 0.12, shape: "spread", note: "xi · 展唇" },
        { t: 0.30, shape: "neutral", note: "i · 轻收" },
        { t: 0.42, shape: "closed", note: "两音节间断" },
        { t: 0.55, shape: "spread", note: "xiè · 再展唇" },
        { t: 0.78, shape: "spread", note: "è · 半展" },
        { t: 0.92, shape: "closed", note: "收口" }
      ]
    },
    {
      id: "ren",
      name: "人",
      pinyin: "rén",
      gloss: "person / people",
      color: "#54e08a",
      cslNote: "中国手语：食指与中指伸直分开成“人”字形，指尖向上，其余三指握拳。",
      hand: [
        { t: 0.00, pose: POSE_RELAX,   label: "起始 · 自然张开" },
        { t: 0.45, pose: POSE_REN_MID, label: "过渡 · 食中二指伸出" },
        { t: 1.00, pose: POSE_REN_END, label: "成形 · 人字分叉" }
      ],
      orient: [
        { t: 0.00, pitch: 0, twist: 0,  roll: 0, label: "掌面朝前" },
        { t: 0.45, pitch: 2, twist: -4, roll: 0, label: "手指向上" },
        { t: 1.00, pitch: 0, twist: -8, roll: 0, label: "稳定朝向" }
      ],
      mouth: [
        { t: 0.00, shape: "closed",  note: "起势 · 闭口" },
        { t: 0.18, shape: "neutral", note: "r · 卷舌起音" },
        { t: 0.38, shape: "spread", note: "é · 半展唇" },
        { t: 0.70, shape: "spread", note: "én · 持续" },
        { t: 0.92, shape: "closed",  note: "n · 鼻音收口" }
      ]
    }
  ];

  const ENTRY_BY_ID = Object.fromEntries(ENTRIES.map(e => [e.id, e]));

  /* 预置的易混淆词条对：好 ↔ 谢谢（同为握拳伸拇指家族，差异在拇指弯曲度与手腕朝向） */
  const CONFUSABLE_PAIR = {
    a: "hao",
    b: "xie",
    title: "易混词条对：好 ↔ 谢谢",
    hint: "两词条同属“握拳 + 伸拇指”手型，初学者极易混淆；差异集中在拇指关节弯曲度、四指握拳松紧与手腕朝向。"
  };

  const SIGN_DATA = {
    FPS, TOTAL_FRAMES, DURATION_SEC, DIFF_THRESHOLD,
    FINGERS, THUMB, ALL_JOINT_IDS, JOINT_CN, MOUTH,
    ENTRIES, ENTRY_BY_ID, CONFUSABLE_PAIR,
    jointDisplayName, makePose, J
  };

  global.SIGN_DATA = SIGN_DATA;
  if (typeof module !== "undefined" && module.exports) module.exports = SIGN_DATA;
})(typeof window !== "undefined" ? window : globalThis);
