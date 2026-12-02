# 展厅讲解离线工作台

面向展厅讲解员与审核员的**点位讲解内容管理**应用：讲解员在展厅离线环境下也能修改点位描述与多语种讲解词，改动先进入 IndexedDB 待同步队列，恢复联网后按顺序幂等重放；服务端基于 Node 内置 SQLite 做版本与冲突仲裁，双方同改时弹出逐条对比、支持保留一侧或手工合并；审核员在审核台发布 / 退回，并能识别离线补发及其原始提交时间。

技术栈：**SolidJS 1.9 + Vite 6 + Workbox（vite-plugin-pwa，injectManifest 自定义 SW）+ IndexedDB**；服务端 **Node.js（≥22.5，内置 `node:sqlite`）+ 原生 http + SQLite**，零第三方运行时依赖；单进程同时提供 API 与构建后的静态站点。

## 功能对照

| 需求 | 实现 |
| --- | --- |
| 讲解员改点位描述与语种版本 | 点位页中/英/日三语切换，标题 + 正文编辑；每个 `点位×语种` 独立版本链 |
| 审核员发布 / 退回 | 审核台按状态/来源/展厅/语种/关键词筛选；发布最新待审版本，退回必填意见，讲解员端可见批注 |
| SW 预缓存点位列表和讲解页 | 自定义 Workbox SW：预缓存 App Shell（10 个构建条目）；`/api/points`、`/api/content/*` 等 GET 用 NetworkFirst + 缓存过期策略运行时缓存；登录后 `primeAll` 主动拉取全部 8 点位 × 3 语种写入 IndexedDB 并预热 SW 缓存 |
| 断网打开已访问点位并修改 | 数据层网络优先、IndexedDB 兜底；离线顶栏提示 + 首页/列表/详情缓存标识；编辑写入 outbox |
| 改动存 IndexedDB 待同步队列 | `outbox` store（keyPath `opId`，含 seq 顺序、基准版本、原始时间、状态、冲突快照） |
| 角标显示未同步条数 | 顶栏队列按钮红色角标 = 未完成条目数（待发送 + 失败 + 同步中 + 冲突），有冲突时脉冲 |
| 恢复联网按顺序重放并带回版本号 | `POST /api/sync/ops` 按数组顺序处理；每条返回服务端 `version`，写回队列记录与本地内容缓存；online 事件 / 15s 定时 / 可见性 / 手动按钮四种触发 |
| 重试幂等、不写重 | 客户端为每条操作生成 UUID `opId`；服务端 `change_requests.op_id UNIQUE`，重放同一 opId 直接返回首次结果（`duplicate:true`），整批重试安全 |
| 双方同改 → 逐条对比、保留哪边 / 手工合并 | 基准版本 `baseVersion ≠ 服务端 draft_version` 时返回冲突快照；冲突弹窗按字段（标题/正文）+ LCS 逐行左右对比，每字段可选「保留服务端 / 保留我的 / 手工合并」；合并生成以服务端版本为基准的解决操作（带 `resolvesOpId`） |
| 冲突未处理完标红、不静默覆盖 | 冲突条目红色边框 + 红色角标 + 点位卡片/详情页/首页多处红标与横幅；冲突记录不参与自动覆盖，必须经弹窗决策；服务端冲突单在解决后才置 `resolved` |
| 审核员看到离线补发与原提交时间 | 操作记录 `source=offline_replay`（端上按保存时在线状态标记）、`client_created_at`（原始保存时间）与 `received_at`（服务端接收时间）；审核卡片与详情显示「离线补发」紫标和两个时间 |
| 列表按展厅和语种筛选 | 展厅下拉（4 个展厅）+ 中/English/日本語 分段切换 + 关键词搜索；首页展厅概览可带筛选跳转 |
| 发布后内容进入缓存、下次离线可读 | 发布更新 `content.pub_*`；客户端同步/刷新后写入 IndexedDB 内容缓存，SW 运行时缓存同步更新；离线可打开 |
| 队列超 24 小时未同步首页提醒 | `staleOps` 派生（基于 `createdAt` 与当前时间），首页红色横幅显示条数、最早时间并可直达队列 |
| 双角色 | 登录签发随机 token + sessions 表；路由与 API 双重角色校验（讲解员不能进审核台 API，审核员无编辑入口） |

## 快速开始

环境要求：**Node.js ≥ 22.5.0**（开发机为 Node 26，使用内置 `node:sqlite`，无需安装原生编译工具）；npm 可访问 registry。

```bash
# 1. 安装依赖（根目录 workspaces：server 无依赖，web 为 Solid/Vite/PWA 工具链）
npm install

# 2. 构建前端（产出 web/dist，含 sw.js）
npm run build

# 3. 启动服务（默认 0.0.0.0:3000，同时托管 API 与前端）
npm start
# 浏览器打开 http://localhost:3000
```

首次启动自动建表并播种演示数据（4 展厅、8 点位、中/英/日讲解词、3 个账号，以及预置的离线补发待审单和一条已退回单）。

### 演示账号

| 角色 | 用户名 | 密码 | 说明 |
| --- | --- | --- | --- |
| 讲解员（林晓） | `guide` | `guide123` | 编辑点位与语种；首页可见被退回意见 |
| 讲解员（王悦） | `guide2` | `guide123` | 可用于在另一浏览器/设备制造「两边都改」 |
| 审核员（陈砚） | `reviewer` | `review123` | 审核台发布 / 退回 |

登录页有三个一键填充的演示账号按钮。队列抽屉底部提供两个**演示工具**：注入一条 25 小时前的队列项（验证首页 24h 提醒）、注入一条基于旧版本的冲突改动（点「立即同步」即弹出逐条对比）。

### 开发模式（前端热更新 + API）

```bash
npm run dev          #  concurrently 同时启动 node --watch 服务端(3000) 与 Vite(5173)
# 或分别运行：
npm run dev:server   # node --watch server/src/index.js
npm run dev:web      # vite（/api 代理到 127.0.0.1:3000）
```

开发模式下 PWA SW 默认关闭（`devOptions.enabled=false`）；离线/SW 行为请用 `npm run build && npm start` 的生产模式验证。

### 重置数据库

```bash
npm run db:reset     # 删除 server/data/museum.sqlite*，下次启动重新播种
```

也可用环境变量：`PORT`（端口）、`HOST`（监听地址）、`DB_PATH` / `DB_DIR`（数据库位置）、`WEB_DIST`（前端目录）。

## 离线与冲突的典型验证路径

1. 用 `guide` 登录，系统自动预缓存全部讲解页（点位卡片出现「已离线缓存」）。
2. 打开任意点位 →「编辑中文讲解」→ 修改标题/正文 →「保存并加入队列」。在线时队列立即顺序重放，Toast 提示同步条数，队列记录显示「服务端版本 vN」，顶栏角标消失。
3. 断网（DevTools / 关闭网络 / 平板断 Wi‑Fi）：顶栏出现「离线」胶囊与红色离线条；打开**已访问过**的点位仍可阅读和编辑，保存后条目留在队列，角标累加。
4. 恢复网络：浏览器 `online` 事件触发自动重放（也可点队列「立即同步」）；服务端按 opId 幂等去重、按 seq 顺序应用。
5. 制造冲突：用 `guide2` 在另一浏览器改同一点位并同步；或在 `guide` 的队列抽屉点「注入一条基于旧版本的冲突改动」后同步。冲突弹窗逐条对比，选择保留服务端 / 保留我的 / 手工合并后提交；未解决前条目红色标红。
6. 切到 `reviewer`：审核台可见「离线补发」紫标、原始提交时间（如预置单为 26 小时前）、版本链路与逐行对比；执行发布或填写意见退回。
7. 发布后用 `guide` 刷新/重新进入点位，看到「已发布」；再次断网可读到最新发布内容。
8. 队列中保留超过 24 小时的未同步项时，首页顶部出现红色提醒横幅。

## 目录结构

```
workspace/
├── package.json              # npm workspaces 根（server + web）与脚本
├── scripts/
│   └── smoke-api.mjs         # 服务端 API 全流程冒烟（31 项断言，需先启动服务）
├── server/
│   ├── package.json
│   └── src/
│       ├── index.js          # HTTP 路由、认证、同步重放/冲突/审核 API、静态托管
│       ├── db.js             # node:sqlite 连接、schema、scrypt 密码、种子
│       ├── seed-data.js     # 展厅/点位/三语讲解词/账号种子
│       └── reset.js          # 删库重置
└── web/
    ├── package.json
    ├── vite.config.js        # Solid 插件 + vite-plugin-pwa(injectManifest) + /api 代理
    ├── index.html
    ├── public/icon.svg, icon-maskable.svg
    └── src/
        ├── main.jsx          # Solid 挂载 + virtual:pwa-register
        ├── sw.js             # 自定义 Workbox SW（预缓存 + API NetworkFirst + 导航）
        ├── app.jsx           # Provider + 哈希路由 + 登录/角色守卫
        ├── store.jsx         # 全局状态、IndexedDB 队列、重放引擎、冲突/Toast
        ├── styles.css        # 设计系统与响应式
        ├── lib/
        │   ├── router.js     # 哈希路由
        │   ├── idb.js        # IndexedDB Promise 封装（outbox/contentCache/kv）
        │   ├── api.js        # fetch 客户端 + token + ApiError
        │   ├── data.js       # 网络优先/IDB 兜底数据层 + primeAll 预缓存
        │   ├── diff.js       # LCS 逐行对比
        │   └── format.js     # 时间格式化 / 24h 判定
        ├── components/       # Layout、QueueDrawer、ConflictModal、DiffView、ui、icons
        └── pages/            # Login、Home、Points、PointEdit、Review
```

## HTTP API 摘要（均需 `Authorization: Bearer <token>`，除登录）

- `POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`
- `GET /api/langs`、`GET /api/halls`、`GET /api/points`（含三语标题/摘要/状态）
- `GET /api/content/:pointId/:lang`（草稿 + 已发布快照 + 各语种状态）
- `POST /api/sync/ops` `{ ops: [{ opId, seq, pointId, lang, title, body, baseVersion, clientCreatedAt, offline, resolvesOpId }] }` → `{ results: [{ opId, ok, status, version, conflict, server, duplicate, error }] }`
- `POST /api/sync/resolve-conflict` `{ conflictOpId }`（选择保留服务端时幂等关闭冲突单）
- `GET /api/review/requests?status&source&lang&hallId&q`、`GET /api/review/requests/:id`（审核员）
- `POST /api/review/requests/:id/publish`、`POST /api/review/requests/:id/reject` `{ note }`（审核员，仅最新待审单可操作）
- `GET /api/my/requests`（讲解员）、`GET /api/stats`

## 自动化验证

- 服务端 API 冒烟：`npm start` 后 `node scripts/smoke-api.mjs`（覆盖登录/权限/列表/幂等重放/冲突/合并/保留服务端/发布/退回/离线种子/非法操作，31 项）。
- 浏览器 E2E（Puppeteer + 系统 Chrome，位于工作区外的 `verify/` 目录，不影响交付工程）：覆盖登录、筛选、编辑同步与版本号、24h 首页提醒、冲突弹窗逐字段合并、IndexedDB 终态、SW 注册/控制/缓存、断网重读、审核发布、400px 无横向滚动。

## 设计说明与边界

- 密码使用 Node 内置 `scrypt` 加盐哈希；会话 token 为 32 字节随机 hex，有效期 30 天。演示项目未引入 express/sqlite 第三方包，便于在受限展厅环境离线部署。
- 冲突仲裁采用**乐观版本号**：服务端 `content` 每行维护 `draft_version`；端上操作携带基准版本。版本不一致即冲突，绝不自动后写覆盖。
- 队列是「客户端 outbox + 服务端幂等操作单」双端设计：即使响应丢失导致整批重发，`op_id` 唯一约束保证服务端只生效一次；客户端以 opId 对账结果。
- Service Worker 与 IndexedDB 是两层缓存：SW 缓存 HTTP 响应（App Shell + API），IndexedDB 缓存业务载荷与待发队列；二者均在离线时支撑阅读与编辑。
- 局域网平板访问：服务监听 `0.0.0.0`，启动日志会打印局域网地址（如 `http://<本机IP>:3000`），平板与主机同网段即可打开；首次需允许防火墙放行 Node。
