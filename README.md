# 病理科切片借阅台账（SvelteKit）

面向**病理科资料室**与**会诊专家**两种角色的十万行级可编辑切片借阅台账。
基于 SvelteKit 2 + Svelte 5（runes）+ Vite 6，纯前端、数据全部保存在浏览器本地（IndexedDB），导入导出走文件。

## 快速开始

```bash
npm install
npm run dev          # 开发服务器 http://127.0.0.1:5173
npm run build        # 生产构建（adapter-static → build/）
npm run preview      # 预览生产构建 http://127.0.0.1:4173

npm run smoke        # 纯逻辑单测（公式/TSV/校验/种子，18 项）
npm run e2e          # 系统 Chrome 端到端 41 项（需本机 Chrome，自动生成 10 万行）
npm run e2e:io       # 导入/导出文件链路 21 项
```

首次打开会自动生成 **100,000 行**确定性示例数据（含借阅历史、约 1.2 万行专家批注、少量归档锁定行），
分块写入 IndexedDB（约 13 秒，有进度条）；之后刷新直接读取本地库。
工具栏「重置数据」可随时清空并重建演示数据。

## 角色与权限

| 能力 | 资料室（archivist） | 会诊专家（expert） |
|---|---|---|
| 查看/筛选/虚拟滚动/框选/复制 | ✅ | ✅ |
| 双击/键入编辑单元格、撤销重做 | ✅（公式列、状态列、归档锁定行除外） | ❌（双击任意行打开侧栏） |
| 粘贴 TSV 区域覆盖 | ✅（自动跳过公式列与锁定只读行） | ❌ |
| 列宽拖拽/隐藏/冻结 | ✅ | ✅（视图偏好即时生效） |
| 行详情：借阅历史时间线 | ✅ | ✅ |
| 专家批注（署名 + 内容 + 时间） | ✅ 可记录核对说明 | ✅ 主要使用场景 |

角色切换在顶部分段控件，选择持久化到 `localStorage` 与 IndexedDB。

## 表格交互

- **冻结**：行号列（常驻、连续编号）+ 默认冻结「切片号」列 + 表头（sticky）；
  在「列」面板可把任意列冻结到左侧（冻结列自动排到冻结区，横向滚动时实测固定在 `left=58px`）。
- **虚拟滚动**：固定行高 34px，纵向只渲染视口 + 上下各 10 行 overscan（约 36–40 个 DOM 行）；
  滚动经 `requestAnimationFrame` 合帧，十万行远端定位实测更新约一帧级别。横向滚动为原生合成器滚动，JS 不参与每帧布局。
- **编辑**：双击或 `Enter`/`F2` 进入；可打印字符直接键入起始编辑；
  `Enter` 提交并下移（连续录入）、`Tab` 提交并右移、`Esc` 取消；失焦自动提交；数字/日期按列类型校验与归一。
- **键盘导航**：方向键移动活动格；`Shift+方向键` 从焦点累积扩展框选；`Tab/Shift+Tab` 跨列换行；
  `Ctrl+A` 全选；`Home/End`、`Ctrl+Home/End` 跳转；`Delete/Backspace` 清除选区（批量、可撤销、跳过只读格）。
- **框选与复制**：鼠标按下拖动（到视口边缘自动滚动）或 Shift+方向键；`Ctrl+C` / 复制事件输出
  **制表符分隔（TSV）**，含引号转义，可直接粘贴到 Excel。
- **粘贴**：`Ctrl+V` 读取剪贴板 TSV，以活动格为起点按区域逐格覆盖；
  支持引号/CRLF；公式列、状态列、不可编辑列、`locked` 归档行、越界与无效值逐格跳过并在 Toast 汇总；
  整次粘贴是**一个**撤销条目。
- **撤销/重做**：`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` 或工具栏按钮；
  覆盖三类操作——单元格编辑、粘贴/清除批量、列宽拖拽（另含列隐藏/冻结）；
  操作栈只保存数据与列配置命令，**与滚动位置完全分离**，撤销不会跳动滚动条。

## 公式引擎

`src/lib/ledger/formula.js` 是无依赖的递归下降解析器，支持：

- 四则运算、括号、一元负号：`stainCount * unitPrice`
- 函数：`LOAN_DAYS()`（按行内借阅历史累计借出天数，未还按当天计）、
  `DAYS(a,b)`、`SUM(...)`、`ROUND(x,n)`、`IF(...)`
- 日期字段自动按日序号参与运算；除零返回 0；公式错误返回 `{error}` 而不崩溃。

两个内置公式列：

- **染色费(元)** = `染色片数 × 单片单价`（依赖 `stainCount`,`unitPrice`）
- **累计借出天数** = `LOAN_DAYS()`（依赖 `borrowDate`,`returnDate` 与 `history`）

性能策略：公式结果按 `rowId|colKey` 惰性缓存；字段变更时用 `extractDeps` 提取依赖，
**只失效受影响行**的相关公式缓存并只把该行标记为脏数据；未渲染的 9.9 万行根本不计算。
状态栏对活动公式格实时显示 `fx 表达式 = 结果`，多选数值区显示合计。

## 筛选与状态栏

- 关键词跨 切片号/病理号/姓名/送检科室/病理诊断 模糊匹配；状态下拉：全部 / 在借 / 逾期 / 已还
  （状态由借出/应还/归还日期实时推导）。
- 筛选后行号列按**筛选结果下标 +1** 连续编号（逾期子集 21,822 行时首行仍为 1）。
- 底部状态栏实时显示：角色模式、可见行数、窗口渲染 DOM 行数、全库行数、
  选区 `行 × 列 · 格数`、活动格地址（行号占 A 列）、公式结果/数值合计、本地保存状态。

## 列管理

- 表头右缘拖拽手柄调宽（实时生效，松手记一条历史；双击手柄恢复默认宽度）；
- 「列」面板：每列可冻结/取消冻结、隐藏/显示、查看当前宽度、单列复位、全部恢复默认；
- 列宽/隐藏/冻结配置防抖写入 IndexedDB `meta`，刷新后恢复。

## 行详情侧栏

点击**行号列**（或工具栏「行详情」、专家角色双击任意格）从右侧滑出：
切片号 + 状态/锁定徽标、患者信息、全部字段（含公式值）、
借阅历史时间线（借出/归还/续借/调阅、日期区间、天数、经办人、备注）、
专家批注列表与署名/内容表单。批注即时渲染并防抖持久化到该行。

## 本地数据与文件

- `src/lib/ledger/db.js`：IndexedDB（库 `slice-ledger-db`）
  - `rows` store：每行一条（keyPath `id`），批量分块写入；编辑后只把脏行增量 `put`（450ms 防抖合并，`visibilitychange`/`beforeunload` 尽力落盘）。
  - `meta` store：列配置、角色等键值。
- **导出 JSON**：完整备份（10 万行 + 批注 + 历史 + 列配置 + 角色），文件名带时间戳。
- **导出 CSV**：当前筛选结果 × 当前可见列，带 UTF-8 BOM，Excel 直接打开不乱码。
- **导入 JSON**：选择本系统导出的备份 → 自定义确认框提示将整体替换 → 分块清空/写入 → 重建内存索引与筛选 → 清空旧撤销栈。
  （E2E 已验证 10 万行导出内容与 2 行小备份导入往返。）

## 目录结构

```
src/
  app.html / app.css            外壳与设计令牌（明/暗主题、细滚动条、控件）
  routes/
    +layout.svelte              全局样式与标题
    +page.svelte                应用骨架、全局撤销快捷键、加载遮罩
    +page.js                    ssr=false（纯客户端 SPA，适配本地数据）
  lib/
    ledger/
      schema.js                 列模式、常量、状态字典、列字母
      formula.js                公式词法/语法/求值/依赖提取
      format.js                 显示格式化、TS 无关的输入校验、日期/状态
      seed.js                   固定种子 10 万行数据生成（分块 yield）
      db.js                     IndexedDB 持久层
      io.js                     TSV 解析/序列化、剪贴板回退、文件下载/读取、CSV
      ui.svelte.js              选区/侧栏/Toast/确认框 UI 单例
      history.svelte.js         撤销重做栈与三类命令
      store.svelte.js           数据 Store（筛选、公式缓存失效、脏行保存、导入导出）
    components/
      Toolbar.svelte            品牌、角色、搜索、状态筛选、撤销重做、列/导出菜单、导入、重置
      ColumnMenu.svelte         列显示/冻结/宽度面板
      Grid.svelte               虚拟网格核心（滚动/冻结/框选/键盘/编辑/复制粘贴/列宽）
      StatusBar.svelte          底部实时统计
      DetailDrawer.svelte       行详情 + 借阅历史 + 批注
      Toasts.svelte / ConfirmDialog.svelte / LoadingOverlay.svelte
scripts/
  smoke.mjs                     纯逻辑测试（node scripts/smoke.mjs）
  e2e-check.mjs                  Chrome E2E 41 项（node scripts/e2e-check.mjs）
  e2e-io.mjs                    文件导入导出 E2E 21 项
```

## 验证记录

- `npm run smoke`：18/18 通过（公式 8、TSV 2、校验 6、种子 2）。
- `npm run build`：SvelteKit 双包构建成功，无编译错误（仅 a11y 建议警告）。
- `npm run e2e`（系统 Chrome 无头）：**41/41 通过**，含
  10 万行加载（12.7s）、37 个 DOM 行虚拟窗口、B1 地址、Shift 框选 2×3=6、
  真实剪贴板 TSV、编辑 `12→100` 后染色费 `48→400` 且撤销/重做正确、
  2×2 粘贴与单步撤销、逾期筛选 21,822 行首行号为 1、
  专家只读+批注即时显示+刷新后保留、列隐藏/列宽拖拽及其撤销、
  滚动定位到第 99,965 行、横向滚到右端冻结列 `left=58`、控制台无错误。
- `npm run e2e:io`：**21/21 通过**（JSON 10 万行/17 列/历史/批注导出、
  CSV BOM 与 100,001 行、2 行 JSON 导入替换、公式 60、携带批注与历史可见）。

> 说明：E2E 脚本使用本机安装的 Google Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）
> 与 `puppeteer-core`；如 Chrome 路径不同，可设置脚本内常量或改用 `puppeteer` 下载的浏览器。
