# MidoriArchive — AI Agent 指南

> **MidoriArchive** 是面向 B 站主播「明前奶绿」的个人开源补档与影音追更 / 游戏索引站（Bun + Hono + SQLite WAL + Docker + Caddy + React 19 + Tailwind v4）。
> 仓库已建立 `.codegraph/` 索引，查阅符号、调用链或源码实现时请直接调用 CodeGraph，勿盲目遍历文件树。

## 1. 规格文档导航

| 文档路径 | 查阅场景 |
| --- | --- |
| [`spec/design-system.md`](./spec/design-system.md) | 视觉/交互契约、反 AI 味清单与三层 Token 双主题红线 |
| [`spec/automation-and-roadmap.md`](./spec/automation-and-roadmap.md) | [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker) ↔ `MidoriArchive` 跨仓库分工、三条铁律与接口契约 |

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

- **运行架构**：本地开发（`bun run dev`）为 Bun API + Vite 前端双进程热重载；生产构建后由 Bun + Hono 单容器统一托管 `dist/client` 静态资源与 API。数据库文件位于 `${DATA_DIR}/midori.sqlite`（连接时自动开启 `WAL`、`foreign_keys = ON` 与 `busy_timeout = 5000`），**服务启动时自动执行 `drizzle/` SQLite 迁移，无需手动运行迁移命令**；进程内置直播状态兜底轮询定时器（开关与轮询间隔支持后台热改，支持 `SIGTERM`/`SIGINT` 优雅停机）。

## 3. 环境变量与配置优先级

- **配置优先级**：支持后台热改的配置项（如自动采集、网关/LLM 凭据、Webhook 密钥、轮询开关等）以**后台设置加密落库优先，环境变量仅作默认兜底**。
- **生产环境必填项**：`SESSION_SECRET`（会话 Cookie 与一次性登录码 HMAC 签名密钥，及敏感配置加密派生密钥）、`ADMIN_OWNER_UIDS`（主管理员 `owner` B 站数字 UID 列表，英文逗号分隔）。
- **唯一真相**：完整环境变量清单、用途与默认值以 [`.env.example`](./.env.example) 和 `src/server/env.ts` 为唯一真相。

## 4. 不可违背的工程与业务红线

1. **纯 B 站外链，零音视频托管**：
   - 绝不下载、存储、代理或转码音视频；所有视频一律以 `target="_blank" rel="noopener noreferrer"` 新标签页直跳 B 站原稿件，**严禁站内 `iframe` 嵌入播放器**。
2. **版权缺源保留档案 & 非草稿场次保护**：
   - 录播失效（`broken`）时完整保留 `works`、`streams` 档案及幸存 `clips`，前台诚实提示缺源，严禁连带删档。
   - 非草稿场次（`streams.status` 为 `'published'` 或 `'archived'`）受严格保护：自动同步仅允许增量补录播源与空白落点/目录，严禁覆盖标题、标签、作品关联、集数或状态。
3. **`blocklist` 原子事务联动清理（Opt-out 防线）**：
   - 按 `uid` / `bvid` 拉黑走 SQLite `db.transaction` 联动清理关联录播、切片、课代表目录，并停用 `tracked_ups` / 删除 `contributors`，但**保留 `works` 与 `streams` 壳子**；外部元数据快照拉取与主写事务解耦，绝不阻断清理。
4. **外链图片原图存储 & 双路径分流**：
   - 数据库只存无 `@` 参数的 `https://` 原图，绝不将 `/api/media/proxy` 落库；B 站图片直连并附带 `referrerPolicy="no-referrer"`（封面严禁 `1c` 裁切）。
   - 8 个海外白名单图床（以 `src/shared/mediaProxy.ts` 为唯一真相）渲染层走 `/api/media/proxy` 磁盘缓存代理；后台上传的关于页静态图片存 `${DATA_DIR}/site-assets/`，经 `/api/media/assets/:filename` 访问。
5. **数据模型核心不变量与 `camelCase` 契约**：
   - 单表 `works` 逻辑分双域（影音 `watch` 与游戏 `game`），跨域切换自动清洗互斥字段（游戏清空集数、影音清空 `progress_summary`）；具体分类与状态枚举以 `src/server/db/schema.ts` 和 `src/shared/types.ts` 为准。
   - `L0–L4` 落点（`L0` 显式无关排除）与同 UP 多段录播分组缺段检测以 `src/shared/videoSources.ts` 为准；`clips` 禁止无归属孤儿入库；表列 `snake_case`，`*_json` 内部与 HTTP API 载荷统一 **`camelCase`**。
6. **鉴权与审计红线**：
   - 后台采用本地 HMAC 会话 Cookie + `owner` / `editor` 两级权限；`admin_login_codes` 仅限协管、零明文落盘且严禁为 `owner` 签发。
   - 所有后台写操作必须记入 `admin_audit_logs`、强制非空可读 `targetLabel` 且自动脱敏敏感键（`code`/`password`/`secret`/`token`/`cookie` 等）。
7. **前端组件复用与双主题纪律**：
   - 严格遵循 `spec/design-system.md`：复用 `src/web/components/{ui,domain,admin}/` 标准件与业务组件，遵循 `primitive.css → palettes/*.css → semantic.css → component.css` 三层 Token 与亮/暗双主题，严禁硬编码色值、Emoji 图标或原生 `window.alert|confirm|prompt`。
8. **跨仓库职责边界**：
   - [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker)（独立开源项目，国内 VPS）负责零 Cookie 直播追踪（推送 `POST /api/ingest/live-webhook`）、领域无关的抗风控 B 站数据网关（`/api/bili/*`）以及远程运维与扫码能力（`/api/v1/*`），具体接口与部署以其远程仓库为准。
   - `MidoriArchive` 拥有全部补档站领域业务（`src/server/services/archiveSync/`），通过网关拉取原始 B 站数据并在本地完成匹配、打分、LLM 推理、海外图库建档与 SQLite 落库；不依赖 Danmakus 实时接口。

## 5. 代码入口指针（唯一真相）

- **前端路由与组件**：SPA 路由入口见 `src/web/App.tsx`；共享标准件与业务组件位于 `src/web/components/{ui,domain,admin}/`（开发态可在 `/dev/components` 实时预览）。
- **Schema 与共享契约**：SQLite 表结构与索引以 `src/server/db/schema.ts` 为准；DTO 与 `*_json` 类型见 `src/shared/types.ts`；多段落点算法与媒体代理白名单分别见 `src/shared/videoSources.ts` 与 `src/shared/mediaProxy.ts`。
- **服务端 API 路由族（`src/server/index.ts`）与鉴权边界**：

| 路由前缀 | 鉴权边界 |
| --- | --- |
| `GET /api/health`、`/api/public/*` | 公开只读（自动过滤 `blocklist`） |
| `/api/media/*` | 公开（白名单海外图代理 `/proxy` 与静态资产 `/assets/:filename`） |
| `/api/auth/*` | 公开（B 站扫码验 UID 即验即焚 / 协管一次性码 / 应急口令，按 IP 限流） |
| `/api/suggestions/*` | 公开（站内挑战 + 可选 Turnstile + 加盐 `ip_hash` 限流 + 回执查询） |
| `/api/admin/*` | 本地 HMAC 会话 + `owner` / `editor` 两级权限（协管/关于页/审计/设置由 `requireOwner` 守卫） |
| `/api/ingest/*` | `Authorization: Bearer <LIVE_INGEST_TOKEN>`（优先读取后台配置，环境变量兜底） |
