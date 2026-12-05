# MidoriArchive 极简规格总纲

> **MidoriArchive** 是专为 B 站主播「明前奶绿」打造的个人开源补档与影音追更 / 游戏索引站。本文档为全站唯一顶层基线，详细设计见 [`spec/`](./spec/) 分册，工程速查见 [`AGENTS.md`](./AGENTS.md)。

---

## 1. 项目初心与定位

- **接棒停更专栏**：B 站原有的「明前奶绿」看剧/补档整理专栏因纯人工维护负担过重而停更。本项目通过「国内节点自动采集 + AI 识别草稿 + 1 人后台点几下确认发布」的极简闭环接棒，确保长期可持续更新，不再断更。
- **单主播极致聚焦**：专为「明前奶绿」的直播生态（看剧、看番、看电影、打游戏及常驻杂谈歌回）量身定制，围绕**按作品追更直达**做到极致。
- **开源定位**：以 MIT 协议开源供同好参考架构与实现，但**不做通用多主播 SaaS 或多租户框架**。

---

## 2. 核心原则与合规红线

1. **纯 B 站外链，零音视频托管**
   - 绝不下载、存储、转码、代理或分发任何音视频流。
   - 全站**只收录 B 站公开稿件外链**，一律新标签页直跳 B 站原稿件（`https://www.bilibili.com/video/{bvid}...`），**不做站内 `iframe` 嵌入试看**。
   - 数据库仍只存无 `@` 参数的原始 `https://` 图片地址。B 站视频封面与 UP 主头像继续由浏览器直连并附带 `referrerPolicy="no-referrer"`，在渲染层按容器档位走 AVIF/WebP 响应式加载与原图兜底；海外权威作品图（`image.tmdb.org`、`lain.bgm.tv`、`shared.fastly.steamstatic.com`、`s4.anilist.co`）前端渲染透明经同域 `/api/media/proxy` 磁盘缓存代理加速加载（详见 [`spec/design-system.md`](./spec/design-system.md) 与 [`spec/data-model.md`](./spec/data-model.md)）。
2. **版权缺源保留档案**
   - 当某场直播或某部看剧录播因版权下架、撞车或无人录播而缺失/失效时，**依然保留作品（`works`）与直播场次（`streams`）档案记录**。
   - 前台诚实标注「暂缺录播 / 原稿已失效」，若存在幸存的相关直播切片（`clips`）则正常展示，维持完整的看剧与直播历史脉络。
3. **致谢与 UP 主拒绝收录（Opt-out）防线**
   - **有温度的完整致谢**：在 `/credits` 致谢名单页保留「录播员与切片同好」（复用 `tracked_ups` 缓存头像、名称与主页直链）以及「贡献者与特别鸣谢」（复用 `contributors` 表，记录原看剧整理专栏作者、提供资料、协助测试、课代表、开发、视觉等各类同好与头像），并与 `/about`（关于本站）、`/faq`（常见问题与声明）共同构成站点说明矩阵；同时在具体录播、切片与课代表目录旁客观标注来源 UP 主/作者名称并直链原稿。
   - **一键隐藏 / 清理与永久防复抓**：拒绝收录通道说明位于 `/faq`。仅不想上致谢展示可在 `tracked_ups` 关掉 `show_in_thanks` 或在 `contributors` 移除；不希望被收录链接时，后台通过 `blocklist`（支持按 `UID` 或 `BVID` 拉黑）一键联动停用跟踪与致谢、清理站内关联录播/切片/课代表目录（保留作品与场次本身），并在采集端与服务端永久跳过防止复抓。
4. **AI 与切片收录边界**
   - AI 仅运行于后台定时采集流水线（作品识别、`L0–L4` 落点推算、直播切片去噪打分），**前台零实时模型推理与 Token 消耗**。
   - 场次与作品关联一律先进后台「审核收件箱」经人工扫一眼确认后发布；已发布（`published`）场次受严格保护，后续同步只增量补源绝不覆盖人工字段。
   - 切片（`clips`）现已支持后台在场次编辑器与作品管理面板手动添加/绑定管理；S3 上线后支持由 `bili-live-tracker` 多因子打分 + AI 判别自动静默上架，误判可事后一键拉黑清理。

---

## 3. 明确不做与边界收敛（Non-Goals）

### 彻底砍除（不做）
- 多主播 `streamers` 抽象与多账号切换。
- 自由标签系统（`tags` / `stream_tags`）及游戏平台、玩法标签等重度元数据字段。
- 与作品分类重复的 11 类 `stream_categories` 强枚举表。
- 独立强绑定 `segments` 时间轴表、7 类直播流程段落枚举及手工逐条打轴表单。
- 重度 ERP 式后台多弹窗手工录入台。
- 站内 `iframe` 视频试看弹窗、粉丝账号体系、站内评论区/弹幕、全量语音转文字（ASR）与全量弹幕检索。

### 当前暂缓（预留干净扩展位）
- **独立切片瀑布流墙等重度浏览视图**：当前以作品详情与直播场次内的「相关切片」Tab 聚合展示，后续按需渐进扩展。

---

## 4. 技术栈与路由边界

| 层级 | 技术选型 | 关键说明 |
| --- | --- | --- |
| 运行与托管 | **Bun 1.x + Hono + Docker + Caddy** | 单容器同时托管 `dist/client` 静态资源与 API，由 Caddy 反向代理提供 HTTPS，前后端同域零 CORS；进程内置每 2 分钟直播间兜底轮询定时器，支持优雅停机。 |
| 数据库 | **SQLite (`bun:sqlite` WAL) + Drizzle ORM** | **15 张核心表**（含实时直播台账 `live_sessions` 及鉴权审计 3 表 `admin_users`、`admin_login_codes`、`admin_audit_logs`）+ `camelCase` JSON 内聚字段；服务启动自动执行 `drizzle/` 迁移；支持 `L0–L4` 落点与同 UP 多段录播（multipart）分组及缺段检测。 |
| 后端框架 | **Hono + Zod** | 轻量同域 API、海外图片磁盘缓存代理与统一 Schema 校验，直连 Bangumi / TMDB / Steam / IGDB / VNDB 检索作品，并支持 7 源换图（含 SteamGridDB / AniList）与感知哈希去重。 |
| 前端与样式 | **React 19 + Vite + React Router 7 + Tailwind v4** | 三层 CSS Design Tokens（`primitive.css` → `semantic.css` → `component.css`），亮色 / 暗色双主题 `<html data-theme="...">` 切换，共享 `ui` / `domain` / `admin` 组件层。 |
| 鉴权与安全 | **B 站扫码验 UID + 协管一次性登录码 + 主管理员应急口令 + 本地 HMAC 签名会话 + `Bearer <LIVE_INGEST_TOKEN>`** | B 站官方扫码验 UID（即验即焚）、协管限时一次性登录码与主管理员应急口令登录；本地 HMAC 签名 Cookie 会话配合 `owner`/`editor` 两级权限与写操作全量审计日志保护 `/api/admin/*`；`Authorization: Bearer <LIVE_INGEST_TOKEN>` 保护 `/api/ingest/*`。 |
| 自动采集 | **同级独立项目 `bili-live-tracker`（国内 VPS）** | 核心模块 45s 追踪直播推 `/api/ingest/live-webhook`（已上线）；本仓 S3 阶段的 5 个 `/api/ingest/*` 服务端接口已全部落地，等待扩展模块 `archive-sync` 联调（负责小号扫码、WBI 抓固定+散投录播/切片/热评课代表、OpenAI 兼容中转站 LLM、多因子打分与存量 BV 巡检，**不再依赖 Danmakus**）。 |

### 部署与 API 路由拓扑

```text
浏览器 ──► Caddy (HTTPS 反向代理) ──► Bun + Hono 单容器 (dist/client + API + bun:sqlite WAL + 2min 轮询)
             ├── / (?q=&scope=&work=&stream=)             ──► 首页（全站聚合搜索 + 我的收藏 / 最近在看在玩 + 随机作品盲盒；/search 重定向至此）
             ├── /watch (?work=<slug>) , /games (?work=<slug>) ──► 分域双库页 + 作品详情弹窗联动
             ├── /works/:slug , /streams (?stream=<id>) , /about , /credits , /faq
             │                                                  ──► 作品独立详情页 / 直播记录(含详情弹窗) / 关于·致谢·常见问题
             ├── /dev/components                                ──► [仅 DEV] 领域与 UI 组件实时画廊
             ├── /api/health                                    ──► 服务运行态与 SQLite 健康检查
             ├── /api/public/*                                  ──► 公开只读接口（watch/game 分域筛选，自动过滤黑名单）
             ├── /api/media/proxy , /api/media/assets/:filename ──► 海外 8 白名单域名作品图磁盘缓存代理 / 关于页上传图片资产
             ├── /api/auth/*                                    ──► B 站扫码验 UID / 协管一次性登录码 / 应急口令 / 退出登录
             ├── /api/suggestions/*                             ──► [已上线] 粉丝免登录反馈、挑战验证与回执查询
             └── /admin* (/admin/suggestions, /admin/about-editor, /admin/users, /admin/audit-logs, ...) , /api/admin/*
                                                                ──► 本地 HMAC 会话 + owner/editor 两级权限 + 写操作审计
                                                                    （收件箱/直播导入/粉丝反馈/作品/切片/跟踪UP/贡献者/黑名单/关于页编辑/管理员/审计日志/设置）

国内 VPS: bili-live-tracker
  ├── 45s 直播追踪 [已上线]   ──[Bearer LIVE_INGEST_TOKEN]──► POST /api/ingest/live-webhook (写 live_sessions)
  └── 3h archive-sync [本仓接口已落地，待联调]
                              ──[Bearer LIVE_INGEST_TOKEN]──► /api/ingest/{context, works/resolve, sync, availability-targets, availability}
```

---

## 5. 规格分册索引（`spec/`）

| 分册路径 | 核心内容 |
| --- | --- |
| [`spec/data-model.md`](./spec/data-model.md) | 15 张核心表实体关系（含 `live_sessions` 及 `admin_users`、`admin_login_codes`、`admin_audit_logs`）、`watch`/`game` 双域 7 类分类与差异化状态、`L0–L4` 落点与多段录播（multipart）分组缺段检测、`blocklist` 联动清理、`published` 场次保护、图片边界与 `camelCase` JSON 契约。 |
| [`spec/product-and-admin.md`](./spec/product-and-admin.md) | 前台 4 主入口 +「更多 ▾」收口（首页聚合搜索与随机作品盲盒、影音/游戏分域、直播记录、关于/致谢/FAQ）、作品与直播双态详情、后台审核收件箱（`live_sessions` 导入、录播分段与切片管理、S3 AI 草稿、9 个子面板）以及已上线的粉丝反馈与协助契约。 |
| [`spec/design-system.md`](./spec/design-system.md) | `shadcn/ui` + `lucide-react` + `sonner` 基座、`ui`/`domain`/`admin` 共享组件层与 `/dev/components`、反馈与容器对照表、交互 4 铁律、三层 Token 亮/暗双主题纪律，以及 B 站图片压缩与海外作品图代理容错规范。 |
| [`spec/automation-and-roadmap.md`](./spec/automation-and-roadmap.md) | `bili-live-tracker` ↔ `MidoriArchive` 跨仓库架构分工、已落地的直播追踪底座（Webhook + 2min 兜底轮询 + 历史抢救），以及 S3 阶段 `MidoriArchive` 侧服务端接口交付契约。 |
| [`spec/self-hosted-migration-plan.md`](./spec/self-hosted-migration-plan.md) | 纯自托管架构（Bun + SQLite WAL + Docker + Caddy）、多协管鉴权审计、海外作品图缓存代理与运维备份设计归档。 |
