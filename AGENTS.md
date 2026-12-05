# MidoriArchive — AI Agent 指南

> **MidoriArchive** 是面向 B 站主播「明前奶绿」的个人开源补档与影音追更 / 游戏索引站（Bun + Hono + SQLite WAL + Docker + Caddy + React 19 + Tailwind v4）。
> 仓库已建立 `.codegraph/` 索引，查阅符号、调用链或源码实现时请直接调用 CodeGraph，勿盲目遍历文件树。

## 1. 规格文档导航

| 文档路径 | 查阅场景 |
| --- | --- |
| [`SPEC.md`](./SPEC.md) | 顶层基线：合规红线、Non-Goals、技术栈、路由拓扑与跨仓库边界 |
| [`spec/data-model.md`](./spec/data-model.md) | 15 张 SQLite 核心表职责、双域（`watch` / `game`）互斥约束、`L0–L4` 落点与多段录播、`blocklist` 联动清理、`published` 场次保护 |
| [`spec/product-and-admin.md`](./spec/product-and-admin.md) | 前台导航（首页/影音/游戏/直播记录/更多）与弹窗/独立页双态详情、后台审核收件箱与子面板、粉丝反馈与协助契约 |
| [`spec/design-system.md`](./spec/design-system.md) | 三层 CSS Design Tokens（亮/暗双主题）、共享组件层（`ui` / `domain` / `admin`）、交互 4 铁律与 Code Review 否决红线 |
| [`spec/automation-and-roadmap.md`](./spec/automation-and-roadmap.md) | `bili-live-tracker`（国内 VPS）↔ `MidoriArchive` 跨仓库分工、已落地接口与 S3 服务端契约 |
| [`spec/self-hosted-migration-plan.md`](./spec/self-hosted-migration-plan.md) | 纯自托管架构（Bun + SQLite WAL + Docker + Caddy）、多协管鉴权审计、海外图片缓存代理与运维设计归档 |

## 2. 常用命令与运行架构

```bash
bun run dev             # 同时启动本地前后端开发服务 (scripts/dev.ts)
bun run dev:server      # 仅启动 Bun 后端热重载服务 (src/server/index.ts)
bun run dev:web         # 仅启动 Vite 前端开发服务
bun run typecheck       # TypeScript 全量类型检查 (tsc -b)
bun test                # 运行 Bun 单元测试
bun run build           # 构建前端静态资源产物 (dist/client)
bun run check           # 完整校验流水线 (typecheck + test + build)
bun run db:generate     # 根据 src/server/db/schema.ts 生成 Drizzle SQL 迁移
```

- **单容器自托管运行架构**：本地与生产（Docker 单容器 + Caddy 反向代理）统一由 Bun + Hono 托管 `dist/client` 静态资源与 API；数据库文件位于 `${DATA_DIR}/midori.sqlite`（连接时自动开启 `WAL`、`foreign_keys = ON` 与 `busy_timeout = 5000`），**服务启动时自动执行 `drizzle/` SQLite 迁移，无需手动运行迁移命令**；进程内置每 2 分钟直播状态兜底轮询定时器（受 `ENABLE_LIVE_POLL_CRON` 控制，支持 `SIGTERM`/`SIGINT` 优雅停机）。

## 3. 环境变量（`.env.example`）

| 变量名 | 用途与说明 |
| --- | --- |
| `PORT` | 本地监听端口（默认 `3080`；Docker Compose 容器内固定监听 `3080`） |
| `DATA_DIR` | 本地数据目录（默认 `./data`；Docker Compose 容器内固定挂载 `/app/data`，存放 `midori.sqlite`、`image-cache/` 与 `site-assets/`） |
| `SESSION_SECRET` | **生产必填**：后台会话 Cookie 及一次性登录码 HMAC 签名密钥（建议 `openssl rand -hex 32`） |
| `ADMIN_OWNER_UIDS` | **生产必填**：主管理员（`owner`）B 站数字 UID 列表，多个以英文逗号分隔 |
| `ADMIN_FALLBACK_PASSWORD` | 主管理员高强度应急登录口令；留空则禁用应急登录 |
| `LIVE_INGEST_TOKEN` | **必填**：保护 `/api/ingest/*` 的共享 Bearer Token（对接国内 VPS `bili-live-tracker`） |
| `TMDB_API_TOKEN` | 可选：TMDB API Read Access Token（服务端直连检索影视元数据与横竖双图） |
| `IGDB_CLIENT_ID` | 可选：IGDB Twitch 应用 Client ID（服务端检索游戏元数据与封面截图） |
| `IGDB_CLIENT_SECRET` | 可选：IGDB Twitch 应用 Client Secret（与 `IGDB_CLIENT_ID` 成对使用） |
| `STEAMGRIDDB_API_KEY` | 可选：SteamGridDB API Key（检索游戏横竖封面、海报与 Hero 图） |
| `ENABLE_LIVE_POLL_CRON` | 是否启用进程内每 2 分钟直播状态兜底轮询（默认 `true`） |
| `IMAGE_CACHE_MAX_MB` | 海外作品图本地磁盘缓存上限，单位 MB（默认 `1024`） |
| `TRUST_PROXY` | 是否信任反代转发头（仅在可信 Caddy 反向代理后启用，默认 `true`） |
| `DEV_BYPASS_ACCESS` | 仅非生产环境可启用本地开发鉴权跳过；生产环境必须保持 `false` |
| `TURNSTILE_SECRET_KEY` | 可选：Cloudflare Turnstile 服务端密钥（留空则仅启用内置站内挑战验证） |
| `TURNSTILE_SITE_KEY` | 可选：Cloudflare Turnstile 前端站点公钥（与 `TURNSTILE_SECRET_KEY` 成对使用） |
| `IP_HASH_SALT` | 可选：粉丝反馈 `ip_hash` 专用加盐（留空时回退到 `SESSION_SECRET`） |

## 4. 不可违背的工程与业务红线

1. **纯 B 站外链，零音视频托管**：
   - 绝不下载、存储、代理或转码音视频；所有视频一律以 `target="_blank" rel="noopener noreferrer"` 新标签页直跳 B 站原稿件，**严禁站内 `iframe` 嵌入播放器**。
2. **版权缺源保留档案 & `published` 场次保护**：
   - 录播缺失或下架（`broken`）时，必须完整保留 `works` 与 `streams` 档案及幸存 `clips`，前台诚实提示缺源状态，严禁连带删档。
   - 已人工审核发布的场次（`streams.status = 'published'`）受严格保护：自动同步仅允许增量补录播源与空白落点/目录，严禁覆盖标题、标签、作品关联、集数或状态。
3. **外链图片、海外图代理与原图存储规范**：
   - 数据库统一存储无 `@` 缩放参数的 `https://` 原图 URL。
   - B 站图片继续浏览器直连并附带 `referrerPolicy="no-referrer"`，通过 `CoverMedia` / `UploaderAvatar` 按档位生成响应式变体与原图降级兜底（封面类严禁追加 `1c` 裁切）；海外 8 个白名单图床域名（`image.tmdb.org`、`lain.bgm.tv`、`shared.fastly.steamstatic.com`、`s4.anilist.co`、`images.igdb.com`、`cdn2.steamgriddb.com`、`cdn.steamgriddb.com`、`t.vndb.org`，以 `src/shared/mediaProxy.ts` 为唯一真相）的作品图在前端渲染层由 `resolveArtworkDisplayUrl` 透明改写为同域 `/api/media/proxy?url=...`，经服务端磁盘缓存代理加速加载。
4. **前端组件复用与双主题 Token 纪律**：
   - 必须优先复用 `src/web/components/{ui,domain,admin}/` 标准件与业务组件（开发态可在 `/dev/components` 实时预览核对），严禁手搓基础弹窗/下拉/表单控件。
   - 严格遵循 `primitive.css → palettes/*.css → semantic.css → component.css` 三层语义变量，保持**亮色 / 暗色双主题**兼容；**严禁**硬编码色值（`#hex`/`rgb`/`hsl`/`oklch`）、Tailwind 裸调色板类、用 Emoji 充当 UI 图标，或调用 `window.alert|confirm|prompt`。
5. **SQLite Schema 唯一真相、双域互斥与 `camelCase` JSON 契约**：
   - **15 张核心表**（含 `admin_users`、`admin_login_codes`、`admin_audit_logs`）的精确列与索引以 `src/server/db/schema.ts` 为唯一真相；DTO 与 JSON 列结构以 `src/shared/types.ts` 为准；多段录播分组与缺段检测见 `src/shared/videoSources.ts`。
   - 游戏域（`category = 'game'`）强制清空集数字段（`current_episode`、`total_episodes`、`episode_end`），影音域强制清空 `progress_summary`。
   - 数据库列名使用 `snake_case`，但所有 `*_json` 列内部键名及 HTTP API 请求/响应载荷统一使用 **`camelCase`**（如 `startSec`、`durationSec`、`authorName`、`authorUid`）。
6. **跨仓库职责边界**：
   - 全自动录播/切片抓取、B 站小号扫码、WBI 节流熔断、廉价中转站 LLM 推理与多因子打分统一位于同级仓库 **`bili-live-tracker`**（国内 VPS）的 `archive-sync` 扩展模块。
   - 本仓库只维护纯自托管 Bun + SQLite 站点、进程内 2 分钟直播兜底轮询、海外元数据检索（Bangumi / TMDB / Steam / IGDB / VNDB）与 7 源换图（含 SteamGridDB / AniList）、海外作品图同域缓存代理与 `/api/ingest/*` 服务端接口，**不再在本仓演进定时爬虫脚本，也不再依赖第三方 Danmakus 实时接口**。

## 5. 前端页面与 API 路由族速览

### 前端 SPA 路由（`src/web/App.tsx`）
- **公开前台**：`/`（首页，全站聚合搜索、我的收藏、最近在看在玩与随机作品盲盒；兼容旧影音筛选 Query 重定向 `/watch`）· `/watch`（影音库，支持 `?work=<slug>` 弹窗）· `/games`（游戏库，支持 `?work=<slug>` 弹窗）· `/search`（兼容重定向至 `/`）· `/works/:slug`（作品独立详情页）· `/streams`（直播列表/日历，支持 `?stream=<id>` 弹窗）· `/about`（关于本站）· `/credits`（致谢名单）· `/faq`（常见问题与声明）。
- **管理与开发**：`/admin`（收件箱、`/admin/suggestions` 粉丝反馈、`/admin/works` 作品、`/admin/tracked-ups` 跟踪 UP、`/admin/contributors` 贡献者、`/admin/blocklist` 黑名单、`/admin/users` 协管与登录码管理、`/admin/about-editor` 关于页编辑、`/admin/audit-logs` 操作审计日志、`/admin/settings` 设置）· `/dev/components`（仅 `import.meta.env.DEV` 挂载的组件画廊）。

### 服务端 API 路由族（`src/server/index.ts`）

| 路由前缀 | 鉴权方式 | 状态与职责说明 |
| --- | --- | --- |
| `GET /api/health` | 公开 | Bun 服务运行态与 SQLite 连通性健康检查 |
| `/api/public/*` | 公开只读 | 作品分域列表/详情（`watch`/`game`）、直播列表/日历/详情、站点元信息与关于页致谢（自动过滤 `blocklist`） |
| `/api/media/*` | 公开（域名白名单） | `/api/media/proxy` 代理海外 8 白名单域名作品图磁盘缓存（回源去重 + 本地磁盘 LRU 清理）；`/api/media/assets/:filename` 提供后台上传的关于页静态图片资产（存 `${DATA_DIR}/site-assets/`） |
| `/api/auth/*` | 公开（按 IP 限流） | B 站官方扫码验 UID（即验即焚）、协管一次性登录码兑换、主管理员应急口令登录与退出登录，签发本地 HMAC 会话 Cookie |
| `/api/admin/*` | 本地 HMAC 会话 Cookie（`owner` / `editor` 两级权限） | `GET /api/admin/me`、审核收件箱（含从 `live_sessions` 导入场次）、粉丝反馈审阅（`/api/admin/suggestions*`）、分域作品管理、外部元数据搜图/换图/换源、切片管理、`tracked_ups`、`contributors`、`blocklist`、B 站用户资料查询（`GET /api/admin/bilibili/user`）（以上 `owner`/`editor` 可操作，写操作统一记审计日志）；`/api/admin/users*`（协管与一次性登录码管理）、`/api/admin/audit-logs`（操作审计查询）、`/api/admin/settings*`（含关于页配置 `/api/admin/settings/about-page` 与图片上传 `/api/admin/settings/about-assets`）仅限 `owner` |
| `/api/ingest/*` | `Authorization: Bearer <LIVE_INGEST_TOKEN>` | **6 个接口已全部落地**：`POST /api/ingest/live-webhook`（接收 `bili-live-tracker` / 录播姬实时开下播事件写入 `live_sessions`），以及 S3 服务端接口 `GET /context`、`POST /works/resolve`、`POST /sync`、`GET /availability-targets`、`POST /availability`（等待 `bili-live-tracker` `archive-sync` 联调） |
| `/api/suggestions/*` | 公开（挑战验证 + 可选 Turnstile + 加盐 `ip_hash` 限流） | **已上线**：`GET /challenge`（签发站内验证挑战）、`POST /`（粉丝免登录提交补全/纠错，支持可选 Turnstile + 挑战校验、加盐 `ip_hash` 限流与同类合并）、`POST /receipts`（凭签名回执查询处理状态） |
