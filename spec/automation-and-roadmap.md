# 跨仓库自动采集契约与 S3/S4 演进路线

> 本文档定义 `bili-live-tracker`（国内 VPS 采集端）与 `MidoriArchive`（香港轻量纯自托管站点端：Bun + Hono + `bun:sqlite` WAL）的跨仓库职责边界、本仓库已全面落地的直播存档与 S3 服务端采集能力，以及后续跨仓库联调与 S4 演进路线。

---

## 1. 跨仓库架构与职责分工

全自动直播追踪、录播/切片抓取与 AI 识别流水线已统一收口至同级独立项目 **`bili-live-tracker`**，本仓库（`MidoriArchive`）不再维护定时爬虫脚本，也不再依赖第三方 Danmakus 实时接口。

```text
[国内 VPS: bili-live-tracker]
  ├── 核心模块：45s 直播状态轮询 [已上线，零 Cookie]
  │     └── 实时开播 / 改名换区 / 下播合并 ──► POST /api/ingest/live-webhook (写 SQLite live_sessions)
  │
  └── 扩展模块：archive-sync [上游推进中，默认关闭，每 3h 自动运行 + CLI 手动补跑]
        ├── B 站独立小号 CLI 扫码登录 (bili-auth.json，失效/风控通过邮件告警并优雅降级无 Cookie 模式)
        ├── WBI 签名 + 强制串行节流 (3–5s) + 412/-352 多级熔断（严禁拖垮 45s 直播心跳）
        ├── 完整录播发现（tracked_ups 固定 archiver 合集/空间 + 全站散投录播搜索）+ 简介/热评课代表候选原文轻量预筛（不移植时间轴解析器）
        ├── OpenAI 兼容便宜中转站 LLM 推理（识别作品/快捷标签/集数线索/L0–L4 落点，带单轮 Token 预算阀）
        ├── 切片三源发现（固定 clipper + 全站 7 天增量 + 老作品低频补捞）→ 硬过滤 → 多因子规则打分 → 批量 AI 裁决与延迟晋升
        └── 存量 BV 轮转存活巡检 ──► 调用下方 MidoriArchive /api/ingest/* 双向契约幂等落库

[香港轻量纯自托管: MidoriArchive (本仓库)]
  ├── Bun + Hono 单容器托管前后台 SPA + SQLite WAL 15 张核心表 + /api/media/proxy 海外图磁盘缓存
  ├── 进程内每 2 分钟兜底轮询（src/server/services/livePollScheduler.ts）写 live_sessions
  ├── 海外直连 Bangumi / TMDB / Steam / IGDB / VNDB 检索权威作品元数据，并支持 7 源换图（含 SteamGridDB / AniList）与感知哈希去重
  └── 暴露完整 /api/ingest/* 双向契约 [本仓已落地]，接收国内节点幂等同步并推入后台「审核收件箱」或静默上架切片
```

### 跨仓库三条铁律
1. **国内抓 B 站 + 调廉价中转 LLM，海外查 TMDB / Steam / Bangumi / IGDB / VNDB / AniList / SteamGridDB**：扬长避短，国内 VPS 不直连海外影视图库，香港站点端不高频爬 B 站搜索/评论接口。
2. **故障严格隔离**：`bili-live-tracker` 的 `archive-sync` 默认关闭（`ARCHIVE_SYNC_ENABLED=true` 开启），任何风控或 LLM 异常均不得阻塞 45s 直播追踪或污染线上已发布数据。
3. **`published` 场次神圣不可覆盖**：自动同步对 `MidoriArchive` 中 `status = 'published'` 的场次只允许增量追加新录播源、补齐空白落点/目录、更新 `availability`，严禁改写人工确认过的标题、快捷标签、关联作品、集数与状态。

---

## 2. 本仓库已落地能力（Implemented）

前后台完整站点（S1/S2）、纯自托管运行时与 **S3 阶段 `MidoriArchive` 本仓全部服务端与后台能力**均已落地并通过单测验收。

> **统一安全边界**：所有 `/api/ingest/*` 路由（位于 `src/server/routes/ingest.ts`）统一强制校验请求头 `Authorization: Bearer <LIVE_INGEST_TOKEN>`（复用环境变量 `LIVE_INGEST_TOKEN`；生产环境可在 Caddy 反代层或宿主机防火墙按需配合国内 VPS 出口 IP 白名单限制）。请求与响应 JSON 字段统一使用 `camelCase`。

### 2.1 实时 Webhook 与 5 个 S3 `/api/ingest/*` 服务端接口 `[已实现]`

核心实现分布于 `src/server/routes/ingest.ts`、`src/server/services/liveSessions.ts`、`src/server/services/ingestReadResolve.ts` 与 `src/server/services/ingestSync.ts`：

1. **`POST /api/ingest/live-webhook`（实时开下播事件写入 `live_sessions`）**
   - 同时兼容 `bili-live-tracker` 原生事件（`live_start` / `live_update` / `live_end`）与 BililiveRecorder 录播姬事件（`SessionStarted` / `SessionEnded`），通过 `reconcileRoomSnapshot` 自动处理 10 分钟断流重连合并、累计 `title_history_json` 并幂等写入 SQLite `live_sessions`。
2. **`GET /api/ingest/context?recentDays=30`（拉取采集上下文）**
   - `recentDays` 可选（默认 `30`，上限 `365`）。
   - 返回 `streamer`（`{ uid, roomId, name }`）、活跃且未拉黑的 `trackedUps`、`blocklist`（`{ uids, bvids }`）、全量作品精简目录 `works`（含 `activeVideoStreamCount`）、近 `recentDays` 天内非归档 `recentStreams`、`existingClipBvids`、`clipperHistoryCounts`（活跃切片按 `uploaderUid` 计数），以及 `settings`（`streamQuickTags` 与含 `scoring` 的生效 `clipFilterConfig`）。
3. **`POST /api/ingest/works/resolve`（海外检索高置信自动建档 `works`）**
   - 接收候选列表（单批上限 `30`）：`{ candidates: Array<{ queryTitle, category, seasonHint?, autoCreate? }> }`，返回 `{ ok: true, resolved, unresolved }`。
   - **防污染护栏**：复用 `workLookup` 检索内核，**仅当命中外部权威库高置信条目（具备确定 `externalRef` 且同域无歧义）时**才自动写入 `works`（带齐标准化横竖双图、别称与总集数，初始状态 `in_progress`）；按 `works.external_ref` 强幂等查重；低置信、歧义或 `autoCreate === false` 时返回 `unresolved` 不污染 `works`。
   - **跨仓库状态枚举约束**：`works.status` 仅接受影音 3 档（`in_progress` / `completed` / `paused`）与游戏 4 档（`in_progress` / `completed` / `recurring` / `paused`）；上游 `bili-live-tracker`（`archive-sync`）侧如涉及状态映射或推荐，严禁再使用已废弃的 `completed_offline`、`tried`、`dropped`。
4. **`POST /api/ingest/sync`（幂等批量落库场次、录播、切片与任务日志）**
   - 单批支持最多 `200` 场 `streams` 与 `500` 条 `clips`，强制要求 `idempotencyKey`、`jobType`（默认 `"cron_sync"`）与 `summary`（含状态 `running | succeeded | partial | failed | aborted_risk_control`、`cookieState`、`llmUsage`、`unmatchedArchives`、`clipScoreSamples?`、`warnings`）。
   - **服务端护栏与幂等规则**：
     - **二次 `blocklist` 守卫**：命中黑名单 `uid` 或 `bvid` 的录播、切片或课代表作者静默跳过，不中断整批写入。
     - **`chapterNotes` 单一事实源解析与容错**：优先支持上游透传候选原文 `{ authorName, authorUid?, rawText }`（服务端截断至 `16000` 字以内并调用 `src/shared/timelineParser.ts` 的 `parseTimelineText` 解析；有效条目 `< 2` 条时静默忽略不报错），同时兼容已解析 `{ authorName, authorUid?, items }`；目标录播已有目录时不覆盖。
     - **`published` 场次保护**：已发布或已归档场次仅允许增量新增 `(stream_id, bvid)` 录播源并补齐原本为空的 `work_anchors_json` / `chapter_notes_json`，严禁改动标题、快捷标签、关联作品、集数或状态；新建场次一律置为 `draft`，游戏域强制清空 `episodeEnd`。
     - **封面规范化与切片双键挂载**：入库前规范化去除 `@` 缩放参数并转 `https://`；`clips` 支持 `streamId` 或 `externalLiveId` 自动反查，校验至少关联作品或场次其一后按 `bvid` 幂等写入/补全，并执行 `maxPerWork` / `maxPerStream` 触顶保护。
     - **任务审计**：按 `idempotencyKey` 幂等写入或更新 `ingest_jobs` 表（合并服务端统计 `serverStats` 写入 `summary_json`）。
5. **`GET /api/ingest/availability-targets?limit=40`（获取待巡检存量 BV）**
   - `limit` 可选（默认 `40`，上限 `200`）；基于 `stream_videos.last_checked_at` 与已落地迁移的 `clips.last_checked_at`，过滤黑名单后按 `last_checked_at ASC NULLS FIRST` 轮转抽取最久未检记录返回。
6. **`POST /api/ingest/availability`（批量回写存量 BV 存活状态）**
   - 单批上限 `500` 条；在 SQLite 原子事务（`db.transaction`）内批量更新对应 `stream_videos` / `clips` 的 `availability` 与 `last_checked_at`（保留 `broken` 档案不物理删除，支持恢复切回 `active`），并幂等记录 `ingest_jobs`。

### 2.2 `clip_filter_config.scoring` 动态打分参数与后台设置面板 `[已实现]`

已在 `src/shared/types.ts`、`src/server/services/siteSettings.ts` 与后台 `/admin/settings`（`SettingsManager.tsx`，`owner` 专属）完整落地 `ClipFilterConfig.scoring` 6 项动态打分参数（支持热调与一键重置，零硬编码门槛）：
- `minRuleScoreForAi`（默认 `25`：进入批量 AI 裁决的最低规则分；不满分的新稿在 7 天窗口内可随热度自然发酵延迟晋升）
- `autoPublishMinScore`（默认 `55`：`ruleScore + aiQualityScore` 自动静默上架总分线）
- `officialCredit`（默认 `35`：主播官号切片基础信用分）
- `trackedClipperCredit`（默认 `30`：`tracked_ups` 活跃固定切片员信用分）
- `repeatUploaderCredit`（默认 `15`：库内已有不少于阈值有效切片的常客散投 UP 信用分）
- `repeatUploaderMinClips`（默认 `2`：触发常客散投信用分的最少历史有效切片数）

### 2.3 后台审核收件箱 AI 草稿提示与「自动采集状态」弹窗 `[已实现]`

- **AI 草稿消费（`InboxManager.tsx`）**：读取 `streams.ai_draft_json`，展示本场一句话摘要 `summary`、标记自动新建的作品 `autoCreatedWorkIds`（方便快速核对、换源或删除），并列出外部库未高置信命中的候选词 `unresolvedNewWorks` 供点击带入搜索框手动建档关联。
- **采集状态弹窗（`IngestStatusDialog.tsx` + `GET /api/admin/ingest-jobs`）**：展示最近同步/巡检任务状态、Cookie 健康度、LLM Token 消耗、服务端变更统计与风控告警，并支持对未匹配录播（`unmatchedArchives`）一键复制 BV 或通过候选场次选择器直接「认领挂载」（已挂载条目自动标绿并支持点击直达对应场次）。

### 2.4 进程内 2 分钟直播兜底轮询与历史数据导入 `[已实现]`

- **进程内兜底轮询（`src/server/services/livePollScheduler.ts`）**：由 `src/server/index.ts` 启动，受 `ENABLE_LIVE_POLL_CRON` 开关控制（默认开启），每 `120_000ms` 调用 `pollBilibiliLiveStatus` 兜底记录开下播状态；内置布尔互斥锁防止慢请求重入，监听 `SIGTERM` / `SIGINT` 优雅停止并关闭 SQLite 连接。
- **历史数据抢救、回溯脚本集与手动导入**：一次性历史抢救脚本 `scripts/rescue-danmakus.ts`、历史档案回溯脚本集（`scripts/backfill-phase1-2.ts`、`scripts/backfill-phase3.ts`、`scripts/backfill-apply.ts` 及 `scripts/backfill/`，用于专栏解析、UP 空间补全、作品对齐与幂等入库）、后台导入接口 `POST /api/admin/live-sessions/import`、即时探测接口 `POST /api/admin/live-sessions/poll` 及收件箱批量导入弹窗均已就绪。

---

## 3. 待推进路线：跨仓库联调与 S4 演进（Planned）

`MidoriArchive` 本仓的纯自托管运行时与 S3 服务端/后台交付已全部就绪；后续工作聚焦于等待国内 VPS `bili-live-tracker` 完成 `archive-sync` 扩展模块后推进三阶段跨仓库联调验收，以及 S4 社区协助能力开放：

| 阶段 | 涉及仓库 | 核心目标与验收准入 |
| --- | --- | --- |
| **S3 Phase 1：上游底座与采样调参** | `bili-live-tracker` → `MidoriArchive` | 上游完成 B 站小号扫码登录、WBI 节流熔断及 30 天真实切片采样报告；对照采样分布通过 `/admin/settings` 热调 `clip_filter_config.scoring` 初始阈值，并与本仓已落地的 5 个 `/api/ingest/*` 接口完成联调冒烟。 |
| **S3 Phase 2：场次 / 录播 / AI 建档联调** | `bili-live-tracker` → `MidoriArchive` | 跑通 `live_sessions` 下播 20 分钟冷静期建草稿、固定+散投录播匹配（含 `partIndex` 分段）、课代表原文提取与本仓统一解析、海外检索直建 `works` 与 `L0–L4` 落点；验证重跑 2 次 100% 幂等且绝不污染 `published` 场次。 |
| **S3 Phase 3：切片上架与无人值守** | `bili-live-tracker` → `MidoriArchive` | 开启每 3 小时自动调度与存量 BV 存活巡检；连续观察 3 天无 `412` 风控、45s 直播心跳零中断、熟人切片顺畅上架、噪音被拦截、`blocklist` 拉黑后永不复抓。 |
| **S4：社区协助与历史按需回溯** | `MidoriArchive` | 粉丝免登录反馈能力（`/api/suggestions/*` + `/admin/suggestions`，含可选 Turnstile、站内挑战校验、加盐 `ip_hash` 限流与 `dedupe_key` 同类合并）及历史档案回溯脚本工具链均已落地；后续按需推进存量历史分批回溯与社区体验持续迭代。 |
