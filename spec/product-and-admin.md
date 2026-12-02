# 前台交互、后台审核收件箱与粉丝协助契约

> 本文档定义 MidoriArchive 面向粉丝的「影音与游戏分域」极简 4 入口前台体验、「审核收件箱」单人维护后台，以及预留的粉丝协助接口边界。

---

## 1. 前台信息架构（极简 4 入口，影音与游戏分域）

顶部导航固定为 **4 个核心入口**，将线性追更的「影音」与非线性游玩的「游戏」分域呈现，不单设「特色栏目」或「切片墙」顶导页：

```text
[ MidoriArchive ]    影音（/）  ·  游戏（/games）  ·  直播记录（/streams）  ·  关于（/about）     [ 🔍 搜索当前库 ] [ 主题 ] [ 管理 ]
```

> **全站外链铁律**：前台所有视频点击一律以 `target="_blank" rel="noopener noreferrer"` 新开标签页跳转 B 站原稿件，不提供任何站内 `iframe` 播放器；所有图片统一携带 `referrerPolicy="no-referrer"`。

### 1.1 影音页（`/`）与游戏页（`/games`）—— 分域双主页与作品弹窗联动

- **影音页（`/`，对应 `WorkDomain = 'watch'`）**
  - **紧贴吸顶筛选栏 + 顶导搜索（与 URL Query 双向同步）**：① 分类分段切换（全部 / `anime` / `movie` / `series` / `other`）；② 影音 5 档状态 `<Select>`；③ 轻量「仅看有可用录播」开关；④ 顶导右槽关键词即时搜索（匹配 `works.search_text`）与一键清空筛选。
  - **影音主卡片（`WorkCard`）**：16:9 横版封面（缺横图时以 2:3 竖图虚化铺底居中兜底），展示标题、分类、影音状态、集数进度条（`completed_offline` 保留实际直播集数比例，不硬拉满 100%）及关联场次数。
- **游戏页（`/games`，对应 `WorkDomain = 'game'`）**
  - **紧贴吸顶筛选栏 + 顶导搜索（与 URL Query 双向同步）**：① 游戏 7 档状态 `<Select>`；② 轻量「仅看有可用录播」开关；③ 顶导右槽关键词即时搜索与一键清空筛选。
  - **游戏主卡片（`WorkCard`）**：封面规范同上；不展示集数进度条，改为展示游戏状态、可选的一句进度摘要（`progress_summary`）及关联场次数。
- **卡片点击双态导航**：
  - 在 `/` 与 `/games` 普通左键点击作品卡片时，优先在当前页弹出宽幅居中 **`WorkDetailDialog`**（同步 URL Query `?work=<slug>`，保留列表筛选与滚动位置；右上角提供「独立页」链接直跳 `/works/:slug`），同时保留真实 `<Link>` 支持中键 / `Ctrl+点击` 新标签页打开独立详情页。
- **公开作品列表接口（`GET /api/public/works`）**：支持 `group=watch|game`、`category`、`status`、`q`、`hasActiveVideo`，响应同时返回分类计数 `counts` 与当前域状态计数 `statusCounts`。

### 1.2 作品详情弹窗（`?work=<slug>`）与独立详情页（`/works/:slug`）

弹窗（`WorkDetailDialog`）与独立页（`WorkDetailPage`）100% 复用共享组件 `WorkDetailSections`（按 `variant="dialog" | "page"` 自适应排版）：

- **头部信息与进度区（`WorkDetailHeaderSummary`）**：
  - 独立页顶部按域返回「影音（`/`）」或「游戏（`/games`）」。
  - 影音作品展示封面、标题、别称、分类与 5 档状态徽章、观看进度条及场次/可用录播/切片统计；游戏作品隐藏集数进度条，展示 7 档状态与可选 `progress_summary`。
- **双分段 Tab 主体（`WorkDetailStreamsAndClips`）**：
  1. **Tab 1：影音「录播清单」/ 游戏「游玩记录」**（支持一键切换日期正序 / 倒序，分批加载：弹窗每批 `15` 场、独立页每批 `30` 场）：
     - **录播卡片展示（`RecordingCard`）**：弹窗内采用紧凑**横向 `RecordingCard` 列表**，独立页 `/works/:slug` 采用 **3 列竖向 `RecordingCard` 网格**。卡片优先渲染当前选中录播源封面 `stream_videos.cover_url`（无图时回退作品 `coverUrl` / `posterUrl`），整卡点击按预计算的 **`L1–L4` 落点**直跳 B 站观看（`L0` 无关分段自动排除）。
     - **多源切换与多段录播直跳**：同场存在多个录播员备份源时，卡片内提供单选胶囊切换源；命中同 UP 多段录播（multipart）时，展示各分段直跳条，并对缺失段（`missing`）或失效段（`broken`）给出显式缺段告警；整场无可用源时保留场次记录并诚实标注缺源（紧凑纯文本行组件 `WatchlistRow` 亦保留于领域组件层按需复用）。
  2. **Tab 2：「相关切片」（始终可见，显示有效切片计数）**：
     - 统一接入 **`ClipCollectionPanel`**：12 条/页分页展示 `ClipRow`（网格或列表布局）；当切片数 `> 10` 条时自动启用关键词搜索、UP 主筛选与「最新优先 / 时长最长」排序。即便正片录播因版权全灭，幸存切片仍正常呈现。

### 1.3 直播记录（`/streams`）与场次详情弹窗（`?stream=<id>`）

- **同屏协同布局与筛选（URL Query 双向同步，`preventScrollReset` 保位；参数：`month` / `date` / `quickTag` / `hasActiveVideo` / `q` / `stream`）**：
  - **紧贴吸顶筛选栏 + 顶导搜索**：紧贴顶导集成动态快捷标签（`site_settings.stream_quick_tags`）、轻量「仅看有可用录播」开关、一键清空筛选及移动端月历 `Popover` 入口；关键词即时搜索统一收归顶导右槽。
  - **多年度开播时长热力条（`StreamActivityHeatmap`）**：位于筛选栏下方、支持折叠；按开播日累计直播时长 5 阶着色（跨天直播归属开播日），支持「近一年」与各自然年切换及按日点选筛选。
  - **双栏主体协同**：桌面端采用「左粘性迷你月历（`StreamMiniCalendar`）+ 右按月分组左图右文时间轴」双栏联动；翻月默认仅预览不清空主列表，点击日期或「仅看本月」按需筛选，聚合打卡点（`activityDays`）不随日期/月份范围截断。
- **时间轴卡片（`StreamTimelineCard`）**：封面按「关联作品横/竖图 → 录播原封面 → 极简日期占位」优先呈现；整卡点击弹出 `StreamDetailDialog`（同步 `?stream=<id>`），底部作品芯片区分影音/游戏图标并附带进度备注，支持独立直跳 `/works/:slug`。
- **场次详情弹窗（`StreamDetailDialog`，同步 `?stream=<id>`）**：
  - 头部展示北京时间日期/时刻/时长、标题、快捷标签，以及当晚关联作品缩略芯片（点击可跳对应 `/works/:slug`）。
  - 正文采用**双分段 Tab（「录播与目录」|「相关切片」）**：
    - **「录播与目录」Tab**：按组展示完整录播池（`RecordingItem`，支持同 UP 多段录播组卡与缺段提示，`broken` 源折叠留档）；若录播源含 `chapter_notes_json` 课代表目录则渲染时间戳空降列表（超过 `8` 条默认折叠，支持一键展开全部）并署名作者，无目录则不渲染。
    - **「相关切片」Tab**：复用 `ClipCollectionPanel` 展示挂载至本场（`clips.stream_id`）的切片。

### 1.4 关于页（`/about`）

由 `GET /api/public/about` 驱动，单列克制排版：
1. **项目初衷**：接棒停更看剧补档专栏、服务粉丝日常追更。
2. **录播员与切片同好致谢**：自动展示 `tracked_ups` 中 `show_in_thanks = 1` 且未命中 `blocklist` 的同好（缓存头像 + 名称 + B 站主页直链）。
3. **贡献者与特别鸣谢**：展示 `contributors` 名单（原专栏作者、资料提供、测试、课代表、设计、开发等）。
4. **非官方与合规声明**：非官方粉丝索引站；零音视频存储与分发，全站外链直跳 B 站原稿。
5. **开源与开放数据鸣谢**：MIT 开源仓库链接；致谢 Bangumi、TMDB、Steam、AniList 等公开元数据服务，并对 Danmakus 仅作早期历史直播数据归档致谢（实时直播存档已由本站自建服务全面接管）。
6. **UP 主拒绝收录（Opt-out）通道**：说明可通过公开渠道告知 `UID` 或 `BVID`，后台支持仅隐藏致谢展示，或一键拉黑永久清理并防复抓。

---

## 2. 后台工作台：「审核收件箱」为主（`/admin`）

后台受 Cloudflare Access JWT 保护，聚焦**「1 人扫一眼点几下即可发布」**的低负担闭环。

### 2.1 主工作台：审核收件箱（Inbox）

- **一体工具条与按月分组档案队列（`InboxStreamRow`）**：
  - **一体化工具条**：左侧分段状态 Tab（`draft` / `published` / `archived`）仅展示非零队列数 `statusCounts`（待审草稿高亮提示，`0` 值静默），右侧集成关键词即时搜索与快捷标签下拉筛选。
  - **按月轻量分组的档案队列行**：固定 `16:9` 封面缩略图（无封面时展示等尺日历牌）、行首柔和圆形多选框 + 视口底部居中悬浮批量操作栏；整行点击打开编辑，缺作品或录播时直接显示 `+ 关联作品` / `+ 贴录播 BV` 快捷聚焦槽；行尾按数据就绪度区分操作权重——就绪草稿提供 **1 次点击「发布」** 主按钮，未就绪空壳草稿及归档/删除统一收进 `···` 次级菜单。
- **弹窗 ①：「从直播记录导入场次」`Dialog`（已实现，查 D1 `live_sessions`）**：
  - 直接查询本站 D1 `live_sessions` 台账，支持 `DateRangePicker`（`dateFrom` / `dateTo` 日期区间）、标题与 `titleHistory` 历史曾用标题搜索、「只看未导入」过滤及多选批量导入（已导入场次按 `external_live_id` 自动置灰防重）。
  - 顶部支持**「刷新直播状态」**（`refresh=1` / `POST /api/admin/live-sessions/poll`）即时向 B 站拉取最新房间状态；底部默认折叠**「手动创建一场」**兜底表单（`DatePicker` + 开播时刻 + 时长，不含 BV 输入框）。
- **弹窗 ②：「编辑场次」宽幅左右双栏 `Dialog`（`size="4xl"`，已实现）**：
  - **左栏（场次信息与关联作品）**：时间/时长默认只读摘要、按需点开修改；直接编辑标题；快捷标签支持随时行内输入新建并自动同步常用快捷标签库（`stream_quick_tags`）；统一检索库内或外部权威库一步关联作品（影音作品显示可选 `episode_end` + `progress_note`，游戏作品自动隐藏集数框仅保留 `progress_note`）。
  - **右栏（「录播源 | 相关切片」同构双 Tab）**：双 Tab 采用同构顶部批量粘贴输入区（均支持一次粘贴多条 B 站链接 / BV 号解析入库）与统一后台媒体行（`InboxVideoRow` / `InboxClipRow`）。
    - **录播源 Tab（`InboxVideoRow`）**：支持单条/多段录播 `partIndex`（1–99）与 `partLabel` 分段编辑、一键自动编段与缺段预填、针对各关联作品配置 `L0–L4` 落点（含 `L0` 显式无关排除）及课代表时间轴解析微调。
    - **相关切片 Tab（`InboxClipRow`）**：支持行内下拉直接绑定/切换归属作品、切换 `active` / `broken` 状态及移除或彻底删除切片。
  - **底栏连刷导航**：提供 `上一场 / 下一场`（`Alt+←/→`）翻场导航与草稿态**「发布并下一场」**连刷清空收件箱。
- **[S3 规划中] AI 草稿提示与采集任务状态面板**：
  - 收件箱与场次编辑弹窗读取 `streams.ai_draft_json`：展示 AI 当晚摘要 `summary`、高亮标记本场自动新建的 `autoCreatedWorkIds`（方便一键换源或清理误建条目），并提示未命中外部库的 `unresolvedNewWorks` 供人工确认。
  - 新增轻量 **`ingest_jobs` 状态区**：展示最近 `archive-sync` 同步批次状态、LLM Token 消耗、未匹配散投/固定录播（`unmatchedArchives` 一键认领）及 Cookie/风控告警。

### 2.2 轻量辅助管理（5 个子面板）

1. **作品管理（`/admin/works`）**
   - 顶部切换 **「影音」与「游戏」分域视图**；支持 Bangumi / TMDB / Steam 外部检索一步建档（自动写入横竖双图与总集数）及冷门作品折叠手填新建。
   - **卡片操作能力**：分域内联修改状态、影音集数或游戏 `progress_summary`；独立弹窗支持 **「管理切片」（`WorkClipsModal`）**、**「换图」（`WorkArtworkModal` 多源横竖图墙）**、**「换源」（`WorkRebindSourceModal`）**；外部源托管作品提供独立**「改分类」弹窗**（跨域切换 `watch ↔ game` 时自动校验状态并清空互斥字段），纯手填作品提供完整编辑弹窗。
2. **跟踪 UP 名单（`/admin/tracked-ups`）**
   - 维护 `uid`、`name`、`avatar_url`、`role`（`archiver` | `clipper`）、`is_active`（巡检开关）与 `show_in_thanks`（致谢开关），贴入 UID / 空间链接自动拉取并支持一键刷新昵称头像。
3. **贡献者与特别鸣谢（`/admin/contributors`）**
   - 登记专栏作者、课代表、测试、设计、开发等同好，支持填 B 站 UID 自动拉取头像昵称或纯手填；列表支持搜索与按角色本地筛选、整行点击编辑、行内无框下拉切换角色、贡献说明 Ghost 行内直编、一键复制 UID 及一键同步 B 站头像/昵称。
4. **黑名单与一键清理（`/admin/blocklist`）**
   - 按 `UID` 或 `BVID` 一键拉黑（`AlertDialog` 二次确认后触发 D1 batch 联动清理，保留作品与场次档案壳子）；保存目标昵称或视频标题快照，支持从 B 站同步更新；支持类型与关键词筛选、点击复制目标值、原因行内编辑和解除误拉黑，新增弹窗单框自动识别 `UID` / `BVID`。
5. **基础动态配置（`/admin/settings`）**
   - 在线配置 `stream_quick_tags`、`clip_filter_config` 与 `work_lookup_config`。**[S3 规划中]** `clip_filter_config` 扩展 `scoring` 多因子打分权重与门槛字段（`minRuleScoreForAi`、`autoPublishMinScore`、`officialCredit`、`trackedClipperCredit`、`repeatUploaderCredit`、`repeatUploaderMinClips`）。

---

## 3. 粉丝协助补全与修正预留契约（`/api/suggestions/*`，S4 预留）

数据库 `suggestions` 表已就绪，**当前暂不开放前台提交入口与公开写路由**。

### 3.1 四类标准协助场景

| `type` 枚举 | 适用场景 | `payload_json` 核心结构约定（`camelCase`） | 采纳后落库动作 |
| --- | --- | --- | --- |
| `progress_update` | 补充某场集数/备注，或更新影音当前集数 / 游戏进度摘要 | `{ episodeEnd?: number, currentEpisode?: number, progressSummary?: string, progressNote?: string }` | 更新对应 `stream_works`、`works.current_episode` 或 `works.progress_summary` |
| `add_source` | 为缺源或少源场次补充 B 站录播 BV 号 | `{ bvid: string, note?: string }` | 拉取公开元数据校验未命中 `blocklist` 后挂载至 `stream_videos` 并重算落点 |
| `report_broken` | 上报已下架/撞车失效的录播或切片 BV | `{ bvid: string, targetKind: "stream_video" \| "clip" }` | 复核后将对应记录 `availability` 标为 `broken` |
| `correction` | 纠正作品关联、落点分 P 或场次信息偏差 | `{ field: string, suggestedValue: string, reason?: string }` | 管理员在收件箱对照修改目标记录并标记已处理 |

### 3.2 开启前置条件与收件箱合流
- **防刷防线**：Cloudflare Turnstile 前端验证 + Worker 服务端验签（`TURNSTILE_SECRET_KEY`）+ 加盐 `ip_hash`（`IP_HASH_SALT`）滑动窗口限流 + `blocklist` 前置拦截。
- **收件箱合流**：提交仅写入 `suggestions`（`status = 'pending'`），绝不直写线上主表；后台直接在审核收件箱内一键「采纳」或「驳回」。
