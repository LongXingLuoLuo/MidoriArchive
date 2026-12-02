# 核心关系与极简数据模型

> 本文档定义 MidoriArchive 重构瘦身后的实体心智模型、核心业务规则与 Cloudflare D1（SQLite + Drizzle ORM）表结构。

---

## 1. 实体关系心智模型

```text
  ┌──────────────┐          ┌────────────────┐          ┌──────────────┐
  │    works     │◄────────►│  stream_works  │◄────────►│   streams    │
  │(物理单表作品) │  多对多   │ (场次作品关联   │  多对多   │  (直播场次)   │
  │ watch / game │          │ + 可选集数/备注)│          └──┬───────┬───┘
  └──────┬───────┘          └────────────────┘             │       │
         │                  (有明确日期时可选关联) ◄────────┘       │ 1:N
         │ 1:N (优先主挂)                ▲                         ▼
         ▼                               │              ┌───────────────────┐
  ┌──────────────┐                       │              │   stream_videos   │
  │    clips     │ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘              │   (完整录播池)     │
  │ (自动收录切片)│                                      │ · 4 级作品精准落点 │
  └──────────────┘                                      │ · 降级课代表目录   │
                                                        └───────────────────┘

  全局支撑与风控层：tracked_ups (跟踪 UP 名单) · contributors (贡献者与特别鸣谢) · blocklist (UID/BV 黑名单)
                   site_settings (动态配置) · suggestions (粉丝协助预留) · ingest_jobs (采集日志)
```

- **物理单表 `works`，前后端分域**：始终保持单张 `works` 主表（绝不物理拆表，完整保护 `stream_works`、`clips`、`stream_videos.work_anchors_json` 与 `suggestions` 的外键及多对多关联），在应用层按 `category` 逻辑划分为**影音域（`watch`）**与**游戏域（`game`）**。
- **`works` ↔ `streams` 双向直连**：通过 `stream_works` 关联。作品详情页按直播日期排列「追更清单」（影音）或「游玩记录」（游戏），场次详情页反向列出当晚看剧/游玩的作品。即使某场录播因版权缺失/失效，作品与场次关联档案依然完整保留。
- **`stream_videos` 挂于 `streams` 下**：承载该场直播的完整录播池（多录播员备份共存），并在单条录播记录内通过轻量 JSON 内聚「针对各关联作品的 4 级渐进落点」与「可选课代表目录」。
- **`clips` 优先挂 `works`**：自动收录的直播切片以 `work_id` 为主归属（哪怕原场录播版权阵亡，作品页仍有切片可看）；仅当能明确锁定直播日期时顺带写入 `stream_id`（常驻杂谈/歌回切片也可仅挂 `stream_id`）。

---

## 2. 核心业务规则

### 2.1 作品分域与一级分类（物理单表 `works`，逻辑双域 `WorkDomain`）
底层存储保持单张 `works` 主表不拆表，直接对齐外部数据源（Steam / TMDB / Bangumi）标准体裁维护严格 5 类 `category`，并在业务与接口层划分为两大逻辑域（`WorkDomain = 'watch' | 'game'`）：

- **影音域（`watch`）**
  - `anime`：番剧（TV / Web 连载动画，默认按季建档）
  - `movie`：电影（含真人电影、动画电影 / 剧场版）
  - `series`：剧集 / 纪录片（含真人剧、特摄剧、纪录片）
  - `other`：其他兜底（无法归入前三类的非游戏独立企划或特殊作品）
- **游戏域（`game`）**
  - `game`：游戏

> **双图与防盗链规范**：建档自动分离写入 16:9 横图 `cover_url` 与 2:3 竖图 `poster_url`；全站主卡片统一按 16:9 渲染（缺横图时以 `poster_url` 虚化铺底居中兜底），外链图片统一强制 `https://` 与 `referrerPolicy="no-referrer"`。

### 2.2 4 级渐进精准落点（零手工打轴负担）
明前奶绿的录播生态绝大多数为**整场单 P 或多 P 投稿**，同时也存在少量单切独立作品稿件。系统针对「每条录播源 × 每部关联作品」自动计算最优跳转落点（存入 `stream_videos.work_anchors_json`），**绝不强迫人工逐条打轴**：

| 级别 | 命中条件 | 生成外链格式 | 前台按钮表现 |
| --- | --- | --- | --- |
| **L1 独立稿件** | 该录播 BV 本身即为单部作品专切稿件 | `https://www.bilibili.com/video/{bvid}` | 「去 B 站观看（独立稿件）」 |
| **L2 分 P 定位** | 整场多 P 录播中某分 P 标题命中该作品 | `https://www.bilibili.com/video/{bvid}?p={page}` | 「去 B 站观看（P{page} 直达）」 |
| **L3 秒级空降** | 自动抓到课代表评论且匹配到作品起始时间戳 | `https://www.bilibili.com/video/{bvid}?p={page}&t={sec}` | 「空降 B 站（P{page} · mm:ss）」 |
| **L4 全场兜底** | 单 P 整场录播且无课代表时间戳 | `https://www.bilibili.com/video/{bvid}` | 「去 B 站原稿（暂无精准定位）」 |

### 2.3 双域差异化状态与极简进度模型
针对影音追剧（线性集数）与直播打游戏（非线性周目/常驻/浅尝）的天然差异，采用按域分流的状态体系与零重度表单设计：

1. **差异化状态体系（`works.status`）**
   - **影音域（`watch`，5 档）**：
     - `in_progress`：正在看
     - `completed`：已看完
     - `completed_offline`：已私下补完
     - `paused`：断章中
     - `dropped`：已放弃
   - **游戏域（`game`，7 档）**：
     - `in_progress`：游玩中
     - `completed`：已通关
     - `completed_offline`：已私下通关
     - `recurring`：常驻
     - `tried`：浅尝 / 试玩
     - `paused`：暂搁
     - `dropped`：已放弃
   - **「已私下补完」进度条诚实规则**：当影音作品标为 `completed_offline` 时，保留实际在直播间看过的集数进度条（`current_episode / total_episodes`），**绝不硬拉满 100%**，避免误导观众以为全集均有直播录播。

2. **差异化字段与场次记录方式（极简、零重度表单）**
   - **影音域（`watch`）**：继续保留 `works.current_episode` / `works.total_episodes`（支持后台独立微调），关联场次（`stream_works`）时可选记录 `episode_end`（自动向 `works.current_episode` 推进最大集数）与 `progress_note`；AI 未识别或人工留空均不卡发布。
   - **游戏域（`game`）**：`works` 表仅新增 1 个可空文本字段 `progress_summary` 记录游戏的一句进度摘要（如「一周目通关 · DLC 进行中」），**不做运行平台、玩法标签等重度字段**；游戏禁用/忽略 `current_episode` 与 `total_episodes`，关联场次（`stream_works`）时不记录 `episode_end`、不触发集数自动同步，仅复用可选的 `progress_note` 记录本场阶段或备注。

### 2.4 时间轴彻底降级
- **废除独立 `segments` 表与 7 类段落枚举**：不再维护跨表强外键时间轴节点，也不做手工时间轴编辑器。
- **轻量目录 JSON**：仅在 `stream_videos.chapter_notes_json` 中保存采集脚本弱依赖抓到的课代表时间轴（结构：`{ author_name, author_uid?, items: [{ page, start_sec, title }] }`）。抓到则在前台展开为可点击空降目录并客观署名评论作者；没抓到则静默不展示。

### 2.5 全局防复抓黑名单（`blocklist`）
支持对 `uid`（B 站用户 UID）或 `bvid`（B 站稿件 BV 号）执行拉黑，保障 UP 主拒绝收录（Opt-out）与噪音秒级清理：
1. **按 `uid` 拉黑**：
   - 自动将 `tracked_ups` 中该 `uid` 置为 `is_active = 0` 且 `show_in_thanks = 0`（立即撤出巡检与致谢展示），并同步移除 `contributors` 中命中该 `uid` 的记录；
   - 一键物理删除站内 `uploader_uid = uid` 的 `stream_videos` 与 `clips`，并清空 `stream_videos` 中 `author_uid = uid` 的 `chapter_notes_json` 课代表目录；
   - **绝不删除 `works` 与 `streams` 档案本身**（若某场录播因此清空，自动退化为诚实标注「暂缺录播」的保留场次）；
   - 写入 `blocklist`，后续一切录播、切片与评论采集永久跳过该 `uid`。
2. **按 `bvid` 拉黑**：
   - 立即清理站内对应 `bvid` 的 `stream_videos` 或 `clips` 记录；
   - 写入 `blocklist`，采集与巡检永久跳过该 `bvid` 防止复抓。

### 2.6 视频图、直播图存储与展示边界及选图规范
- **数据层只存干净原图**：`works`、`stream_videos`、`clips`、`live_sessions`、`tracked_ups` 等表中的 B 站图片 URL 一律存标准化 `https://` 原图，不写入 `@` 缩放参数。
- **当前展示边界（现状约定）**：
  - 作品封面（`works.cover_url` / `poster_url`）与切片封面（`clips.cover_url`）为当前前台实际渲染的封面图。
  - 完整录播封面（`stream_videos.cover_url`）与直播场次图（`live_sessions.cover_url`、公开接口 `firstVideoCoverUrl`）目前后端已采集/返回，前后台页面暂不渲染。
- **后续开放直播图 / 录播图展示的选图规范**：
  - 直播间 `user_cover` 在主播不换房间封面时会连续多场完全相同，不可单独作为场次差异化封面；若未来需在场次列表/详情展示图片，应拆分存储 `user_cover` 与当场 `keyframe`，并按 **「关联作品封面 / 首条录播封面 / 当场 `keyframe` → 兜底 `user_cover`」** 的优先级回退。
  - 多 P 录播如需分 P 预览，可从 B 站稿件接口 `pages[].first_frame`（`/bfs/storyff/`）采集分 P 首帧图。

---

## 3. 核心表结构（11 张表）

> 主键统一使用 `TEXT`（ULID/UUID），布尔值使用 `INTEGER`（`0`/`1`），时间戳统一使用 ISO-8601 UTC 字符串（`created_at` / `updated_at`）。直播日期 `stream_date` 统一按北京时间（`Asia/Shanghai`）开播当日 `YYYY-MM-DD` 记录，跨零点不拆分。

### 3.1 `works`（作品档案，物理单表承载 `watch` / `game` 双域）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `slug` | TEXT | `NOT NULL UNIQUE`，URL 友好唯一标识 |
| `category` | TEXT | `NOT NULL`，5 类枚举：影音域 `anime` \| `movie` \| `series` \| `other`；游戏域 `game` |
| `title` | TEXT | `NOT NULL`，作品主标题 |
| `aliases_json` | TEXT | `NOT NULL DEFAULT '[]'`，JSON 字符串数组（别称/原名，供检索与 AI 匹配） |
| `status` | TEXT | `NOT NULL DEFAULT 'in_progress'`，按域校验枚举——影音 5 档：`in_progress` \| `completed` \| `completed_offline` \| `paused` \| `dropped`；游戏 7 档：`in_progress` \| `completed` \| `completed_offline` \| `recurring` \| `tried` \| `paused` \| `dropped` |
| `current_episode` | INTEGER | 可空，当前已看集数（仅影音域使用，支持人工微调与场次推进；`completed_offline` 时保留实际直播集数；游戏域禁用/忽略） |
| `total_episodes` | INTEGER | 可空，总集数/总话数（仅影音域使用，外部元数据带入或手填；游戏域禁用/忽略） |
| `progress_summary` | TEXT | 可空，一句进度摘要（用于游戏域，如「一周目通关 · DLC 进行中」；不做平台/玩法等重字段） |
| `external_ref` | TEXT | `UNIQUE` 可空，外部源唯一键（如 `bgm:400602`、`tmdb:tv:1399`、`steam:374320`） |
| `cover_url` | TEXT | 可空，16:9 横版封面/剧照 `https://` URL |
| `poster_url` | TEXT | 可空，2:3 竖版海报 `https://` URL |
| `search_text` | TEXT | `NOT NULL DEFAULT ''`，规范化检索冗余文本（标题 + 别称） |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.2 `streams`（直播场次）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `stream_date` | TEXT | `NOT NULL`，北京时间开播日期 `YYYY-MM-DD` |
| `start_time` | TEXT | 可空，开播时刻 `HH:mm`（用于同日多场排序） |
| `duration_sec` | INTEGER | 可空，直播时长（秒） |
| `title` | TEXT | `NOT NULL`，直播间原标题 |
| `quick_tags_json` | TEXT | `NOT NULL DEFAULT '[]'`，非作品常驻快捷标签数组（如 `["杂谈","歌回"]`，词表由 `site_settings` 动态配置） |
| `external_live_id` | TEXT | `UNIQUE` 可空，Danmakus 场次唯一 ID，幂等去重 |
| `status` | TEXT | `NOT NULL DEFAULT 'draft'`，枚举：`draft`（待审收件箱）\| `published`（已发布）\| `archived`（归档隐藏） |
| `ai_draft_json` | TEXT | 可空，采集生成的 AI 识别摘要与待确认建议上下文 |
| `search_text` | TEXT | `NOT NULL DEFAULT ''`，规范化检索文本（场次标题 + 关联作品名 + 快捷标签） |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.3 `stream_works`（场次 ↔ 作品双向关联）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `stream_id` | TEXT | **FK -> `streams.id`**（`ON DELETE CASCADE`），复合主键之一 |
| `work_id` | TEXT | **FK -> `works.id`**（`ON DELETE CASCADE`），复合主键之一 |
| `episode_end` | INTEGER | 可空，本场看到第几集（仅影音域可选记录并自动推进集数；游戏域忽略不填；缺省不卡发布） |
| `progress_note` | TEXT | 可空，本场简短进度或阶段备注（影音如「第 3-5 集」「结局」，游戏如「初见开荒」「DLC 通关」） |
| `sort_order` | INTEGER | `NOT NULL DEFAULT 0`，同场多作品展示顺序 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.4 `stream_videos`（场次完整录播池）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `stream_id` | TEXT | **FK -> `streams.id`**（`ON DELETE CASCADE`），关联场次 |
| `bvid` | TEXT | `NOT NULL`，B 站稿件 BV 号（`(stream_id, bvid)` 联合唯一） |
| `title` | TEXT | `NOT NULL`，B 站稿件原标题缓存 |
| `uploader_uid` | TEXT | 可空，来源 UP 主 UID（用于客观署名与 `blocklist` 联动清理） |
| `uploader_name` | TEXT | `NOT NULL`，来源 UP 主名称缓存 |
| `cover_url` | TEXT | 可空，16:9 稿件封面 `https://` URL |
| `availability` | TEXT | `NOT NULL DEFAULT 'active'`，枚举：`active`（正常）\| `broken`（已失效，折叠保留证据） |
| `pages_json` | TEXT | 可空，分 P 缓存数组 `[{ page, part, duration_sec }]` |
| `work_anchors_json` | TEXT | `NOT NULL DEFAULT '{}'`，针对各 `work_id` 自动推算的 4 级落点映射 `{ [workId]: { level: 1\|2\|3\|4, page?: number, start_sec?: number } }` |
| `chapter_notes_json` | TEXT | 可空，降级课代表目录 `{ author_name, author_uid?, items: [{ page, start_sec, title }] }` |
| `last_checked_at` | TEXT | 可空，最近一次存活巡检时间 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.5 `clips`（自动收录相关切片）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `bvid` | TEXT | `NOT NULL UNIQUE`，B 站切片 BV 号 |
| `work_id` | TEXT | **FK -> `works.id`**（`ON DELETE SET NULL`），可空，优先挂载的目标作品 |
| `stream_id` | TEXT | **FK -> `streams.id`**（`ON DELETE SET NULL`），可空，明确日期时顺带挂载的直播场次 |
| `title` | TEXT | `NOT NULL`，切片稿件标题 |
| `uploader_uid` | TEXT | 可空，切片 UP 主 UID（供客观署名与 `blocklist` 清理） |
| `uploader_name` | TEXT | `NOT NULL`，切片 UP 主名称 |
| `cover_url` | TEXT | 可空，16:9 封面 `https://` URL |
| `duration_sec` | INTEGER | 可空，视频时长（秒） |
| `pub_date` | TEXT | 可空，B 站投稿时间 |
| `availability` | TEXT | `NOT NULL DEFAULT 'active'`，枚举：`active` \| `broken` |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.6 `tracked_ups`（极简跟踪 UP 名单）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `uid` | TEXT | **PK**，B 站 UP 主 UID |
| `name` | TEXT | `NOT NULL`，按 UID 自动拉取缓存的 UP 主名称 |
| `avatar_url` | TEXT | 可空，按 UID 自动拉取缓存的 B 站头像 `https://` URL（前端强制 `referrerPolicy="no-referrer"`，供 `/about` 致谢展示） |
| `role` | TEXT | `NOT NULL`，枚举：`archiver`（完整录播员）\| `clipper`（固定切片员） |
| `is_active` | INTEGER | `NOT NULL DEFAULT 1`，是否启用定时巡检（`0`/`1`） |
| `show_in_thanks` | INTEGER | `NOT NULL DEFAULT 1`，是否在 `/about` 致谢区展示（`0`/`1`；拉黑时自动置 `0`，也支持仅隐藏致谢但保留收录） |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.7 `contributors`（贡献者与特别鸣谢，沿用现有表）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `uid` | TEXT | `UNIQUE` 可空，B 站 UID（填写时自动拉取并缓存昵称与头像，支持一键刷新；非 B 站同好可留空） |
| `name` | TEXT | `NOT NULL`，显示名称 |
| `avatar_url` | TEXT | 可空，头像 `https://` URL（前端强制 `referrerPolicy="no-referrer"`） |
| `role` | TEXT | `NOT NULL`，自由填写的贡献角色（如专栏整理 / 资料提供 / 测试 / 课代表 / 视觉 / 开发 / 特别鸣谢等） |
| `contribution_note` | TEXT | 可空，具体贡献说明 |
| `link_url` | TEXT | 可空，主页或关联外链 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.8 `blocklist`（全局防复抓黑名单）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `target_type` | TEXT | `NOT NULL`，复合主键之一，枚举：`uid` \| `bvid` |
| `target_value` | TEXT | `NOT NULL`，复合主键之一，规范化后的 UID 或 `BV...` 编号 |
| `reason` | TEXT | 可空，备注原因（如 `up_opt_out` 拒绝收录 / `noise` 二创误抓噪音） |
| `created_at` | TEXT | `NOT NULL` |

### 3.9 `site_settings`（运行期动态配置）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `key` | TEXT | **PK**，配置键（如 `work_lookup_config`、`stream_quick_tags`、`clip_filter_config`） |
| `value_json` | TEXT | `NOT NULL`，JSON 配置载荷，读写均经 Zod 校验并提供代码内置默认值兜底 |
| `updated_at` | TEXT | `NOT NULL` |

### 3.10 `suggestions`（粉丝协助补全与修正预留表）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `type` | TEXT | `NOT NULL`，4 类枚举：`progress_update` \| `add_source` \| `report_broken` \| `correction` |
| `target_work_id` | TEXT | **FK -> `works.id`**（`ON DELETE SET NULL`），可空 |
| `target_stream_id` | TEXT | **FK -> `streams.id`**（`ON DELETE SET NULL`），可空 |
| `payload_json` | TEXT | `NOT NULL`，结构化提交内容（如集数、补充 BV 号、失效 BV、纠错说明） |
| `status` | TEXT | `NOT NULL DEFAULT 'pending'`，枚举：`pending` \| `approved` \| `rejected` |
| `ip_hash` | TEXT | `NOT NULL`，加盐哈希 IP（防刷限流用，不存明文 IP） |
| `review_note` | TEXT | 可空，审核处理备注 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 3.11 `ingest_jobs`（采集流水线执行日志）
| 字段 | 类型 | 约束与说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `job_type` | TEXT | `NOT NULL`，如 `cron_sync` \| `manual_sync` \| `availability_check` \| `clip_scan` |
| `idempotency_key` | TEXT | `NOT NULL UNIQUE`，批次或任务幂等键 |
| `status` | TEXT | `NOT NULL`，枚举：`running` \| `succeeded` \| `failed` |
| `summary_json` | TEXT | 可空，新增场次/录播/切片统计与错误摘要 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

---

## 4. 关键索引速览

| 表名 | 索引定义 | 核心查询场景 |
| --- | --- | --- |
| `works` | `(category, status)` · `(slug)` UNIQUE · `(external_ref)` UNIQUE | 影音页与游戏页分域多维筛选、详情页路由、外部源防重复建档 |
| `streams` | `(status, stream_date, start_time)` · `(external_live_id)` UNIQUE | 直播记录列表/日历分页、后台待审草稿收件箱、场次幂等同步 |
| `stream_works` | `(work_id, stream_id)` | 作品详情页反查追更场次清单、统计作品是否有可用录播 |
| `stream_videos` | `(stream_id, availability, created_at)` · `(bvid)` · `(uploader_uid)` | 场次录播源客观排序、BV 存活巡检、按 UID 黑名单清理 |
| `clips` | `(work_id, availability, pub_date)` · `(stream_id)` · `(uploader_uid)` | 作品/场次页相关切片展示、按 UID 黑名单清理 |
| `suggestions` | `(status, created_at)` · `(ip_hash, created_at)` | 后期流入审核收件箱按时间排序、IP 滑动窗口防刷限流 |
