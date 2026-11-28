# MidoriArchive 架构与规格说明书

> 本文档定义 **MidoriArchive** 的产品边界、技术选型、系统模块、D1 数据模型及分阶段实施路径，作为研发落地与评审的唯一基线。

---

## 1. 项目概述与核心边界

### 1.1 项目定位
- **项目名称**：MidoriArchive
- **项目性质**：面向粉丝的个人开源 Web 项目，用于归档 B 站主播“明前奶绿”的过往直播记录（非官方）。
- **核心目标**：系统化记录直播中的**看剧、打游戏、读书、杂谈**等内容，提供精确到分 P 与秒数的 B 站空降时间轴，以及跨场次的作品观看/游玩/阅读进度追踪。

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
- **社区共创归位**：“梗”与“名场面”仅由管理员手动录入，或由粉丝通过纠错/线索表单提交并经审核后补充。

---

## 2. 推荐技术栈与部署架构

采用 **Cloudflare 全家桶统一托管**，将静态资源、边缘 API 与 SQLite 数据库收敛至单一部署单元，降低个人维护成本并避免跨域复杂度。

| 层级 | 选型 | 说明与选型理由 |
| --- | --- | --- |
| 运行与托管 | **Cloudflare Workers + Static Assets** | 前后端同域部署，零 CORS；天然适配 Cloudflare Access 与本地 `wrangler` / `@cloudflare/vite-plugin` 单端口联调。 |
| 前端框架 | **React 19 + TypeScript + Vite + React Router** | 支撑高交互多维筛选、侧滑抽屉、日历/时间线切换及 URL Query 双向同步；不引入重型 SSR 框架，后续可在 Worker 层按需注入轻量 OG Meta。 |
| 样式与换肤 | **Tailwind CSS v4 + 三层 CSS Design Tokens** | Primitive -> Semantic -> Component 三层隔离；业务组件只消费语义 Token，通过 `<html data-theme="...">` 与独立 token 文件切换皮肤，Phase 1 先用中性占位皮肤。 |
| 后端 API | **Hono + Zod** | 轻量边缘路由与 Schema 校验，方便前后端共享请求/响应类型定义。 |
| 数据库 | **Cloudflare D1 (SQLite) + Drizzle ORM** | 关系型结构清晰，SQL 迁移可版本化追踪；Phase 1 聚合搜索基于规范化 `search_text` 冗余字段与索引查询，后续按数据量平滑演进至 FTS5。 |
| 安全与防刷 | **Cloudflare Access + Turnstile** | Access 保护 `/admin/*` 与 `/api/admin/*`（Worker 服务端校验 Access JWT）；Turnstile + IP 哈希限流保护免登录粉丝提交接口。 |
| 半自动巡检 | **GitHub Actions Cron**（Phase 2） | 规避 Workers 海外共享出口 IP 易触发 B 站风控的问题；通过独立鉴权 Token 将采集结果写入后台草稿队列，不直接发布。 |

### 部署拓扑概览

```text
用户浏览器 ──► Cloudflare Edge (Static Assets + Worker/Hono)
                   ├── /                ──► React SPA 静态资源
                   ├── /api/public/*    ──► D1 只读查询（场次/时间轴/作品/盲盒）
                   ├── /api/intake/*    ──► Turnstile 校验 + IP 限流 ──► D1 submissions
                   └── /admin/* , /api/admin/*
                           ▲ Cloudflare Access JWT 服务端验签
                           └── 管理后台 CRUD / 审核发布 / 草稿队列

GitHub Actions Cron (Phase 2) ──[X-Ingest-Token]──► /api/ingest/* ──► D1 (draft + ingest_jobs)
```

---

## 3. 系统模块边界

系统划分为 5 个职责清晰、读写隔离的模块：

| 模块 | 职责范围 | 数据读权限 | 数据写权限 | 访问控制 |
| --- | --- | --- | --- | --- |
| **Public Web**（前台只读浏览） | 时间线/打卡日历视图、作品档案库与详情、多条件筛选 + 聚合搜索 + URL Query 同步、单场侧滑抽屉（多录播源切换、失效源降权保留、空降跳转、按需弹窗试看）、随机盲盒抽取 | `streams` (`published`)、`video_sources`、`works`、`segments`、`tags` | 无 | 公开只读 |
| **Community Intake**（粉丝免登录轻互动） | 失效源上报、野生补档投稿、时间轴/作品信息纠错、名场面线索投稿 | 公开目标场次/录播源基础信息 | 仅写入 `submissions`（初始状态 `pending`），**绝不直接改写线上主表** | Turnstile 校验 + IP 哈希限流 |
| **Admin Studio**（后台录入与审核） | 场次/多源/时间轴/作品/标签 CRUD；规则化“课代表”时间轴文本解析导入（Phase 2 接入 AI 清洗）；粉丝提交队列审核并一键应用至主表 | 全表全状态（含 `draft` / `archived` / `pending`） | `streams`、`video_sources`、`works`、`segments`、`tags`、`stream_tags`、`submissions` 状态流转 | Cloudflare Access + Worker JWT 校验 |
| **Ingest Pipeline**（采集与草稿流水线，Phase 2） | GitHub Actions 定时巡检主力录播组新稿件、按 BV 号拉取分 P 元数据、调用后台 LLM 清洗文本并匹配已有作品 | `works`（用于作品匹配）、`video_sources`（用于 BV 去重）、`ingest_jobs` | 仅创建/更新 `draft` 状态的 `streams` / `video_sources` / `segments` 及 `ingest_jobs` 日志 | 独立 `INGEST_TOKEN` 鉴权，禁止直接发布 |
| **Theme & Config Layer**（换肤与站点配置层） | 维护语义级 CSS Design Tokens 与站点基础信息配置（站名、主播名、默认录播组列表、外链声明、主题默认项） | 构建期/运行期配置读取 | 无 | 独立配置文件，便于后期换肤与开源复用 |

### 3.1 API 路由分组约定
- `/api/health`：健康检查，返回运行状态与 D1 连通性。
- `/api/public/*`：前台只读接口（场次列表/日历聚合、单场详情、作品列表/详情、标签、随机盲盒），强制过滤 `streams.status = 'published'`。
- `/api/intake/*`：粉丝提交接口，强制校验 Turnstile Token 并执行 `ip_hash` 滑动窗口限流，仅插入 `submissions`。
- `/api/admin/*`：后台管理接口，由 Cloudflare Access + Worker JWT 中间件保护，覆盖 CRUD、规则解析导入及提交审核。
- `/api/ingest/*`（Phase 2）：巡检写入接口，校验独立 `INGEST_TOKEN`，仅创建 `draft` 数据与 `ingest_jobs` 记录。

---

## 4. 核心数据模型（D1 / SQLite）

所有主键建议使用 `TEXT`（ULID / UUID）或自增 `INTEGER`，时间戳统一使用 ISO-8601 UTC 字符串或 Unix 秒级整数（以下均以 `created_at`、`updated_at` 统一表示）。

### 4.1 核心表结构

#### `streams`（直播场次）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK**，场次唯一标识 |
| `stream_date` | TEXT | `NOT NULL`，索引字段，格式 `YYYY-MM-DD`（北京时间直播日期） |
| `start_time` | TEXT | 可空，开播时间 `HH:mm`（用于同日多场排序） |
| `title` | TEXT | `NOT NULL`，场次标题 |
| `summary` | TEXT | 可空，场次简介/看点摘要 |
| `status` | TEXT | `NOT NULL DEFAULT 'draft'`，枚举：`draft` \| `published` \| `archived` |
| `search_text` | TEXT | `NOT NULL DEFAULT ''`，冗余聚合字段（标题+摘要+关联作品名+标签，用于规范化索引搜索） |
| `ai_raw_meta` | TEXT | 可空，JSON 字符串，记录原始课代表文本或 AI 解析草稿上下文 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `video_sources`（多录播源）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `stream_id` | TEXT | **FK -> `streams.id`**（级联删除），索引字段 |
| `bvid` | TEXT | `NOT NULL`，B 站稿件 BV 号（与 `stream_id` 联合唯一或按业务去重） |
| `title` | TEXT | `NOT NULL`，录播稿件原标题 |
| `uploader_name` | TEXT | `NOT NULL`，UP 主名称 |
| `uploader_uid` | TEXT | 可空，UP 主 UID（用于识别主力录播组） |
| `source_type` | TEXT | `NOT NULL`，枚举：`official` \| `archive_group` \| `wild_backup` \| `clip` |
| `priority` | INTEGER | `NOT NULL DEFAULT 100`，人工/默认排序权重（数值越小越靠前） |
| `availability` | TEXT | `NOT NULL DEFAULT 'active'`，枚举：`active` \| `reported` \| `broken` |
| `pages_json` | TEXT | 可空，JSON 数组，缓存分 P 信息 `[{ page, part, duration_sec }]` |
| `last_checked_at` | TEXT | 可空，最近一次人工确认或巡检时间 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `works`（作品档案库）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `slug` | TEXT | `NOT NULL UNIQUE`，URL 友好的稳定路径标识 |
| `category` | TEXT | `NOT NULL`，枚举：`watch` \| `game` \| `book` \| `other` |
| `title` | TEXT | `NOT NULL`，作品主名称 |
| `aliases_json` | TEXT | `NOT NULL DEFAULT '[]'`，JSON 数组，别称/简称/英文名（用于搜索与 AI 匹配） |
| `progress_status` | TEXT | `NOT NULL DEFAULT 'in_progress'`，枚举：`planned` \| `in_progress` \| `completed` \| `paused` \| `dropped` |
| `progress_note` | TEXT | 可空，如“看到第 12 集”“一周目通关” |
| `cover_url` | TEXT | 可空，封面图 URL（仅引用外链或合规静态资产） |
| `notes` | TEXT | 可空，作品补充备注 |
| `search_text` | TEXT | `NOT NULL DEFAULT ''`，冗余聚合字段（主名称+别称+备注） |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `segments`（精确时间轴节点）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `stream_id` | TEXT | **FK -> `streams.id`**（级联删除），索引字段 |
| `source_id` | TEXT | **FK -> `video_sources.id`**（**NULLABLE**，置空删除），指明时间轴所对齐的具体录播源 |
| `work_id` | TEXT | **FK -> `works.id`**（**NULLABLE**，置空删除），关联作品档案 |
| `segment_type` | TEXT | `NOT NULL`，枚举：`watch` \| `game` \| `book` \| `chat` \| `highlight` \| `other` |
| `title` | TEXT | `NOT NULL`，节点标题/内容描述 |
| `page_num` | INTEGER | `NOT NULL DEFAULT 1`，分 P 编号（`p` 参数） |
| `start_sec` | INTEGER | `NOT NULL DEFAULT 0`，起始秒数（`t` 参数） |
| `end_sec` | INTEGER | 可空，结束秒数 |
| `is_highlight` | INTEGER | `NOT NULL DEFAULT 0`，布尔标记（`0`/`1`），用于高光/名场面筛选 |
| `sort_order` | INTEGER | `NOT NULL DEFAULT 0`，场内展示顺序 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

#### `tags` 与 `stream_tags`（轻量化多对多标签）
| 表名 | 字段 | 说明 |
| --- | --- | --- |
| `tags` | `id` (PK), `slug` (UNIQUE), `name`, `group` | 轻量化标签定义（如 `杂谈`、`联动`、`歌回`、`高能`） |
| `stream_tags` | `stream_id` (FK), `tag_id` (FK) | 复合主键 `(stream_id, tag_id)`，关联场次与标签 |

#### `submissions`（粉丝提交审核队列）
| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| `id` | TEXT | **PK** |
| `type` | TEXT | `NOT NULL`，枚举：`broken_report` \| `backup_source` \| `correction` \| `highlight_tip` |
| `target_stream_id` | TEXT | **FK -> `streams.id`**（可空），目标场次 |
| `target_source_id` | TEXT | **FK -> `video_sources.id`**（可空），目标录播源 |
| `payload_json` | TEXT | `NOT NULL`，结构化投稿载荷（如补档 BV、纠错时间点、高光描述） |
| `submitter_note` | TEXT | 可空，提交者附言 |
| `status` | TEXT | `NOT NULL DEFAULT 'pending'`，枚举：`pending` \| `approved` \| `rejected` |
| `ip_hash` | TEXT | `NOT NULL`，加盐哈希后的提交者 IP（用于防刷限流与风控，不存明文 IP） |
| `review_note` | TEXT | 可空，管理员审核备注 |
| `created_at` / `updated_at` | TEXT | `NOT NULL` |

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
| `streams` | `(status, stream_date, start_time)` | 前台时间线倒序分页与日历按月聚合查询 |
| `video_sources` | `(stream_id, availability, priority)` / `(bvid)` | 场次内多源容灾排序、BV 去重与巡检校验 |
| `segments` | `(stream_id, sort_order)` / `(work_id)` / `(source_id)` | 单场时间轴渲染、作品详情反向关联场次、多源对齐判断 |
| `works` | `(category, progress_status)` / `(slug)` | 作品库分类筛选与详情页路由定位 |
| `submissions` | `(status, created_at)` / `(ip_hash, created_at)` | 后台待审队列排序与基于时间窗口的限流查询 |

### 4.3 关键设计约定

1. **多源容灾优先级**：
   - 前台查询场次录播源时，默认按 `availability` 状态权重排序：`active` > `reported` > `broken`。
   - 同一可用状态内，优先按 `priority` 升序排列，其次按 `source_type` 顺序（`official` > `archive_group` > `wild_backup` > `clip`）。
   - `broken` 源**不物理删除**，而在 UI 默认折叠降权展示，保留历史档案记录及该场次曾经存在过的证据链。

2. **多源时间轴对齐规则**：
   - 不同录播组的开播截取点与分 P 切分可能存在秒级甚至分 P 差异，因此使用 `segments.source_id` 显式声明时间轴对齐基准。
   - **精确对齐态**：当前选中的录播源 `id` 等于 `segments.source_id`（或该节点尚未绑定特定源且仅存在唯一主源）时，直接拼接精确空降链接：`https://www.bilibili.com/video/{bvid}?p={page_num}&t={start_sec}`。
   - **跨源切换态**：当用户切换至其他备用源且该源与 `segments.source_id` 不一致时，前台**保留时间轴文字目录供浏览**，但禁用直接带 `p`/`t` 参数的盲目精确定位，转而提示“时间轴对齐于另一录播源，可能存在分 P 或时间偏移”，并提供“直接打开当前录播原稿件（`https://www.bilibili.com/video/{bvid}`）”按钮。

3. **跨零点直播日期口径与封面防裂策略**：
   - 直播日期 `stream_date` 统一按北京时间（`Asia/Shanghai`）**开播当天**记录，跨零点场次不拆分日期（如 23:30 开播至次日 02:00 仍归属开播当日）。
   - `works.cover_url` 为可选项；前端渲染外链封面时默认附带 `referrerPolicy="no-referrer"`，并配合加载失败兜底或无图占位卡片以防止外链防盗链导致破图。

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
- 使用 Drizzle ORM 定义完整 D1 Schema 并生成首版 SQL 迁移脚本；配置 Cloudflare Access JWT 服务端校验中间件保护 `/admin/*` 与 `/api/admin/*`。
- 实现 Admin Studio 核心界面与 API：场次 CRUD、多录播源管理、时间轴节点 CRUD、作品档案 CRUD 与标签管理。
- 实现“课代表”时间轴文本的**纯规则解析导入器**（支持常见 `HH:MM:SS` / `MM:SS` / 分 P 标记格式批量转为草稿时间轴节点），并维护 `search_text` 冗余字段更新逻辑。
- **验收标准**：本地/预览环境通过 Access 验证可进入后台；管理员可从零创建 1 个作品、1 场直播、2 个录播源及多条对齐时间轴，并支持草稿转发布。

#### M3：前台核心浏览与空降体验
- 实现 Public Web 核心页面与只读 API：
  - 直播记录首页：支持**时间线列表 / 打卡日历**双视图切换、多条件筛选（分类、标签、时间范围、高光标记）、聚合搜索（基于 `search_text`），并与 **URL Query 双向同步**。
  - 作品档案库与详情页：按看剧/打游戏/读书分类展示进度状态与关联直播场次列表。
  - 单场侧滑抽屉：展示多录播源切换器（含 `broken` 源折叠与可用源排序）、精确空降链接生成（含跨源未对齐提示）、**按需弹窗的 B 站外链 `iframe` 试看**。
  - 随机盲盒抽取：支持按分类/仅高光条件随机抽取 1 场或 1 个节点并打开抽屉。
- **验收标准**：刷新/分享带筛选参数的 URL 可准确还原视图状态；点击对齐源的时间轴新开标签页准确跳转对应 `bvid`、`p` 与 `t`；切换至无对齐源时提示偏移且不错误拼接时间参数；所有查询仅返回 `published` 场次。

#### M4：粉丝免登录轻互动与上线部署
- 实现 Community Intake 表单与接口（失效上报、野生补档、时间轴纠错、高光线索）：接入 Cloudflare Turnstile 前端组件与服务端验签，实施基于 `ip_hash` 的提交限流，数据仅入 `submissions`（`pending`）。
- 完善 Admin Studio 审核队列页面：查看提交详情，支持“一键采纳（自动标记源为 `reported`/`broken` 或预填修改）”与“驳回并记录 `review_note`”。
- 完成 Cloudflare 线上环境（Workers + D1 + Access + Turnstile）首次全链路部署与回归测试。
- **验收标准**：未通过 Turnstile 或触发频控的提交被 API 拦截；合法提交进入 `submissions` 且不改变线上已发布内容；管理员审核通过后可安全落地变更。

### 5.2 Phase 2：半自动巡检与 AI 草稿助手
- **GitHub Actions Cron 巡检**：定时查询主力录播组 B 站投稿列表，通过独立 `INGEST_TOKEN` 调用 `/api/ingest/*`，利用 `ingest_jobs.idempotency_key` 去重并写入新场次草稿。
- **BV 元数据拉取**：后台录入或巡检时自动拉取稿件标题、UP 主及分 P 时长填充 `pages_json`。
- **AI 草稿清洗**：引入后台 LLM 服务，辅助清洗非规范格式的课代表时间轴、建议 `segment_type` 与关联 `works` 候选，结果写入 `ai_raw_meta` 与 `draft` 记录，仍需人工审校后发布。

### 5.3 Phase 3：视觉定妆与社区开源打磨
- **正式视觉换肤**：保留现有语义 Token 与组件结构，替换为面向主播风格的正式主题 Token 文件及品牌视觉素材。
- **边缘动态 OG 预览**：在 Worker 层针对特定路由（如 `/streams/:id`、`/works/:slug`）拦截爬虫 UA 或注入轻量 Meta 标签，支持社交平台分享卡片预览。
- **开源与运维辅助**：完善一键部署文档、脱敏示例数据种子脚本，以及对已录入源的低频辅助失效检查机制。

---

## 6. 已确认架构决策（Decisions）

1. **开源协议与配置抽离**：采用 **MIT License**；Phase 1 即把主播与站点专属信息（站名、主播名、分类标签文案、免责声明、默认录播组与主题配置等）全部抽离至独立 `site.config.ts`，便于其他粉丝站直接 fork 复用。
2. **Phase 1 文本导入边界**：Phase 1 严格采用纯规则解析“课代表”时间轴文本（零外部抓取与 LLM 依赖，优先跑通手工闭环），LLM 草稿清洗与自动巡检按计划在 Phase 2 接入。
3. **站内 `iframe` 试看定位**：明确定位为轻量快速确认画面，弹窗顶部常驻“去 B 站高清空降”主按钮，并在 UI 清晰提示外链播放器可能存在画质受限或不支持精准分 P / 时间戳直达的限制。
