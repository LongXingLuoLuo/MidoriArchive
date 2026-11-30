# 定时采集、AI 流水线与瘦身重构路线

> 本文档定义 MidoriArchive 的定时采集与 AI 识别闭环、双轨切片自动收录机制、现有代码库「留 / 改 / 砍」清单及分阶段落地路线。

---

## 1. 定时全自动采集与 AI 流水线

### 1.1 运行形态、区域分工与登录态管理
- **扬长避短的区域分工**：
  - **国内低配服务器 Cron（主力）**：单固定国内 IP 定时跑采集脚本，稳定抓取 B 站与 Danmakus 并直连国产 LLM API（如 DeepSeek / 千问等）完成结构化识别；同一份脚本保持完全同源，也兼容本地按需补跑或供开源用户托管至 GitHub Actions。
  - **Cloudflare Workers + D1（站点与海外元数据）**：负责前后端托管（免备案）、D1 存储，以及直连海外 API（TMDB / Steam / Bangumi / AniList）执行作品检索与双图拉取，国内脚本无需直连 TMDB。
- **可选 B 站登录态与 CLI 扫码登录**：支持在国内采集节点使用独立小号 `BILIBILI_COOKIE` 提升搜索、无合集 UP 主投稿列表及评论区抓取的稳定性；采集工具配套提供 **CLI 终端扫码登录**命令自动生成与刷新本地 Cookie 文件（避免手动复制粘贴与失效难维护），无 Cookie 时依然支持优雅降级运行。
- **独立接口写入**：采集脚本先从 `/api/ingest/context`（受 `INGEST_TOKEN` 保护）拉取当前 `tracked_ups`、`blocklist`、已有 `works` 摘要及 `site_settings` 动态配置；完成采集与 AI 推理后，携带 `X-Ingest-Token` 推送至 `/api/ingest/*` 幂等落库，并统一记录 `ingest_jobs`。

### 1.2 场次与完整录播流水线（进后台审核收件箱）

```text
Danmakus 场次骨架 ──► 跟踪录播员新稿匹配 & 已存 BV 存活检测 ──► 简介 / 分 P / 热评课代表弱依赖提取
                                                                              │
后台「审核收件箱」(draft) ◄── 写入场次草稿 / 作品关联 / 4 级落点 ◄── AI 作品识别 & Worker 侧外部双图自动建档
```

1. **Danmakus 场次骨架同步**
   - 拉取「明前奶绿」已下播直播记录（`external_live_id`、开播/下播时间、总时长、直播间标题），过滤过短测试断流场，按北京时间开播日 `YYYY-MM-DD` 幂等建立场次骨架。
2. **跟踪录播员巡检与存量 BV 失效检测（首版聚焦名单）**
   - **首版搜寻边界**：完整录播仅巡检由管理员维护的活跃 `tracked_ups`（`role = 'archiver'` 且 `is_active = 1`），优先读取其公开合集/系列或投稿列表，**不做全站乱捞野生录播**以保证高纯度（名单外稀缺补档由后台顺手补贴或后期粉丝协助补充）。
   - 按「标题日期/时段提取 → 缺日期时用 `投稿时间 - 视频时长` 反推开播区间 → 与 Danmakus 场次时长交叉核验」唯一匹配挂载至 `stream_videos`，缓存 16:9 `cover_url` 与 `pages_json`。
   - 定期低频轮询已入库的 `stream_videos.bvid` 与 `clips.bvid`；若稿件已下架/撞车（如返回 `-404` / `62002` / `62004`），自动将 `availability` 置为 `broken` 并更新 `last_checked_at`（**保留记录不删除**）。
3. **弱依赖线索提取（绝不阻塞主流程）**
   - 读取录播稿件简介与分 P 标题列表（`pages.part`）。
   - 弱依赖尝试读取置顶及前排热评（无登录仅探前排热评，配置小号 Cookie 时支持翻页）：若命中时间戳且评论作者未在 `blocklist` 中，解析为结构化 `chapter_notes_json`；若未命中、接口截断或触发风控则静默跳过。
4. **AI 识别、外部建档与 4 级落点推算**
   - 国产 LLM 综合「直播标题 + 录播标题/简介 + 分 P 标题 + 课代表目录」执行客观结构化提取：
     - **作品识别与自动建档**：优先匹配库内已有 `works`（标题 + `aliases_json`）；若为首次出现的新作品，提交候选片名交由 Cloudflare Worker 侧的 Bangumi / TMDB / Steam 检索内核匹配最优条目并一步带入双图（`cover_url` / `poster_url`）与 `total_episodes`。
     - **非作品快捷标签归类**：识别常驻内容并匹配 `site_settings.stream_quick_tags`（如 `杂谈`、`歌回`、`梦境之花`）。
     - **4 级渐进落点计算**：针对每条 `stream_videos` 与每部关联作品自动算出 L1（独立稿件）/ L2（分 P 匹配）/ L3（课代表秒级空降）/ L4（全场开头兜底）写入 `work_anchors_json`。
     - **可选集数线索**：若标题/分 P/课代表中明确出现集数区间，顺手填入候选 `episode_end` / `progress_note`；无把握则留空。
   - 产出的新场次与关联关系统一以 `status = 'draft'` 推入后台「审核收件箱」，由管理员扫一眼确认后一键发布。

### 1.3 切片新旧双轨自动收录（静默上架，不进日常审核收件箱）

切片数量多、切片员分散且常切老直播，**不进入日常审核收件箱消耗人工精力**，按「新直播宽泛增量 + 老作品定点补捞」双轨运行，配合先采样定参、AI 去噪与事后一键拉黑：

1. **新旧双轨采集来源**
   - **日常增量轨（面向新直播 / 新投稿，策略偏宽泛）**：定时巡检 `tracked_ups` 中 `role = 'clipper'` 的固定切片员最新投稿，并辅以按「`明前奶绿`」宽泛检索近期新投稿（按发布时间倒序），确保路人随缘切的新作品、新杂谈、新歌回切片不被遗漏。
   - **作品定点补捞轨（面向老作品 / 老直播，精准低频）**：针对库内已建档作品（尤其是老作品与正片因版权缺失的作品），按「`明前奶绿` + 作品名/核心别名」低频定点补捞历史优质切片。
2. **先采样调研、再动态配置过滤（绝不写死播放量门槛）**
   - **硬性前提**：在编写切片过滤规则前，必须先对 B 站上「明前奶绿」真实切片的播放量、时长、标题命名与噪音分布做一次实测采样调研。
   - **全动态阈值**：最小时长/最大时长、可选互动参考、单作品/单场展示上限、排除词等过滤参数统一存入 `site_settings`（键 `clip_filter_config`），**严禁在代码中硬编码固定播放量门槛**，以便随时根据真实生态变化动态调优。
3. **AI 判别与归属挂载（兼容老直播与新直播）**
   - AI 根据标题、简介、时长与 UP 主特征判别是否为**真实直播切片**，自动过滤二创手书、MMD、AI 翻唱、鬼畜混剪等非直播原片内容。
   - **挂载策略**：优先关联到目标 `works`（写入 `work_id`，彻底兼容切老直播的作品切片）；当标题/简介/投稿时间能明确锁定某场直播日期时，顺带写入 `stream_id`（新直播的杂谈/歌回切片可仅挂 `stream_id`）；既对不上作品也无法可靠归属场次或疑似噪音的视频直接丢弃不入库。
4. **静默上架与秒级兜底纠偏**
   - 通过过滤与 AI 判别的切片直接以 `availability = 'active'` 静默上架至前台「相关切片（自动收录）」附属区。
   - 管理员日常浏览前后台若发现漏网二创噪音或误挂切片，直接点击一键屏蔽将该 `BVID`（或噪音号 `UID`）送入 `blocklist`，当场物理清除且永久不再复抓。

### 1.4 全局风控与黑名单守卫
- **前置 `blocklist` 拦截**：采集脚本与 `/api/ingest/*` 服务端双重校验 `blocklist`。任何稿件 `bvid`、投稿人 `uid` 或课代表评论作者 `uid` 一旦命中黑名单，立即丢弃跳过。
- **B 站请求节流与退避**：所有面向 B 站接口的抓取强制串行低频执行（单次请求间隔 `3–5s`）；一旦遇到 HTTP `412` 或业务码 `-352` / `-412`，立即中止当前批次剩余 B 站请求并记录日志退避。

---

## 2. 现有代码库「留 / 改 / 砍」清单

基于仓库当前已完成的 M1/M2 代码基线，执行精准外科手术式瘦身：

| 处置 | 模块 / 文件路径 | 具体动作说明 |
| --- | --- | --- |
| **保留（Keep）** | `wrangler.jsonc` · `src/worker/index.ts` · `src/worker/middleware/access.ts` | 保留 Cloudflare Workers + Static Assets 同域部署、Hono + Zod 框架及 Cloudflare Access JWT 鉴权底座。 |
| **保留（Keep）** | `src/styles/tokens/{primitive,semantic,component}.css` · `src/web/hooks/useTheme.ts` | 保留 Tailwind v4 + 三层 CSS Design Tokens 与多主题切换机制。 |
| **保留（Keep）** | `src/worker/services/workLookup.ts` · `src/worker/services/workArtwork.ts` | **核心资产重点保留**：Bangumi / TMDB / Steam 多源检索、相关性+完整度排序、横竖双图分离入库及多源图墙服务。 |
| **保留（Keep）** | `src/web/pages/admin/{WorkLookupPicker,WorkArtworkModal,WorkRebindSourceModal}.tsx` | 保留成熟的作品检索勾选、独立「换图」与「换源」交互内核，仅随 5 类分类枚举做轻量适配。 |
| **保留（Keep）** | `src/worker/services/siteSettings.ts` · `src/worker/services/bilibili.ts` · `src/shared/timelineParser.ts` · `src/web/components/UploaderAvatar.tsx` · `src/web/pages/admin/ContributorsManager.tsx` | 保留 `site_settings` 动态配置读写、单 BV / UID 公开元数据与头像缓存拉取、课代表时间戳文本解析、`UploaderAvatar` 防盗链头像组件及低频维护的贡献者感谢名单（`contributors` 与 `tests/m2-contributors.test.ts`）。 |
| **改造（Refactor）** | `src/worker/db/schema.ts` · `drizzle/*` · `src/shared/types.ts` · `src/config/site.config.ts` | 收敛为 11 张极简核心表；作品分类改为 5 类（`game`/`movie`/`series`/`anime`/`other`），作品进度改为 3 态 + 独立 `current_episode`；移除旧 11 类直播分类与 7 类段落枚举。 |
| **改造（Refactor）** | `src/web/App.tsx` · `src/web/components/LayoutShell.tsx` · `src/web/pages/AboutPage.tsx` | 顶导收敛为「作品库 · 直播记录 · 关于」3 入口；`AboutPage` 保留基于 `tracked_ups`（`show_in_thanks = 1`）与 `contributors` 的完整头像致谢区及 Opt-out 说明。 |
| **改造（Refactor）** | `src/web/pages/admin/AdminStudio.tsx` · `WorksManager.tsx` · `UploadersManager.tsx` | 后台主界面翻转为「审核收件箱」；`UploadersManager` 极简化为 `tracked_ups` 名单管理（保留自动拉昵称/头像与致谢开关），新增 `blocklist` 一键清理面板。 |
| **改造（Refactor）** | `scripts/ingest-recent.ts` | 演进为对接 `/api/ingest/*` 的正式定时采集与冷启动同源脚本（不再自动向 `contributors` 盲目写课代表记录，保持感谢名单可控）。 |
| **砍除（Drop）** | `tags` / `stream_tags` / `stream_categories` 表 · `src/web/pages/admin/TagsManager.tsx` | 彻底删除自由标签 CRUD 与 11 类重复直播分类表，非作品筛选统一由 `streams.quick_tags_json` + `site_settings` 承载。 |
| **砍除（Drop）** | `segments` 独立表 · `src/web/pages/admin/{StreamEditor,StreamSourcesSection,StreamSegmentsSection}.tsx` | 彻底删除强绑定时间轴表、7 类段落标记及重度 ERP 场次/打轴弹窗表单；录播落点与课代表目录内聚至 `stream_videos`。 |

---

## 3. 分阶段瘦身与落地路线（S1 – S4）

> **冷启动策略**：拒绝一上来陷入「多年全量历史回溯」泥潭，优先用**近期直播 + 一批重点代表作品**快速跑通前台追更体验与日常自动更新闭环，再按需向历史延伸。

### S1：旧代码大瘦身 & 新 D1 Schema 迁移
- 清理已砍除的数据表、路由、ERP 后台组件与过时测试（`tags`、`stream_tags`、`stream_categories`、`segments` 等）。
- 落地全新 11 表 Drizzle Schema 与迁移脚本（保留现成 `contributors`），完成 5 类作品分类适配，保留 `workLookup` / `workArtwork` / 双图换源内核。
- 实现后台「审核收件箱」基础 API、`tracked_ups` 极简管理与 `blocklist`（UID / BVID）事务级一键联动清理能力，全量通过类型检查与单元测试。

### S2：前台主角落地 & 近期数据冷启动
- 落地前台 3 入口完整页面：
  - **作品库首页（`/`）** 与 **作品追更详情页（`/works/:slug`）**（5 类筛选、可用录播开关、4 级渐进落点直达按钮、备用源展开、版权缺源诚实提示、相关切片附属区）。
  - **直播记录页（`/streams`）**（列表/日历双视图、`site_settings` 动态快捷标签筛选、完整录播池、可选课代表目录跳转）。
  - **关于页（`/about`）**（极简合规声明、开源鸣谢、UP 主拒绝收录联系入口）。
- 导入近期直播与一批代表性看剧/番剧/电影/游戏作品数据，实机跑通完整追更浏览体验。

### S3：定时采集脚本 + AI 流水线 + 审核收件箱闭环
- 先对 B 站「明前奶绿」真实切片分布完成采样调研，确定初始动态过滤参数写入 `site_settings.clip_filter_config`。
- 打通同源采集脚本（主力部署于国内低配服务器 Cron，兼容本地与 GitHub Actions）及 CLI 扫码登录续期：实现 Danmakus 场次同步 + 跟踪录播挂载 + 存量 BV 失效巡检 + 热评课代表弱依赖提取 + 国产 LLM 识别与 4 级落点推算 + 新旧双轨切片静默上架。
- 完善后台「审核收件箱」一屏微调与一键/批量发布体验，跑通「自动采集铺货 → 1 人点几下发布 → 误判一键拉黑清理」的日常省心闭环。

### S4：按需扩展与打磨
- 接入 Cloudflare Turnstile 与 `ip_hash` 限流，开启预留的 `/api/suggestions/*` 粉丝协助补全前端并汇入审核收件箱。
- 按作品热度与追更需求，分批回溯早期高价值看剧/游戏历史档案。
- 深化「明前奶绿」专属主题视觉细节、边缘轻量分享 Meta 与 MIT 开源部署文档。
