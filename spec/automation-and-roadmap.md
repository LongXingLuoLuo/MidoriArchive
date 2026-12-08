# 跨仓库通用网关契约与自动采集架构

> 本文档定义 `bili-live-tracker`（独立开源项目：国内 VPS 通用 B 站直播追踪 + 抗风控 B 站数据网关）与 `MidoriArchive`（香港轻量纯自托管站点端：Bun + Hono + `bun:sqlite` WAL）之间的最小化跨仓契约、本仓内置的 `archive-sync` 自动采集流水线，以及双仓联调验收标准。

---

## 1. 跨仓库架构与职责边界

两个仓库按**「通用 B 站基础设施 vs 补档站领域业务」**清晰解耦：

- **`bili-live-tracker`（独立开源、领域无关）**：完全不感知 `MidoriArchive` 的作品、场次、切片、打分或 LLM 概念。只负责两件通用基础能力：
  1. **多主播直播追踪与 Webhook**（核心，零 Cookie）：45s 轮询直播间状态、断流重连合并、历史场次查询 API 与标准 Webhook 分发。
  2. **抗风控 B 站数据网关 `/api/bili/*`**（可选模块，`BILI_GATEWAY_ENABLED=true` 开启，支持运行时 API 热开关）：小号 CLI 扫码托管、Cookie 健康检查与多渠道远程报警（OneBot/NapCat、SMTP、Webhook）、WBI 签名、全局串行节流（3–5s）与 `412 / 429 / -352` 自动熔断，对外提供领域无关的 B 站只读数据接口。
  3. **远程运行时配置与公共查询 API（`v0.2.0`）**：支持 `GET/PATCH/DELETE /api/v1/admin/settings` 热更新轮询/网关/Webhook/告警参数，以及 `GET /api/v1/channels/:uid/lives` 历史场次查询与 `/api/v1/admin/alerts/channels` 远程报警渠道管理。
- **`MidoriArchive`（单一业务事实源）**：拥有全部补档站领域逻辑，通过国内网关拉取原始 B 站数据，在本地进程内直接完成录播匹配、课代表目录解析、规则打分、LLM 推理、海外图库检索建档与 SQLite 落库。

```text
[国内 VPS: bili-live-tracker]  （独立开源、零业务耦合）
  ├── 模块 1：Live Tracker（45s 零 Cookie 直播追踪）
  │     └── 开播 / 改名换区 / 下播合并 ──► POST /api/ingest/live-webhook (写 SQLite live_sessions)
  │
  └── 模块 2：Bili Gateway（可选，Bearer Token 保护）
        ├── 小号 CLI 扫码登录 (bili-auth.json) + 失效/风控邮件告警 + 优雅降级无 Cookie
        ├── WBI 签名 + 全局串行节流 (3–5s) + 412/429/-352 自动熔断（严禁拖垮 45s 直播心跳）
        └── 暴露通用只读 HTTP API (/api/bili/*)
                                               ▲
                                               │ 拉取原始投稿 / 搜索 / 详情 / 评论 / 存活
                                               │
[香港轻量纯自托管: MidoriArchive (本仓库)]
  ├── Bun + Hono 单容器托管前后台 SPA + SQLite WAL 15 张核心表 + /api/media/proxy 海外图磁盘缓存
  ├── 进程内每 2 分钟直播状态兜底轮询 (src/server/services/livePollScheduler.ts)
  ├── POST /api/ingest/live-webhook 接收实时开下播事件（兼容 bili-live-tracker 与录播姬）
  └── 进程内 archive-sync 自动采集流水线 (src/server/services/archiveSync/，默认关闭)
        ├── BiliGatewayClient 调国内 /api/bili/* 获取录播/切片/评论/存活原始数据
        ├── 本地匹配 live_sessions + 课代表原文预筛与 timelineParser 统一解析
        ├── 本地直连 OpenAI 兼容 LLM 推理 + 海外直连 Bangumi / TMDB / Steam / IGDB / VNDB 建档
        ├── 本地切片硬过滤 + clip_filter_config.scoring 规则打分 + 批量 AI 裁决与延迟晋升
        └── 进程内直接调用 ingestReadResolve / ingestSync 幂等落库，后台可一键手动触发
```

### 跨仓库三条铁律
1. **国内网关管风控，香港站点管业务与海外图库**：`bili-live-tracker` 专注国内网络出口、小号托管与 WBI 节流熔断；`MidoriArchive` 专注领域编排、LLM 推理与海外元数据检索。
2. **故障严格隔离**：`bili-live-tracker` 的 Bili Gateway 触发风控熔断时，绝不得阻塞 45s 直播心跳；`MidoriArchive` 的 `archive-sync` 默认关闭（`ENABLE_ARCHIVE_SYNC=true` 开启），遇到网关 `503 RISK_CONTROL_OPEN` 时立即优雅中止本轮同步并记录 `ingest_jobs`。
3. **`published` 场次神圣不可覆盖**：自动同步对 `MidoriArchive` 中 `status = 'published'` 的场次只允许增量追加新录播源、补齐空白落点/目录、更新 `availability`，严禁改写人工确认过的标题、快捷标签、关联作品、集数与状态。

---

## 2. 跨仓极简契约（仅 2 类接口）

### 2.1 Push：实时直播 Webhook（`bili-live-tracker` → `MidoriArchive`）

- 路由：`POST /api/ingest/live-webhook`
- 鉴权：`Authorization: Bearer <LIVE_INGEST_TOKEN>`
- 载荷：兼容 `bili-live-tracker` 原生事件（`live_start` / `live_update` / `live_end`）与 BililiveRecorder 录播姬事件（`SessionStarted` / `SessionEnded`），通过 `reconcileRoomSnapshot` 自动处理 10 分钟断流重连合并、累计 `title_history_json` 并幂等写入 `live_sessions`。
- 本仓 `/api/ingest/*` **仅保留此单一路由**；旧版跨仓同步接口（`/context`、`/works/resolve`、`/sync`、`/availability-targets`、`/availability`）已退役，其底层服务转为进程内直接调用。

### 2.2 Pull：通用 B 站受控网关（`MidoriArchive` → `bili-live-tracker`）

- 统一前缀：`${BILI_GATEWAY_URL}/api/bili/*`
- 统一鉴权：`Authorization: Bearer <BILI_GATEWAY_TOKEN>`
- 统一 JSON 命名：`camelCase`

| 接口 | 方法 | 参数 | 返回核心结构 |
| --- | --- | --- | --- |
| `/api/bili/status` | `GET` | `?refreshAuth=true`（可选，强制查一次 nav） | `{ ok: true, cookieState, globalCircuitOpen, replyCircuitOpen, cooldownRemainingSec, account?: { mid, uname } }` |
| `/api/bili/up/:uid/collections` | `GET` | `?page=1&pageSize=20` | `{ ok: true, items: Array<{ kind: "season" \| "series", id, name, total }> }` |
| `/api/bili/up/:uid/collections/:kind/:id/videos` | `GET` | `?page=1&pageSize=30` | `{ ok: true, items: BiliVideoCandidate[] }` |
| `/api/bili/up/:uid/videos` | `GET` | `?page=1&pageSize=30` | `{ ok: true, items: BiliVideoCandidate[] }` |
| `/api/bili/search/videos` | `GET` | `?keyword=...&page=1&order=pubdate\|totalrank\|click` | `{ ok: true, items: BiliVideoCandidate[] }` |
| `/api/bili/video/:bvid` | `GET` | `?includeTags=false&includeReplies=false&replyPageSize=10` | 正常：`{ ok: true, status: "ok", detail: BiliVideoDetail, replies?: { topReplies, hotReplies } \| null, replyCircuitOpen?: boolean }`；失效：`{ ok: true, status: "broken", code, message }` |
| `/api/bili/videos/availability` | `POST` | Body: `{ bvids: string[] }`（上限 50） | `{ ok: true, items: Array<{ bvid, availability: "active" \| "broken", checkedAt }>, riskControlTriggered: boolean }` |

#### 统一错误与风控响应约定
- `401`：`{ ok: false, code: "UNAUTHORIZED", error }`
- `400`：`{ ok: false, code: "INVALID_PARAMS", error }`
- `503`（全局风控熔断）：`{ ok: false, code: "RISK_CONTROL_OPEN", error, retryAfterSec, cookieState }`
- 评论子熔断不触发 503：`GET /api/bili/video/:bvid?includeReplies=true` 返回 `replies: null, replyCircuitOpen: true`，主流程继续。

---

## 3. 本仓库已落地能力（Implemented）

### 3.1 进程内 `archive-sync` 自动采集流水线 (`src/server/services/archiveSync/`)

核心模块全部收口在本仓，直接复用 `ingestReadResolve.ts`、`ingestSync.ts`、`timelineParser.ts`、`workLookup.ts` 与 `siteSettings.ts`：
- **`biliGatewayClient.ts`**：对接国内 `bili-live-tracker` `/api/bili/*`，识别 `503 RISK_CONTROL_OPEN` 抛出 `BiliGatewayRiskControlError`。
- **`discovery.ts`**：固定 `archiver` 合集/空间 + 全站散投录播发现、三源切片发现（官号合集 + 固定 `clipper` + 全站 7 天增量 + 老作品低频补捞，补捞进度持久化在 `site_settings` 的 `archive_sync_work_backfill` 键中）。
- **`matcher.ts` & `timeline.ts`**：基于本地 `live_sessions` 表（20 分钟冷静期）进行显式日期/时段/跨午夜/推算开播时间/标题重合度匹配，并轻量预筛简介与热评中的课代表时间轴原文。
- **`clipScorer.ts`**：硬过滤（黑名单、时长、播放量、排除词、刷 Tag 识别）+ 基于 `clip_filter_config.scoring` 的多因子规则打分 + 延迟晋升与单作品/单场次触顶配额筛选。
- **`llm.ts`**：直连 OpenAI 兼容中转站，带单轮 Token 预算阀（`LLM_MAX_TOKENS_PER_RUN`）、严格 Zod 校验与枚举护栏（严禁生成废弃状态）。
- **`settings.ts`**：自动同步运行时配置管理（持久化在 `site_settings` 的 `archive_sync_config` 键中）；`enabled`、`gatewayUrl`、`gatewayToken`、`llmBaseUrl`、`llmApiKey`、`llmModel` 及调度/预算参数均支持在后台可视化修改，密钥字段基于 `SESSION_SECRET` 派生 AES-256-GCM 密钥加密落库，环境变量仅作为后台未配置时的默认兜底。
- **`runner.ts`**：`runArchiveSyncOnce` 与 `ArchiveSyncScheduler`（优先读取后台配置，未配置时回退至 `ENABLE_ARCHIVE_SYNC`，默认关闭），全流程在进程内直接调用 `getIngestContext`、`resolveIngestWorks`、`applyIngestSync`、`getAvailabilityTargets`、`applyAvailabilityUpdates`，并在 `SIGTERM`/`SIGINT` 时优雅停止。

### 3.2 后台接口与管理面板

- **`GET /api/admin/ingest-jobs`**：展示最近同步/巡检任务状态、Cookie 健康度、LLM Token 消耗、服务端变更统计、风控告警与未匹配录播认领挂载。
- **`GET /api/admin/archive-sync/status`**：返回自动同步是否开启、是否正在执行、`gatewayConfigured`、`llmConfigured` 及最近任务摘要。
- **`POST /api/admin/archive-sync/run`**：支持管理员手动触发一次同步（支持 `dryRun`、`lookbackDays`、`clipLookbackDays`、`skipClips`、`skipAvailability`），带并发互斥保护并记入 `admin_audit_logs`。
- **`/admin/settings` 与自动化控制台（`owner` 专属）**：
  - **自动采集与网关**：支持可视化修改自动采集开关、B 站网关地址/Token、LLM 接口/密钥/模型及调度预算参数（密钥加密落库），以及热调 `clip_filter_config.scoring` 6 项动态打分参数与 `stream_quick_tags`。
  - **国内节点运维（`/api/admin/tracker/*`）**：支持配置并加密落库 `ADMIN_API_TOKEN` / `PUBLIC_API_KEY`（默认复用 `gatewayUrl`），提供节点健康探测（`/health`）、历史直播场次一键补拉（拉取 `/api/v1/channels/:uid/lives` 幂等写入 `live_sessions`）、远端运行时配置热更新与重置（`/api/v1/admin/settings`）、以及 OneBot/NapCat、SMTP、Webhook 远程报警渠道的增删改查与一键试发。

---

## 4. 联调验收路线（Planned）

| 阶段 | 涉及仓库 | 核心目标与验收准入 |
| --- | --- | --- |
| **Phase 1：网关底座验收（已完成 `v0.2.0`）** | `bili-live-tracker` | 已上线独立开源版 `v0.2.0`：包含 `BILI_GATEWAY_ENABLED` 热开关、`/api/bili/*` 全部 7 个接口、多渠道报警（OneBot/NapCat、SMTP、Webhook）与运行时配置管理 API。 |
| **Phase 2：干跑与采样调参** | `MidoriArchive` → `bili-live-tracker` | 在 `MidoriArchive` 后台（或 `.env` 兜底）配置 B 站网关地址/Token 与 LLM 凭据，通过 `POST /api/admin/archive-sync/run`（`dryRun: true`）验证录播匹配、课代表解析、海外检索建档与切片打分分布，在 `/admin/settings` 微调阈值。 |
| **Phase 3：无人值守联调** | 双仓 | 在后台（或 `ENABLE_ARCHIVE_SYNC=true`）开启每 3 小时自动调度 + 存量 BV 存活巡检；验证重跑 2 次 100% 幂等、绝不污染 `published` 场次、连续 3 天无风控、45s 直播心跳零中断。 |
