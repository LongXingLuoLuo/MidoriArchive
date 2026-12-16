# 跨仓库通用网关契约与自动采集架构

> 本文档定义 [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker)（独立开源项目：国内 VPS 通用 B 站直播追踪 + 抗风控 B 站数据网关）与 `MidoriArchive`（香港轻量纯自托管站点端：Bun + Hono + `bun:sqlite` WAL）之间的跨仓库职责边界、三条铁律与接口契约。`bili-live-tracker` 的部署、配置与完整 API 细节以其远程仓库为准。

---

## 1. 跨仓库架构与职责边界

两个仓库按**「通用 B 站基础设施 vs 补档站领域业务」**清晰解耦：

- **[`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker)（独立开源、领域无关）**：完全不感知 `MidoriArchive` 的作品、场次、切片、打分或 LLM 概念，只负责通用基础能力（详见其仓库文档）：
  1. **多主播直播追踪与 Webhook**：零 Cookie 轮询直播间状态、断流重连合并、历史场次查询与标准 Webhook 分发。
  2. **抗风控 B 站数据网关（`/api/bili/*`）**：提供小号扫码托管、Cookie 健康检查、WBI 签名、全局串行节流与风控自动熔断，对外暴露领域无关的 B 站只读数据接口。
  3. **远程运维控制面（`/api/v1/*`）**：提供节点健康检查、远程扫码登录、运行时配置热更新、历史场次查询与多渠道远程报警管理。
- **`MidoriArchive`（单一业务事实源）**：拥有全部补档站领域业务（`src/server/services/archiveSync/`），通过国内网关拉取原始 B 站数据，在本地进程内完成录播匹配、课代表目录解析、规则打分、LLM 推理、海外图库检索建档与 SQLite 落库。

### 跨仓库三条铁律

1. **国内网关管风控，香港站点管业务与海外图库**：`bili-live-tracker` 专注国内网络出口、小号托管与 WBI 节流熔断；`MidoriArchive` 专注领域编排、LLM 推理与海外元数据检索。
2. **故障严格隔离**：`bili-live-tracker` 的 B 站数据网关触发风控熔断时，绝不阻塞直播追踪心跳；`MidoriArchive` 遇到网关 `503 RISK_CONTROL_OPEN` 时立即优雅中止本轮同步，并记入 `ingest_jobs`。
3. **非草稿场次受保护**：自动同步对 `MidoriArchive` 中非草稿场次（`status = 'published'` / `'archived'`）仅允许增量追加新录播源、补齐空白落点/目录与更新 `availability` 存活状态，严禁覆盖人工维护的标题、快捷标签、关联作品、集数与状态。

---

## 2. 跨仓接口契约

### 2.1 Push：实时直播 Webhook（`bili-live-tracker` → `MidoriArchive`）

- 路由：`POST /api/ingest/live-webhook`
- 鉴权：`Authorization: Bearer <LIVE_INGEST_TOKEN>`（优先读取后台配置，未配置时回退至环境变量）
- 载荷：兼容 `bili-live-tracker` 原生事件（`live_start` / `live_update` / `live_end`）与 BililiveRecorder 录播姬事件（`SessionStarted` / `SessionEnded`），支持断流重连合并并幂等写入 `live_sessions`。
- 本仓 `/api/ingest/*` **仅保留此单一路由**。

### 2.2 Pull：通用 B 站受控网关（`MidoriArchive` → [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker)）

- 统一前缀：`${BILI_GATEWAY_URL}/api/bili/*`，鉴权：`Authorization: Bearer <BILI_GATEWAY_TOKEN>`，JSON 统一 `camelCase`。
- 完整端点参数与返回格式以 [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker) 仓库文档及本仓客户端 `src/server/services/archiveSync/biliGatewayClient.ts` 为准；本仓依赖的风控约定如下：
  - `503`（`code: "RISK_CONTROL_OPEN"`）：全局风控熔断，本仓立即中止本轮同步并记入 `ingest_jobs`。
  - 评论子熔断不触发 `503`：返回 `replies: null, replyCircuitOpen: true`，主流程继续。

### 2.3 运维控制面（`MidoriArchive` 后台 → [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker)）

`MidoriArchive` 后台 `owner` 通过 `/api/admin/tracker/*` 对接 [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker) 的 `/api/v1/*`，支持节点健康检查、远程扫码登录、运行时配置热改、历史直播场次补拉与报警渠道管理；具体路由以 [`bili-live-tracker`](https://github.com/LongXingLuoLuo/bili-live-tracker) 仓库及本仓 `src/server/routes/adminTracker.ts` 为唯一真相。
