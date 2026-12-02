# MidoriArchive — AI Agent 指南

> **MidoriArchive** 是面向 B 站主播「明前奶绿」的个人开源补档与影音追更 / 游戏索引站（Cloudflare Workers + Static Assets + D1 + React 19 + Tailwind v4）。
> 仓库已建立 `.codegraph/` 索引，查阅符号、调用链或源码实现时请直接调用 CodeGraph，勿盲目遍历文件树。

## 1. 规格文档导航

| 文档路径 | 查阅场景 |
| --- | --- |
| [`SPEC.md`](./SPEC.md) | 顶层基线：合规红线、Non-Goals、技术栈、路由拓扑与跨仓库边界 |
| [`spec/data-model.md`](./spec/data-model.md) | 12 张 D1 核心表职责、双域（`watch` / `game`）互斥约束、`L0–L4` 落点与多段录播、`blocklist` 联动清理、`published` 场次保护 |
| [`spec/product-and-admin.md`](./spec/product-and-admin.md) | 前台 4 入口与弹窗/独立页双态详情、后台审核收件箱与 5 子面板、粉丝协助预留契约 |
| [`spec/design-system.md`](./spec/design-system.md) | 三层 CSS Design Tokens（亮/暗双主题）、共享组件层（`ui` / `domain` / `admin`）、交互 4 铁律与 Code Review 否决红线 |
| [`spec/automation-and-roadmap.md`](./spec/automation-and-roadmap.md) | `bili-live-tracker`（国内 VPS）↔ `MidoriArchive` 跨仓库分工、已落地接口与 S3 服务端 4 项交付规划 |

## 2. 常用命令与运行绑定

```bash
pnpm dev                # 启动本地 Vite + Cloudflare Workers 开发服务
pnpm typecheck          # TypeScript 全量类型检查 (tsc -b)
pnpm test               # 运行 Vitest 单元测试 (vitest run)
pnpm build              # 构建前端静态资源与 Worker 产物
pnpm check              # 完整校验流水线 (typecheck + test + build)
pnpm db:generate        # 根据 src/worker/db/schema.ts 生成 Drizzle SQL 迁移
pnpm db:migrate:local   # 将 drizzle/ 迁移应用到本地 D1 数据库 (midori-archive-db)
```

- **Worker 绑定（`wrangler.jsonc`）**：D1 数据库 `DB`（`midori-archive-db`）、静态资源 `ASSETS`（`/api/*` 与 `/admin*` 走 `run_worker_first`），以及 `*/2 * * * *` 2 分钟直播状态兜底轮询 Cron。

## 3. 环境变量（`.dev.vars.example`）

| 变量名 | 用途与说明 |
| --- | --- |
| `DEV_BYPASS_ACCESS` | 本地开发跳过 Cloudflare Access 校验（`true` 仅限本地开发） |
| `CF_ACCESS_TEAM_DOMAIN` | Cloudflare Access 团队域名（生产校验 `/admin*` 与 `/api/admin/*` JWT） |
| `CF_ACCESS_AUD` | Cloudflare Access Application Audience (AUD) Tag |
| `TMDB_API_TOKEN` | TMDB API Read Access Token（Worker 海外直连检索影视元数据与横竖双图） |
| `LIVE_INGEST_TOKEN` | 保护 `/api/ingest/*` 的 Bearer Token（对接国内 VPS `bili-live-tracker`） |
| `TURNSTILE_SECRET_KEY` | [S4 预留] Cloudflare Turnstile 服务端密钥（粉丝协助接口防刷） |
| `IP_HASH_SALT` | [S4 预留] 访客 IP 加盐哈希密钥（限流防刷，不落库明文 IP） |

## 4. 不可违背的工程与业务红线

1. **纯 B 站外链，零音视频托管**：
   - 绝不下载、存储、代理或转码音视频；所有视频一律以 `target="_blank" rel="noopener noreferrer"` 新标签页直跳 B 站原稿件，**严禁站内 `iframe` 嵌入播放器**。
2. **版权缺源保留档案 & `published` 场次保护**：
   - 录播缺失或下架（`broken`）时，必须完整保留 `works` 与 `streams` 档案及幸存 `clips`，前台诚实提示缺源状态，严禁连带删档。
   - 已人工审核发布的场次（`streams.status = 'published'`）受严格保护：自动同步仅允许增量补录播源与空白落点/目录，严禁覆盖标题、标签、作品关联、集数或状态。
3. **外链图片与原图存储规范**：
   - 数据库统一存储无 `@` 缩放参数的 `https://` 原图 URL；前端渲染必须附带 `referrerPolicy="no-referrer"`，并通过 `CoverMedia` / `UploaderAvatar` 按档位生成响应式变体与原图降级兜底（封面类严禁追加 `1c` 裁切）。
4. **前端组件复用与双主题 Token 纪律**：
   - 必须优先复用 `src/web/components/{ui,domain,admin}/` 标准件与业务组件（开发态可在 `/dev/components` 实时预览核对），严禁手搓基础弹窗/下拉/表单控件。
   - 严格遵循 `primitive.css → semantic.css → component.css` 三层语义变量，保持**亮色 / 暗色双主题**兼容；**严禁**硬编码色值（`#hex`/`rgb`/`hsl`/`oklch`）、Tailwind 裸调色板类、用 Emoji 充当 UI 图标，或调用 `window.alert|confirm|prompt`。
5. **D1 Schema 唯一真相、双域互斥与 `camelCase` JSON 契约**：
   - 12 张核心表的精确列与索引以 `src/worker/db/schema.ts` 为唯一真相；DTO 与 JSON 列结构以 `src/shared/types.ts` 为准；多段录播分组与缺段检测见 `src/shared/videoSources.ts`。
   - 游戏域（`category = 'game'`）强制清空集数字段（`current_episode`、`total_episodes`、`episode_end`），影音域强制清空 `progress_summary`；`completed_offline` 进度条保留实际直播集数比例，不硬拉满 100%。
   - 数据库列名使用 `snake_case`，但所有 `*_json` 列内部键名及 HTTP API 请求/响应载荷统一使用 **`camelCase`**（如 `startSec`、`durationSec`、`authorName`、`authorUid`）。
6. **跨仓库职责边界**：
   - 全自动录播/切片抓取、B 站小号扫码、WBI 节流熔断、廉价中转站 LLM 推理与多因子打分统一位于同级仓库 **`bili-live-tracker`**（国内 VPS）的 `archive-sync` 扩展模块。
   - 本仓库只维护 Cloudflare Workers + D1 站点、2 分钟直播兜底 Cron、海外元数据检索（Bangumi / TMDB / Steam）与 `/api/ingest/*` 服务端接口，**不再在本仓演进定时爬虫脚本，也不再依赖第三方 Danmakus 实时接口**。

## 5. 前端页面与 API 路由族速览

### 前端 SPA 路由（`src/web/App.tsx`）
- **公开前台**：`/`（影音库，支持 `?work=<slug>` 弹窗）· `/games`（游戏库，支持 `?work=<slug>` 弹窗）· `/works/:slug`（作品独立详情页）· `/streams`（直播列表/日历，支持 `?stream=<id>` 弹窗）· `/about`（关于与致谢）。
- **管理与开发**：`/admin`（收件箱、作品、跟踪 UP、贡献者、黑名单、设置）· `/dev/components`（仅 `import.meta.env.DEV` 挂载的组件画廊）。

### 服务端 API 路由族（`src/worker/index.ts`）

| 路由前缀 | 鉴权方式 | 状态与职责说明 |
| --- | --- | --- |
| `GET /api/health` | 公开 | Worker 运行态与 D1 连通性健康检查 |
| `/api/public/*` | 公开只读 | 作品分域列表/详情（`watch`/`game`）、直播列表/日历/详情、站点元信息与关于页致谢（自动过滤 `blocklist`） |
| `/api/admin/*` | Cloudflare Access JWT | 审核收件箱（含从 `live_sessions` 导入场次）、分域作品管理、外部元数据搜图/换图/换源、切片管理、`tracked_ups`、`contributors`、`blocklist`、`site_settings` |
| `/api/ingest/*` | `Authorization: Bearer <LIVE_INGEST_TOKEN>` | **已实现**：`POST /api/ingest/live-webhook`（接收 `bili-live-tracker` / 录播姬实时开下播事件写入 `live_sessions`）<br>**S3 规划中**：`GET /context`、`POST /works/resolve`、`POST /sync`、`GET /availability-targets`、`POST /availability` |
| `/api/suggestions/*` | [S4 预留] Turnstile + `ip_hash` | 预留粉丝免登录协助补全与纠错入口，当前未挂载公开路由 |
