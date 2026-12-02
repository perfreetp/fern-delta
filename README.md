# 营地对抗竞技 · 对战资料审阅台

面向营地对抗竞技赛务组的对战资料审阅工作台：**React 18 + Vite + pdf.js + SheetJS(xlsx)**，
包含赛事主管 / 裁判双身份切换、PDF 手册按需渲染与检索批注、三万行战绩表虚拟滚动与筛选，
共 4 个页面（资料列表、PDF 审阅台、战绩表格、审阅清单）。

## 运行

```bash
npm install        # 会自动执行 postinstall -> scripts/gen-samples.mjs 生成演示大文件
npm run dev        # 开发服务器 http://127.0.0.1:5188
# 或
npm run build && npm run preview
```

> 演示样例由 `scripts/gen-samples.mjs` 生成到 `public/samples/`，并把 pdf.js worker 复制到
> `public/vendor/pdf.worker.min.mjs`。脚本使用本机 `C:\Windows\Fonts\simhei.ttf` 嵌入中文；
> 也可随时单独执行 `npm run gen:samples` 重新生成。

## 四个页面与路由（哈希路由，可直接深链）

| 路由 | 页面 | 核心能力 |
| --- | --- | --- |
| `#/` | 资料列表 | 三种状态（待审/已标注/已归档）、按状态与项目筛选、关键词搜索、统计卡片、上传（按钮/拖拽，PDF/XLSX/XLS/CSV）、状态变更、删除、导出审阅清单（Excel）、批注数与最后修改人、损坏页标记 |
| `#/pdf/:id[?page=n]` | PDF 审阅台 | 240 页手册**只渲染当前页与邻近页**（IntersectionObserver + 回收）；左侧缩略图懒渲染并按滚动位置高亮当前页、命中页打点；顶栏文档内关键词逐页检索（带进度、可作废）、命中高亮与上/下条跳转并自动滚动到词；裁判框选区域加批注（绑定页码 + 归一化坐标，缩放不变）、批注面板按页列出/删除、主管只读与归档；损坏页显示明确错误卡片并可重试/跳页，不影响其余页 |
| `#/sheet/:id` | 战绩表格 | 32,000 行 × 12 列 SheetJS 解析；**虚拟滚动只渲染可视区约 30 行**；表头右缘拖拽列宽（72–560px）；按项目筛选 + 全表关键词；数字右对齐、项目/状态彩色徽标；导出筛选结果 |
| `#/checklist` | 审阅清单 | 主管视角的清单表（状态/项目/关键词筛选）、跨资料最新批注动态流（点击直达对应 PDF 页）、导出 Excel 审阅清单 |

## 身份与权限

- **赛事主管（沈策）**：筛选、导出审阅清单、变更状态/归档、删除资料；PDF 中批注只读，可一键切换裁判。
- **裁判（林铎）**：在 PDF 页面框选区域添加/删除批注；首次批注自动把资料从「待审」转为「已标注」，列表显示批注数量与最后修改人。
- 身份与资料元数据持久化在 `localStorage`；上传的原始文件 Blob 存于 IndexedDB（`crc-review-db`）。
- 所有数据均在前端本地处理，无后端依赖。

## 演示数据

`public/samples/` 下：

- `manual-points-240.pdf`：240 页中文《半决赛 A 组据点争夺手册》，含可检索锚点（P3 鹰眼侦察、P18 据点激活条件、P45 积分公式、P120 申诉时限、P240 终页），并预置 3 条与锚点坐标对齐的裁判批注。
- `manual-flag-96.pdf` / `manual-resource-120.pdf`：96 / 120 页手册（后者预置 2 条批注、状态已归档）。
- `manual-drill-14-broken.pdf`：14 页判罚手册，**第 14 页通过 PDF 增量更新重定义为损坏页对象**（页树与其余 13 页完好），用于演示损坏提示与跳过。列表中该资料带「损坏页 P14」标记，点击可直接定位。
- `results-points-32000.xlsx`（32,000 行）、`results-resource-4800.xlsx`（4,800 行）、`signup-flag-1200.xlsx`（1,200 行）。

## 关键实现说明

- PDF 渲染：`pdfjs-dist/legacy/build/pdf.mjs`，worker 以同源静态资源 `vendor/pdf.worker.min.mjs` 加载；
  `PdfDoc` 缓存 `getPage/getTextContent` 的 Promise；页面画布按 `devicePixelRatio≤2` 渲染，
  文本层自行用 `Util.transform` 定位并把关键词切分为 `<mark>`，当前命中项加 `hl-active`。
- 搜索为逐页按需提取文本（每 3 页让出主线程），支持新检索作废旧结果；损坏页计入 skipped 并提示。
- 表格虚拟滚动：固定行高 38px + 上下 overscan 10 行，绝对定位行 + 总高占位；列宽用 Pointer Capture 拖拽。
- 大文件打开：读取/解析阶段进度条 + 阶段文案；PDF 解析进度缓动、XLSX 同步解析前先让遮罩绘制。
- 路由为哈希路由（`src/App.jsx` 极简实现），构建 `base: './'`，可部署到任意静态子路径。

## 目录结构

```
src/
  main.jsx / App.jsx          入口、哈希路由、顶栏、身份切换、Toast、错误边界
  styles.css                 设计系统与全部页面样式
  store.jsx                  数据仓库（资料/角色/批注/状态、IndexedDB、清单导出）
  lib/utils.js               常量、格式化、关键词切分、下载
  lib/pdf.js                 pdf.js 初始化、PdfDoc 缓存、带进度读取
  lib/seed.js                首次进入的演示资料与种子批注
  pages/ListPage.jsx         资料列表
  pages/ChecklistPage.jsx    审阅清单 + 批注动态
  pages/PdfPage.jsx          PDF 路由壳 + 加载进度 + PdfViewer 工具栏/搜索/批注面板
  pages/SheetPage.jsx        表格路由壳 + 解析进度 + VirtualGrid
  pdf/PageView.jsx           单页懒渲染画布、文本高亮、框选与批注层、损坏卡片
  pdf/ThumbRail.jsx         缩略图导航（懒画布、命中打点、当前页跟随）
scripts/gen-samples.mjs      生成全部演示 PDF/XLSX 与 worker 拷贝
```
