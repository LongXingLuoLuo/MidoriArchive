# 跨仓库自动采集契约与 S3/S4 演进路线

> 本文档定义 `bili-live-tracker`（国内 VPS 采集端）与 `MidoriArchive`（Cloudflare Workers + D1 站点端）的跨仓库职责边界、本仓库已落地的直播存档底座，以及 **S3 阶段 `MidoriArchive` 侧的 4 项聚焦交付契约**。

---

## 1. 跨仓库架构与职责分工

全自动直播追踪、录播/切片抓取与 AI 识别流水线已统一收口至同级独立项目 **`bili-live-tracker`**，本仓库（`MidoriArchive`）不再维护定时爬虫脚本，也不再依赖第三方 Danmakus 实时接口。

```text
[国内 VPS: bili-live-tracker]
  ├── 核心模块：45s 直播状态轮询 [已上线，零 Cookie]
  │     └── 实时开播 / 改名换区 / 下播合并 ──► POST /api/ingest/live-webhook (写 D1 live_sessions)
  │
  └── 扩展模块：archive-sync [S3 规划中，默认关闭，每 3h 自动运行 + CLI 手动补跑]
        ├── B 站独立小号 CLI 扫码登录 (bili-auth.json，失效/风控通过 SMTP 邮件告警 [QQ 邮箱] 并优雅降级无 Cookie 模式)
        ├── WBI 签名 + 强制串行节流 (3–5s) + 412/-352 多级熔断（严禁拖垮 45s 直播心跳）
        ├── 完整录播发现（tracked_ups 固定 archiver 合集/空间 + 全站散投录播搜索）+ 简介/热评课代表候选原文轻量预筛（不移植时间轴解析器）
        ├── OpenAI 兼容便宜中转站 LLM 推理（识别作品/快捷标签/集数线索/L0–L4 落点，带单轮 Token 预算阀）
        ├── 切片三源发现（固定 clipper + 全站 7 天增量 + 老作品低频补捞）→ 硬过滤 → 多因子规则打分 → 批量 AI 裁决与延迟晋升
        └── 存量 BV 轮转存活巡检 ──► 调用下方 MidoriArchive /api/ingest/* 双向契约幂等落库

[Cloudflare Edge: MidoriArchive (本仓库)]
  ├── 前后台 SPA 托管 + D1 12 表存储
  ├── Worker 2 分钟 Cron (*/2 * * * *) 兜底轮询 B 站直播间状态写 live_sessions
  ├── 海外直连 Bangumi / TMDB / Steam 检索权威作品元数据与横竖双图
  └── 暴露 /api/ingest/* 接收国内节点幂等同步，推入后台「审核收件箱」或静默上架切片
```

### 跨仓库三条铁律
1. **国内抓 B 站 + 调廉价中转 LLM，海外查 TMDB / Steam / Bangumi**：扬长避短，国内 VPS 不直连 TMDB，Cloudflare Worker 不高频爬 B 站搜索/评论接口。
2. **故障严格隔离**：`bili-live-tracker` 的 `archive-sync` 默认关闭（`ARCHIVE_SYNC_ENABLED=true` 开启），任何风控或 LLM 异常均不得阻塞 45s 直播追踪或污染线上已发布数据。
3. **`published` 场次神圣不可覆盖**：自动同步对 `MidoriArchive` 中 `status = 'published'` 的场次只允许增量追加新录播源、补齐空白落点/目录、更新 `availability`，严禁改写人工确认过的标题、快捷标签、关联作品、集数与状态。

---

## 2. 本仓库已落地能力（Implemented）

前后台完整站点（S1/S2）与自建直播存档底座均已上线：

1. **实时 Webhook 接收端点（`POST /api/ingest/live-webhook`）**
   - 位于 `src/worker/routes/ingest.ts`，采用 `Authorization: Bearer <LIVE_INGEST_TOKEN>` 鉴权。
   - 同时兼容 `bili-live-tracker` 原生事件（`live_start` / `live_update` / `live_end`）与 BililiveRecorder 录播姬事件（`SessionStarted` / `SessionEnded`），通过 `reconcileRoomSnapshot` 自动处理 10 分钟断流重连合并、累计 `title_history_json` 并幂等写入 D1 `live_sessions`。
2. **Worker 2 分钟兜底轮询 Cron（`wrangler.jsonc` `*/2 * * * *`）**
   - 位于 `src/worker/index.ts` `scheduled` 处理器 → `pollBilibiliLiveStatus`，即使国内 Webhook 短暂网络抖动也能在边缘侧兜底记录开下播状态。
3. **历史直播数据抢救与后台手动导入**
   - 一次性抢救脚本 `scripts/rescue-danmakus.ts` 与后台导入接口 `POST /api/admin/live-sessions/import`、即时探测接口 `POST /api/admin/live-sessions/poll` 均已就绪；后台收件箱已支持直接从 `live_sessions` 检索并批量导入场次。

---

## 3. S3 规划：`MidoriArchive` 侧 4 项聚焦交付（Planned）

> **统一安全边界**：所有 `/api/ingest/*` 路由统一强制校验请求头 `Authorization: Bearer <LIVE_INGEST_TOKEN>`（复用现有环境变量 `LIVE_INGEST_TOKEN`），生产环境建议配合 Cloudflare WAF 锁定国内 VPS 出口 IP 白名单。请求与响应 JSON 字段统一使用 `camelCase`。

### 交付 1：补齐 5 个 `/api/ingest/*` 服务端接口

#### 1.1 `GET /api/ingest/context?recentDays=30`（拉取采集上下文）
供 `archive-sync` 每轮启动时一次性拉取增量对齐与打分所需快照：
- **Query**：`recentDays`（可选，默认 `30`）。
- **Response 核心字段**：
  - `streamer`：`{ uid, roomId, name }`（来自 `site.config.ts`）。
  - `trackedUps`：活跃（`is_active = 1` 且未拉黑）的 `Array<{ uid, name, role: "archiver" | "clipper" }>`。
  - `blocklist`：`{ uids: string[], bvids: string[] }`。
  - `works`：全量作品精简目录 `Array<{ id, title, aliases, category, status, currentEpisode, totalEpisodes, externalRef, activeVideoStreamCount }>`（供 AI 优先续接在追季数，以及挑选缺源老作品补捞切片）。
  - `recentStreams`：近 `recentDays` 天内的场次摘要 `Array<{ id, externalLiveId, streamDate, startTime, durationSec, title, status, hasAiDraft, workIds, videoBvids }>`。
  - `existingClipBvids`：已入库 `clips.bvid` 列表；`clipperHistoryCounts`：`Record<uploaderUid, activeClipCount>`（供计算常客散投 UP 信用分）。
  - `settings`：`{ streamQuickTags, clipFilterConfig }`（含 `scoring` 权重配置）。

#### 1.2 `POST /api/ingest/works/resolve`（海外检索高置信自动建档 `works`）
接收 AI 发现的新作品候选，在 Worker 侧直连 Bangumi / TMDB / Steam 校验并安全建档：
- **Request**：`{ candidates: Array<{ queryTitle: string, category: WorkCategory, seasonHint?: string | null, autoCreate?: boolean }> }`。
- **Response**：`{ ok: true, resolved: Array<{ queryTitle, workId, created, title, category, externalRef }>, unresolved: Array<{ queryTitle, reason, topCandidates }> }`。
- **服务端防污染护栏**：
  1. 复用 `workLookup` 检索内核，**仅当命中外部权威库高置信条目（具备确定 `externalRef`）时**才自动写入 `works`（一步带齐 `coverUrl`、`posterUrl`、`aliases`、`totalEpisodes`，初始状态 `in_progress`）；
  2. 按 `works.external_ref` 强幂等查重，已存在则直接返回既有 `workId`（`created: false`）；
  3. 未命中高置信匹配或歧义过大时（如主播造梗、口嗨简称、普通活动名），**绝不空手瞎建 `works`**，放入 `unresolved` 返回由上游记入 `streams.ai_draft_json.unresolvedNewWorks`。

#### 1.3 `POST /api/ingest/sync`（幂等批量落库场次、录播、切片与任务日志）
- **Request 核心结构**：
  - `idempotencyKey`（必填唯一键，如 `"archive-sync:2026-12-02T03:00:00Z"`）、`jobType`（如 `"cron_sync"` | `"manual_sync"`）。
  - `streams`：`Array<{ externalLiveId, streamDate, startTime, durationSec, title, quickTags, works: [{ workId, episodeEnd, progressNote, sortOrder }], videos: [{ bvid, title, uploaderUid, uploaderName, coverUrl, partIndex, partLabel, pages, workAnchors, chapterNotes }], aiDraft?: { summary, autoCreatedWorkIds, unresolvedNewWorks } }>`。
    - 其中 `videos[].chapterNotes`（可选）支持传候选原文 `{ authorName, authorUid?, rawText }`（推荐，上游仅做 `>= 2` 个 `MM:SS` / `HH:MM:SS` 时间戳轻量正则预筛并截断至 `16000` 字以内；来源于录播简介时署名填该录播的 `uploaderName` / `uploaderUid`），同时兼容保留可选的已解析结构 `{ authorName, authorUid?, items: [{ page, startSec, title }] }`。
    - 录播与切片的 `coverUrl` 统一传无 `@` 缩放参数的 `https://` 原图 URL（服务端入库前亦做规范化兜底）。
  - `clips`：`Array<{ bvid, workId, streamId, externalLiveId?, title, uploaderUid, uploaderName, coverUrl, durationSec, pubDate }>`。
  - `summary`：`{ status, cookieState, llmUsage, unmatchedArchives, clipScoreSamples?, warnings }`。
- **服务端幂等与护栏规则**：
  1. **二次 `blocklist` 守卫**：任何命中黑名单 `uid` 或 `bvid` 的录播、切片或课代表评论作者直接静默跳过，不中断整批写入。
  2. **`chapterNotes` 单一事实源解析与容错**：服务端收到 `chapterNotes.rawText`（且未传 `items`）时，落库前统一调用 `src/shared/timelineParser.ts` 的 `parseTimelineText(rawText)` 转为标准 `{ authorName, authorUid, items: [{ page, startSec, title }] }` 写入 `chapter_notes_json`（服务端防御性校验/截断 `rawText <= 16000` 字）；若解析后有效条目 `< 2` 条，直接静默忽略该 `chapterNotes`，不返回 `400` 中断整批同步；目标录播已有 `chapter_notes_json` 时不覆盖。
  3. **`published` 场次保护**：若 `externalLiveId` 命中的 `streams` 已处于 `published`，仅增量插入新 `(stream_id, bvid)` 录播源、补齐原本为空的 `work_anchors_json` / `chapter_notes_json`，**严禁改动** `title`、`quick_tags_json`、`stream_works`、集数或 `status`；新创建场次一律置为 `status = 'draft'`，且游戏域作品强制忽略 `episodeEnd`。
  4. **切片双键挂载与幂等**：`clips` 支持直接传 `streamId` 或传 `externalLiveId`（服务端自动反查对应 `streams.id`），校验至少具备 `workId` 或有效 `streamId` 其一后按 `bvid` 幂等写入（`availability = 'active'`）。
  5. **任务审计**：按 `idempotencyKey` 幂等写入或更新 `ingest_jobs` 表。

#### 1.4 `GET /api/ingest/availability-targets?limit=40`（获取待巡检存量 BV）
- 按 `last_checked_at ASC NULLS FIRST` 轮转抽取最久未巡检的 `stream_videos` 与 `clips`（注：当前 `clips` 表尚未有 `last_checked_at` 列，S3 落地时需同步为 `clips` 补充迁移列），返回 `{ ok: true, items: Array<{ kind: "video" | "clip", bvid: string, currentAvailability: "active" | "broken" }> }`。

#### 1.5 `POST /api/ingest/availability`（批量回写存量 BV 存活状态）
- **Request**：`{ idempotencyKey: string, updates: Array<{ kind: "video" | "clip", bvid: string, availability: "active" | "broken", checkedAt: string }> }`。
- 批量更新对应表记录的 `availability` 与 `last_checked_at`（保留 `broken` 档案不物理删除，支持申诉恢复后切回 `active`），并记录 `ingest_jobs`。

---

### 交付 2：扩展 `site_settings.clip_filter_config` 与后台设置面板

在 `src/shared/types.ts`、`src/worker/services/siteSettings.ts` 与后台 `/admin/settings` 中，为 `ClipFilterConfig` 增加多因子打分动态参数 `scoring`（支持 `bili-live-tracker` 实测采样 30 天真实切片分布后随时热调，零硬编码门槛）：
- `minRuleScoreForAi`（默认 `25`：进入批量 AI 裁决的最低规则分；不满分的新稿在 7 天窗口内可随热度自然发酵延迟晋升）
- `autoPublishMinScore`（默认 `55`：`ruleScore + aiQualityScore` 自动静默上架总分线）
- `officialCredit`（默认 `35`：主播官号切片基础信用分）
- `trackedClipperCredit`（默认 `30`：`tracked_ups` 活跃固定切片员信用分）
- `repeatUploaderCredit`（默认 `15`：库内已有不少于阈值有效切片的常客散投 UP 信用分）
- `repeatUploaderMinClips`（默认 `2`：触发常客散投信用分的最少历史有效切片数）

---

### 交付 3：完善后台审核收件箱 AI 草稿提示与采集状态面板

1. **收件箱与场次编辑弹窗消费 `streams.ai_draft_json`**：
   - 展示 AI 归纳的本场一句话摘要 `summary`；
   - 对本轮由 `/api/ingest/works/resolve` 自动新建的作品（`autoCreatedWorkIds`）显示醒目柔和标记，方便站长扫一眼确认，或一键点开「换源 / 删除」修正；
   - 展示外部库未高置信命中的候选词 `unresolvedNewWorks`，支持点击直接带入作品搜索框手动建档关联。
2. **新增轻量 `ingest_jobs` 采集状态区**：
   - 在后台展示最近同步任务状态、Cookie 健康度、单轮 LLM Token 消耗、风控告警，以及未能唯一消歧的散投/固定录播列表（`unmatchedArchives`，支持一键复制 BV 认领挂载）。

---

### 交付 4：跨仓库联调验收节奏与 S4 预留演进

| 阶段 | 涉及仓库 | 核心目标与验收准入 |
| --- | --- | --- |
| **S3 Phase 1：接口与采样底座** | `MidoriArchive` + `bili-live-tracker` | 本仓完成上述 5 个 `/api/ingest/*` 接口、`clip_filter_config.scoring` 与后台状态面板并通过单测；上游完成扫码登录、WBI 节流熔断及 30 天真实切片采样报告，敲定初始打分阈值。 |
| **S3 Phase 2：场次/录播/AI 建档联调** | `bili-live-tracker` → `MidoriArchive` | 跑通 `live_sessions` 下播 20 分钟冷静期建草稿、固定+散投录播匹配（含 `partIndex` 分段）、课代表提取、海外检索直建 `works` 与 `L0–L4` 落点；验证重跑 2 次 100% 幂等且绝不污染 `published` 场次。 |
| **S3 Phase 3：切片上架与无人值守** | `bili-live-tracker` → `MidoriArchive` | 开启每 3 小时自动调度与存量 BV 存活巡检；连续观察 3 天无 `412` 风控、45s 直播心跳零中断、熟人切片顺畅上架、噪音被拦截、`blocklist` 拉黑后永不复抓。 |
| **S4：社区协助与历史按需回溯** | `MidoriArchive` | 接入 Cloudflare Turnstile + 加盐 `ip_hash` 限流，开启 `/api/suggestions/*` 粉丝免登录补全/纠错前端并合流至审核收件箱；按作品热度分批回溯早期高价值看剧与游戏档案。 |
