# 冷冻电镜密度图 · 抗体轮廓重建交互演示

用 **PixiJS v8 + pixi-viewport v7** 实现的交互式科普/教学页面：拖动密度阈值滑块，
观察合成冷冻电镜密度场如何一步步显出 Y 形抗体（IgG）轮廓；轮廓稳定后点击内部，
自动提取骨架线并标注 6 个互补决定区（CDR）位点；开启平滑后可观察边缘圆化与
CDR/表位锚点漂移，并读取偏移量（nm / Å）。预置**高分辨率（≈3.5 Å）**与
**低分辨率（≈9.0 Å）**两组数据，支持同阈值左右对比。

> 所有密度数据均为程序生成的合成场（确定性随机种子），用于演示图像处理流程，
> 不代表真实实验数据；偏移读数是合成几何上的测量值。

## 运行方式

无需构建、无需联网（PixiJS 与 pixi-viewport 已 vendored 到 `vendor/`）：

- **最简单**：直接双击打开 `index.html`（`file://` 即可，已在 Edge/Chrome 验证）。
- **或用任意静态服务器**：
  ```bash
  node tools/serve.cjs          # 默认 http://127.0.0.1:8765
  # 或指定端口： PORT=8123 node tools/serve.cjs   (PowerShell: $env:PORT=8123; node tools/serve.cjs)
  ```
  也可以用 `python -m http.server` 等。

## 功能与交互

| 操作 | 效果 |
| --- | --- |
| 拖动「密度阈值」滑块 / 低阈·标准·高阈预设 | 低于阈值的灰度密度块向背景消隐；高于阈值的部分经 Marching Squares 连成亮青色轮廓。阈值升高→轮廓收缩、细节碎裂；降低→轮廓膨胀、噪声岛增多 |
| 开场自动扫描 | 页面加载后阈值从 0.10 自动扫到 0.30，演示“模糊团块→抗体轮廓”的显现过程 |
| 点击轮廓内部 | 对主连通域做 Zhang–Suen 骨架化 + BFS 主轴提取，画出金色 Y 形骨架，并在两条 Fab 臂末端各标 3 个 CDR 位点（粉色脉冲环） |
| 「平滑密度场」+ σ 滑块 | 对密度场做高斯模糊后重算轮廓/骨架/CDR：边缘变圆、锚点漂移；金色虚线箭头画出逐点位移，右侧读数给出最大/平均偏移（nm 与 Å）及左右臂分量 |
| 高/低分辨率切换 | 两套网格（260×220 @0.10 nm 与 130×110 @0.20 nm）、不同固有模糊与噪声；同阈值下对比边缘锐度、块感与骨架稳定性 |
| 「双组对比」 | 同一视口内左右并排两组数据，共享阈值/平滑参数；可分别点击生成骨架，读数分数据集列出 |
| 滚轮 / 拖拽 / 双指 | pixi-viewport 提供以指针为中心的平滑缩放、惯性平移、捏合缩放；「复位视图」回到最佳取景；右下角缩放百分比与左下角比例尺实时更新 |

## 代码结构

```
index.html                     页面、样式、Pixi 场景与全部交互（内联应用脚本）
sim.js                         纯逻辑仿真层（浏览器挂 window.CryoSim，Node 可 require）
  ├─ 合成抗体密度场（Y 形胶囊/高斯球基元 + 噪声团块 + 分辨率相关模糊）
  ├─ 灰度着色与阈值门控 paintDensity
  ├─ 阈值掩膜 + 8 邻域连通域
  ├─ Marching Squares 轮廓 + 线段缝合成环（面积/周长）
  ├─ Zhang–Suen 骨架化、骨架折线追踪
  ├─ BFS 主路径 Y 轴提取与 6 个 CDR 锚点
  └─ 平滑前后锚点偏移汇总 offsetReport / 边缘锐度指标
vendor/pixi.min.js             PixiJS 8.23.0（UMD 全局 PIXI）
vendor/pixi-viewport.umd.js    pixi-viewport 7.1.0（UMD 全局 pixi_viewport.Viewport）
tools/                         调参与验证脚本（Node + puppeteer-core 驱动本机 Edge）
  ├─ tune.cjs / debug-skel.cjs  仿真参数调优与骨架 ASCII 诊断
  ├─ verify.cjs                全流程 E2E（滑块→点击骨架→平滑→切换→对比→缩放/平移/复位）+ 截图
  ├─ smoke.cjs / probe-mobile.cjs  移动端 390px 与 HTTP 冒烟
  └─ serve.cjs                 零依赖静态服务器
```

## 验证

`tools/verify.cjs` 用 puppeteer-core 驱动本机 Edge（SwiftShader 软件 WebGL）跑完整
交互链路并截图到 `tools/shots/`：阈值三档、真实鼠标点击生成 6 个 CDR 标记、
平滑偏移读数、低分辨率切换、双组对比双骨架、滚轮缩放（300%）、拖拽平移、复位；
全程 **0 条 console/page error**。

## 技术要点

- 密度以 `CanvasSource` + `ImageData` 逐格绘制为灰度色块，`scaleMode=NEAREST`
  保留体素块感；阈值变化时整图重绘并 `source.update()` 上传。
- 轮廓用 Marching Squares 提取并按共享边点缝合为环；主轮廓多层描边模拟辉光，
  其余小环（噪声岛）暗色细描边。
- 骨架：Zhang–Suen 细化后，用 8 邻域 BFS 求「臂尖→Fc 端」最短路径，两条路径的
  公共后缀即 Fc 茎、分叉点即铰链，CDR 锚点按弧长分数落在臂主路径上——
  对细化产生的分叉簇/毛刺稳健。
- 文字标签用「屏幕像素字号 + 每帧按 viewport 缩放反向补偿」，缩放时字号恒定清晰。
- pixi-viewport 的 `forceHitArea` 是 setter：赋值矩形会同时设置 `hitArea`
  （直接赋 `true` 会让 `hitArea` 变成布尔值并导致 Pixi 命中检测抛
  `hitArea.contains is not a function`）。
