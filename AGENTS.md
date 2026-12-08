# MidoriArchive — AI Agent 指南

> **MidoriArchive** 是面向 B 站主播「明前奶绿」的个人开源补档与影音追更 / 游戏索引站（Bun + Hono + SQLite WAL + Docker + Caddy + React 19 + Tailwind v4）。
> 仓库已建立 `.codegraph/` 索引，查阅符号、调用链或源码实现时请直接调用 CodeGraph，勿盲目遍历文件树。

## 1. 规格文档导航

| 文档路径 | 查阅场景 |
| --- | --- |
| [`spec/design-system.md`](./spec/design-system.md) | 视觉/交互契约、反 AI 味清单与三层 Token 双主题红线 |
| [`spec/automation-and-roadmap.md`](./spec/automation-and-roadmap.md) | `bili-live-tracker` ↔ `MidoriArchive` 跨仓库分工、`/api/ingest/*` 服务端契约与联调验收标准 |

> 唯一真相指针：精确表结构以 `src/server/db/schema.ts`、DTO 与 JSON 结构以 `src/shared/types.ts`、前后端路由以 `src/web/App.tsx` 与 `src/server/index.ts` 为唯一真相。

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
| `LIVE_INGEST_TOKEN` | **必填**：保护 `POST /api/ingest/live-webhook` 的共享 Bearer Token（对接国内 VPS `bili-live-tracker`） |
| `ENABLE_ARCHIVE_SYNC` | 可选：是否启用进程内每 3 小时自动采集与巡检调度（默认 `false`；**支持在后台管理页热改**，环境变量仅作默认兜底） |
| `BILI_GATEWAY_URL` | 可选：国内 `bili-live-tracker` 通用 B 站数据网关基地址（如 `https://bili.example.com`；**支持在后台管理页修改**，环境变量仅作默认兜底） |
| `BILI_GATEWAY_TOKEN` | 可选：调用 `BILI_GATEWAY_URL/api/bili/*` 的 Bearer Token（**支持在后台管理页修改**并基于 `SESSION_SECRET` AES-256-GCM 加密落库，环境变量仅作默认兜底） |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | 可选：OpenAI 兼容 LLM 中转站地址、密钥与模型名（默认 `deepseek-chat`），用于自动场次归纳与切片裁决（**均支持在后台管理页修改**，API Key 加密落库，环境变量仅作默认兜底） |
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
   - 录播失效（`broken`）时完整保留 `works`、`streams` 档案及幸存 `clips`，前台诚实提示缺源，严禁连带删档。
   - `streams.status = 'published'` 受严格保护：自动同步仅允许增量补录播源与空白落点/目录，严禁覆盖标题、标签、作品关联、集数或状态。
3. **`blocklist` 原子事务联动清理（Opt-out 防线）**：
   - 按 `uid` / `bvid` 拉黑走 SQLite `db.transaction` 联动清理关联录播、切片、课代表目录，并停用 `tracked_ups` / 删除 `contributors`，但**保留 `works` 与 `streams` 壳子**；外部元数据快照拉取与主写事务解耦，绝不阻断清理。
4. **外链图片原图存储 & 双路径分流**：
   - 数据库只存无 `@` 参数的 `https://` 原图，绝不将 `/api/media/proxy` 落库；B 站图片直连并附带 `referrerPolicy="no-referrer"`（封面严禁 `1c` 裁切）。
   - 8 个海外白名单图床（以 `src/shared/mediaProxy.ts` 为唯一真相）渲染层走 `/api/media/proxy` 磁盘缓存代理；后台上传的关于页静态图片存 `${DATA_DIR}/site-assets/`，经 `/api/media/assets/:filename` 访问。
5. **数据模型核心不变量与 `camelCase` 契约**：
   - 单表 `works` 逻辑分双域（`watch` 6 类含 `commentary`/`video_series` 配 3 档状态，`game` 1 类配 4 档状态），跨域切换自动清洗互斥字段（游戏清空集数、影音清空 `progress_summary`）。
   - `L0–L4` 落点（`L0` 显式无关排除）与同 UP 多段录播分组缺段检测以 `src/shared/videoSources.ts` 为准；`clips` 禁止无归属孤儿入库；表列 `snake_case`，`*_json` 内部与 HTTP API 载荷统一 **`camelCase`**。
6. **鉴权与审计红线**：
   - 后台采用本地 HMAC 会话 Cookie + `owner` / `editor` 两级权限；`admin_login_codes` 仅限协管、零明文落盘且严禁为 `owner` 签发。
   - 所有后台写操作必须记入 `admin_audit_logs`、强制非空可读 `targetLabel` 且自动脱敏敏感键（`code`/`password`/`secret`/`token`/`cookie` 等）。
7. **前端组件复用与双主题纪律**：
   - 严格遵循 `spec/design-system.md`：复用 `src/web/components/{ui,domain,admin}/` 标准件与业务组件，遵循 `primitive.css → palettes/*.css → semantic.css → component.css` 三层 Token 与亮/暗双主题，严禁硬编码色值、Emoji 图标或原生 `window.alert|confirm|prompt`。
8. **跨仓库职责边界**：
   - `bili-live-tracker`（独立开源项目，国内 VPS）只负责 45s 零 Cookie 直播追踪（推送 `POST /api/ingest/live-webhook`）与领域无关的抗风控 B 站数据网关（`/api/bili/*`，含小号扫码、WBI 签名、串行节流与熔断）。
   - `MidoriArchive` 拥有全部补档站领域业务（`src/server/services/archiveSync/`），通过网关拉取原始 B 站数据并在本地完成匹配、打分、LLM 推理、海外图库建档与 SQLite 落库；不依赖 Danmakus 实时接口。

## 5. 代码入口指针（唯一真相）

- **前端路由与组件**：SPA 路由入口见 `src/web/App.tsx`；共享标准件与业务组件位于 `src/web/components/{ui,domain,admin}/`（开发态可在 `/dev/components` 实时预览）。
- **Schema 与共享契约**：15 张 SQLite 表与索引见 `src/server/db/schema.ts`；DTO 与 `*_json` 类型见 `src/shared/types.ts`；多段落点算法与媒体代理白名单分别见 `src/shared/videoSources.ts` 与 `src/shared/mediaProxy.ts`。
- **服务端 API 路由族（`src/server/index.ts`）与鉴权边界**：

| 路由前缀 | 鉴权边界 |
| --- | --- |
| `GET /api/health`、`/api/public/*` | 公开只读（自动过滤 `blocklist`） |
| `/api/media/*` | 公开（白名单海外图代理 `/proxy` 与静态资产 `/assets/:filename`） |
| `/api/auth/*` | 公开（B 站扫码验 UID 即验即焚 / 协管一次性码 / 应急口令，按 IP 限流） |
| `/api/suggestions/*` | 公开（站内挑战 + 可选 Turnstile + 加盐 `ip_hash` 限流 + 回执查询） |
| `/api/admin/*` | 本地 HMAC 会话 + `owner` / `editor` 两级权限（协管/关于页/审计/设置由 `requireOwner` 守卫） |
| `/api/ingest/*` | `Authorization: Bearer <LIVE_INGEST_TOKEN>` |
