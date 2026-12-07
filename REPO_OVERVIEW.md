# mori-website 仓库架构与开发概览

> 本文档为 `mori-website`（远方之森个人网站，含博客、原创小说、实用工具集、多人实时桌游与边缘认证/评论/统计后端）的长期架构基准与 AI 开发上下文索引。
> 编码红线与协作流程见 `AGENTS.MD`。

---

## 1. 技术栈、核心依赖与运行方式

### 1.1 前端与构建栈

- **核心框架**：Vue 3.5（`<script setup>`）+ Vite 6 + `vite-ssg` 28（预渲染 SSG + 客户端激活）
- **路由与状态**：Vue Router 4.5、Pinia 3（Setup Store）、`@unhead/vue`（SEO / 结构化数据）、`vue-i18n` 11（`zh-CN` / `en` / `fr` / `si`，按路由组懒加载）
- **样式与 UI**：Tailwind CSS 4（`@tailwindcss/vite`）+ DaisyUI 5 + `@tailwindcss/typography` + RemixIcon + `@fontsource/*`
- **内容与搜索**：`markdown-it` + 15+ 扩展插件（`highlight.js`、`@mdit/plugin-mathjax`、Mermaid、对话/朋友圈/警告块/段落评论/WikiLink）、`isomorphic-dompurify`、`photoswipe`、`html-to-image`、`pagefind`（公开站内搜索 + 受鉴权小说私域搜索双索引）
- **本地工具库**：
  - 图片转换：`@jsquash/{avif,jpeg,oxipng}`、`wasm-webp`、`@nktkas/bmp`、`gifenc`、`gifuct-js`、`@zip.js/zip.js`（Web Worker 执行）
  - 僧伽罗字体与文档转换：`pdfjs-dist`、`@zip.js/zip.js` + 自研编码/PDF/DOCX/PPTX 排版引擎
- **包管理与运行时**：`pnpm@12.3.4`、Node `^24.15.0 || >=26.0.0`

### 1.2 边缘后端与存储栈（Cloudflare Workers）

| 部署配置                   | Worker 名称    | 入口文件                | 核心职责与绑定                                                                                                                                                                                                         |
| -------------------------- | -------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wrangler.jsonc`           | `mori-website` | `workers/website.js`    | 站点静态资源（`dist/`）+ 同源网关代理（`/api/*`、`/auth/*`）+ 小说鉴权读取（R2 `NOVEL_VAULT`）+ 评论目标解析                                                                                                           |
| `wrangler.api.jsonc`       | `mori-api`     | `workers/api-entry.js`  | 公告/更新日志/站点配置（KV、`AdminInternal` RPC）、公开媒体（R2 `MEDIA_BUCKET` `slides/` + `avatars/` 前缀与 `/api/media/*` 边缘缓存、后台与用户头像上传/清理）、访问/阅读统计（D1 `ANALYTICS_DB` + Cron）、GitHub 公开资源与评论（RPC `CommentsInternal` + 限流）、多人桌游房间（Durable Object `GameRoom` + SQLite）、Pixabay 代理 |
| `wrangler.auth.jsonc`      | `mori-auth`    | `workers/auth/index.js` | 独立认证中心 `auth.komori.cc`（`.output/auth/` 独立 SPA + `nodejs_compat`）；支持本站邮箱密码（`scrypt`）、Passkey（WebAuthn `rpID: komori.cc`）、可插拔发信层与统一第三方 OAuth/OIDC 接入（GitHub、Google、Discord、Apple、Microsoft、QQ、微信按运行时 Secret 自动启用）、浏览器多账号会话池（最多 5 个账号）与账号选择器、老用户渐进完善、D1 `AUTH_DB`（`users`/`identities`/`passkeys`/`auth_challenges`/`sessions`），向站点与 API 暴露 `SiteAuth` / `AdminAuth` / `CommentAuth` RPC |
| `wrangler.content.jsonc`   | `mori-content` | `workers/content.js`    | 遗留 `raw.komori.cc` 公开静态内容分发（`.output/content/`）                                                                                                                                                            |
| `wrangler.games-dev.jsonc` | `games-local`  | `workers/api.js`        | 本地独立调试游戏 Durable Object（端口 `8787`）                                                                                                                                                                         |

### 1.3 统一开发、构建、检查与发版入口

所有人工操作统一经 `pnpm menu`（`scripts/menu.mjs`）触发，底层共用 `scripts/run.mjs` 非交互脚本（CI/CD 直接调用 `scripts/run.mjs` 或底层脚本）：

```bash
pnpm menu                     # 交互式总菜单（人工统一入口）
pnpm dev                      # 本地联调（并发启动 Vite 5173 + 多 Worker Wrangler 8789）
pnpm dev:seed                 # 刷新隔离的本地 D1/KV/Mock/小说测试数据
pnpm dev games                # 单独启动本地游戏 DO 服务（8787）
pnpm build:smart              # 智能增量/全量构建（支持 --dry-run / --profile / --full）
pnpm build                    # 全量构建站点（dist/）与内容包（.output/content/）
pnpm preview                  # 预览构建产物
pnpm check <target>           # 运行专项自动化校验（34 个脚本，位于 scripts/checks/）
pnpm generate <target>        # 生成路由/索引/RSS/Sitemap/许可证/字体/词库
pnpm release ...              # 管理更新日志草稿、公告发布与正式发版校验
```

---

## 2. 项目目录树与各层职责边界

```text
mori-website/
├── auth.html / index.html / vite.auth.config.js / vite.config.js / vite.dev.config.js / wrangler*.jsonc
├── AGENTS.MD / REPO_OVERVIEW.md
├── migrations/                 # D1 SQL 迁移脚本（analytics/、auth/）
├── assets/home-slides/         # 默认首页轮播原图源（不随 dist 打包，经 sync-media.mjs 转 WebP 同步至 R2 MEDIA_BUCKET）
├── changelog/releases/         # 版本更新日志 Markdown 源（推送有效草稿至 main 自动触发发版）
├── mock/article/               # 本地开发用博客 Mock 文章与多语言样本
├── shared/                     # 跨前端(src/)、Workers(workers/)、脚本(scripts/)共享契约与游戏纯引擎
│   ├── admin.js / auth-providers.js / password.js / media.js / roles.js / users.js / site-config.js / announcements.js / changelog.js / comment-attachments.js / discussions.js / novel-release.js / test-preview.js
│   └── games/{identity.js, messages.js, avalon/*, fogport/*}
├── workers/                    # Cloudflare Workers 边缘后端
│   ├── website.js / novel.js   # 站点主网关与 R2 小说内容分发
│   ├── api-entry.js / api.js   # API 入口（RPC + 公共 REST 路由 + DO 导出）
│   ├── api/                    # 公共与用户 API 业务模块（announcements、changelog、analytics、hero、site-config、media、avatar）
│   ├── admin/                  # 站点管理边缘模块（gateway、AdminInternal RPC、AdminContent DO 及各域处理器）
│   ├── lib/                    # Worker 公共基础库（http、cors、crypto、kv-json）
│   ├── auth/                   # 独立认证中心（密码 scrypt、可插拔发信、Passkey WebAuthn、一等账号 API、OAuth 登录/绑定、Session、Account Security、RPC）
│   ├── github/                 # GitHub App JWT、GraphQL 评论、附件直传、SWR 缓存
│   ├── games/                  # 通用房间网关、GameRoom DO、房间状态机、游戏注册表
│   ├── avalon/ & fogport/      # 各游戏服务端规则适配器（avalon 拆分为 rules/config/engine/view）
│   └── dev/                    # 本地联调用多 Worker 包装与内存/KV Mock
├── scripts/                    # 工程化脚本体系
│   ├── menu.mjs / run.mjs      # 交互菜单与统一命令分发器
│   ├── build/                  # 智能构建、内容拉取、图片变体、SSG 预渲染、Pagefind、RSS/Sitemap、部署校验
│   ├── dev/ & preview/         # 本地多 Worker 配置生成、种子数据与测试环境部署
│   ├── release/                # 更新日志/公告 CLI、正式发版与测试环境初始化
│   ├── checks/                 # 34 个专项端到端/单元/性能/安全校验脚本
│   └── lib/ & sinhala/         # 公共脚本库与僧伽罗字体/词库生成工具
└── src/                        # Vue 3 前端应用
    ├── main.js / App.vue       # ViteSSG 引导入口与全站布局（Head/SEO 元数据见 composables/layout/useSiteHead.js）
    ├── router/                 # 路由表、SSG 元数据注入、构建数据读取（含 dev 专属 test-routes）
    ├── i18n/                   # 按路由组懒加载的 vue-i18n 服务与 4 语言文案（zh-CN/en/fr/si）
    ├── stores/                 # Pinia 全局状态（统一采用 kebab-case）
    ├── services/               # 数据请求与内容获取层（http、api-*、novel-release、search-*）
    ├── composables/            # 组合式逻辑（按 account/admin/auth/blog/games/home/layout/markdown/novel/reader/storage/tools 分域）
    ├── constants/              # 站点常量、静态配置与导航表
    ├── games/                  # 游戏目录注册、音频与前端展示映射
    ├── utils/                  # 纯函数与底层引擎（account/、auth/、dom/、canvas/、games/、markdown/、reader/、sinhala/、blog/、novel/、image/、images/、layout/、ssg/）
    ├── workers/                # 浏览器端 Web Workers（图片编解码、Markdown 自定义样式编译）
    ├── views/                  # 路由页面层（Home、Account/*、Admin/*、Blog/*、Novel/*、Tools/*、Games/*、Projects/Kaiming、Test/* 等）
    ├── components/             # 组件层（按业务域与通用层 display/feedback/interaction/layout/markdown 组织）
    └── assets/                 # 全局 CSS（Tailwind/DaisyUI 主题、Markdown 排版、阅读器样式、字体）
```

### 各层职责边界约定

1. **`shared/`**：放置前端、Workers、构建脚本**共同依赖**的协议常量、数据校验契约与纯规则引擎（如 `shared/games/fogport/engine.js`），严禁依赖浏览器 DOM 或 Node 专属 API。
2. **`workers/`**：负责鉴权边界、外部第三方代理、KV/D1/R2/DO 读写与限流；边缘入口统一做输入校验与异常结构化日志，不吞异常。
3. **`src/services/`**：负责与边缘 API、R2/静态资源和 Pagefind 通信，返回标准化领域数据；不直接操作 UI（Toast/DOM/Router），不反向依赖 `src/composables/`。
4. **`src/stores/`**：仅承载跨路由共享状态与持久化偏好；**禁止在 `computed()` 内修改状态**，禁止直接操纵 DOM 或手写 `window.location` 路由解析。
5. **`src/composables/`**：承载带 Vue 响应式/生命周期的交互逻辑；仅在真正跨业务复用时放入根目录，业务专属逻辑保留在对应子目录。
6. **`src/utils/`**：纯函数、DOM/Canvas/排版/编码算法引擎，保持可独立单测。
7. **`src/views/` 与 `src/components/`**：视图编排与 UI 展示；通用组件严禁硬编码特定业务；展示组件不直接发起业务请求或修改全局 DOM/多 Store 状态。

---

## 3. 核心数据流、状态管理与关键业务链路

### 3.1 总体请求与渲染拓扑

```mermaid
flowchart LR
  Browser["浏览器 (Vue 3 + Pinia)"] -->|静态页 & 同源 /api /auth| WebWorker["mori-website Worker (workers/website.js)"]
  WebWorker -->|静态 HTML/JS/CSS| Assets["dist/ (ViteSSG 预渲染)"]
  WebWorker -->|RPC: SiteAuth / AdminAuth| AuthWorker["mori-auth Worker (auth.komori.cc)"]
  AuthWorker --> AuthDB["D1 AUTH_DB"]
  AuthWorker --> GitHubOAuth["GitHub OAuth / GraphQL"]
  WebWorker -->|已鉴权 /api/novel/*| R2["R2 NOVEL_VAULT"]
  WebWorker -->|Proxy & RPC: CommentsInternal / AdminInternal| ApiWorker["mori-api Worker (workers/api-entry.js)"]
  ApiWorker --> KV["KV (公告 / 站点配置 / 更新日志 / 限流)"]
  ApiWorker --> MediaR2["R2 MEDIA_BUCKET (轮播图片与用户头像 + 边缘缓存)"]
  ApiWorker --> AdminDO["Durable Object: AdminContent (公告与站点配置写入)"]
  ApiWorker --> AnalyticsDB["D1 ANALYTICS_DB"]
  ApiWorker --> GameDO["Durable Object: GameRoom (SQLite + WS)"]
  ApiWorker --> GitHubAPI["GitHub REST/GraphQL & Attachments"]
```

### 3.2 关键业务链路

1. **SSG 预渲染与客户端激活（Hydration）**
   - `scripts/build/smart.mjs` 拉取外部私有内容源（`mori-notes` 博客、`mori-novels` 小说）→ 生成 `src/router/*.generated.js` 索引与响应图清单 → `prerender.mjs` 通过 `ViteSSG` 渲染静态 HTML，并将当前页正文写入 `initialState`（`src/utils/ssg/page-data.js`）。
   - 浏览器加载后，`src/main.js` 通过 `installPageData` 消费首屏数据，按路由 `meta.localeGroups` 懒加载 `vue-i18n` 文案包；`useHydratedStorage` 延迟持久化监听至 `onMounted`，避免 SSR 默认值覆盖用户 `localStorage`。
2. **统一认证、账户中心与小说私域访问（Mori Auth）**
   - 前端单例 `useMoriAuth`（`moriSession`）管理会话状态与跨标签页 `storage` 同步。
   - `/auth/login` 与 `/auth/register` → `mori-website` 生成 PKCE `flow` Cookie 并跳转 `auth.komori.cc`（本地开发由 Vite HMR 挂载于 `/auth-center/*`）→ 支持邮箱+密码、Passkey（WebAuthn Conditional UI）、第三方一键登录与 `/complete` 分步引导 → 签发一次性 `grant` → `/auth/complete` 经 `MORI_AUTH.redeem` 写入同源 HttpOnly 会话 Cookie；`/auth/link/:provider` 校验登录态后经一次性 `oauth_link` 意图绑定第三方账号。
   - `workers/auth/oauth-onboarding.js` 将首次第三方授权暂存于浏览器 Cookie 绑定的 D1 challenge 中。用户可验证已有账号后关联，或在提交用户名时创建账号和分配 UID。第三方邮箱用于预填，须通过本站验证码才能成为已验证的登录邮箱。绑定结果随续跳传给主站或认证中心，复用全站通知。历史账号仅在缺少用户名时进入补齐流程。
   - 评论区（`Thread.vue` / `workers/github/comments.js`）保持原生 GitHub Discussions 架构不侵入；评论写入与附件上传要求已验证登录邮箱并绑定 GitHub，缺少绑定时暂存草稿并弹窗引导，绑定 GitHub 后自动跳回原锚点。
   - `/account`（`preferences` / `privacy` / `security` 共 4 分区，共用 `dist/account.html` 私有 `noindex` 壳子）采用原生 DaisyUI 5 组件架构；`/account` 专注公开资料、头像裁剪上传与同步；`/account/security` 集中管理登录邮箱与验证、登录密码（须先验证邮箱）、Passkey 通行密钥、7 平台第三方关联账号（解绑最后一个第三方身份前须验证邮箱，并保留至少一种可用登录方式）、活跃设备、近期登录记录与自助注销（站长 `is_owner` 持久化受保护）。
   - 全站 Cookie 与本地存储偏好收口于 `src/stores/cookie-consent.js`（`mori:cookie-consent`），首次访问展示底部轻量确认条、页脚与 `/account/privacy` 共用 `CookieConsentModal`；匿名统计（`src/stores/analytics.js`）严格实行 Opt-in，未同意或关闭时不写 `ANALYTICS_SESSION_V1` 且不上报写入事件。
   - `/api/novel/*` 经 `mori-website` 校验 `canReadNovel` 后从 R2 `NOVEL_VAULT` 按内容哈希对象分发章节与受保护搜索索引（`pagefind-novel`）。
3. **站点管理**
   - `/admin` 与 7 个子路由（`announcements` / `site-config` / `comments` / `users` / `analytics` / `system` / `audit`）共用 `dist/admin.html`，各子页面位于 `src/views/admin/`。用户权限按 `shared/roles.js` 分为四级（`user` / `member` / `admin` / `owner`），站点 Worker 经 `workers/admin/gateway.js` 按路由能力矩阵校验同源写入与会话角色（`site-config` / `system` 仅限站长 `owner`，其 GitHub 数字 ID 由 `MORI_ADMIN_GITHUB_IDS` 锁定），并通过专用 RPC 分发 `/api/admin/*`。后台要求已验证登录邮箱，仅未配置邮件服务时豁免主站长。
   - `AdminAuth` 读写 `AUTH_DB`，负责用户专属 UID（`1` 预留给主站长、`2–50` 预留给站长手动分配、`51+` 新用户自动递增，老用户保留待站长指定）与站内用户资料字段（`username`/`nickname`/`email`/`bio`/`website`/`location`/`locale`/`avatar_source`/`profile_meta`/`admin_note` 等，内部主键 `users.id` 与 `identities.login` 保持不变）、用户分级管理（新用户默认角色策略 `auth_settings`、按层级约束单条与批量角色/状态/会话操作、右侧抽屉统一承载资料/预留号池/单设备会话管理）与操作审计日志（`admin_audit_logs`，所有后台写操作与页内评论管理自动留痕）。
   - `AdminInternal`（`workers/admin/internal.js`）再校验会话与能力：公告（含批量置顶/下线/删除）和站点配置（含顶部横幅、主页近况、微信展示与工具/桌游模块开关及维护提示）经 `AdminContent`（`workers/admin/content.js`）串行处理版本冲突与最近 20 条快照；评论治理以表格聚合博客与小说讨论（本地模式读 `LOCAL_COMMENTS`，线上走 GitHub App GraphQL）支持批量锁定与单条折叠；系统运维聚合运行版本、KV/D1/R2 绑定健康度、GitHub API 配额与运维清理动作；访问统计支持全目录检索、按小说卷汇总与 CSV 导出。
   - 公开端点从 KV 读取。配置优先使用 `SITE_CONFIG_KV`，未配置独立绑定时使用 `ANNOUNCEMENTS_KV` 内的独立键。管理路由使用单按钮抽屉侧栏与粘性顶栏，表格批量操作统一复用 `useBatchSelection` 与置底粘性 `BatchBar`（`src/components/admin/BatchBar.vue`），挂载后拉取 `/api/site-config` 并应用公开配置（SSG 使用静态默认值）。
4. **博客与小说阅读链路**
   - 博客：`Blog.vue` 协调 `ArticleList` / `ArticleReader`，支持多语言版本切换、WikiLink 解析、`usePosTracker` 段落级阅读进度恢复、划词菜单（`ContextMenu`）与 Canvas 分享卡片（`create-reader-share-card.js` 编排 `share-{text-layout,font-embed,canvas-assets,block-layout,block-renderers}.js` 与 `share-snapshot.js`）。
   - 小说：`Novel.vue` 经 `ReadingGate` 鉴权守卫后进入 `NovelDetail` / `NovelReader`；桌面端走 `Renderer`，移动端支持 CSS 分栏分页模式（`PagedReader`，配合 `usePagedGeometry`、`align-mobile-baselines.js`、`measure-mobile-pages.js` 与 `mobile-reader-events.js` 事件契约）与滚动模式（`ScrollReader`）。
   - 评论：`Thread.vue` 请求 `/api/comments` → `mori-website` 校验 `site-data/discussion-targets.json` 白名单 → `mori-api#CommentsInternal` 代理 GitHub Discussions 读写与附件直传。
5. **多人实时桌游链路（Avalon / Fogport）**
   - 客户端 `useGameRoom` 经同源 `/api/games/rooms` 建房、加入、大厅切换身份（`/profile`）与获取短期 `ticket`，建立 WebSocket 连接至对应 `GameRoom` Durable Object；实名与匿名身份由 `shared/games/identity.js` 与 `workers/games/gateway.js` 经 `MORI_AUTH` 服务端权威校验（前台 `roomView` 剥离账号溯源字段，管理后台 `adminRoomView` 保留已登录玩家溯源信息并禁止同账号同房多开）。
   - `GameRoom` 将房间状态持久化到 DO 内置 SQLite，通过 `workers/games/state.js` 与游戏适配器（`avalon/rules.js` 或 `shared/games/fogport/engine.js`）推进状态机，并向每位玩家广播个性化脱敏视角（`roomView`）。
6. **自动发版链路**
   - 通过 `pnpm menu` 撰写 `changelog/releases/X.Y.Z.md` 草稿并推送 `main` → `.github/workflows/release.yml` 自动定稿版本号、合并 `production` 并打 Tag → Cloudflare Workers Builds 执行 `scripts/build/version.mjs` 增量构建、发布小说版本、灰度校验 `mori-website` 并同步 `CHANGELOG_KV`。

---

## 4. 架构演进状态与后续观察项

基线架构重构（Phase 0 ~ Phase 4 共 18 个任务单元）已全部完成，以下总结当前已确立的统一设施与后续演进观察点。

### 4.1 已确立的统一设施（开发时优先复用）

- **共享契约（`shared/`）**：`shared/changelog.js`、`shared/announcements.js`、`shared/roles.js`、`shared/users.js`、`shared/admin.js`、`shared/discussions.js`、`shared/comment-attachments.js`、`shared/novel-release.js`、`shared/games/*` 为前后端与脚本的唯一数据源。
- **前端基础服务**：HTTP 请求统一复用 `src/services/http.js`（`fetchJson` / `HttpError` / `normalizeEndpoint`）；资源清单加载复用 `src/utils/images/create-manifest-registry.js`；客户端持久化偏好统一通过 `src/composables/storage/useHydratedStorage.js`；`src/stores/` 全部使用 `kebab-case`。
- **通用控件与阅读/游戏底座**：`FontSelect.vue` 已脱离僧伽罗业务、`RemixIconPicker.vue` 已沉淀至 `src/components/interaction/controls/` 供图片编辑器与后台配置共用、`Room.vue` 通过 `catalog.js` 的 `fullscreenPhases` 驱动全屏阶段、`CatalogCard.vue` 已收敛至 9 个 Props、弹窗历史栈显式收口于 `src/utils/layout/modal-history.js`、移动端阅读器事件收口于 `src/utils/reader/mobile-reader-events.js`。
- **边缘 Workers 与脚本**：`workers/api.js` 已按域拆分为 `workers/api/*` 与 `workers/lib/*`；`workers/avalon/` 已拆分为 `config/engine/view/rules`；`scripts/lib/{worker-config,release-utils,build-environment}.mjs` 为脚本公共设施，本地联调配置自动读取 `wrangler.api.jsonc`。

### 4.2 后续迭代观察项（当前状态健康，触及时渐进收敛）

- **高交互文件体量**：部分复杂页面/核心协调器仍在 600~880 行区间（如 `ArticleList.vue`、`Thread.vue`、`ArticleReader.vue`、`Room.vue`、`usePosTracker.js`、`NovelReader.vue`、`SinhalaFontConverter.vue`、`PagedReader.vue`、`SiteSearch.vue`、`Renderer.vue`），后续新增独立职责时按 `AGENTS.MD` 红线优先拆分。
- **高 Props 通用组件**：`Tooltip.vue`（15）、`ContentPage.vue`（14）、`Renderer.vue`（13）、`Popover.vue`（11）、`ActionMenu.vue`（11）超过 10 个 Props，后续演进时可按需收口为配置对象或插槽。
- **文档级 `CustomEvent`**：`paragraph-comment-metadata`、`paragraph-comment-open`、`global-search-result-opened` 仍通过 `document.dispatchEvent` 传递，后续改造评论或搜索时可参照 `mobile-reader-events.js` 显式收敛为事件契约模块。
