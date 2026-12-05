# 前台交互、后台审核收件箱与粉丝协助契约

> 本文档定义 MidoriArchive 面向粉丝的「首页聚合搜索 + 影音与游戏分域 + 直播记录 + 更多收口」前台体验、基于自建身份鉴权与两级权限的「审核收件箱」维护后台，以及已上线的粉丝反馈与协助契约。

---

## 1. 前台信息架构（4 主入口 +「更多 ▾」收口，影音与游戏分域）

顶部导航固定为 **4 个主入口 +「更多 ▾」下拉菜单**，将线性追更的「影音」与非线性游玩的「游戏」分域呈现，将全站搜索、收藏/最近在看在玩与随机作品盲盒收归「首页（`/`）」，并将说明页与反馈入口收敛至「更多 ▾」，不单设「特色栏目」或「切片墙」顶导页：

```text
[ MidoriArchive ]    首页（/） · 影音（/watch） · 游戏（/games） · 直播记录（/streams） · 更多 ▾    [ 主题 ]
                                                                                      ├── 关于本站（/about）
                                                                                      ├── 致谢名单（/credits）
                                                                                      ├── 常见问题与声明（/faq）
                                                                                      └── 反馈与协助（弹窗）
```
> 注：未登录访客顶导右槽仅展示 `[ 主题 ]`（隐藏管理入口，管理员需直接访问 `/admin` 登录）；仅登录态右槽展示管理员账户下拉菜单触发器（含 `[编辑中]` 轻量提示）。

> **全站外链与图片分流铁律**：前台所有视频点击一律以 `target="_blank" rel="noopener noreferrer"` 新开标签页跳转 B 站原稿件，不提供任何站内 `iframe` 播放器；所有图片统一携带 `referrerPolicy="no-referrer"`，其中 B 站图直连 B 站国内 CDN，海外 8 白名单作品图经同域 `/api/media/proxy` 磁盘缓存代理加载。

### 1.1 影音页（`/watch`）与游戏页（`/games`）—— 分域双库与作品弹窗联动

- **影音页（`/watch`，对应 `WorkDomain = 'watch'`；兼容旧 `/` 影音筛选 Query 自动重定向至 `/watch`）**
  - **筛选与参数（与 URL Query 双向同步）**：① 分类切换（全部 / `anime` / `movie` / `series` / `commentary` / `video_series` / `other`）；② 影音 3 档状态下拉筛选；③「仅看有可用录播」开关；④「最新开播 / 最早开播」排序切换（URL 同步 `?sort=asc`，默认 `desc` 不落 Query）；⑤ 支持 URL `?q=` 与一键清空筛选（全站关键词搜索收口至 `/` 首页）。
  - **年份分组网格与影音作品卡片**：按 `firstStreamDate` 首次开播年份分组渲染 4 列网格（`WorkYearGrid`，未关联场次归入「未关联场次」）；卡片展示封面、标题、底部无框渐变状态图标与集数（已完结不画底沿进度条，进行中/暂搁悬停显露底沿进度条并在右侧展示集数，其余悬停显露分类/总集数）；整部作品暂缺可用录播时在左上角诚实提示缺源，右上角提供免登录本地收藏开关。
- **游戏页（`/games`，对应 `WorkDomain = 'game'`）**
  - **筛选与参数（与 URL Query 双向同步）**：① 游戏 4 档状态下拉筛选；②「仅看有可用录播」开关；③「最新开播 / 最早开播」排序切换（URL 同步 `?sort=asc`，默认 `desc`）；④ 支持 URL `?q=` 与一键清空筛选（全站关键词搜索收口至 `/` 首页）。
  - **年份分组网格与游戏作品卡片**：同样按 `firstStreamDate` 首次开播年份分组渲染 4 列网格（`WorkYearGrid`）；卡片不展示集数进度条，改为展示封面、标题、底部无框渐变游戏状态图标（悬停右下角展示详情入口）与可选的一句进度摘要（`progress_summary`）；暂缺可用录播时在左上角提示缺源，右上角提供免登录本地收藏开关。
- **卡片点击双态导航**：
  - 在 `/watch` 与 `/games` 普通左键点击作品卡片时，优先在当前页打开**作品详情弹窗**（同步 URL Query `?work=<slug>`，保留列表筛选与滚动位置；右上角提供「独立页」链接直跳 `/works/:slug`），同时保留原生语义链接支持中键或修饰键点击在新标签页打开独立详情页。
- **公开作品列表接口（`GET /api/public/works`）**：支持 `group=watch|game`、`category`、`status`、`q`、`hasActiveVideo`、`sort=desc|asc`，响应 `PublicWorkSummaryDto` 包含 `firstStreamDate` 字段，并同时返回分类计数 `counts` 与当前域状态计数 `statusCounts`。

### 1.2 作品详情弹窗（`?work=<slug>`）与独立详情页（`/works/:slug`）

作品详情弹窗与独立详情页共用同一套业务结构，按容器自适应呈现：

- **头部信息与进度区**：
  - 独立页顶部按域提供返回「影音（`/watch`）」或「游戏（`/games`）」导航。
  - 影音作品展示封面、标题、别称、分类与 3 档状态、观看集数进度条；游戏作品隐藏集数进度条，展示 4 档状态与可选 `progress_summary`；部分关联场次缺失可用录播时给出诚实提示。
- **双分段 Tab 主体**：
  1. **Tab 1：影音「录播清单」/ 游戏「游玩记录」**（支持切换日期正序 / 倒序与分批加载）：
     - **录播直达**：优先展示当前选中录播源封面 `stream_videos.cover_url`（无图时回退作品 `cover_url` / `poster_url`），点击按预计算的 **`L1–L4` 落点**直跳 B 站观看（`L0` 显式无关分段自动排除）。
     - **多源切换与多段录播直跳**：同场存在多个录播员备份源时支持切换源；命中同 UP 多段录播（multipart）时展示各分段直跳入口，并对缺失段（`missing`）或失效段（`broken`）给出显式缺段告警；整场无可用源时保留场次档案并诚实标注缺源。
  2. **Tab 2：「相关切片」**（始终可见，存在有效切片时提示数量）：
     - 分页展示关联切片；条目较多时自动启用关键词搜索、UP 主筛选与「最新优先 / 时长最长」排序。即便正片录播因版权全灭，幸存切片仍正常呈现。

### 1.3 直播记录（`/streams`）与场次详情弹窗（`?stream=<id>`）

- **同屏协同浏览与筛选（URL Query 双向同步并保持滚动位置；参数：`month` / `date` / `quickTag` / `hasActiveVideo` / `q` / `stream`）**：
  - **筛选与参数**：提供动态快捷标签（`site_settings.stream_quick_tags`）、「仅看有可用录播」开关、一键清空筛选、窄屏月历浮层入口，并兼容 URL `?q=`（全站关键词搜索统一收口至首页 `/`）。
  - **多年度开播时长热力图**：支持按需折叠；按开播日累计直播时长分阶着色（跨天直播归属开播日），支持「近一年」与各自然年切换及按日点选筛选。
  - **月历与时间轴联动**：桌面端采用迷你月历与按月分组时间轴同屏联动；翻月默认仅预览不清空主列表，点击日期或「仅看本月」按需筛选，聚合打卡点（`activityDays`）不随日期/月份范围截断。
- **直播时间轴条目**：封面按「关联作品双图 → 录播原封面 → 日期占位」优先呈现；点击打开直播详情弹窗（同步 `?stream=<id>`），展示当晚关联作品与进度备注，支持独立直跳 `/works/:slug`。
- **直播详情弹窗（同步 `?stream=<id>`）**：
  - 头部展示北京时间日期/时刻/时长、标题、快捷标签，以及当晚关联作品入口（点击可直跳对应 `/works/:slug`）。
  - 正文始终保留**双分段 Tab**（有目录称「录播与目录」/ 无目录称「完整录播」|「相关切片」）：
    - **完整录播 Tab**：按组展示完整录播（支持同 UP 多段录播分组与缺段提示，`broken` 源折叠留档）；若录播源含 `chapter_notes_json` 课代表目录，则渲染时间戳空降列表（条目较多时默认折叠，支持一键展开全部）并署名作者，无目录不渲染。
    - **相关切片 Tab**：展示挂载至本场（`clips.stream_id`）的相关切片。

### 1.4 关于本站（`/about`）、致谢名单（`/credits`）与常见问题与声明（`/faq`）

三页均由 `GET /api/public/about` + `site_settings.about_page_config` 驱动，支持后台 `/admin/about-editor`（`owner` 专属）可视化编辑富文本与站内上传图片（无自定义配置时回退默认文案）：
1. **关于本站（`/about`）**：呈现项目初衷（接棒停更看剧补档专栏、服务粉丝日常追更）与站点简介、图文说明区块。
2. **致谢名单（`/credits`）**：
   - **录播员与切片同好致谢**：自动展示 `tracked_ups` 中 `show_in_thanks = 1` 且未命中 `blocklist` 的同好（缓存头像 + 名称 + B 站主页直链）。
   - **贡献者与特别鸣谢**：展示 `contributors` 名单（原专栏作者、资料提供、测试、课代表、设计、开发等）。
   - **开源与开放数据鸣谢**：MIT 开源仓库链接；致谢 Bangumi、TMDB、Steam、AniList、IGDB、VNDB、SteamGridDB 等公开元数据服务，并对 Danmakus 仅作早期历史直播数据归档致谢（实时直播存档已由本站自建服务全面接管）。
3. **常见问题与声明（`/faq`）**：涵盖非官方粉丝索引站与零音视频存储合规声明（全站外链直跳 B 站原稿）、常见观看/缺源说明，以及 **UP 主拒绝收录（Opt-out）通道**（说明可通过公开渠道或反馈入口告知 `UID` / `BVID`，后台支持仅隐藏致谢展示或一键拉黑永久清理并防复抓）。

### 1.5 首页（`/`，原 `/search` 重定向至此）、免登录本地收藏与随机作品盲盒

- **全站聚合搜索与跨库检索（URL `?q=` / `?scope=` 双向同步）**：
  - 点击顶导「首页」或品牌 Logo 进入 `/`（原 `/search` 兼容重定向至 `/`），支持按「全部 / 影音 / 游戏 / 直播记录」切换范围，输入关键词防抖即时并发检索作品与直播场次，并支持就地打开作品详情弹窗（`?work=<slug>`）与直播详情弹窗（`?stream=<id>`）。
- **空搜索词默认概览与随机作品盲盒**：
  - 未输入关键词时展示**「我的收藏」**（基于 `localStorage` 免登录持久化，支持卡片右上角、作品详情弹窗与独立详情页随时收藏/取消收藏）、**「最近在看」**与**「最近在玩」**（优先在看/在玩/常驻作品按近期开播排序），并附各列表页直达入口；同时内置**「随机作品盲盒」**（`RandomWorkCaseDialog`），支持在影音/游戏池中随机抽取一部作品快速开箱并直达作品详情。

---

## 2. 后台工作台：「审核收件箱」为主（`/admin`）

后台聚焦**「1 人扫一眼点几下即可发布，同时支持多位同好安全协管与操作留痕」**的低负担闭环。

### 2.1 自建身份鉴权与两级角色权限

后台采用纯自建认证中间件（`src/server/middleware/auth.ts`）与本地 HMAC-SHA256 签名 `HttpOnly` 会话 Cookie（`midori_admin_session`，30 天有效；除验签外，每次 `/api/admin/*` 请求对白名单会话实时查库校验启用态，实现协管权限秒级吊销）：

- **三种登录方式（未登录访问 `/admin*` 时由 `AdminLoginView.tsx` 居中呈现）**：
  1. **主方式：B 站客户端扫码验 UID（即验即焚）**（`POST /api/auth/bilibili/qr` + `GET /api/auth/bilibili/poll`）：前端本地生成二维码并展示实时扫码状态；用户确认后后端通过 `nav` 二次核验权威 UID，并**在 `finally` 块无条件调用 B 站 `exit/v2` 当场注销临时登录态**，绝不存储任何 B 站 Cookie 或 Token。
  2. **协管辅助：限时一次性登录码**（`POST /api/auth/one-time-login`）：底部默认折叠入口；协管输入主管理员签发的 `MIDORI-...` 一次性码，后端在 SQLite 事务内原子核销防重放并实时复核非 `owner` 且处于启用态（带单 IP 失败限流），**严禁为 `owner` 签发或核销**。
  3. **主管理员兜底：应急口令登录**（`POST /api/auth/emergency-login`）：底部默认折叠入口；通过环境变量 `ADMIN_FALLBACK_PASSWORD` 常量时间摘要比对校验（留空则返回 `503` 关闭，带单 IP 失败限流），签发 `owner` 应急会话。本地开发态另支持 `NODE_ENV !== "production"` 且 `DEV_BYPASS_ACCESS=true` 免登录直通（生产环境强制忽略）。
- **两级角色与顶导裁剪（`LayoutShell.tsx` + `AdminStudio.tsx`）**：
  - **前后台同步顶栏**：左槽统一保留品牌 Logo（点击返回 `/`）；**未登录访客隐藏顶导管理入口**（仅展示 `[主题]`，管理员需直接访问 `/admin` 登录）；登录态右槽呈现管理员账户下拉菜单（头像与昵称触发器，前台在开启编辑模式时附轻量「编辑中」状态提示；下拉菜单顶部展示完整身份卡含角色与登录方式徽标，前台提供「前台编辑模式」开关与「进入管理后台」，后台提供「返回前台浏览」，底部统一「退出登录」）。
  - **前台行内编辑边界（`FrontendWorkEditTools` / `FrontendAdminEditors`）**：已登录管理员可在账户菜单内开关「前台编辑模式」（状态持久化至 `localStorage` `midori:admin-edit-mode`），开启后可在 `/`、`/watch`、`/games`、`/works/:slug` 对作品进行行内状态切换、快速 `+1 集` / 增减集数、编辑游戏进度摘要，或直接调起换图、切片、换源、改分类、全字段编辑弹窗，并在 `/streams` 与场次详情弹窗内直接唤起场次编辑器。
  - **`owner`（主管理员）**：由环境变量 `ADMIN_OWNER_UIDS` 最高优先级保底锁定（不可在后台停用或移除），拥有全部后台视图与接口权限（含 4 个 `owner` 专属子面板：`/admin/users`、`/admin/about-editor`、`/admin/audit-logs`、`/admin/settings`）。
  - **`editor`（协管）**：拥有审核收件箱、粉丝反馈、作品、跟踪 UP、贡献者与黑名单 6 项日常运营权限；**顶导自动隐藏「管理员」「关于页」「日志」「设置」等 `owner` 专属导航入口**，直接访问 `/admin/users`、`/admin/about-editor`、`/admin/audit-logs`、`/admin/settings` 时前端拦截渲染 403 提示页，对应服务端路由均由 `requireOwner` 守卫返回 `403`。

### 2.2 主工作台：审核收件箱（Inbox，`/admin`）

- **状态筛选与按月分组档案队列**：
  - **筛选、分页与批量处理**：提供状态分段切换（`draft` / `published` / `archived`，仅展示非零队列数 `statusCounts`，待审草稿高亮提示，`0` 值静默）、关键词即时搜索、快捷标签筛选、日期范围筛选（`DateRangePicker`，对应 `dateFrom` / `dateTo`）、服务端分页（每页 25 场，`page` / `pageSize` / `total` / `availableYears`）与多选批量操作。
  - **按月分组队列**：点击条目打开场次编辑，缺作品或录播时提供快捷补录入口；按数据就绪度区分操作权重——就绪草稿支持一键直接「发布」，未就绪空壳草稿及归档、删除收归次级操作菜单。
- **弹窗 ①：「从直播记录导入场次」（查 SQLite `live_sessions`）**：
  - 直接查询本站 SQLite `live_sessions` 台账，支持日期区间（`dateFrom` / `dateTo`）、标题与 `titleHistory` 历史曾用标题搜索、「只看未导入」过滤及多选批量导入（已导入场次按 `external_live_id` 自动防重）。
  - 支持**「刷新直播状态」**（`refresh=1` / `POST /api/admin/live-sessions/poll`）即时向 B 站拉取最新房间状态；底部默认折叠**「手动创建一场」**兜底表单（仅录入日期、开播时刻与时长等基础场次信息）。
- **弹窗 ②：「编辑场次」双栏工作窗与 AI 草稿提示**：
  - **左栏（场次信息与关联作品）**：时间/时长默认只读摘要、按需展开修改；直接编辑标题；快捷标签支持随时行内输入新建并自动同步常用快捷标签库（`stream_quick_tags`）；统一检索库内或外部权威库一步关联作品（影音作品显示可选 `episode_end` + `progress_note`，游戏作品自动隐藏集数仅保留 `progress_note`）。
  - **AI 草稿提示（消费 `streams.ai_draft_json`）**：在场次编辑窗内展示 AI 归纳的当晚一句话摘要 `summary`、高亮标记本场自动新建的 `autoCreatedWorkIds`（方便快速核对、换源或清理误建条目），并列出外部库未高置信命中的候选词 `unresolvedNewWorks`，支持点击带入作品搜索框手动建档关联。
  - **右栏（「录播源 | 相关切片」双 Tab）**：双 Tab 顶部均支持一次批量粘贴多条 B 站链接 / BV 号自动解析入库。
    - **录播源 Tab**：支持单条/多段录播 `partIndex`（`1–99`）与 `partLabel` 分段编辑、一键自动编段与缺段预填、针对各关联作品配置 `L0–L4` 落点（含 `L0` 显式无关排除）及课代表时间轴解析微调。
    - **相关切片 Tab**：支持直接绑定/切换归属作品、切换 `active` / `broken` 状态及移除或彻底删除切片。
  - **连续翻场与连刷**：底栏提供上一场 / 下一场连续翻场导航，草稿态支持**「发布并下一场」**连刷清空收件箱。
- **弹窗 ③：「自动采集状态」（`IngestStatusDialog.tsx`，查 `GET /api/admin/ingest-jobs`）**：
  - 展示最近采集与存活巡检批次状态（`running` / `succeeded` / `partial` / `failed` / `aborted_risk_control`）、Cookie 健康度、LLM Token 消耗与调用次数、服务端统计指标及风控/异常告警。
  - 展示未能唯一消歧的未匹配录播列表（`unmatchedArchives`），支持一键复制 BV 号、通过候选推荐场次选择器直接**「认领挂载」**预填至目标场次，对已挂载条目自动标绿并支持点击直达对应场次。

### 2.3 辅助管理子面板（9 个子面板：5 个日常运营 + 4 个 `owner` 专属）

1. **粉丝反馈（`/admin/suggestions`，`owner` / `editor`）**
   - 对应 `SuggestionsManager.tsx` / `SuggestionsInboxPanel.tsx` 与 `/api/admin/suggestions*`：按状态（`pending` / `approved` / `rejected`）与反馈类型筛选，支持查看同名同类合并计数 `reportCount`、执行采纳/驳回（填写审阅备注并自动写入审计日志）或删除。
2. **作品库（`/admin/works`，`owner` / `editor`）**
   - 切换 **「影音」与「游戏」分域视图**，输入关键词时自动跨影音/游戏全域搜索；「添加作品」弹窗支持统一检索全分类（不再强锁单域），支持 Bangumi / TMDB / Steam / IGDB / VNDB 外部检索一步建档（游戏域启用统一游戏目录跨源聚合，按标准化名称或 Steam AppID 自动合并关联 `alternateRefs` 与 `mergedProviders`，自动写入横竖双图与总集数）及冷门作品折叠手填新建。
   - **维护能力**：分域行内修改状态、影音集数或游戏 `progress_summary`；独立弹窗支持**「管理切片」**、**「换图」**（7 个 Provider 候选源：TMDB / Steam / AniList / Bangumi / IGDB / VNDB / SteamGridDB，服务端引入结构去重与基于 dHash 感知哈希的视觉去重 `imageDedupe.ts`，海外白名单图经 `/api/media/proxy` 预览）、**「换源」**（支持对「当前使用」外部源一键刷新元数据与图片）；外部源托管作品提供独立**「改分类」弹窗**（跨域切换 `watch ↔ game` 时自动校验状态并清空互斥字段），纯手填作品提供完整编辑弹窗。
3. **跟踪 UP 名单（`/admin/tracked-ups`，`owner` / `editor`）**
   - 维护 `uid`、`name`、`avatar_url`、`role`（`archiver` | `clipper`）、`is_active`（巡检开关）与 `show_in_thanks`（致谢开关），贴入 UID / 空间链接自动拉取并支持一键刷新昵称头像。
4. **贡献者与特别鸣谢（`/admin/contributors`，`owner` / `editor`）**
   - 登记专栏作者、课代表、测试、设计、开发等同好，支持填 B 站 UID 自动拉取头像昵称或纯手填；支持搜索与按角色本地筛选、点击编辑、行内切换角色与编辑贡献说明、一键复制 UID 及一键同步 B 站头像/昵称。
5. **黑名单与一键清理（`/admin/blocklist`，`owner` / `editor`）**
   - 按 `UID` 或 `BVID` 一键拉黑（经二次确认后触发 SQLite 原子事务 `db.transaction` 联动清理，保留作品与场次档案壳子）；保存目标昵称或视频标题快照并支持从 B 站同步更新；支持类型与关键词筛选、一键复制目标值、原因行内编辑和解除误拉黑，新增时单框自动识别 `UID` / `BVID`。
6. **管理员与协管白名单（`/admin/users`，`owner` 专属）**
   - 对应 `AdminUsersManager.tsx` 与 `/api/admin/users*`：输入 B 站数字 UID 或空间链接自动拉取昵称与头像加入白名单（拉取失败时可展开手填兜底昵称），支持填写内部备注与一键复制 UID。
   - 列表清晰区分环境变量 `ADMIN_OWNER_UIDS` 固化的 `owner`（锁形只读标记，不可在后台停用、移除或发码）与数据库管理的 `editor`（支持启用/停用开关秒级吊销存量会话、编辑备注、二次确认移出白名单）。
   - **协管一次性登录码**：**仅在启用态 `editor` 行提供「生成登录码」按钮**（`owner` 行严禁显示）；弹窗支持选择 15 分钟 / 1 小时 / 24 小时有效期（默认 15 分钟），生成后仅一次性展示明文码与复制按钮（重发新码自动作废旧码，关闭弹窗后不再展示明文）；存在未用有效码时行内显示过期时间与一键「吊销」按钮。
7. **关于页编辑（`/admin/about-editor`，`owner` 专属）**
   - 对应 `AboutEditorManager.tsx` 与 `/api/admin/settings/about-page`、`/api/admin/settings/about-assets`：可视化编辑 `/about`、`/credits`、`/faq` 文案、富文本与站内上传图片（图片存储于 `${DATA_DIR}/site-assets/`，经 `/api/media/assets/:filename` 访问），支持一键重置默认配置。
8. **操作日志（`/admin/audit-logs`，`owner` 专属）**
   - 对应 `AdminAuditLogsManager.tsx`、`auditLogDisplay.ts` 与 `GET /api/admin/audit-logs`：支持按关键词（操作人 / 目标快照 / ID）、模块（`targetType`）、动作（`action`）、操作人（`actorUid`）与时间范围（`DateRangePicker`）组合筛选及分页查阅；列表展示时间、操作人（头像 + 昵称 + 角色与登录方式徽标）、中文动作徽标、模块与目标可读快照，并支持按需展开与复制 `detailJson` 精简变更详情。
   - **审计展示与写入契约**：
     - **可读目标快照**：所有写操作（含批量创建）均须由审计服务（`src/server/services/adminAudit.ts`）强制写入非空 `targetLabel` 并在 `detailJson` 留存人类可读摘要，严禁仅存 ID 或仅记计数；批量操作全量命中既有记录时显式标注（如「未创建作品」）。
     - **中文动作展示**：所有动作均有统一的中文映射；原始英文代码仅作为辅助诊断信息（`title` 属性或详情），严禁在主列表并排裸露英文代码。
     - **旧记录诚实兜底**：历史日志缺失名称时客观提示（如“旧记录未保存作品名称”），严禁凭空补造或直接渲染原始 JSON。
     - **逻辑与视图解耦**：审计动作元数据映射与目标解析函数独立维护于 `src/web/pages/admin/auditLogDisplay.ts`，与 UI 视图组件解耦，严禁在视图层硬编码解析逻辑。
9. **系统设置（`/admin/settings`，`owner` 专属）**
   - 对应 `SettingsManager.tsx` 与 `/api/admin/settings/*`（仅 `owner` 可读写与重置）：
     - **`stream_quick_tags`**：在线管理全局直播常用快捷标签。
     - **`clip_filter_config`**：配置切片时长/播放量/单作品与单场上限、排除词，以及已落地的 `scoring` 多因子打分权重与门槛（`minRuleScoreForAi`、`autoPublishMinScore`、`officialCredit`、`trackedClipperCredit`、`repeatUploaderCredit`、`repeatUploaderMinClips`）。
     - **`work_lookup_config`**：配置 Bangumi / Steam / TMDB / AniList / IGDB / VNDB / SteamGridDB 七源启用开关、自定义 `apiBaseUrl` 与 `imageBaseUrl`（含 `anilist.imageBaseUrl`）、分分类检索优先级、TMDB 剧集总集数补全及排序权重。

---

## 3. 粉丝协助补全与修正契约（`/api/suggestions/*`，已上线）

已完整落地前台免登录反馈入口、公开校验接口与后台审阅面板。

### 3.1 四类标准协助场景

| `type` 枚举 | 适用场景 | `payload_json` 核心结构约定（`camelCase`） | 采纳后落库动作 |
| --- | --- | --- | --- |
| `progress_update` | 补充某场集数/备注，或更新影音当前集数 / 游戏进度摘要 | `{ episodeEnd?: number, currentEpisode?: number, progressSummary?: string, progressNote?: string }` | 更新对应 `stream_works`、`works.current_episode` 或 `works.progress_summary` |
| `add_source` | 为缺源或少源场次补充 B 站录播 BV 号 | `{ bvid: string, note?: string }` | 拉取公开元数据校验未命中 `blocklist` 后挂载至 `stream_videos` 并重算落点 |
| `report_broken` | 上报已下架/撞车失效的录播或切片 BV | `{ bvid: string, targetKind: "stream_video" \| "clip" }` | 复核后将对应记录 `availability` 标为 `broken` |
| `correction` | 纠正作品关联、落点分 P 或场次信息偏差 | `{ field: string, suggestedValue: string, reason?: string }` | 管理员在粉丝反馈面板对照修改目标记录并标记已处理 |

### 3.2 公开接口、防刷合并与收件箱流转
- **公开接口**：
  - `GET /api/suggestions/challenge`：签发站内验证挑战（并下发可选 `TURNSTILE_SITE_KEY` 配置状态）。
  - `POST /api/suggestions`：粉丝免登录提交补全/纠错至 `suggestions`（`status = 'pending'`），绝不直写线上主表，并签发本地签名回执。
  - `POST /api/suggestions/receipts`：凭本地签名回执查询历史提交的处理进度（`pending` / `approved` / `rejected` 与审阅备注）。
- **防刷与同类合并**：支持可选 Cloudflare Turnstile（`TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`）+ 站内验证挑战 + 加盐 `ip_hash`（`IP_HASH_SALT`，留空回退 `SESSION_SECRET`）滑动窗口限流 + `blocklist` 前置拦截，并通过 `dedupe_key` 对同类待审反馈自动合并并累加 `report_count`。
- **前台入口与人工审阅**：顶导「更多 ▾ → 反馈与协助」及作品/直播详情内嵌触发 `FeedbackDialog`，提交后仅落 `suggestions` 待审池，由管理员在 `/admin/suggestions` 集中审阅「采纳」或「驳回」。
