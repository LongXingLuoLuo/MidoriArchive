# 核心关系与极简数据模型

> 本文档定义 MidoriArchive 的实体心智模型、核心业务不变量与 12 张 Cloudflare D1（SQLite + Drizzle ORM）核心表职责索引。
> **精确列定义与索引唯一真相**：请直接查阅 `src/worker/db/schema.ts`；**DTO 与 JSON 列结构定义**：请查阅 `src/shared/types.ts`。

---

## 1. 实体关系心智模型（12 张核心表）

```text
  ┌─────────────────┐   external_live_id    ┌──────────────┐          ┌────────────────┐          ┌──────────────┐
  │  live_sessions  │ ────────────────────► │   streams    │◄────────►│  stream_works  │◄────────►│    works     │
  │ (实时直播台账)   │  live_id 幂等映射建场  │  (直播场次)   │  多对多   │ (场次作品关联   │  多对多   │(物理单表作品) │
  └─────────────────┘                       └──┬───────┬───┘          │ + 可选集数/备注)│          │ watch / game │
                                               │       │              └────────────────┘          └──────┬───────┘
                                               │       │ 1:N                                             │
                       (明确场次时可选关联) ────┘       ▼                                                 │ 1:N (优先主挂)
                                │            ┌─────────────────────┐                                     ▼
                                ▼            │    stream_videos    │                              ┌──────────────┐
                         ┌──────────────┐    │   (场次完整录播池)   │                              │    clips     │
                         │    clips     │◄───│ · L0–L4 作品精准落点 │  (无关联作品时可仅挂场次)     │ (相关直播切片)│
                         └──────────────┘    │ · 同 UP 多段分组     │                              └──────────────┘
                                             │ · 降级课代表目录     │
                                             └─────────────────────┘

  全局支撑与风控层：tracked_ups (跟踪 UP 名单) · contributors (贡献者与特别鸣谢) · blocklist (UID/BV 黑名单)
                   site_settings (动态配置) · suggestions (粉丝协助预留) · ingest_jobs (采集执行日志)
```

### 实体归属原则
- **`live_sessions` → `streams` 台账解耦**：`live_sessions` 承接国内 `bili-live-tracker` Webhook、Worker 2 分钟 Cron 兜底轮询及历史 Danmakus 抢救的原始开下播流水（含 `title_history_json`）；经过筛选（下播稳定且非测试断流场）或人工导入后，以 `streams.external_live_id = live_sessions.live_id` 1:1 幂等生成 `streams` 业务场次。
- **物理单表 `works`，应用层双域**：始终保持单张 `works` 主表不物理拆表（保护 `stream_works`、`clips`、`stream_videos.work_anchors_json`、`suggestions` 统一关联），按 `category` 逻辑划分为影音域（`watch`）与游戏域（`game`）。
- **`works` ↔ `streams` 双向直连**：通过 `stream_works` 多对多关联。即使某场录播缺失或因版权下架，`works`、`streams` 与 `stream_works` 档案关系依然永久保留。
- **`stream_videos` 挂于 `streams` 下**：`(stream_id, bvid)` 联合唯一，支持多录播员备份共存，以及同一录播员将单场拆分为多段 BV（multipart），内聚 `work_anchors_json` 与 `chapter_notes_json`。
- **`clips` 优先挂 `works`**：`bvid` 全局唯一，优先关联 `work_id`（正片录播阵亡后作品页仍有切片可看）；能锁定直播场次时同时关联 `stream_id`；杂谈/歌回切片可仅挂 `stream_id`，禁止无归属孤儿切片入库。

---

## 2. 核心业务规则与不变量

### 2.1 作品分域、5 类分类与双图规范
- **严格 5 类 `works.category` 映射双域 `WorkDomain`**：
  - **影音域（`watch`）**：`anime`（番剧，默认按季建档）| `movie`（电影 / 剧场版）| `series`（剧集 / 纪录片）| `other`（非游戏兜底）
  - **游戏域（`game`）**：`game`（游戏）
- **双图与防盗链**：外部检索建档自动分离写入 16:9 横图 `cover_url` 与 2:3 竖图 `poster_url`；全站主卡片统一按 16:9 容器渲染（缺横图或遇到竖图/方图时由 `CoverMedia` 自动以同图虚化铺底 + 居中完整展示兜底），所有外链图片强制 `https://` 与 `referrerPolicy="no-referrer"`。

### 2.2 `L0–L4` 落点与多段录播（Multipart）分组规则
系统针对「每条 `stream_videos` × 每部关联 `work_id`」在 `work_anchors_json` 中维护 `L0–L4` 落点，并支持同 UP 分卷录播自动编组（纯函数实现见 `src/shared/videoSources.ts`）：

| 级别 | `WorkAnchor` 结构 | 语义与生成外链 | 前台表现 |
| --- | --- | --- | --- |
| **`L0` 显式无关** | `{ level: 0 }` | 显式声明该录播（常见于多段录播的某一段）**不包含**该作品内容 | 在该作品视角下排除此分段，不误导观众跳错段 |
| **`L1` 独立稿件** | `{ level: 1 }` | 该 BV 本身即为该作品专切稿件 → `/video/{bvid}` | 「独立稿件」直达 |
| **`L2` 分 P 定位** | `{ level: 2, page }` | 多 P 录播中指定分 P 命中该作品 → `/video/{bvid}?p={page}` | `P{page}` 直达 |
| **`L3` 秒级空降** | `{ level: 3, page?, startSec }` | 命中分 P / 课代表起始秒数 → `/video/{bvid}?p={page}&t={startSec}` | 空降 `P{page} · mm:ss` |
| **`L4` 全场兜底** | `{ level: 4 }` | 单 P 整场录播且暂无精确时间戳 → `/video/{bvid}` | 原稿开头兜底 |

- **多段录播（Multipart）分组与缺段检测**：
  - 当同一录播员将一场直播拆成多个 BV 投稿时，使用 `part_index`（整数 `1–99`）与可选 `part_label`（`≤ 40` 字，如 `"上"`、`"下半场"`、`"影之刃零段"`）标识。
  - `groupStreamVideos` 按 `uploaderUid`（无 UID 时回退 `uploaderName`）将带 `part_index` 的源自动聚合成 `multipart` 组并按段号升序排列；无 `part_index` 的源保持独立 `single` 组。
  - **缺段检测（`hasGaps`）**：若组内最大 `part_index` 为 $N$，系统自动检测 `1..N` 中缺失的序号生成 `missing` / `missing-range`（连续缺段 `> 20` 时折叠为区间）槽位，连同 `availability = 'broken'` 分段一起在前后台显式提示缺段，绝不静默吞掉断档。
  - 在具体作品详情视角下（`buildWorkVideoSourceGroups`），若某 `multipart` 组所有分段对该作品均为 `level: 0`，则整组自动隐藏；若有分段命中 `L1–L3` 精准落点，则优先选该分段作为主跳转源。

### 2.3 双域差异化状态与互斥字段约束
1. **按域校验 `works.status`**：
   - **影音域（`watch`，5 档）**：`in_progress`（正在看）| `completed`（已看完）| `completed_offline`（已私下补完）| `paused`（断章中）| `dropped`（已放弃）。
   - **游戏域（`game`，7 档）**：`in_progress`（游玩中）| `completed`（已通关）| `completed_offline`（已私下通关）| `recurring`（常驻）| `tried`（浅尝 / 试玩）| `paused`（暂搁）| `dropped`（已放弃）。
2. **双域互斥字段硬约束（跨域改分类时自动清洗）**：
   - **游戏域（`category = 'game'`）**：强制禁用并清空 `works.current_episode = null`、`works.total_episodes = null` 以及关联 `stream_works.episode_end = null`（不触发集数推进）；仅使用 `works.progress_summary`（一句进度摘要）与 `stream_works.progress_note`。
   - **影音域（`category != 'game'`）**：强制清空 `works.progress_summary = null`；使用 `current_episode` / `total_episodes`，且当 `stream_works.episode_end` 写入正整数时自动向上推进 `works.current_episode = max(current_episode, episode_end)`。
3. **`completed_offline` 进度条诚实规则**：影音作品标为「已私下补完」时，保留实际在直播间看过的 `current_episode / total_episodes` 比例（`dropped` 不渲染进度条，仅真正在直播间看完的 `completed` 无集数时才兜底 100%），**严禁把 `completed_offline` 硬拉满 100%**。

### 2.4 时间轴彻底降级（`chapter_notes_json`）
- 不设独立时间轴表或段落枚举；仅在 `stream_videos.chapter_notes_json` 中内聚弱依赖提取到的课代表目录 `{ authorName, authorUid?, items: [{ page, startSec, title }] }`。有则展示可点击空降列表并署名作者，无则静默省略。

### 2.5 `blocklist` 事务级（D1 Batch）联动清理规则
对 `target_type = 'uid' | 'bvid'` 拉黑时，后端通过 D1 `batch` 原子执行清理并永久防复抓：
- **按 `uid` 拉黑**：① `tracked_ups` 对应记录置 `is_active = 0, show_in_thanks = 0`；② 物理删除 `contributors` 中该 `uid` 记录；③ 物理删除 `uploader_uid = uid` 的 `stream_videos` 与 `clips`；④ 清空 `chapter_notes_json` 中 `authorUid = uid` 的课代表目录；⑤ **保留 `works` 与 `streams` 壳子不删**；⑥ 写入 `blocklist`。
- **按 `bvid` 拉黑**：立即物理删除对应 `bvid` 的 `stream_videos` 与 `clips`，保留场次与作品档案，并写入 `blocklist`。
- **辅助可读快照不阻断核心写事务**：依赖外部平台元数据的可读快照字段（如 `blocklist.target_name`）必须与核心清理事务解耦——按「调用方透传 → 清理前本地记录回填 → 已有缓存保留 → 事务后远程尽力补拉」逐级取数；外部接口风控、超时或稿件失效时静默降级，绝不阻断主写事务，并辅以独立 `sync` 接口按需刷新存量记录。

### 2.6 `published` 场次保护红线
当 `streams.status = 'published'`（已经人工审核发布）时，任何外部自动同步接口（如 S3 `/api/ingest/sync`）**严禁覆盖**人工确认过的 `title`、`quick_tags_json`、`stream_works`（作品列表、集数、备注）与 `status`；仅允许增量追加新发现的 `stream_videos`、补齐原本为空的 `work_anchors_json` / `chapter_notes_json`，以及更新 `availability`。

### 2.7 视频图、直播图存储与展示边界及选图规范
- **数据层只存干净原图**：`works`、`stream_videos`、`clips`、`live_sessions`、`tracked_ups`、`contributors` 中的图片 URL 一律存标准化 `https://` 原图，不写入 `@` 缩放参数。
- **当前展示边界（与最新代码对齐）**：
  - 作品双图（`works.cover_url` / `poster_url`）、完整录播封面（`stream_videos.cover_url`，由作品详情 `RecordingCard` 渲染，缺图时自动回退作品 `cover_url` / `poster_url`）与切片封面（`clips.cover_url`）均已在前台实际渲染。
  - 直播间原始封面（`live_sessions.cover_url`）与公开场次列表摘要字段 `firstVideoCoverUrl` 目前后端已采集/返回，前后台页面暂不直接渲染。
- **后续开放直播场次图展示的选图规范**：
  - 直播间固定 `user_cover` 连续多场往往完全相同，不可单独充当场次差异化封面；若未来在场次列表展示封面，应拆分存储 `user_cover` 与当场关键帧 `keyframe`，并按 **「关联作品封面 / 首条录播封面 / 当场 `keyframe` → 兜底 `user_cover`」** 优先级回退。
  - 多 P 录播若需分 P 预览图，可从 B 站稿件接口 `pages[].first_frame`（`/bfs/storyff/`）采集首帧图。

### 2.8 JSON 载荷 `camelCase` 契约
数据库表列名遵循 SQLite 惯例使用 `snake_case`，但**所有 `*_json` 文本列内部序列化的 JSON 对象键名一律使用 `camelCase`**（与前后端 TypeScript DTO 零转换对齐，精确类型见 `src/shared/types.ts`）：
- `live_sessions.title_history_json`：`Array<{ title: string; area?: string | null; at: number }>`
- `stream_videos.pages_json`：`Array<{ page: number; part: string; durationSec: number }>`
- `stream_videos.work_anchors_json`：`Record<string, { level: 0 | 1 | 2 | 3 | 4; page?: number; startSec?: number }>`
- `stream_videos.chapter_notes_json`：`{ authorName: string; authorUid?: string | null; items: Array<{ page: number; startSec: number; title: string }> }`
- `streams.ai_draft_json`（S3 约定）：`{ summary?: string; autoCreatedWorkIds?: string[]; unresolvedNewWorks?: Array<{ candidateTitle: string; category?: string; reason?: string }> }`

---

## 3. 12 张核心表职责速查索引

> 通用约定：文本主键统一使用 UUID/ULID `TEXT`（`live_sessions` 用 `live_id`，`tracked_ups` 用 `uid`，`site_settings` 用 `key`），布尔值存 `INTEGER (0/1)`，时间戳存 UTC ISO-8601 字符串，直播日期 `stream_date` 按 `Asia/Shanghai` 开播当日 `YYYY-MM-DD` 记录（跨零点不拆场）。完整 Drizzle 定义见 [`src/worker/db/schema.ts`](../src/worker/db/schema.ts)。

| # | 表名 | 主键 / 关键唯一约束 | 核心职责与关键不变量 |
| --- | --- | --- | --- |
| 1 | `live_sessions` | PK: `live_id` | 实时直播原始台账（源：`webhook` / `bili_poll` / `danmakus`）；维护 10 分钟断流合并、`is_finish` 与 `title_history_json`。 |
| 2 | `works` | PK: `id` · UQ: `slug`, `external_ref` | 物理单表作品库（`watch` 4 类 + `game` 1 类）；维护双域差异化 `status`、互斥进度字段、横竖双图与 `search_text`。 |
| 3 | `streams` | PK: `id` · UQ: `external_live_id` | 直播业务场次（`draft` / `published` / `archived`）；`external_live_id` 对应 `live_sessions.live_id`，承载 `quick_tags_json` 与 `ai_draft_json`。 |
| 4 | `stream_works` | PK: `(stream_id, work_id)` | 场次 ↔ 作品双向多对多关联（级联删除）；影音可选填 `episode_end` 推进作品集数，游戏仅用 `progress_note`。 |
| 5 | `stream_videos` | PK: `id` · UQ: `(stream_id, bvid)` | 场次完整录播池；维护 `part_index`/`part_label` 分段、`pages_json`、`work_anchors_json`（`L0–L4`）、`chapter_notes_json` 与 `availability`。 |
| 6 | `clips` | PK: `id` · UQ: `bvid` | 相关直播切片（外键 `SET NULL`）；至少关联 `work_id` 或 `stream_id` 其一，`availability` 标记存活状态。 |
| 7 | `tracked_ups` | PK: `uid` | 固定跟踪 UP 名单（`archiver` 录播员 \| `clipper` 切片员）；独立控制巡检开关 `is_active` 与致谢展示开关 `show_in_thanks`。 |
| 8 | `contributors` | PK: `id` · UQ: `uid` (可空) | 贡献者与特别鸣谢名单；支持 B 站 UID 自动拉取昵称头像或非 B 站同好纯手填。 |
| 9 | `blocklist` | PK: `(target_type, target_value)` | 全局防复抓黑名单（`uid` \| `bvid`）；写入时触发 D1 batch 清理关联录播/切片/目录，采集与展示端双重拦截。 |
| 10 | `site_settings` | PK: `key` | 运行期动态 JSON 配置（`stream_quick_tags`、`clip_filter_config`、`work_lookup_config`），经 Zod 校验并提供代码默认值兜底。 |
| 11 | `suggestions` | PK: `id` | [S4 预留] 粉丝协助补全与纠错待审池（4 类 `type`，`pending`/`approved`/`rejected`，存加盐 `ip_hash`）。 |
| 12 | `ingest_jobs` | PK: `id` · UQ: `idempotency_key` | 自动采集与巡检任务幂等日志（`running`/`succeeded`/`failed`），`summary_json` 记录 LLM token、未匹配录播与告警摘要。 |
