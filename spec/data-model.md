# 核心关系与极简数据模型

> 本文档定义 MidoriArchive 的实体心智模型、核心业务不变量与 15 张 SQLite（`bun:sqlite` WAL + Drizzle ORM）核心表职责索引。
> **精确列定义与索引唯一真相**：请直接查阅 `src/server/db/schema.ts`；**DTO 与 JSON 列结构定义**：请查阅 `src/shared/types.ts`。

---

## 1. 实体关系心智模型（15 张核心表）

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
                   site_settings (动态配置) · suggestions (粉丝反馈与协助待审池) · ingest_jobs (采集执行日志)

  鉴权与审计层：    admin_users (管理员白名单) ──1:N (ON DELETE CASCADE)──► admin_login_codes (协管限时一次性登录码)
                   admin_audit_logs (后台写操作与认证事件 Append-Only 审计日志)
```

### 实体归属原则
- **`live_sessions` → `streams` 台账解耦**：`live_sessions` 承接国内 `bili-live-tracker` Webhook、进程内 2 分钟兜底轮询（`src/server/services/livePollScheduler.ts`）及历史 Danmakus 抢救的原始开下播流水（含 `title_history_json`）；经过筛选（下播稳定且非测试断流场）或人工导入后，以 `streams.external_live_id = live_sessions.live_id` 1:1 幂等生成 `streams` 业务场次。
- **物理单表 `works`，应用层双域**：始终保持单张 `works` 主表不物理拆表（保护 `stream_works`、`clips`、`stream_videos.work_anchors_json`、`suggestions` 统一关联），按 `category` 逻辑划分为影音域（`watch`）与游戏域（`game`）。
- **`works` ↔ `streams` 双向直连**：通过 `stream_works` 多对多关联。即使某场录播缺失或因版权下架，`works`、`streams` 与 `stream_works` 档案关系依然永久保留。
- **`stream_videos` 挂于 `streams` 下**：`(stream_id, bvid)` 联合唯一，支持多录播员备份共存，以及同一录播员将单场拆分为多段 BV（multipart），内聚 `work_anchors_json` 与 `chapter_notes_json`。
- **`clips` 优先挂 `works`**：`bvid` 全局唯一，优先关联 `work_id`（正片录播阵亡后作品页仍有切片可看）；能锁定直播场次时同时关联 `stream_id`；杂谈/歌回切片可仅挂 `stream_id`，禁止无归属孤儿切片入库。
- **后台鉴权与审计解耦**：`admin_login_codes` 通过 `target_uid` 级联关联 `admin_users.uid`（仅限协管签发，严禁为 `owner` 生成，零明文落盘）；`admin_audit_logs` 独立留存操作人与目标快照，Append-Only 只增不改不删，不因原记录或协管移除而失效。

---

## 2. 核心业务规则与不变量

### 2.1 作品分域、7 类分类与双图规范
- **严格 7 类 `works.category` 映射双域 `WorkDomain`**：
  - **影音域（`watch`，6 类）**：`anime`（番剧，默认按季建档）| `movie`（电影 / 剧场版）| `series`（剧集 / 纪录片）| `commentary`（解说）| `video_series`（视频系列）| `other`（非游戏兜底）
  - **游戏域（`game`，1 类）**：`game`（游戏）
- **双图分离与原图存储**：外部检索建档自动分离写入横图 `cover_url` 与竖图 `poster_url`；所有外链图片统一存储不带 `@` 缩放参数的 `https://` 原图。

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
   - **影音域（`watch`，3 档）**：`in_progress`（正在看）| `completed`（已看完）| `paused`（已搁置）。
   - **游戏域（`game`，4 档）**：`in_progress`（游玩中）| `completed`（已通关）| `recurring`（常驻）| `paused`（已搁置）。
   - **历史状态收敛迁移**：`drizzle/0007_shrink_work_statuses.sql` 已负责将历史存量状态自动收敛（`completed_offline` → `completed`、`tried` / `dropped` → `paused`、非游戏域 `recurring` → `in_progress`）。
2. **双域互斥字段硬约束（跨域改分类时自动清洗）**：
   - **游戏域（`category = 'game'`）**：强制禁用并清空 `works.current_episode = null`、`works.total_episodes = null` 以及关联 `stream_works.episode_end = null`（不触发集数推进）；仅使用 `works.progress_summary`（一句进度摘要）与 `stream_works.progress_note`。
   - **影音域（`category != 'game'`）**：强制清空 `works.progress_summary = null`；使用 `current_episode` / `total_episodes`，且当 `stream_works.episode_end` 写入正整数时自动向上推进 `works.current_episode = max(current_episode, episode_end)`。
3. **进度条展示规则**：影音有总集数且有可用录播时，详情页/弹窗中 `completed` 按 100% 展示，`in_progress` / `paused` 按实际 `current_episode / total_episodes` 计算；前台作品卡片（`WorkCard`）仅对 `in_progress` / `paused` 在悬停时于封面底沿显露极细进度条，`completed` 卡片不渲染底沿进度条；游戏域全程隐藏进度条。

### 2.4 时间轴彻底降级（`chapter_notes_json`）
- 不设独立时间轴表或段落枚举；仅在 `stream_videos.chapter_notes_json` 中内聚弱依赖提取到的课代表目录 `{ authorName, authorUid?, items: [{ page, startSec, title }] }`。有则展示可点击空降列表并署名作者，无则静默省略。

### 2.5 `blocklist` 原子事务（`db.transaction`）联动清理规则
对 `target_type = 'uid' | 'bvid'` 拉黑时，后端通过 SQLite 原子事务（`db.transaction`）执行联动清理并永久防复抓：
- **按 `uid` 拉黑**：① `tracked_ups` 对应记录置 `is_active = 0, show_in_thanks = 0`；② 物理删除 `contributors` 中该 `uid` 记录；③ 物理删除 `uploader_uid = uid` 的 `stream_videos` 与 `clips`；④ 清空 `chapter_notes_json` 中 `authorUid = uid` 的课代表目录；⑤ **保留 `works` 与 `streams` 壳子不删**；⑥ 写入 `blocklist` 并同步留存 `admin_audit_logs` 审计记录。
- **按 `bvid` 拉黑**：立即物理删除对应 `bvid` 的 `stream_videos` 与 `clips`，保留场次与作品档案，并写入 `blocklist` 及审计记录。
- **辅助可读快照不阻断核心写事务**：依赖外部平台元数据的可读快照字段（如 `blocklist.target_name`）必须与核心清理事务解耦——按「调用方透传 → 清理前本地记录回填 → 已有缓存保留 → 事务后远程尽力补拉」逐级取数；外部接口风控、超时或稿件失效时静默降级，绝不阻断主写事务，并辅以独立 `sync` 接口按需刷新存量记录。

### 2.6 `published` 场次保护红线
当 `streams.status = 'published'`（已经人工审核发布）时，任何外部自动同步接口（如 `/api/ingest/sync`）**严禁覆盖**人工确认过的 `title`、`quick_tags_json`、`stream_works`（作品列表、集数、备注）与 `status`；仅允许增量追加新发现的 `stream_videos`、补齐原本为空的 `work_anchors_json` / `chapter_notes_json`，以及更新 `availability`。

### 2.7 图片存储规范、海外图代理边界与直播封面演进约束
- **数据层只存干净原图**：`works`、`stream_videos`、`clips`、`live_sessions`、`tracked_ups`、`contributors`、`admin_users` 中的图片 URL 一律存标准化 `https://` 原图，不写入 `@` 缩放参数，也**绝不将 `/api/media/proxy` 代理路径落库**。
- **渲染层双路径分流**：
  - **B 站图片**（`*.hdslb.com`、`archive.biliimg.com`）：前端携带 `referrerPolicy="no-referrer"` 直连 B 站国内 CDN，按 `CoverMedia` / `UploaderAvatar` 响应式档位加载，不消耗站点服务器回源带宽。
  - **海外 8 白名单作品图源**（`image.tmdb.org`、`lain.bgm.tv`、`shared.fastly.steamstatic.com`、`s4.anilist.co`、`images.igdb.com`、`cdn2.steamgriddb.com`、`cdn.steamgriddb.com`、`t.vndb.org`，以 `src/shared/mediaProxy.ts` 为唯一真相）：前端渲染层通过 `resolveArtworkDisplayUrl`（`src/shared/mediaProxy.ts`）透明改写为同域 `/api/media/proxy?url=<encoded>`，由服务端带防 SSRF/防盗链/Single-Flight 去重与本地磁盘 LRU 缓存代理回源，数据库保持原始 `https://` URL 不变。
- **直播场次封面选图与分 P 预览图字段演进约束**：
  - 直播间固定 `user_cover` 连续多场往往完全相同，不可单独充当场次差异化封面；若未来在场次列表展示封面，应拆分存储 `user_cover` 与当场关键帧 `keyframe`，并按 **「关联作品封面 / 首条录播封面 / 当场 `keyframe` → 兜底 `user_cover`」** 优先级回退。
  - 多 P 录播若需分 P 预览图，可从 B 站稿件接口 `pages[].first_frame`（`/bfs/storyff/`）采集首帧图。

### 2.8 JSON 载荷 `camelCase` 契约
数据库表列名遵循 SQLite 惯例使用 `snake_case`，但**所有 `*_json` 文本列内部序列化的 JSON 对象键名一律使用 `camelCase`**（与前后端 TypeScript DTO 零转换对齐，精确类型见 `src/shared/types.ts`）：
- `live_sessions.title_history_json`：`Array<{ title: string; area?: string | null; at: number }>`
- `stream_videos.pages_json`：`Array<{ page: number; part: string; durationSec: number }>`
- `stream_videos.work_anchors_json`：`Record<string, { level: 0 | 1 | 2 | 3 | 4; page?: number; startSec?: number }>`
- `stream_videos.chapter_notes_json`：`{ authorName: string; authorUid?: string | null; items: Array<{ page: number; startSec: number; title: string }> }`
- `streams.ai_draft_json`：`{ summary?: string; autoCreatedWorkIds?: string[]; unresolvedNewWorks?: Array<{ candidateTitle: string; category?: string; reason?: string }> }`
- `admin_audit_logs.detail_json`：`Record<string, unknown> | null`（精简变更摘要；写入前经 `src/server/services/adminAudit.ts` 自动递归剔除 `code`/`password`/`secret`/`token`/`cookie`/`sessdata`/`csrf` 等敏感键，严禁落盘任何明文凭据）

---

## 3. 15 张核心表职责速查索引

> 通用约定：文本主键统一使用 UUID `TEXT`（`live_sessions` 用 `live_id`，`tracked_ups` 与 `admin_users` 用 `uid`，`site_settings` 用 `key`），布尔值存 `INTEGER (0/1)`，时间戳存 UTC ISO-8601 字符串，直播日期 `stream_date` 按 `Asia/Shanghai` 开播当日 `YYYY-MM-DD` 记录（跨零点不拆场）。运行态 `bun:sqlite` 连接强制启用 `PRAGMA journal_mode = WAL`、`PRAGMA foreign_keys = ON` 与 `PRAGMA busy_timeout = 5000`，并在服务端启动时自动执行 `drizzle/*.sql` 迁移。完整 Drizzle 定义见 [`src/server/db/schema.ts`](../src/server/db/schema.ts)。

| # | 表名 | 主键 / 关键唯一与索引约束 | 核心职责与关键不变量 |
| --- | --- | --- | --- |
| 1 | `live_sessions` | PK: `live_id` · IDX: `(streamer_uid, is_finish, start_ms)`, `(stream_date, start_ms)` | 实时直播原始台账（源：`webhook` / `bili_poll` / `danmakus`）；维护 10 分钟断流合并、`is_finish` 与 `title_history_json`。 |
| 2 | `works` | PK: `id` · UQ: `slug`, `external_ref` · IDX: `(category, status)` | 物理单表作品库（`watch` 6 类 + `game` 1 类）；维护双域差异化 `status`、互斥进度字段、横竖双图与 `search_text`。 |
| 3 | `streams` | PK: `id` · UQ: `external_live_id` · IDX: `(status, stream_date, start_time)` | 直播业务场次（`draft` / `published` / `archived`）；`external_live_id` 对应 `live_sessions.live_id`，承载 `quick_tags_json` 与 `ai_draft_json`。 |
| 4 | `stream_works` | PK: `(stream_id, work_id)` · IDX: `(work_id, stream_id)` | 场次 ↔ 作品双向多对多关联（双外键 `ON DELETE CASCADE`）；影音可选填 `episode_end` 推进作品集数，游戏仅用 `progress_note`。 |
| 5 | `stream_videos` | PK: `id` · UQ: `(stream_id, bvid)` · IDX: `(stream_id, availability, created_at)`, `(bvid)`, `(uploader_uid)` | 场次完整录播池（外键 `ON DELETE CASCADE`）；维护 `part_index`/`part_label` 分段、`pages_json`、`work_anchors_json`（`L0–L4`）、`chapter_notes_json`、`availability` 与 `last_checked_at`。 |
| 6 | `clips` | PK: `id` · UQ: `bvid` · IDX: `(work_id, availability, pub_date)`, `(stream_id)`, `(uploader_uid)` | 相关直播切片（外键 `ON DELETE SET NULL`）；至少关联 `work_id` 或 `stream_id` 其一，维护 `availability` 与 `last_checked_at`（支持存量 BV 轮转存活巡检）。 |
| 7 | `tracked_ups` | PK: `uid` | 固定跟踪 UP 名单（`archiver` 录播员 \| `clipper` 切片员）；独立控制巡检开关 `is_active` 与致谢展示开关 `show_in_thanks`。 |
| 8 | `contributors` | PK: `id` · UQ: `uid` (可空) · IDX: `(created_at)` | 贡献者与特别鸣谢名单；支持 B 站 UID 自动拉取昵称头像或非 B 站同好纯手填。 |
| 9 | `blocklist` | PK: `(target_type, target_value)` | 全局防复抓黑名单（`uid` \| `bvid`）；写入时触发 SQLite 原子事务（`db.transaction`）联动清理关联录播/切片/目录，采集与展示端双重拦截。 |
| 10 | `site_settings` | PK: `key` | 运行期动态 JSON 配置（`stream_quick_tags`、`clip_filter_config` 含 `scoring` 多因子打分参数、`work_lookup_config` 含四源 `imageBaseUrl` 配置、`about_page_config`），经 Zod 校验并提供代码默认值兜底。 |
| 11 | `suggestions` | PK: `id` · IDX: `(status, created_at)`, `(ip_hash, created_at)`, `(dedupe_key, status)` | 粉丝反馈与协助待审池（4 类 `type`，`pending`/`approved`/`rejected`，外键 `SET NULL`，存加盐 `ip_hash`；通过 `dedupe_key` 对同类待审反馈自动合并并累加 `report_count`）。 |
| 12 | `ingest_jobs` | PK: `id` · UQ: `idempotency_key` | 自动采集与巡检任务幂等日志（`running`/`succeeded`/`partial`/`failed`/`aborted_risk_control`），`summary_json` 记录服务端统计、LLM 消耗、未匹配录播与告警摘要。 |
| 13 | `admin_users` | PK: `uid` | 管理员白名单；维护 B 站数字 `uid`、昵称、原图头像、`role`（`owner` \| `editor`）、`is_active` 实时启停/吊销开关、备注与 `last_login_at`。 |
| 14 | `admin_login_codes` | PK: `id` · UQ: `code_hash` · IDX: `(target_uid, created_at)` | 协管专属限时一次性登录码；`target_uid` 外键级联 `admin_users.uid`（`ON DELETE CASCADE`），仅存 `HMAC-SHA256` 哈希 `code_hash` 零明文落盘，以 `expires_at`/`used_at`/`revoked_at` 保障原子防重放核销，严禁为 `owner` 签发。 |
| 15 | `admin_audit_logs` | PK: `id` · IDX: `(created_at)`, `(actor_uid, created_at)`, `(target_type, target_id, created_at)` | 后台写操作与认证事件 Append-Only 审计日志（只增不改不删）；记录操作人快照（`actor_uid`/`actor_name`/`actor_role`/`actor_auth_mode`）、`action`、`target_type`、`target_id`、由审计服务必填写入的非空可读目标快照 `target_label` 与脱敏 `detail_json`。 |
