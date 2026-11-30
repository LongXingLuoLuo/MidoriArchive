# MidoriArchive 架构与规格说明书

> 本文档定义 **MidoriArchive** 的产品边界、技术选型、系统模块、D1 数据模型及分阶段实施路径，作为研发落地与评审的唯一基线。

---

## 1. 项目概述与核心边界

### 1.1 项目定位
- **项目名称**：MidoriArchive
- **项目性质**：面向粉丝的个人开源 Web 项目，用于归档 B 站主播“明前奶绿”的过往直播记录（非官方）。
- **核心目标**：系统化记录直播中的**游戏、电影、番剧、特摄、杂谈、歌回、一起看视频、梦境之花、电台、联动、特殊**等内容，提供精确到分 P 与秒数的 B 站空降时间轴，以及跨场次的作品观看/游玩进度追踪。

### 1.2 合规红线
1. **绝不存储与分发音视频**：站内不保存、不转码、不代理任何视频/音频文件，不提供站内下载能力。
2. **外链空降为主**：点击时间轴节点默认以**新开标签页**跳转 B 站原稿件（`https://www.bilibili.com/video/{bvid}?p={page_num}&t={start_sec}`）。
3. **试看仅作按需辅助**：仅在用户主动触发时通过弹窗加载 B 站官方外链 `iframe` 试看，不作为默认播放容器。

### 1.3 明确不做（Non-Goals）
- 粉丝账号体系（无注册、无登录、无个人中心）。
- 站内评论区、实时聊天室或弹幕互动系统。
- 全量直播语音转文字（ASR）与全量弹幕检索。
- 使用 AI 自动生成“梗”“金句”或“名场面”文案。
- 前台任何实时 AI 推理或按用户请求触发的模型 API 消耗。

### 1.4 AI 使用边界
- **仅限后台草稿阶段**：在管理员触发或定时巡检生成草稿时，用于客观清洗“课代表”时间轴文本、归类片段类型（`segment_type`）及匹配已有作品库（`works`）。
- **人工把关发布**：AI 输出结果仅写入 `draft` 状态及辅助元数据字段，必须经管理员在后台审核修正后方可发布（`published`）。
- **社区共创归位**：“梗”与补充描述仅由管理员手动录入，或由粉丝通过纠错表单提交并经审核后补充。

---

## 2. 推荐技术栈与部署架构

采用 **Cloudflare 全家桶统一托管**，将静态资源、边缘 API 与 SQLite 数据库收敛至单一部署单元，降低个人维护成本并避免跨域复杂度。

| 层级 | 选型 | 说明与选型理由 |
| --- | --- | --- |
| 运行与托管 | **Cloudflare Workers + Static Assets** | 前后端同域部署，零 CORS；天然适配 Cloudflare Access 与本地 `wrangler` / `@cloudflare/vite-plugin` 单端口联调。 |
| 前端框架 | **React 19 + TypeScript + Vite + React Router** | 支撑高交互多维筛选、侧滑抽屉、日历/时间线切换及 URL Query 双向同步；不引入重型 SSR 框架，后续可在 Worker 层按需注入轻量 OG Meta。 |
| 样式与换肤 | **Tailwind CSS v4 + 三层 CSS Design Tokens** | Primitive -> Semantic -> Component 三层隔离；业务组件只消费语义 Token，通过 `<html data-theme="...">` 与独立 token 文件切换皮肤，**前后台共用同一套三层 Tokens 与组件设计语言**（全站视觉风格确立后前后台统一对齐），Phase 1 先用中性占位皮肤。 |
| 后端 API | **Hono + Zod** | 轻量边缘路由与 Schema 校验，方便前后端共享请求/响应类型定义。 |
| 数据库 | **Cloudflare D1 (SQLite) + Drizzle ORM** | 关系型结构清晰，SQL 迁移可版本化追踪；Phase 1 聚合搜索基于规范化 `search_text` 冗余字段与索引查询，后续按数据量平滑演进至 FTS5。 |
| 安全与防刷 | **Cloudflare Access + Turnstile** | Access 保护 `/admin/*` 与 `/api/admin/*`（Worker 服务端校验 Access JWT）；Turnstile + IP 哈希限流保护免登录粉丝提交接口。 |
| 半自动巡检 | **GitHub Actions Cron + 本地回溯脚本**（Phase 2） | 规避 Workers 海外共享出口 IP 易触发 B 站风控的问题；通过独立鉴权 Token 调用 `/api/ingest/*`，日常巡检仅写 `draft` 草稿，历史全量回溯支持按参数控制初始状态。 |

### 部署拓扑概览

```text
用户浏览器 ──► Cloudflare Edge (Static Assets + Worker/Hono)
                   ├── /                ──► React SPA 静态资源
                   ├── /api/public/*    ──► D1 只读查询（主播/场次/时间轴/作品/盲盒）
                   ├── /api/intake/*    ──► Turnstile 校验 + IP 限流 ──► D1 submissions
                   └── /admin/* , /api/admin/*
                           ▲ Cloudflare Access JWT 服务端验签
                           └── 管理后台 CRUD（主播/录播员/场次/作品）/ 批量审核发布

Danmakus / B站巡检 (Phase 2)
  ├── 一次性本地历史回溯脚本 ──┐
  └── GitHub Actions Cron   ──┴──[X-Ingest-Token]──► /api/ingest/* ──► D1 (streams/sources/uploader_videos/ingest_jobs)
```

---

## 3. 系统模块边界

系统划分为 5 个职责清晰、读写隔离的模块：

| 模块 | 职责范围 | 数据读权限 | 数据写权限 | 访问控制 |
| --- | --- | --- | --- | --- |
| **Public Web**（前台只读浏览） | 时间线/打卡日历视图（含无录播骨架场次提示与补档入口）、作品档案库与详情、多条件筛选 + 聚合搜索 + URL Query 同步、单场侧滑抽屉（多录播源切换、失效源降权保留、专属时间轴空降跳转、按需弹窗试看）、随机盲盒抽取、**关于与致谢页（`/about`：网站目的与合规说明、录播员致谢墙、贡献者感谢名单与开放数据鸣谢）** | `streamers`、`streams` (`published`)、`stream_categories`、`stream_works`、`video_sources`、`works`、`segments`、`tags`、`uploaders`（公开字段）、`contributors` | 无 | 公开只读 |
| **Community Intake**（粉丝免登录轻互动） | 失效源上报、补档投稿、场次/时间轴/作品信息纠错（3 类精简投稿） | 公开目标场次/录播源基础信息 | 仅写入 `submissions`（初始状态 `pending`），**绝不直接改写线上主表** | Turnstile 校验 + IP 哈希限流 |
| **Admin Studio**（后台录入与审核） | 主播档案与同步配置（`streamers`）、录播员（`uploaders`）、贡献者感谢名单（`contributors`，支持录播员/贡献者一键同步 B 站头像昵称）、场次（含直播分类多选、贴 BV 一步建草稿与 `stream_works` 场次-作品自动进度联动及批量关联）、多源（默认仅贴 BV 号按需拉取 B 站公开元数据预览确认并按 UID 自动匹配 `uploaders`，异常或主动展开时手填兜底）、强绑定时间轴、作品（后端元数据检索 Bangumi / Steam / TMDB 与图库服务 TMDB `/images`、Steam 官方横竖资产、AniList、Bangumi 职责解耦；支持 `GET / PUT / DELETE /api/admin/settings/work-lookup` 读取/更新/恢复外部检索规则，暂不配独立设置页；检索采用相关性分层+信息完整度加权+分类主源倾向排序且 TMDB TV 自动补查总集数；目录勾选弹窗采用信息优先单列列表，番剧默认按季建档，添加新作品与「换源」弹窗均支持三维本地瞬时筛选且跨筛选保留多选状态，所有已勾选作品入库前后均支持自由修改分类并一步自动双图入库——横图入 `cover_url`、竖图入 `poster_url`；后台作品卡片支持直接切换进度、独立「换图」多源横/竖图墙弹窗 `GET /api/admin/works/:id/artwork` 及独立「换源」弹窗以保留关联场次/时间轴/进度与默认已选封面一键切换元数据来源，外部托管文字元数据零手改，冷门折叠手填兜底）、扁平标签 CRUD；规则化“课代表”时间轴文本解析导入（Phase 2 接入 AI 清洗与草稿批量审核）；粉丝提交队列审核并一键应用至主表 | 全表全状态（含 `draft` / `archived` / `pending`） | `streamers`、`uploaders`、`contributors`、`streams`、`stream_categories`、`stream_works`、`video_sources`、`works`、`segments`、`tags`、`stream_tags`、`submissions` 状态流转、`site_settings` | Cloudflare Access + Worker JWT 校验 |
| **Ingest Pipeline**（采集与回溯流水线，Phase 2） | ① 基于 `streamers`（`sync_enabled = 1`）从 Danmakus 执行历史场次全量回溯与日常增量同步；② 低频巡检 `uploaders`（`status = 'active' AND is_tracked = 1`）新稿件更新 `uploader_videos`，按通用规则自动匹配挂载 `video_sources` 与分 P；③ 定期低频巡检已录入 `video_sources.bvid` 自动检测失效并刷新只读元数据缓存；④ 弱依赖可选抓取评论区“课代表”时间轴（可开关，失败静默跳过）；Phase 2B 扩展 LLM 清洗与 B 站 AI 总结/字幕兜底 | `streamers`、`uploaders`、`streams`、`works`、`video_sources`、`ingest_jobs` | `uploader_videos`、`streams` / `stream_categories` / `video_sources` / `segments` 及 `ingest_jobs` 日志（日常巡检仅写 `draft`，历史回溯可按显式参数设置初始状态） | 独立 `INGEST_TOKEN` 鉴权 |
| **Theme & Config Layer**（换肤与站点配置层） | 维护语义级 CSS Design Tokens、站点未初始化时的静态兜底配置（默认站名、外链声明、主题默认项）与核心枚举展示文案（明确区分 11 类 `streamCategories` 直播分类、7 类 `workCategories` 作品体裁与 7 类 `segmentTypes` 流程段落）；主播信息（`streamers`）与录播员（`uploaders`）均归属后台数据库维护，不再硬编码具体 UID 或业务采集参数 | 构建期/运行期配置读取 | 无 | 独立配置文件，便于后期换肤与开源复用 |

### 3.1 API 路由分组约定
- `/api/health`：健康检查，返回运行状态与 D1 连通性。
- `/api/public/*`：前台只读接口（站点/主播基础信息、场次列表/日历聚合、单场详情、作品列表/详情、标签、随机盲盒及 `/api/public/about` 免鉴权返回站点说明、录播员公开致谢列表与贡献者列表），强制过滤 `streams.status = 'published'`；若 `streamers` 表尚为空，则回退 `site.config.ts` 默认文案。
- `/api/intake/*`：粉丝提交接口，强制校验 Turnstile Token 并执行 `ip_hash` 滑动窗口限流，仅插入 `submissions`。
- `/api/admin/*`：后台管理接口，由 Cloudflare Access + Worker JWT 中间件保护，覆盖主播/录播员/场次等 CRUD、规则解析导入、草稿批量发布及提交审核。
- `/api/ingest/*`（Phase 2）：巡检与回溯写入接口，校验独立 `INGEST_TOKEN`；日常增量巡检强制仅创建/更新 `draft` 数据，历史场次一次性回溯模式允许通过显式参数 `initial_status`（`draft` \| `published`）控制初始发布状态，并统一记录 `ingest_jobs`。

---

## 4. 核心数据模型（D1 / SQLite）

所有主键建议使用 `TEXT`（ULID / UUID）或自增 `INTEGER`，时间戳统一使用 ISO-8601 UTC 字符串或 Unix 秒级整数（以下均以 `created_at`、`updated_at` 统一表示）。

### 4.1 核心表结构

#### `streamers`（主播档案与同步配置，M3 前置补齐）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK**，主播唯一标识 |
| `uid` | TEXT | `NOT NULL UNIQUE`，B 站主播 UID（不再硬编码于前端配置文件，便于开源复用与多号扩展） |
| `room_id` | TEXT | 可空，B 站直播间号 |
| `name` | TEXT | `NOT NULL`，主播名称 |
| `is_primary` | INTEGER | `NOT NULL DEFAULT 1`，布尔标记（`0`/`1`），标识主归档账号，兼容单主播（默认 1 条）及后续小号/多主播扩展 |
| `sync_enabled` | INTEGER | `NOT NULL DEFAULT 1`，布尔标记（`0`/`1`），是否启用外部场次源（Danmakus）同步 |
| `sync_start_date` | TEXT | 可空，`YYYY-MM-DD`，历史回溯与同步的最早起始日期过滤（过滤正式开播前测试记录） |
| `min_duration_sec` | INTEGER | `NOT NULL DEFAULT 300`，有效场次最小时长阈值（秒，默认 5 分钟，过滤极短测试/断流场次） |
| `enable_comment_timeline` | INTEGER | `NOT NULL DEFAULT 1`，布尔标记（`0`/`1`），Phase 2 是否启用评论区“课代表”弱依赖抓取 |
| `danmakus_last_synced_at` | TEXT | 可空，最近一次 Danmakus 同步时间 |
| `notes` | TEXT | 可空，主播或站点补充备注 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `streams`（直播场次）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK**，场次唯一标识 |
| `streamer_id` | TEXT | **FK -> `streamers.id`**（**NULLABLE**，置空删除 `ON DELETE SET NULL`，M3 前置补齐），归属主播档案 |
| `stream_date` | TEXT | `NOT NULL`，索引字段，格式 `YYYY-MM-DD`（北京时间直播日期） |
| `start_time` | TEXT | 可空，开播时间 `HH:mm`（用于同日多场排序） |
| `stop_time` | TEXT | 可空（M3 前置补齐），下播时间 `HH:mm` 或 ISO 时间戳，配合开播时间还原完整场次区间 |
| `duration_sec` | INTEGER | 可空（M3 前置补齐），直播真实总时长（秒），用于前台时长展示及与录播视频时长比对 |
| `title` | TEXT | `NOT NULL`，场次标题 |
| `external_source` | TEXT | 可空（M3 前置补齐），外部场次来源标识（如 `danmakus`） |
| `external_live_id` | TEXT | 可空（M3 前置补齐），外部场次唯一 ID（如 Danmakus `liveId`），用于幂等去重及生成原站外链 |
| `status` | TEXT | `NOT NULL DEFAULT 'draft'`，枚举：`draft` \| `published` \| `archived` |
| `search_text` | TEXT | `NOT NULL DEFAULT ''`，冗余聚合字段（标题+直播分类+`stream_works` 关联作品名+标签，用于规范化索引搜索） |
| `ai_raw_meta` | TEXT | 可空，JSON 字符串，记录原始课代表文本或 AI 解析草稿上下文 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `stream_categories`（场次与直播分类多对多关联）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `stream_id` | TEXT | **FK -> `streams.id`**（`ON DELETE CASCADE`），复合主键之一 |
| `category` | TEXT | `NOT NULL`，复合主键之一，取自 11 类直播分类枚举（`streamCategories`：`game` \| `movie` \| `anime` \| `tokusatsu` \| `chat` \| `singing` \| `watch_together` \| `dream_flower` \| `radio` \| `collab` \| `special`），支持单场直播绑定多个分类 |

#### `uploaders`（录播员档案）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK**，录播员唯一标识 |
| `uid` | TEXT | `NOT NULL UNIQUE`，B 站 UP 主 UID，用于 BV 自动匹配与 Phase 2 巡检 |
| `name` | TEXT | `NOT NULL`，后端按 UID 自动拉取并缓存的 B 站原名（新建录播员默认仅填 UID，异常时才兜底手填；拉取 BV 命中改名或手动同步时自动刷新） |
| `avatar_url` | TEXT | 可空，后端按 UID 自动拉取并缓存的 B 站头像 `https://` URL（拉取 BV 命中或手动同步时自动刷新；前端渲染强制 `referrerPolicy="no-referrer"` 防 `hdslb.com` 403 防盗链） |
| `default_source_type` | TEXT | `NOT NULL DEFAULT 'archive_group'`，默认来源类型，枚举：`official`（官方录播）\| `archive_group`（民间录播）\| `wild_backup`（补档）\| `clip`（切片） |
| `is_tracked` | INTEGER | `NOT NULL DEFAULT 1`，布尔标记（`0`/`1`），Phase 2 巡检开关 |
| `status` | TEXT | `NOT NULL DEFAULT 'active'`，枚举：`active` \| `retired` |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `contributors`（贡献者与感谢名单）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK**，贡献者唯一标识 |
| `uid` | TEXT | `UNIQUE`，可空，B 站用户 UID（填写 UID 时自动拉取并缓存 B 站昵称与头像 `https://` URL，支持一键同步刷新） |
| `name` | TEXT | `NOT NULL`，贡献者显示名称 |
| `avatar_url` | TEXT | 可空，头像 `https://` URL（前端渲染强制 `referrerPolicy="no-referrer"` 防盗链） |
| `role` | TEXT | `NOT NULL`，贡献角色定位（如课代表 / 补档 / 校对 / 开发 / 视觉 / 特别鸣谢） |
| `contribution_note` | TEXT | 可空，具体贡献说明 |
| `link_url` | TEXT | 可空，个人主页或关联外链 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `video_sources`（多录播源）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `stream_id` | TEXT | **FK -> `streams.id`**（级联删除），索引字段 |
| `bvid` | TEXT | `NOT NULL`，B 站稿件 BV 号（与 `stream_id` 联合唯一或按业务去重） |
| `title` | TEXT | `NOT NULL`，录播稿件原标题 |
| `uploader_id` | TEXT | **FK -> `uploaders.id`**（**NULLABLE**，置空删除 `ON DELETE SET NULL`），索引字段，关联录播员档案 |
| `uploader_name` | TEXT | `NOT NULL`，UP 主名称（作为历史快照与临时路人补档兜底保留） |
| `uploader_uid` | TEXT | 可空，UP 主 UID（作为历史快照与临时路人补档兜底保留） |
| `source_type` | TEXT | `NOT NULL`，来源类型，枚举：`official`（官方录播）\| `archive_group`（民间录播）\| `wild_backup`（补档）\| `clip`（切片） |
| `availability` | TEXT | `NOT NULL DEFAULT 'active'`，枚举：`active` \| `reported` \| `broken` |
| `pages_json` | TEXT | 可空，JSON 数组，缓存分 P 信息 `[{ page, part, duration_sec }]` |
| `cover_url` | TEXT | 可空，从 B 站稿件 `data.pic` 自动拉取并升级为 `https://` 缓存的 16:9 视频封面图（前端渲染强制 `referrerPolicy="no-referrer"` 防 `hdslb.com` 防盗链；支持后台手动刷新与 Phase 2 巡检同步刷新） |
| `last_checked_at` | TEXT | 可空，最近一次人工确认或巡检时间 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `works`（作品档案库）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `slug` | TEXT | `NOT NULL UNIQUE`，URL 友好的稳定路径标识（由后端自动生成唯一值） |
| `category` | TEXT | `NOT NULL`，作品体裁分类（`workCategories`，7 类独立枚举）：`game`（游戏）\| `anime`（番剧）\| `movie`（电影）\| `tokusatsu`（特摄）\| `drama`（剧集 / 纪录片）\| `book`（书籍 / 漫画）\| `other`（其他） |
| `title` | TEXT | `NOT NULL`，作品主名称 |
| `aliases_json` | TEXT | `NOT NULL DEFAULT '[]'`，JSON 数组，别称/简称/英文名（用于搜索与 AI 匹配） |
| `progress_status` | TEXT | `NOT NULL DEFAULT 'in_progress'`，进度状态，枚举：`planned`（计划中）\| `in_progress`（正在看）\| `completed`（已看完）\| `paused`（断章中）\| `dropped`（已弃坑）；由 `stream_works` 自动聚合派生或按人工终态覆写 |
| `total_episodes` | INTEGER | 可空，总集数/总话数（由 Bangumi / TMDB 等外部源一键建档自动带入） |
| `external_ref` | TEXT | `UNIQUE`，可空，外部作品库唯一来源标识（如 `bgm:400602`、`steam:374320`、`tmdb:movie:120`），防重复建档 |
| `cover_url` | TEXT | 可空，**16:9 横版封面 / 剧照** URL（由图库服务自动带入或换图弹窗选定，与 `poster_url` 横竖分离、互不污染，供前后台按横版场景优先选用） |
| `poster_url` | TEXT | 可空，**2:3 竖版海报 / 书封** URL（由图库服务自动带入或换图弹窗选定，与 `cover_url` 横竖分离、互不污染，供前后台按竖版海报场景选用及横版缺图兜底） |
| `search_text` | TEXT | `NOT NULL DEFAULT ''`，冗余聚合字段（主名称+别称） |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

> **作品进度派生约定**：作品自身不再冗余保存 `progress_note` / `notes`，其展示进度由关联的 `stream_works` 记录自动聚合派生（取最新场次记录的 `progress_note` 及 `MAX(episode_end) / total_episodes`）。

#### `stream_works`（场次与作品关联及进度快照）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `stream_id` | TEXT | **FK -> `streams.id`**（`ON DELETE CASCADE`），复合主键之一 |
| `work_id` | TEXT | **FK -> `works.id`**（`ON DELETE CASCADE`），复合主键之一 |
| `episode_end` | INTEGER | 可空，本场看到第几集/第几话 |
| `progress_note` | TEXT | 可空，本场进度短文（如“看到第 12 集”“一周目通关”） |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `segments`（精确时间轴节点）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `stream_id` | TEXT | **FK -> `streams.id`**（级联删除），索引字段 |
| `source_id` | TEXT | **FK -> `video_sources.id`**（**`NOT NULL`**，级联删除 `ON DELETE CASCADE`），强绑定所对齐的具体录播源，不再允许无源孤儿节点 |
| `work_id` | TEXT | **FK -> `works.id`**（**NULLABLE**，置空删除），关联作品档案 |
| `segment_type` | TEXT | 可空，7 类直播流程段落枚举（`segmentTypes`）：`opening`（开场）\| `chat`（杂谈）\| `main`（正片）\| `interaction`（互动）\| `break`（休息）\| `collab`（联动）\| `ending`（道别） |
| `title` | TEXT | `NOT NULL`，节点标题/内容描述 |
| `page_num` | INTEGER | `NOT NULL DEFAULT 1`，分 P 编号（`p` 参数） |
| `start_sec` | INTEGER | `NOT NULL DEFAULT 0`，起始秒数（`t` 参数，场内与源内按 `(page_num, start_sec)` 自动排序） |
| `end_sec` | INTEGER | 可空，结束秒数 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `tags` 与 `stream_tags`（轻量化扁平多对多标签）
| 表名 | 字段 | 说明 |
| --- | --- | --- |
| `tags` | `id` (PK), `slug` (UNIQUE), `name` (UNIQUE) | 彻底扁平化的轻量化标签定义（无 `group` 分组；`name` 唯一，`slug` 由后端自动生成） |
| `stream_tags` | `stream_id` (FK), `tag_id` (FK) | 复合主键 `(stream_id, tag_id)`，关联场次与标签 |

#### `submissions`（粉丝提交审核队列）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `type` | TEXT | `NOT NULL`，3 类精简投稿枚举：`broken_report` \| `backup_source` \| `correction` |
| `target_stream_id` | TEXT | **FK -> `streams.id`**（可空），目标场次 |
| `target_source_id` | TEXT | **FK -> `video_sources.id`**（可空），目标录播源 |
| `payload_json` | TEXT | `NOT NULL`，结构化投稿载荷（如补档 BV、时间轴/作品纠错内容） |
| `submitter_note` | TEXT | 可空，提交者附言 |
| `status` | TEXT | `NOT NULL DEFAULT 'pending'`，枚举：`pending` \| `approved` \| `rejected` |
| `ip_hash` | TEXT | `NOT NULL`，加盐哈希后的提交者 IP（用于防刷限流与风控，不存明文 IP） |
| `review_note` | TEXT | 可空，管理员审核备注 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `site_settings`（运行期动态配置）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `key` | TEXT | **PK**，配置键名（当前率先启用 `work_lookup_config`） |
| `value_json` | TEXT | `NOT NULL`，结构化 JSON 配置载荷，读取与写入均带代码内置强类型默认值与 Zod 校验兜底 |
| `updated_at` | TEXT | `NOT NULL` |

> **配置项约定**：当前通过 `key = "work_lookup_config"` 存储外部作品检索与图库规则（各数据源开关、可选 `https://` 反代 API/图片域名、单源拉取上限、各作品分类主次源顺序、TMDB TV 自动补总集数开关及相关性/信息完整度排序权重），后续 M3/M4 的站点公告、投稿应急开关等运营配置直接复用该表。

#### `ingest_jobs`（Phase 2 预留：巡检与草稿任务日志）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `job_type` | TEXT | `NOT NULL`，如 `cron_poll` \| `manual_bvid` \| `llm_parse` |
| `idempotency_key` | TEXT | `NOT NULL UNIQUE`，幂等键（如 `bvid` 或任务批次指纹），防止重复生成草稿 |
| `target_stream_id` | TEXT | 可空，关联生成的草稿场次 ID |
| `status` | TEXT | `NOT NULL`，枚举：`running` \| `succeeded` \| `failed` \| `skipped` |
| `detail_json` | TEXT | 可空，抓取摘要、LLM 耗时或错误堆栈 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

### 4.2 建议索引设计

| 表名 | 索引字段 | 用途 |
| --- | --- | --- |
| `streamers` | `(uid)` UNIQUE / `(sync_enabled)` | 后台主播配置查询、Phase 2 外部场次同步目标筛选 |
| `streams` | `(status, stream_date, start_time)` / `(streamer_id, stream_date)` / `(external_source, external_live_id)` UNIQUE | 前台时间线倒序分页、日历按月聚合、按主播筛选及外部场次幂等去重 |
| `stream_categories` | `(category, stream_id)` | 按 11 类直播分类（`streamCategories`）筛选关联场次 |
| `stream_works` | `(work_id)` | 按作品反查关联场次并自动聚合派生作品进度 |
| `uploaders` | `(status)` / `(is_tracked)` / `(uid)` UNIQUE | 后台活跃录播员筛选、Phase 2 巡检过滤与 BV UID 自动匹配 |
| `contributors` | `(created_at)` / `(uid)` UNIQUE | 感谢名单按时间排序展示与 B 站 UID 唯一防重 |
| `video_sources` | `(stream_id, availability, source_type)` / `(bvid)` / `(uploader_id)` | 场次内多源客观排序与容灾、BV 去重与巡检校验、按录播员反查归档源 |
| `segments` | `(source_id, page_num, start_sec)` / `(stream_id, source_id, page_num, start_sec)` / `(work_id)` | 单源专属时间轴渲染与自动排序、场次内跨源参考目录、作品详情反向关联 |
| `works` | `(category, progress_status)` / `(slug)` / `(external_ref)` UNIQUE | 作品库分类筛选、详情页路由定位与外部作品库防重复建档 |
| `submissions` | `(status, created_at)` / `(ip_hash, created_at)` | 后台待审队列排序与基于时间窗口的限流查询 |

### 4.3 关键设计约定

1. **多源客观排序与容灾规则**：
   - **不设人为优先级打分，也不以是否对齐时间轴作为录播源排序依据**。
   - 前台与后台查询场次录播源时，严格按客观维度排序：
     1. `availability`：`active` > `reported` > `broken`；
     2. `source_type`：`official`（官方录播）> `archive_group`（民间录播）> `wild_backup`（补档）> `clip`（切片）；
     3. 同可用性且同来源类型完全平等，按客观录入顺序（`created_at` 升序）展示。
   - `broken` 源**不物理删除**，而在 UI 默认折叠降权展示，保留历史档案记录及该场次曾经存在过的证据链。

2. **多源时间轴强绑定对齐规则**：
   - 不同录播员的开播截取点与分 P 切分可能存在秒级甚至分 P 差异，因此每条时间轴强归属某一个具体录播源（`segments.source_id NOT NULL`），不再允许无源孤儿节点；时间轴展示严格按 `(page_num, start_sec)` 自动排序。
   - **专属源精确空降**：前台选中某个录播源时，直接展示该源专属的时间轴目录并拼接精确空降链接：`https://www.bilibili.com/video/{bvid}?p={page_num}&t={start_sec}`。
   - **备用源参考态**：当用户切换至暂无独立时间轴的备用源时，前台可按需折叠参考同场次其他源的时间轴文字目录，但禁用直接带 `p`/`t` 参数的错误拼接，转而提示“当前录播源暂无独立时间轴，以下仅作文字目录参考”，并提供“直接打开当前录播原稿件（`https://www.bilibili.com/video/{bvid}`）”按钮。

3. **跨零点直播日期口径与封面规范**：
   - 直播日期 `stream_date` 统一按北京时间（`Asia/Shanghai`）**开播当天**记录，跨零点场次不拆分日期（如 23:30 开播至次日 02:00 仍归属开播当日）。
   - `works.cover_url` 为可选项；前端统一按 **16:9 横版封面规范**渲染并保持与 B 站视频封面比例一致：游戏优先采用 Steam 16:9 横版图（`capsule_616x353.jpg`，缺省回退 `header.jpg`）；电影 / 剧集 / 特摄优先采用 TMDB 16:9 官方横版剧照（`backdrop_path`，缺省回退 `poster_path`）；番剧（按季）由 Bangumi 获取简体中文季名与总集数，并自动通过 AniList GraphQL 匹配独立季横版 `bannerImage`；书籍 / 漫画或暂无横图的冷门条目，在 16:9 横框内以“同图虚化铺底 + 居中完整展示原图”兜底；同时默认附带 `referrerPolicy="no-referrer"` 与无图占位卡以防止外链防盗链导致破图。

4. **外部场次数据源、骨架场次展示与采集弱依赖约定**：
   - **场次锚点与录播解耦**：Danmakus 仅提供直播场次骨架（`external_live_id`、精确开播/下播时间、时长、原标题），录播源仍由后台维护的 `uploaders`（`is_tracked = 1`）通用巡检或人工/社区补档挂载；系统代码不硬编码任何粉丝个人 UID 或个人专属命名解析规则。
   - **无录播骨架场次**：已发布但尚未挂载有效 `video_sources` 的历史或新下播场次，前台时间线与日历正常展示场次基础信息（日期、标题、时长及指向原统计页的外链），在抽屉内清晰提示“暂缺录播源”并引导粉丝通过 Community Intake 提交补档。
   - **评论区课代表弱依赖与风控退避**：评论区课代表抓取为挂载 BV 后的可选附带步骤（受 `streamers.enable_comment_timeline` 控制）；未登录时仅读取置顶/前 3 条热评，配置可选小号 `BILIBILI_COOKIE` 时可放开翻页；未命中、接口截断或触发风控时静默跳过，绝不阻塞场次建档与录播挂载。B 站巡检请求须低频串行（单次间隔 3–5 秒）并在遭遇 `HTTP 412` / `-352` 时立即退避。

---

## 5. 分阶段实施计划

### 5.1 Phase 1：MVP 最小可用闭环（核心交付）

将 Phase 1 拆分为 4 个顺序衔接、边界清晰的里程碑：

#### M1：工程底座与 Token 换肤架构
- 初始化 Vite + React 19 + TypeScript + React Router + Tailwind CSS v4 项目结构。
- 集成 Cloudflare Workers + Hono + `@cloudflare/vite-plugin` 单端口本地联调与静态资源托管配置（`wrangler.jsonc`）。
- 搭建三层 CSS Design Tokens（`primitive.css` -> `semantic.css` -> `component.css`）与 `<html data-theme="...">` 切换机制，内置中性占位皮肤及独立的站点配置层（`site.config.ts`）。
- **验收标准**：本地单端口启动成功；`/api/health` 返回 200；切换 `data-theme` 可全局改变主色/表面色且业务组件零硬编码色值。

#### M2：D1 数据模型与后台手工录入闭环
- 使用 Drizzle ORM 定义完整 D1 Schema 并生成 SQL 迁移脚本；配置 Cloudflare Access JWT 服务端校验中间件保护 `/admin/*` 与 `/api/admin/*`。
- 实现 Admin Studio 核心界面与 API（**弹窗化编辑体验**）：
  - 录播员（`uploaders`）管理 CRUD 与贡献者感谢名单（`contributors`）管理 CRUD：新建录播员默认仅填 UID，由后端按 UID 自动拉取并缓存 B 站原名与头像 `avatar_url`（接口异常时兜底手填），支持一键同步刷新 B 站头像与昵称；贡献者填 UID 时同样自动拉取并缓存昵称与头像并支持一键同步刷新。
  - 场次与多录播源管理：支持绑定多选 `stream_categories` 直播分类、**贴 BV 号一步建草稿**及 `stream_works` 场次-作品关联、批量关联与自动进度联动；多录播源按客观规则排序（不设人为优先级），添加录播源弹窗默认**仅贴 BV 号**按需拉取 B 站公开稿件元数据（标题 / 16:9 视频封面图 `cover_url` / UP 主 / UID / 分 P）并只读预览确认，入库时一并缓存 `cover_url` 并在录播源卡片与场次列表展示（支持单源一键刷新 `POST /api/admin/sources/:id/sync`），自动按 UID 匹配 `uploaders`（命中改名或头像变更时由后端自动刷新 `uploaders.name` 与 `avatar_url`；仅接口异常或主动展开时才手填兜底）。
  - 强绑定时间轴节点 CRUD（`source_id NOT NULL`，按 `(page_num, start_sec)` 自动排序，支持 7 类 `segmentTypes` 流程段落标记）与“课代表”时间轴文本的**纯规则解析导入器**（支持常见 `HH:MM:SS` / `MM:SS` / 分 P 标记格式批量转为绑定具体 `source_id` 的时间轴节点），并维护 `search_text` 冗余字段更新逻辑（含场次已绑定的直播分类名称与 `stream_works` 关联作品名）。
  - 作品档案 CRUD（**元数据服务与图库服务架构解耦**：后端元数据检索 Bangumi / Steam / TMDB 与图库服务 TMDB `/images`、Steam 官方横竖资产、AniList、Bangumi 职责分离；**外部检索规则配置化**：通过 `site_settings` 键 `work_lookup_config` 与 `GET / PUT / DELETE /api/admin/settings/work-lookup` 支持读写与恢复默认检索/图库规则，暂不配独立设置页以保持后台精简；检索采用**「相关性分层 + 信息完整度加权（优先含总集数 > 发行日期 > 原名对照 > 双图齐全）+ 分类主源倾向」**排序且 TMDB TV 候选自动补查总集数；番剧默认**按季建档**；添加新作品的目录勾选弹窗采用**信息优先单列列表**，突出完整标题、原名、发行日期、总集数与双图状态，「添加新作品」与「换源」弹窗均支持基于已拉回结果的**三维本地瞬时筛选**（分类芯片/下拉联动、来源芯片 Bangumi/Steam/TMDB、仅看含集数开关）且跨筛选保留多选状态，所有已勾选作品在入库前及入库后均支持自由修改作品分类；支持**批量勾选一键建档（`POST /api/admin/works/batch`）及场次批量关联**，建档一步自动双图入库——16:9 横图入 `cover_url`、2:3 竖图入 `poster_url`；后台作品卡片支持直接切换进度状态，并提供独立的 **「换图」** 选图弹窗（`GET /api/admin/works/:id/artwork`）随时从多源候选横图墙与竖图墙点选切换，以及独立的 **「换源」** 弹窗保留已关联场次、时间轴、进度状态与默认已选封面，一键切换为 Bangumi / Steam / TMDB 的另一条元数据来源并可选同步替换封面或分类；外部托管文字元数据保持零手改，仅保留冷门折叠手填兜底；`slug` 自动生成、`external_ref` 防重、`total_episodes` 自动带入，进度由 `stream_works` 自动聚合派生）与扁平标签 CRUD（`name` 唯一、`slug` 自动生成）。
  - 前台公开 `/about` 关于与致谢页面及 `/api/public/about` 接口：免鉴权展示网站目的与合规说明、录播员致谢墙（`referrerPolicy="no-referrer"` 渲染缓存头像）、贡献者感谢名单与开放数据鸣谢。
- **验收标准**：本地/预览环境通过 Access 验证可进入后台；管理员可维护录播员档案与贡献者感谢名单（支持一键同步 B 站头像昵称）、通过外部多源分流检索批量勾选建档 1 个作品、通过贴 BV 一步创建 1 场直播（含多选直播分类与 `stream_works` 进度联动）、贴 BV 预览挂载 2 个录播源及对应强绑定时间轴，并支持草稿转发布；前台 `/about` 可公开访问并正常展示录播员致谢墙与贡献者名单。

> **临时辅助工具说明（非最终方案）**：仓库现包含临时脚本 `scripts/ingest-recent.ts`（`pnpm ingest:recent`），用于在开发与预览阶段通过本地 Admin API 快速导入最近 N 天（默认 30 天）直播草稿（`draft`）、挂载官方/民间录播与公开切片、匹配作品并弱依赖探测评论区课代表时间轴（支持 `--dry-run`，采用匿名 WBI 检索与公开合集方式，并在导入评论区时间轴时自动将课代表作者 UID 幂等记入 `contributors` 感谢名单）。**该工具仅为当前开发与展示阶段的临时辅助脚本，不作为 Phase 2 正式采集流水线（`/api/ingest/*` + `ingest_jobs` + `uploader_videos`）及最终生产使用的参考实现。**

#### M3：前台核心浏览与空降体验（含主播模型前置补齐）
- **前置 Schema 与后台小补齐（避免后续返工）**：新增 `streamers` 表及后台主播配置管理界面，为 `streams` 补充 `streamer_id`、`stop_time`、`duration_sec`、`external_source`、`external_live_id` 字段与 SQL 迁移；前台与公共接口优先读取 `streamers`（库空时回退 `site.config.ts` 兜底值）。
- 实现 Public Web 核心页面与只读 API：
  - 直播记录首页：支持**时间线列表 / 打卡日历**双视图切换、多条件筛选（11 类 `streamCategories` 直播分类、扁平标签、时间范围）、聚合搜索（基于 `search_text`），并与 **URL Query 双向同步**；兼容展示尚未挂载录播源的骨架场次。
  - 作品档案库与详情页：按 7 类 `workCategories`（游戏/番剧/电影/特摄/剧集纪录片/书籍漫画/其他）与 16:9 横版封面（与 B 站视频封面比例一致，无横图或书籍/漫画条目在 16:9 横框内采用同图虚化铺底居中完整展示兜底）展示派生进度状态（最新进度短文与 `MAX(episode_end) / total_episodes`）及关联直播场次列表。
  - 单场侧滑抽屉：展示直播时长、多录播源切换器（含 `broken` 源折叠与客观维度排序；无源时展示“暂缺录播/去补档”提示）、当前录播源专属时间轴精确空降（切换至暂无独立时间轴的备用源时折叠参考其他源目录并禁用错误 `p`/`t` 拼接）、**按需弹窗的 B 站外链 `iframe` 试看**。
  - 随机盲盒抽取：支持按**直播分类或作品**条件随机抽取 1 场并打开抽屉。
- **验收标准**：刷新/分享带筛选参数的 URL 可准确还原视图状态；后台修改主播配置后前台无需重新部署即生效；点击当前源专属时间轴新开标签页准确跳转对应 `bvid`、`p` 与 `t`；切换至无独立时间轴备用源时禁用错误时间参数拼接；所有查询仅返回 `published` 场次。

#### M4：粉丝免登录轻互动与上线部署
- 实现 Community Intake 表单与接口（**失效上报、补档投稿、信息纠错** 3 类）：接入 Cloudflare Turnstile 前端组件与服务端验签，实施基于 `ip_hash` 的提交限流，数据仅入 `submissions`（`pending`）。
- 完善 Admin Studio 审核队列页面：查看提交详情，支持“一键采纳（自动标记源为 `reported`/`broken` 或预填修改）”与“驳回并记录 `review_note`”。
- 完成 Cloudflare 线上环境（Workers + D1 + Access + Turnstile）首次全链路部署与回归测试。
- **验收标准**：未通过 Turnstile 或触发频控的提交被 API 拦截；合法提交进入 `submissions` 且不改变线上已发布内容；管理员审核通过后可安全落地变更。

### 5.2 Phase 2：历史全量回溯、半自动巡检与 AI 草稿助手

将 Phase 2 拆分为 **Phase 2A（数据回溯与自动化闭环）** 与 **Phase 2B（AI 清洗与次级时间轴兜底）**：

#### Phase 2A：场次全量回溯、录播源巡检与课代表弱依赖抓取
- **Danmakus 历史全量回溯脚本 & 日常增量巡检**：
  - 读取 `streamers`（`sync_enabled = 1`），通过 `api.ukamnads.icu/api/v2/channel/bootstrap`（最新 60 场）与 `api.ukamnads.icu/api/v2/channel?livesOffset=60,260,...`（历史翻页，遵循其非 0 偏移要求）拉取精确直播场次，按 `sync_start_date` 与 `min_duration_sec` 过滤测试/断流记录，以 `(external_source, external_live_id)` 幂等入库。
  - **状态控制**：一次性历史回溯允许管理员通过显式参数 `initial_status` 设为 `published` 直接点亮多年历史日历（缺源场次等待巡检或社区补档），日常 Cron 增量同步（仅 1 次 `bootstrap` 请求，过滤 `isFinish = true`）强制写入 `draft`。
- **后台 `uploaders` 低频巡检与通用录播匹配**：
  - 定时低频串行（单次间隔 3–5 秒，遇 `412`/`-352` 自动退避，支持可选 `BILIBILI_COOKIE` 降风控）拉取 `uploaders`（`status = 'active' AND is_tracked = 1`）的投稿列表并写入 `uploader_videos` 缓存表；
  - 结合 `streams` 精确开播时间与 `duration_sec`，按“通用日期正则 + 开播时间窗口 + 视频总时长比对”自动匹配挂载 `video_sources` 并补全 `pages_json` 分 P 信息（与 M2 单 BV 拉取共用解析契约）；同时支撑后台“选录播员 → 直接勾选未归档视频”的零风控手工关联体验。
- **已录入 `video_sources` 定期巡检与缓存刷新**：
  - 定期低频巡检已录入录播源的 `bvid`，自动检测稿件是否失效（更新 `availability` 与 `last_checked_at`）并静默刷新标题、`cover_url`（16:9 视频封面图）、UP 主及 `pages_json` 等只读元数据缓存。
- **评论区“课代表”时间轴弱依赖抓取**：
  - 当 `streamers.enable_comment_timeline = 1` 且新挂载录播源后，顺手尝试抓取视频置顶/热评（无登录读前 3 条，配可选 `BILIBILI_COOKIE` 可翻页）；命中时间戳格式时将原文存入 `ai_raw_meta` 并用 `timelineParser` 生成草稿时间轴节点，未命中或风控时静默跳过。
- **后台草稿批量管理**：在 Admin Studio 增加草稿多条件筛选与批量发布能力，降低批量采集后的审核成本。

#### Phase 2B：AI 草稿清洗与无课代表次级兜底（增强项）
- **AI 草稿清洗**：引入后台 LLM 服务，辅助清洗非规范格式的课代表时间轴、建议 `segment_type` 与关联 `works` 候选，结果写入 `ai_raw_meta` 与 `draft` 记录，仍需人工审校后发布。
- **无课代表次级时间轴兜底（可选）**：在配置 `BILIBILI_COOKIE` 登录态的前提下，对无课代表的高价值录播按需探测 B 站播放器看点章节（`x/player/wbi/v2` `view_points`）、官方 AI 视频总结（`x/web-interface/view/conclusion/get`）或 AI/CC 字幕（`subtitle.subtitles` + LLM 分段归纳），全程不下载音视频，结果仅写入草稿供人工审校。

### 5.3 Phase 3：视觉定妆与社区开源打磨
- **正式视觉换肤**：保留现有语义 Token 与组件结构，替换为面向主播风格的正式主题 Token 文件及品牌视觉素材；**前后台共用同一套三层 Tokens 与组件设计语言，视觉风格确立后前后台同步统一对齐，不割裂前台与后台视觉/交互质感**。
- **边缘动态 OG 预览**：在 Worker 层针对特定路由（如 `/streams/:id`、`/works/:slug`）拦截爬虫 UA 或注入轻量 Meta 标签，支持社交平台分享卡片预览。
- **开源与运维辅助**：完善一键部署文档与脱敏示例数据种子脚本。

---

## 6. 已确认架构决策（Decisions）

1. **开源协议与配置抽离**：采用 **MIT License**；静态兜底文案、分类与状态展示文案及主题配置抽离至 `site.config.ts`，而主播业务身份与同步配置（`streamers`）及录播员档案（`uploaders`）均归属后台数据库维护，实现开源用户部署后免改代码即可在后台完成配置。
2. **数据解耦边界决策**：
   - **运营实体入库**：主播档案与同步配置（`streamers`）及随运营高频变化的业务实体（录播员 `uploaders`、作品 `works`、标签 `tags`、场次 `streams` 等）全部解耦入库由后台维护，不在 `site.config.ts` 中硬编码具体 UID 或业务采集参数。
   - **核心基准与展示分离**：驱动核心逻辑的状态机与类型基准（`streams.status`、`video_sources.availability`、`source_type`、以及明确解耦的 `streamCategories`、`workCategories` 与 `segmentTypes`）保持代码强枚举，对应展示文案集中于 `site.config.ts`。其中 **`streamCategories`**（11 类直播活动分类）专用于 `stream_categories` 场次多选；**`workCategories`**（7 类作品体裁分类：`game` / `anime` / `movie` / `tokusatsu` / `drama` / `book` / `other`）专用于 `works.category` 作品档案库；**`segmentTypes`**（7 类直播流程段落：`opening` / `chat` / `main` / `interaction` / `break` / `collab` / `ending`）专用于 `segments.segment_type`。
   - **按阶段演进不提前过度设计**：`streamers` 表与 `streams` 外部场次扩展字段于 M3 前置补齐以免前台与 Phase 2 返工；`uploader_videos` 投稿目录缓存表归属 Phase 2A 与定时巡检一并落地；已在 M2 落地轻量 `site_settings` 承载 `work_lookup_config` 检索规则解耦，后续 M3/M4 运营公告与应急开关直接复用同表。
3. **多源客观排序决策**：取消 `video_sources.priority` 与 `uploaders.default_priority`，不设人为权重打分，也不以是否对齐时间轴作为排序依据；录播源统一按 `availability` → `source_type`（`official` 官方录播 > `archive_group` 民间录播 > `wild_backup` 补档 > `clip` 切片）→ `created_at` 升序的客观维度展示。
4. **时间轴强绑定与场次-作品进度联动决策**：
   - `segments.source_id` 设为 `NOT NULL ON DELETE CASCADE`，时间轴节点强归属某一个具体录播源且严格按 `(page_num, start_sec)` 自动排序（移除 `is_highlight` 与 `sort_order`），消除无源孤儿节点与跨源空降歧义。
   - 场次与作品通过 `stream_works`（含 `episode_end`、`progress_note`）建立多对多关联，作品 `progress_status` / 最新进度短文 / `MAX(episode_end) / total_episodes` 由关联场次自动聚合派生。
5. **外部作品库元数据与图库解耦、横竖双图与 B 站元数据只读缓存决策**：
   - **元数据与图库服务职责解耦 + 配置化检索规则**：后端元数据检索服务（Bangumi / Steam / TMDB）与图库服务（TMDB `/images`、Steam 官方横竖资产、AniList、Bangumi）职责分离；检索与图库规则通过 `site_settings` 键 `work_lookup_config` 配置化管理（`GET / PUT / DELETE /api/admin/settings/work-lookup`，均带代码内置强类型默认值与 Zod 校验兜底，暂不配独立设置页以保持后台精简）。番剧默认**按季建档**，检索采用**「相关性分层 + 信息完整度加权（优先含总集数 > 发行日期 > 原名对照 > 双图齐全）+ 分类主源倾向」**排序且 TMDB TV 候选自动补查总集数，清洗无效日期并展示真实分类徽章；添加新作品的目录勾选弹窗采用**信息优先单列列表**（突出完整标题、原名、发行日期、总集数与双图状态），「添加新作品」与「换源」弹窗均支持基于已拉回结果的**三维本地瞬时筛选**（分类芯片/下拉联动、来源芯片 Bangumi/Steam/TMDB、仅看含集数开关）且不丢失跨筛选多选状态；支持**批量勾选一键建档**并通过 `external_ref` 防重，建档时一步自动双图入库（16:9 横版封面/剧照入 `cover_url`、2:3 竖版海报/书封入 `poster_url`，横竖分离、互不污染）。
   - **文字元数据零手改 + 自由改分类 + 独立「换图」「换源」入口**：外部托管作品文字元数据以只读方式托管（零手改），但所有已勾选或已入库作品在入库前及入库后均支持自由修改作品分类（不再限制仅三次元可改分类），卡片支持直接切换进度状态，仅保留冷门折叠手填兜底；同时后台作品卡片提供独立的 **「换图」** 选图弹窗（`GET /api/admin/works/:id/artwork`，随时从多源候选横图墙与竖图墙点选切换）与 **「换源」** 弹窗（保留已关联场次、时间轴、进度状态与默认已选封面，一键切换为 Bangumi / Steam / TMDB 的另一条元数据来源并可选同步替换封面或分类）。
   - **前后台双图按需选用与 16:9 主卡片兜底**：前后台按横版/竖版场景按需选用 `cover_url` 与 `poster_url`；全站视频/作品关联主卡片统一采用 **16:9 横版封面规范**渲染（游戏优先 Steam `capsule_616x353.jpg` / 回退 `header.jpg`；电影 / 剧集 / 特摄优先 TMDB `backdrop_path` / 回退 `poster_path`；番剧由 Bangumi 获取简体中文季名与总集数并自动通过 AniList GraphQL 匹配独立季横版 `bannerImage`；书籍 / 漫画或暂无横图的冷门条目在 16:9 横框内以 `poster_url` “同图虚化铺底 + 居中完整展示原图”兜底），保证卡片与 B 站视频封面比例一致，并保留 `no-referrer` 与无图占位卡兜底。
   - `video_sources` 中保存的 B 站稿件标题、UP 主与 `pages_json` 定位为**只读本地缓存**，M2 手工阶段仅在贴 BV 录入时按需拉取确认，不反复高频拉取，由 Phase 2 低频巡检统一检测 `bvid` 失效状态并静默刷新缓存。
6. **Phase 1 文本导入边界**：Phase 1 严格采用纯规则解析“课代表”时间轴文本（时间轴导入零自动巡检与 LLM 依赖，单 BV 公开元数据与外部作品目录仅由管理员在后台操作时按需触发拉取，优先跑通手工闭环），LLM 草稿清洗与自动巡检按计划在 Phase 2 接入。
7. **站内 `iframe` 试看定位**：明确定位为轻量快速确认画面，弹窗顶部常驻“去 B 站高清空降”主按钮，并在 UI 清晰提示外链播放器可能存在画质受限或不支持精准分 P / 时间戳直达的限制。
8. **历史回溯与多源采集分层决策**：
   - **场次源（Danmakus）与录播源（`uploaders`）分离**：通过 Danmakus 公开接口低成本获取多年精确场次骨架（历史全量回溯支持按显式 `initial_status` 直出 `published` 点亮日历，日常增量巡检固定进 `draft`）；录播源仅巡检后台 `uploaders`（`is_tracked = 1`），不做低效全站搜索，也不在代码里写死粉丝个人 UID 或个人专属解析规则。
   - **时间轴提取弱依赖与分阶段演进**：Phase 2A 保留评论区“课代表”时间轴自动抓取，但严格限定为可开关、失败静默降级的弱依赖步骤（无登录读置顶/前 3 热评，可选配置 `BILIBILI_COOKIE` 放开翻页）；B 站官方 AI 总结与 AI/CC 字幕兜底归入 Phase 2B 增强项，并严守不下载/转码音视频红线。
9. **前后台统一设计语言决策**：管理后台与面向粉丝的前台共享同一套设计风格、三层 CSS Design Tokens 与交互质感，不将后台视为低优先级独立界面；待全站视觉风格确立后，前后台同步统一落地。
