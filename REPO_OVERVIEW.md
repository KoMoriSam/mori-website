# mori-website 仓库架构与开发概览

> 本文档为 `mori-website`（远方之森个人网站，含博客、原创小说、实用工具集、多人实时桌游与边缘认证/评论/统计后端）的长期架构基准与 AI 开发上下文索引。
> 编码红线与协作流程见 `AGENTS.MD`。

---

## 1. 技术栈、核心依赖与运行方式

### 1.1 前端与构建栈

- **核心框架**：Vue 3.5（`<script setup>`）+ Vite 6 + `vite-ssg` 28（预渲染 SSG + 客户端激活）
- **路由与状态**：Vue Router 4.5、Pinia 3（Setup Store）、`@unhead/vue`（SEO / 结构化数据）、`vue-i18n` 11（`zh-CN` / `en` / `fr` / `si`，按路由组懒加载）
- **样式与 UI**：Tailwind CSS 4（`@tailwindcss/vite`）+ DaisyUI 5 + `@tailwindcss/typography` + RemixIcon + `@fontsource/*`
- **内容与搜索**：`markdown-it` + 15+ 扩展插件（`highlight.js`、`@mdit/plugin-mathjax`、Mermaid、对话/朋友圈/警告块/段落评论/WikiLink）、CodeMirror 6（`@codemirror/*`，按需懒加载统一编辑器 `Editor.vue`）、`isomorphic-dompurify`、`photoswipe`、`html-to-image`、`pagefind`（公开站内搜索 + 受鉴权小说私域搜索双索引）
- **本地工具库**：
  - 图片转换：`@jsquash/{avif,jpeg,oxipng}`、`wasm-webp`、`@nktkas/bmp`、`gifenc`、`gifuct-js`、`@zip.js/zip.js`（Web Worker 执行）
  - 僧伽罗字体与文档转换：`pdfjs-dist`、`@zip.js/zip.js` + 自研编码/PDF/DOCX/PPTX 排版引擎
- **包管理与运行时**：`pnpm@12.3.4`、Node `^24.15.0 || >=26.0.0`

### 1.2 边缘后端与存储栈（Cloudflare Workers）

| 部署配置                   | Worker 名称    | 入口文件                  | 核心职责与绑定                                                                                                                                                                                                         |
| -------------------------- | -------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wrangler.jsonc`           | `mori-website` | `workers/website/index.js` | 站点静态资源（`dist/`）+ 同源网关代理（`/api/*`、`/auth/*`、`/api/admin/*`）+ 小说鉴权读取（R2 `NOVEL_VAULT`）+ 评论目标解析                                                                                             |
| `wrangler.api.jsonc`       | `mori-api`     | `workers/api/index.js`     | 公告/更新日志/站点配置（KV、`AdminInternal` RPC、`AdminContent` DO）、公开媒体（R2 `MEDIA_BUCKET` `slides/` + `avatars/` 与 `/api/media/*` 边缘缓存）、访问/阅读统计（D1 `ANALYTICS_DB` + Cron）、GitHub 公开资源与评论（RPC `CommentsInternal` + 限流）、多人桌游房间（Durable Object `GameRoom` + SQLite）、Pixabay 代理 |
| `wrangler.auth.jsonc`      | `mori-auth`    | `workers/auth/index.js`    | 独立认证中心 `auth.komori.cc`（`.output/auth/` 独立 SPA + `nodejs_compat`）；支持本站邮箱密码（`scrypt`）、Passkey（WebAuthn `rpID: komori.cc`）、可插拔发信层与统一第三方 OAuth/OIDC 接入（GitHub、Google、Discord、Apple、Microsoft、QQ、微信按运行时 Secret 自动启用）、浏览器多账号会话池（最多 5 个账号）与账号选择器、老用户渐进完善、D1 `AUTH_DB`（`users`/`identities`/`passkeys`/`auth_challenges`/`sessions`），向站点与 API 暴露 `SiteAuth` / `AdminAuth` / `CommentAuth` RPC |
| `wrangler.content.jsonc`   | `mori-content` | `workers/content/index.js` | 遗留 `raw.komori.cc` 公开静态内容分发（`.output/content/`）                                                                                                                                                            |
| `wrangler.games-dev.jsonc` | `games-local`  | `workers/api/router.js`    | 本地独立调试游戏 Durable Object（端口 `8787`）                                                                                                                                                                         |

### 1.3 统一开发、构建、检查与发版入口

所有人工操作统一经 `pnpm menu`（`scripts/menu.mjs`）触发，菜单及 `scripts/run.mjs` 非交互入口共用 `scripts/lib/task-registry.mjs` 的任务定义与执行计划，`task-runner.mjs` 负责阶段执行及结果反馈，`project-state.mjs` 读取 Git、构建和部署状态。CI/CD 直接调用非交互入口或现有底层脚本：

```bash
pnpm menu                     # 交互式总菜单（人工统一入口）
pnpm dev                      # 本地联调（并发启动 Vite 5173 + 多 Worker Wrangler 8789）
pnpm dev:seed                 # 刷新隔离的本地 D1/KV/Mock/小说测试数据
pnpm dev games                # 单独启动本地游戏 DO 服务（8787）
pnpm build:smart              # 智能增量/全量构建（支持 --dry-run / --profile / --full）
pnpm build                    # 全量构建站点（dist/）与内容包（.output/content/）
pnpm preview                  # 本地多 Worker 预览构建产物（dist/ + 完整认证与 API）
pnpm check:structure          # 静态架构门禁（eslint 目录白名单/模块边界 + dependency-cruiser + knip）
pnpm check <target>           # 运行专项自动化校验（位于 scripts/checks/ 及 structure/changelog）
pnpm generate <target>        # 生成路由/索引/RSS/Sitemap/许可证/字体/词库
pnpm release ...              # 管理更新日志草稿、公告发布与正式发版校验
```

---

## 2. 项目目录树与各层职责边界

```text
mori-website/
├── auth.html / index.html / vite*.config.js / wrangler*.jsonc
├── eslint.config.mjs / projectStructure.json / .dependency-cruiser.cjs / knip.json
├── AGENTS.md / REPO_OVERVIEW.md
├── migrations/                 # D1 SQL 迁移脚本（analytics/、auth/）
├── assets/home-slides/         # 默认首页轮播原图源（不随 dist 打包，经 sync-media.mjs 转 WebP 同步至 R2 MEDIA_BUCKET）
├── changelog/releases/         # 版本更新日志 Markdown 源（推送有效草稿至 main 自动触发发版）
├── mock/article/               # 本地开发用博客 Mock 文章与多语言样本
├── shared/                     # 跨前端(src/)、Workers(workers/)、脚本(scripts/)共享契约与游戏纯引擎
│   ├── admin.js / auth-providers.js / password.js / media.js / roles.js / users.js / site-config.js / announcements.js / changelog.js / comment-attachments.js / discussions.js / novel-release.js / test-preview.js
│   └── games/{identity.js, messages.js, avalon/*, fogport/*}
├── workers/                    # Cloudflare Workers 边缘后端（按部署单元隔离，严禁跨 Worker 横向引用）
│   ├── lib/                    # 跨 Worker 共享底层库（auth-http、avatar-storage、cors、crypto、github-cache、github-client、http、kv-json）
│   ├── website/                # 站点主网关（index、admin-gateway、novel R2 内容分发）
│   ├── api/                    # 统一业务 API Worker（index、router 及按真实业务域划分的子目录）
│   │   ├── admin/              # 后台聚合 RPC（internal、content DO、system）
│   │   ├── analytics/          # 访问/阅读统计（analytics、admin）
│   │   ├── announcements/      # 站点公告（announcements、admin）
│   │   ├── comments/           # 原生评论与附件（comments、attachments、moderation、discussions、env、installation、admin）
│   │   ├── games/              # 多人桌游房间 DO、网关、状态机与规则适配器（含 avalon/*、fogport-rules）
│   │   ├── media/              # 公开媒体与头像存储（media、avatar、hero、admin）
│   │   ├── showcase/           # GitHub 公开展示资料与项目统计（profile、repository、resource）
│   │   └── site/               # 站点配置与更新日志（site-config、changelog）
│   ├── auth/                   # 独立认证中心 Worker（密码 scrypt、发信、Passkey WebAuthn、OAuth、Session、UID、RPC）
│   ├── content/                # 遗留 raw.komori.cc 公开静态内容分发 Worker（index）
│   └── dev/                    # 本地联调用多 Worker 包装与内存/KV Mock（website、api、auth、comment-attachments）
├── scripts/                    # 工程化脚本体系
│   ├── menu.mjs / run.mjs      # 交互菜单与统一命令分发器
│   ├── build/                  # 智能构建、内容拉取、图片变体、SSG 预渲染、Pagefind、RSS/Sitemap、部署校验
│   ├── dev/ & preview/         # 本地多 Worker 配置生成、种子数据、构建预览与测试环境部署
│   ├── release/                # 更新日志/公告 CLI、正式发版与测试环境初始化
│   ├── checks/                 # 专项端到端/单元/性能/安全校验脚本
│   └── lib/ & sinhala/         # 公共脚本库与僧伽罗字体/词库生成工具
└── src/                        # Vue 3 前端应用（核心底座 + 通用 UI + 应用外壳 + 业务自包含）
    ├── main.js / App.vue       # ViteSSG 引导入口与根挂载容器
    ├── assets/                 # 全局基础样式与多语种字体文件
    ├── router/                 # 路由表、SSG 路由元数据、构建数据读取（含 dev 专属 test-routes）
    ├── i18n/                   # 按路由组懒加载的 vue-i18n 服务与 4 语言文案（zh-CN/en/fr/si）
    ├── core/                   # 无业务语义的前端基础底座（constants/、utils/、api/、media/、stores/、composables/）
    ├── ui/                     # 纯领域无关通用 UI 组件库（controls/、display/、feedback/、navigation/、overlay/）
    ├── shell/                  # 仅由 App.vue 挂载的顶层应用外壳（NavBar、SiteBanner、AccountControl、CookieConsent*、useSiteHead）
    ├── features/               # 业务自包含目录（含本域 views、components、composables、styles、API、状态、工具与 Web Worker）
    │   └── {account, admin, announcements, auth, blog, comments, games, home, kaiming, legal, markdown, novel, playground, reader, search, site, tools}/
    └── auth-center/            # 独立认证中心 SPA（除 features/auth/ 外与主站隔离）
```

### 各层职责边界约定

1. **`shared/`**：放置前端、Workers、构建脚本**共同依赖**的协议常量、数据校验契约与纯规则引擎（如 `shared/games/fogport/engine.js`），严禁反向依赖 `src/`、`workers/` 或 `scripts/`。
2. **`workers/`**：按部署单元严格隔离，跨 Worker 共享代码必须下沉至 `workers/lib/` 或 `shared/`；边缘入口统一做输入校验与异常结构化日志，不吞异常。
3. **`src/core/`**：纯基础设施层（`constants` → `utils` → `api` → `media` → `stores` → `composables`），严禁反向依赖 `src/features/` 或 `src/shell/`。
4. **`src/ui/`**：纯领域无关通用组件库，严禁依赖任何业务域 `src/features/` 或 `src/shell/`。
5. **`src/shell/`**：仅由 `src/App.vue` 挂载的全站顶层外壳，严禁被任何业务域反向依赖。
6. **`src/features/<domain>/`**：每个业务域自包含本域页面、组件、样式、API、状态、工具与 Web Worker；跨业务域依赖必须显式声明于 `eslint.config.mjs` 的无环依赖图（DAG）。
7. **静态门禁强制校验**：`pnpm check:structure` 串联 `eslint`（`project-structure` 白名单 + `boundaries` 边界）、`dependency-cruiser`（零循环依赖 + 跨端/Worker 隔离）与 `knip`（零死文件/死导出/冗余依赖）。

---

## 3. 核心数据流、状态管理与关键业务链路

### 3.1 总体请求与渲染拓扑

```mermaid
flowchart LR
  Browser["浏览器 (Vue 3 + Pinia)"] -->|静态页 & 同源 /api /auth| WebWorker["mori-website Worker (workers/website/index.js)"]
  WebWorker -->|静态 HTML/JS/CSS| Assets["dist/ (ViteSSG 预渲染)"]
  WebWorker -->|RPC: SiteAuth / AdminAuth| AuthWorker["mori-auth Worker (auth.komori.cc)"]
  AuthWorker --> AuthDB["D1 AUTH_DB"]
  AuthWorker --> GitHubOAuth["GitHub OAuth / GraphQL"]
  WebWorker -->|已鉴权 /api/novel/*| R2["R2 NOVEL_VAULT"]
  WebWorker -->|Proxy & RPC: CommentsInternal / AdminInternal| ApiWorker["mori-api Worker (workers/api/index.js)"]
  ApiWorker --> KV["KV (公告 / 站点配置 / 更新日志 / 限流)"]
  ApiWorker --> MediaR2["R2 MEDIA_BUCKET (轮播图片与用户头像 + 边缘缓存)"]
  ApiWorker --> AdminDO["Durable Object: AdminContent (公告与站点配置写入)"]
  ApiWorker --> AnalyticsDB["D1 ANALYTICS_DB"]
  ApiWorker --> GameDO["Durable Object: GameRoom (SQLite + WS)"]
  ApiWorker --> GitHubAPI["GitHub REST/GraphQL & Attachments"]
```

### 3.2 关键业务链路

1. **SSG 预渲染与客户端激活（Hydration）**
   - `scripts/build/smart.mjs` 拉取外部私有内容源（`mori-notes` 博客、`mori-novels` 小说）→ `static-assets.mjs` 生成纯 SVG Mask 图标基础样式 `remixicon.generated.css` 与后台/动态图标兜底的全量 SVG 样式 `remixicon-full.generated.css`（全站彻底摆脱 `remixicon.woff2` 字体文件；开发与构建期均由 `scripts/lib/vite-remixicon-svg.mjs` 读取官方 `remixicon/icons/*.svg` 按模块自动拆分注入虚拟 SVG Mask CSS，且自动展开 `ri-*` 动态 `-line`/`-fill` 前缀）→ 生成 `src/router/*.generated.js` 索引与响应图清单 → `prerender.mjs` 通过 `ViteSSG` 渲染静态 HTML，写入内容哈希版 `site-data/{articles,images}-<hash>.json`（同时保留无哈希别名供增量快照使用），将 `siteData` 哈希名与当前页 `pageImages`/`pageArticles` 随 `pageData` 注入 `initialState`，按路由为 `zh-CN` 语言分包注入 `<link rel="modulepreload">`、为博客路由注入 `<link rel="preload" as="fetch">`、为含僧伽罗传统字体类的静态文章直连 `sinhala-converter-*.css`、为手写原始 HTML 图标按需内联 `<style data-page-icons>`、并以非阻塞 `media="print"` 注入 `core-fonts`（认证中心同步注入）与按需外链字体；`vite.config.js` 在 `<head>` 同步注入极小水合前交互桥（`src/core/utils/dom/hydration-bridge.js`），在入口 JS 尚未就绪时为顶栏/标记按钮提供顶部细进度条与点击态反馈，并在 `App.vue` 挂载后自动重放。
   - 浏览器加载后，`src/main.js` 同步消费 `pageImages`/`pageArticles` 与 `installPageData`，非博客首屏激活前零外部 JSON 请求（全量文章索引与响应图清单改为路由按需/空闲懒加载），按路由 `meta.localeGroups` 懒加载 `vue-i18n` 文案包；`useHydratedStorage` 延迟持久化监听至 `onMounted`，避免 SSR 默认值覆盖用户 `localStorage`；`public/_headers` 与 `.output/auth/_headers` 为带哈希的静态资源与 `site-data/*-<hash>.json` 提供一年 `immutable` 边缘/浏览器缓存。
   - `/announcements/:announcementId` 由站点 Worker 复用 `/announcements` 的预渲染页面，客户端挂载公告详情页。直接访问、刷新和列表内点击均进入详情页，站内其他页面通过 `useAnnouncementLinks` 原地打开公告弹窗。
2. **统一认证、账户中心与小说私域访问（Mori Auth）**
   - 前端单例 `useMoriAuth`（`moriSession`）管理会话状态与跨标签页 `storage` 同步。
   - `/auth/login` 与 `/auth/register` → `mori-website` 生成 PKCE `flow` Cookie 并跳转 `auth.komori.cc`（本地开发由 Vite HMR 挂载于 `/auth-center/*`）→ 支持邮箱+密码、Passkey（WebAuthn Conditional UI）、第三方一键登录与 `/complete` 分步引导 → 签发一次性 `grant` → `/auth/complete` 经 `MORI_AUTH.redeem` 写入同源 HttpOnly 会话 Cookie；`/auth/link/:provider` 校验登录态后经一次性 `oauth_link` 意图绑定第三方账号。
   - `workers/auth/oauth-onboarding.js` 将首次第三方授权暂存于浏览器 Cookie 绑定的 D1 challenge 中。用户可验证已有账号后关联，或在提交用户名时创建账号和分配 UID。第三方邮箱用于预填，须通过本站验证码才能成为已验证的登录邮箱。绑定结果随续跳传给主站或认证中心，复用全站通知。历史账号仅在缺少用户名时进入补齐流程。
   - 评论区（`Thread.vue` / `workers/github/comments.js`）保持原生 GitHub Discussions 架构不侵入；评论写入与附件上传要求已验证登录邮箱并绑定 GitHub，缺少绑定时暂存草稿并弹窗引导，绑定 GitHub 后自动跳回原锚点。
   - `/account`（`preferences` / `privacy` / `security` 共 4 分区，共用 `dist/account.html` 私有 `noindex` 壳子）采用原生 DaisyUI 5 组件架构；`/account` 专注公开资料、头像裁剪上传与同步；`/account/security` 集中管理登录邮箱与验证、登录密码（须先验证邮箱）、Passkey 通行密钥、7 平台第三方关联账号（解绑最后一个第三方身份前须验证邮箱，并保留至少一种可用登录方式）、活跃设备、近期登录记录与自助注销（站长 `is_owner` 持久化受保护）。
   - 全站 Cookie、存储与跨端同步收口于 `src/core/stores/cookie-consent.js`（`mori:cookie-consent`）、`src/features/account/preference-sync.js`（本设备云同步开关 `mori:preference-sync`，同步主题/语言/阅读排版/评论与桌游偏好/僧伽罗输入法/后台侧栏折叠状态与匿名统计授权 `profileMeta.preferences.analyticsConsent`）与 `src/features/account/activity-sync.js`（经 `/api/account/sync` 与 D1 `user_sync_state` 无冲突合并同步文章与小说阅读进度、公告已读状态以及 AES-GCM 加密的 24 小时活跃桌游房间重连凭证与阿瓦隆笔记，共享契约位于 `shared/sync-state.js`）；首次访问展示底部轻量确认条，页脚与 `/privacy` 共用 `CookieConsentModal` 并引导查阅完整公开政策页面 `/privacy`（含全部 Cookie 与存储明细表）与 `/terms`（认证中心亦附对应链接），`/account/privacy` 与 `/account/preferences` 直接提供本设备云同步与匿名统计实时开关；匿名统计（`src/core/stores/analytics.js`）严格实行 Opt-in，未同意或关闭时不写 `ANALYTICS_SESSION_V1` 且不上报写入事件。
   - `/api/novel/*` 经 `mori-website` 校验 `canReadNovel` 后从 R2 `NOVEL_VAULT` 按内容哈希对象分发章节与受保护搜索索引（`pagefind-novel`）。
3. **站点管理**
   - `/admin` 与 7 个子路由（`announcements` / `site-config` / `comments` / `users` / `analytics` / `system` / `audit`）共用 `dist/admin.html`，各子页面位于 `src/views/admin/`。用户权限按 `shared/roles.js` 分为四级（`user` / `member` / `admin` / `owner`），站点 Worker 经 `workers/admin/gateway.js` 按路由能力矩阵校验同源写入与会话角色（`site-config` / `system` 仅限站长 `owner`，其 GitHub 数字 ID 由 `MORI_ADMIN_GITHUB_IDS` 锁定），并通过专用 RPC 分发 `/api/admin/*`。后台要求已验证登录邮箱，仅未配置邮件服务时豁免主站长。
   - `AdminAuth` 读写 `AUTH_DB`，负责用户专属 UID（`1` 预留给主站长、`2–50` 预留给站长手动分配、`51+` 新用户自动递增，老用户保留待站长指定）与站内用户资料字段（`username`/`nickname`/`email`/`bio`/`website`/`location`/`locale`/`avatar_source`/`profile_meta`/`admin_note` 等，内部主键 `users.id` 与 `identities.login` 保持不变）、用户分级管理（新用户默认角色策略 `auth_settings`、按层级约束单条与批量角色/状态/会话操作、右侧抽屉统一承载资料/预留号池/单设备会话管理）与操作审计日志（`admin_audit_logs`，所有后台写操作与页内评论管理自动留痕）。
   - `AdminInternal`（`workers/admin/internal.js`）再校验会话与能力：公告（含批量置顶/下线/删除）和站点配置（含顶部横幅、微信展示与工具/桌游模块开关及维护提示）经 `AdminContent`（`workers/admin/content.js`）串行处理版本冲突与最近 20 条快照；评论治理以表格聚合博客与小说讨论（本地模式读 `LOCAL_COMMENTS`，线上走 GitHub App GraphQL）支持批量锁定与单条折叠；系统运维聚合运行版本、KV/D1/R2 绑定健康度、GitHub API 配额与运维清理动作；访问统计支持全目录检索、按小说卷汇总与 CSV 导出。
   - 公告和站点配置的常规公开读取使用 KV。配置优先使用 `SITE_CONFIG_KV`，未配置独立绑定时使用 `ANNOUNCEMENTS_KV` 内的独立键。管理路由使用单按钮抽屉侧栏与粘性顶栏，表格批量操作统一复用 `useBatchSelection` 与置底粘性 `BatchBar`（`src/components/admin/BatchBar.vue`），挂载后拉取 `/api/site-config` 并应用公开配置（SSG 使用静态默认值）。
   - 顶部横幅通过 `/api/site-config/updates` 订阅 `AdminContent` 的站点配置实例。保存或还原成功后，向在线页面推送横幅内容和版本。断线期间按版本补查，旧缓存不能覆盖新消息。横幅关闭状态按会话和提醒版本保存，发布者可以主动重新提醒。后台预览与前台共用 `src/features/site/components/SiteMessage.vue` 的标准 Markdown 渲染。
4. **博客与小说阅读链路**
   - 博客：`Blog.vue` 协调 `ArticleList` / `ArticleReader`，支持多语言版本切换、WikiLink 解析、`usePosTracker` 段落级阅读进度恢复、划词菜单（`ContextMenu`）与 Canvas 分享卡片（`create-reader-share-card.js` 编排 `share-{text-layout,font-embed,canvas-assets,block-layout,block-renderers}.js` 与 `share-snapshot.js`）。
   - 小说：`Novel.vue` 经 `ReadingGate` 鉴权守卫后进入 `NovelDetail` / `NovelReader`；桌面端走 `Renderer`，移动端支持 CSS 分栏分页模式（`PagedReader`，配合 `usePagedGeometry`、`align-mobile-baselines.js`、`measure-mobile-pages.js` 与 `mobile-reader-events.js` 事件契约）与滚动模式（`ScrollReader`）。
   - 双向跳转：`App.vue` 提供页面滚动目标，`useReaderShell` 在博客与桌面小说阅读时注册正文结束位置。`ScrollNavigation` 通过 `useScrollTo` 按页面长度、位置和用户滚动意图选择顶部、页底或文末，沿用全站 FAB 的贴边收起与展开机制。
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
- **前端核心底座（`src/core/`、`src/ui/`、`src/shell/`）**：HTTP 请求统一复用 `src/core/api/http.js`（`fetchJson` / `normalizeEndpoint`）；资源清单加载复用 `src/core/media/manifest-registry.js`；图片加载、响应式变体回退、水合零闪烁淡入与防高频裂图重载统一收口于 `src/core/media/image-retry.js`、`src/core/composables/useImageLoad.js` 与 `src/ui/display/ContentImage.vue`（同时联动 `RenderedContent.vue` 与 `ImagePreview.vue` 灯箱）；客户端持久化偏好统一通过 `src/core/composables/storage/useHydratedStorage.js`；全站列表页检索、令牌联想与 DaisyUI 5 原生单/两级 `filter` 标签筛选统一收口于 `src/ui/controls/CatalogSearchBar.vue`、`src/ui/controls/CatalogFilter.vue`、`src/ui/controls/CatalogLayeredFilter.vue`、`src/core/composables/useCatalogFilter.js` 与 `src/core/composables/useFilterTokenInput.js`；全站通知统一收口于 `useToast`（支持紧凑轻提示 `plain/info/success/error/warning/loading` 与结构化卡片通知 `notice` / `ToastNotice.vue`），由根应用挂载的 `Toast.vue` 在原生 `popover="manual"` 顶层按槽位弹性堆叠渲染；通用无业务组件收口于 `src/ui/`；顶层应用外壳收口于 `src/shell/`；弹窗历史栈收口于 `src/core/utils/layout/modal-history.js`；全站全局层级令牌收口于 `src/assets/main.css`（`@theme` `--z-index-*`）。
- **全站搜索聚合（`src/features/search/` & `scripts/build/pagefind.mjs`）**：`SiteSearch.vue` + `SearchResultList.vue` + `SearchCategoryBar.vue` 以 5 大核心分类（`页面`、`博客`、受鉴权`小说`、`更新日志`、`开源许可`）聚合工具、游戏、开明标点、公告、隐私政策与用户条款等站内页面；打开时按需经 `i18n.ensureGroups` 补全跨路由文案，默认呈现 3 组紧凑单行总览，支持底部 `tabs-box` 分类切换与 Pagefind 双索引/本地目录融合。
- **统一 Markdown 读写设施（`src/features/markdown/`）**：`Renderer.vue` 统一全站 Markdown 渲染，`Editor.vue` + `Toolbar.vue` + 懒加载 `CodeMirror.vue`（`useMarkdownEditorState.js`、`utils/live-preview.js`）统一全站公告、评论与站点横幅的实时预览、源码与完整预览写作体验。
- **业务自包含与静态门禁**：所有业务页面、组件、样式、API、状态、工具与 Web Worker 均收口于 `src/features/<domain>/`；`workers/` 按部署单元严格隔离，公共基础库沉淀至 `workers/lib/`；`pnpm check:structure` 统一串联 `eslint`（`project-structure` + `boundaries`）、`dependency-cruiser` 与 `knip`，防止目录、命名与依赖边界退化。

### 4.2 后续迭代观察项（当前状态健康，触及时渐进收敛）

- **高交互文件体量**：部分复杂页面/核心协调器仍在 600~880 行区间（如 `ArticleList.vue`、`Thread.vue`、`ArticleReader.vue`、`Room.vue`、`usePosTracker.js`、`NovelReader.vue`、`SinhalaFontConverter.vue`、`PagedReader.vue`、`SiteSearch.vue`、`Renderer.vue`），后续新增独立职责时按 `AGENTS.MD` 红线优先拆分。
- **高 Props 通用组件**：`Tooltip.vue`（15）、`ContentPage.vue`（14）、`Renderer.vue`（13）、`Popover.vue`（11）、`ActionMenu.vue`（11）超过 10 个 Props，后续演进时可按需收口为配置对象或插槽。
- **文档级 `CustomEvent`**：`paragraph-comment-metadata`、`paragraph-comment-open`、`global-search-result-opened` 仍通过 `document.dispatchEvent` 传递，后续改造评论或搜索时可参照 `mobile-reader-events.js` 显式收敛为事件契约模块。
