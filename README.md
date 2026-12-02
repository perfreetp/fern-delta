# 手语词条成形过程观察器（Babylon.js）

一个零构建、可直接打开的网页应用：用简化骨骼绑定的 3D 手掌，观察三个中国手语词条
（**好 hǎo / 谢谢 xièxie / 人 rén**）在成形过程中 **手型、朝向、口型** 三组关键帧的
同步变化，并内置易混词条对 **好 ↔ 谢谢** 的手型关节角度对比。

## 运行方式

- **方式一（最简单）**：直接用 Chrome / Edge 打开 `index.html` 即可（Babylon.js 7.34
  已随仓库放在 `vendor/babylon.min.js`，**完全离线可用**，无需联网、无需构建）。
- **方式二（本地静态服务器，推荐）**：在本目录执行

  ```bash
  python -m http.server 8000
  # 或 npx serve .
  ```

  然后浏览器访问 <http://localhost:8000/>。

目录结构：

```
index.html            页面结构与全部 UI 挂载点
css/style.css         三栏工作台布局 / 组件样式 / 响应式
js/sign-data.js       三个词条的手型·朝向·口型关键帧数据与骨骼配置
js/hand-rig.js        HandRig：TransformNode 骨骼层级手模、高亮、角度回读、投影
js/app.js             引擎场景、四元数采样、时间轴、拾取、对比表、口型 SVG、主循环
vendor/babylon.min.js Babylon.js 7.34.0 UMD（本地副本）
```

## 功能与需求对照

| 需求 | 实现 |
| --- | --- |
| Babylon.js 网页观察器 | 本地 vendored Babylon 7.34，WebGL 场景 + ArcRotateCamera |
| 内置三个词条，各含手型/朝向/口型三组关键帧 | `js/sign-data.js` 中 `ENTRIES`：好 / 谢谢 / 人，每组 3 个手型帧、3 个朝向帧、5–7 个口型帧；左栏三个关键帧列表 + 三条彩色刻度泳道，点击可跳帧 |
| 简化骨骼绑定表示手掌与手指 | 压扁椭球手掌 + 15 个手指关节（四指 MCP/PIP/DIP，拇指 CMC/MCP/IP）+ 骨段圆柱 + 关节球 |
| 拖时间轴手型起始→结束平滑过渡 | 120 帧 / 4.0s 时间轴，关键帧分段采样；拖动即暂停，可停在任意帧 |
| 手指关节按骨骼层级逐级旋转、父带小子 | 每个关节为 `splay(Rz 外展) → bend(Rx 弯曲)` 节点链，下一级节点挂在上一弯曲节点下，变换经场景图级联（`hand-rig.js buildChain`） |
| 朝向变化绕手腕轴旋转 | 所有手型链挂在 `wrist` 节点下；朝向关键帧（pitch/twist/roll）构造手腕四元数，绿色 Y 轴环/三轴标示手腕转轴 |
| 口型同步按关键帧切换 | 5 种视位（闭口/中性/张口/圆唇/展唇）SVG 口型，离散采样当前最近关键帧，徽章闪烁 + 拼音说明；对比模式双口型 |
| 任意帧暂停 | 播放/暂停按钮、拖动时间轴自动暂停、±1 帧步进、速度 0.5–2×、循环开关、空格 / ← / → 快捷键 |
| 点选手指查看该关节弯曲角度、读数同步 | 射线拾取关节球/骨段/指尖/手掌；右栏检查器显示关节名、大字号角度、SVG 仪表、外展角与骨骼层级链；角度直接从实际节点四元数回读 `2·atan2(q.x,q.w)`，每帧刷新 |
| 预置易混词条对并对比手型差异、指出不同关节 | 「⇄ 对比易混词条对」进入双手同屏（A 好 / B 谢谢，同一时间轴）；右栏顶部差异摘要芯片 + 16 关节实时对比表（A/B/Δ弯曲/Δ外展，阈值 4°），差异关节在 3D 中橙色高亮，选中关节金色高亮；点表格/芯片/3D 关节可锁定读数 |
| 手型插值用四元数避免翻转 | 每关节关键帧预计算纯轴四元数，采样用 `Quaternion.Slerp`，并做点积 < 0 取反的反极点保护，强制最短弧 |
| 朝向与手型同时作用按骨骼层级合成 | 层级为 `root → wrist(朝向四元数) → 外展/弯曲关节链`，两者在同一棵变换树中按父子顺序合成，数值关系经独立数值测试验证 |
| 允许简化手掌网格、关节旋转关系正确 | 手掌为简化椭球；关节 DOP、层级挂载、旋转方向（正弯曲卷向掌面 +Z、外展方向）均用 Babylon 数学在 Node 中数值验证 |

## 自动化/调试钩子

页面暴露 `window.SignObserver`，可供自动化断言或外部脚本驱动：

```js
SignObserver.state                 // { mode, entryId, frame, playing, selected, ... }
SignObserver.seekFrame(60)        // 跳到第 60 帧
SignObserver.setMode('compare')    // 'single' | 'compare'
SignObserver.selectJoint('index_pip', 'A')
SignObserver.project('A', 'thumb_ip') // 关节世界坐标 → 浏览器客户端像素
SignObserver.rigA / rigB           // 两只 HandRig（含 readBend/readSpread）
SignObserver.sampleEntry(ENTRY, t) // 采样姿态
```

也支持 URL 预设参数，便于截图/回归：

```
index.html?entry=ren&frame=120&play=0
index.html?mode=compare&frame=120&play=0&select=thumb_ip&side=A
```

## 验证情况

使用系统 Chrome（Playwright + playwright-core，SwiftShader 软件 GL）做了端到端回归：
控制台/页面错误为 0；数据完整性校验通过；关节回读与关键帧角度逐帧一致
（如「好」末端拇指 IP = 4.0°、「人」末端食指 MCP 弯曲 5°/外展 24°）；
真实鼠标点击投影坐标精确拾取到目标关节并同步显示读数；对比模式在中段/末端正确
列出差异关节（末端 16 个关节超阈值，拇指 IP Δ48° 最显著）；1600×1000、
1280×720、430×932 三种视口布局均正常。
