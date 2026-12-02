# 野考日志 · 野外考察日志编辑器

基于 **Vue 3 + ProseMirror + Node.js 内置 SQLite** 的野外考察日志系统。队员撰写结构化日志并提交，带队老师逐块批注（不能改正文）；内置物种卡片、坐标点位、照片组、样方统计表格等自定义块，支持 Word/网页粘贴清洗、斜杠拼音过滤、块级键盘操作、完整撤销重做与 Markdown 导出。

## 四个界面

| 界面 | 路由 | 角色 | 说明 |
| --- | --- | --- | --- |
| 角色登录 | `#/login` | 队员 / 老师 | 两个内置演示账号，角色决定路由与服务端权限 |
| 日志工作台 | `#/logs` | 全部 | 日志列表、草稿/已提交筛选、搜索、统计、新建/删除 |
| 队员编辑器 | `#/editor/:id` | 队员 | 块编辑器、斜杠菜单、粘贴清洗、自动保存、提交/撤回、导出 |
| 老师审阅 | `#/review/:id` | 老师 | 正文只读、块级批注（含批注人/时间）、批注面板定位、导出 |

## 快速开始

环境要求：**Node.js ≥ 22.5**（使用内置 `node:sqlite`，本机验证版本 Node v26）。

```bash
# 1. 安装依赖
npm install

# 2. 构建前端到 dist/
npm run build

# 3. 启动一体化服务（API + 静态站点 + 附件），首次启动自动建库并写入演示数据
npm start
```

打开 <http://localhost:8787> ，选择角色进入：

- **林野（考察队员）**：可编辑两份演示日志——《天目山常绿阔叶林样方调查（草稿）》《西溪湿地秋冬鸟类观察日志（已提交，含 3 条老师批注）》
- **陈砚（带队老师）**：审阅已提交日志，在任意块上发表批注

Windows 下也可直接双击 `start.bat`（自动安装依赖、构建并启动）。

### 开发模式（热更新）

```bash
npm run dev:server   # 终端 1：后端 API + SQLite + 附件，端口 8787
npm run dev          # 终端 2：Vite 开发服务器，端口 5173（已配置 /api、/uploads 代理）
```

### 端到端冒烟测试

直接执行 `npm run smoke` 即可（使用 `puppeteer-core` 驱动本机 Chrome/Edge，覆盖登录、斜杠拼音插入、物种选种、块移动/复制、三次撤销、粘贴清洗、图片本地化、老师批注、权限与 Markdown 导出共 25 项断言）。脚本会先探测 `http://127.0.0.1:8787`：若已有服务运行则复用；否则自动拉起 `node server/index.js`，并通过 `FIELDLOG_DATA_DIR` 使用临时数据库，跑完自动关闭服务、清理临时数据，不污染演示库。也可先 `npm start` 再运行，或用 `BASE` 环境变量指向其他地址。

## 功能与实现对照

- **自定义块（ProseMirror NodeView 内挂载 Vue 3 组件）**
  - `speciesCard` 物种卡片：物种目录（中文名/学名/拼音全拼/首字母/类别）搜索选择，自动带入学名、类别与单位；数量步进器、单位、备注。
  - `coordBlock` 坐标点位：纬度/经度/海拔录入与范围校验，自绘 SVG 等距投影地图缩略图与落针标记，可一键浏览器定位、跳转 OpenStreetMap。
  - `photoGroup` 照片组：多图上传/拖拽/粘贴归集，图片转存本地附件（`data/uploads/att_*`），支持排序、删除、失败重试、灯箱预览，严格保持文档顺序。
  - `quadratTable` 样方统计表：可编辑行列、表头改名、增删行列，自动汇总物种数、个体总数、平均盖度。
  - `gridTable` 通用表格：粘贴的 Word/网页表格自动还原为此块，单元格可继续编辑。
- **斜杠命令菜单**：空行或段中输入 `/` 唤起；支持中文、拼音全拼（`wuzhong`）与首字母（`wzkp`、`zbdw`、`zpz`、`yftjb`）过滤；`↑/↓` 选择、`Enter` 插入、`Esc` 关闭；正确处理中文输入法组合态。
- **块操作与历史**：点击块左侧手柄选中整块（NodeSelection）；选中后 `↑/↓` 移动整块、`Ctrl/⌘+D` 复制、`Delete` 删除；卡片头部与浮动工具条提供同样操作；`Ctrl/⌘+C` 可复制整块为自定义 MIME 并跨日志粘贴。`prosemirror-history` 覆盖块插入/删除/移动/属性修改；每个离散块操作写入独立历史组（`closeHistory`），连续三次修改可逐级撤销（已由冒烟验证 4→3→2→1）。
- **粘贴清洗管线**（`src/core/pasteClean.js`）：DOMParser 解析 Word/网页 HTML → 移除 script/style/注释/全部内联 `style` 与表现属性 → 解包 `font/span` 等残留字体标签 → 删除空段落 → 保留 bold/italic/underline/link 语义 → 表格还原为表格块（处理 colspan/不规则列）→ 列表还原 → 图片按文档顺序上传为本地附件（dataURL / 远程代抓 / blob / 剪贴板文件多路兜底）。所有被丢弃或失败的内容都进入清洗报告，错误项弹窗明示、普通项 Toast 汇总，绝不静默丢失；失败图片在照片组内可重试。
- **结构化存储**：正文以 ProseMirror 文档 JSON 存入 SQLite `logs.content_json`；批注独立表 `annotations(block_id, author_id, text, created_at)` 锚定顶层块；附件落盘 `data/uploads/` 并登记 `attachments`。
- **状态与权限**：日志 `draft / submitted` 两态；队员仅能编辑自己的草稿（提交后正文锁定，可撤回为草稿）；老师仅能写批注（服务端按 `x-user-id` 角色校验，PUT 正文与批注接口双重鉴权）。
- **Markdown 导出**（`src/core/markdown.js`）：标题/段落/标题/列表/加粗斜体下划线链接/表格完整序列化；物种卡片导出为可读卡片 + ` ```species-card ` 语法片段；坐标块导出为 ` ```coord-point ` 片段（含经纬度、海拔、OSM 链接）；照片按序输出图片语法；批注以引用形式锚定在对应块之后（含批注人与时间）。

## 目录结构

```
workspace/
├── server/
│   ├── index.js          # 零依赖 Node HTTP 服务：API 路由、附件上传/代抓、静态托管 dist
│   ├── db.js             # node:sqlite 建表、种子数据（2 账号 / 44 物种 / 2 演示日志 / 3 批注 / SVG 示意图）
│   └── speciesData.js    # 物种目录（学名、拼音、首字母、类别、单位）
├── src/
│   ├── main.js / App.vue / router.js / styles.css
│   ├── core/             # 与框架无关的核心：schema、文档工厂、斜杠命令与拼音过滤、
│   │                     #   粘贴清洗、Markdown 序列化、API 客户端、认证、Toast、物种缓存
│   ├── editor/
│   │   ├── EditorCore.js     # PM 视图/插件装配、斜杠检测、块操作、粘贴接入、浮动 UI 状态
│   │   └── blockNodeViews.js # 自定义块 NodeView（挂载 Vue BlockHost）
│   ├── components/
│   │   ├── DocEditor.vue     # 编辑器容器（Core 生命周期 + 浮层 + 批注映射）
│   │   ├── BlockHost.vue     # 块卡片外壳（类型头/块操作/内嵌批注线程）
│   │   ├── SlashMenu / BlockToolbar / AnnotationPopover / AnnotationPanel / PasteReportModal / Icon
│   │   └── blocks/           # SpeciesCard / CoordBlock / PhotoGroup / QuadratTable / GridTable / DataTableGrid / TableCell / BlockAnnotations
│   └── views/                # LoginView / LogListView / EditorView（队员）/ ReviewView（老师）
├── scripts/smoke.mjs     # Puppeteer 端到端冒烟（25 项断言）
├── dist/                 # 构建产物（npm run build 生成）
└── data/                 # 运行时生成：fieldlog.sqlite + uploads/（已 gitignore）
```

## 数据与重置

- 数据库与附件位于 `data/`（首次启动自动创建并播种）。删除 `data/` 后重启服务即可恢复全新演示数据。
- 服务端口可用环境变量覆盖：`PORT=9000 npm start`（默认 8787，监听 `127.0.0.1`）。
- 前端使用 hash 路由，构建产物可直接由任意静态服务器托管。

## 技术栈

Vue 3.5（`<script setup>`）· Vue Router 4 · Vite 6 · ProseMirror（model/state/view/transform/history/keymap/commands）· 原生 `node:sqlite`（Node 22+ 内置）· 零后端运行时依赖 · puppeteer-core（仅测试）。
