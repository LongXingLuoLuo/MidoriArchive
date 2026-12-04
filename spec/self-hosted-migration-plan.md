# MidoriArchive 纯自托管迁移规划（Bun + SQLite + Docker + Caddy）

> **文档状态**：`已落地（Implemented）—— 核心架构、鉴权审计、海外图片缓存代理与部署套件已落地，现行规范已同步至 SPEC.md、AGENTS.md 及各现行 spec/*.md 分册`
>
> 本文档定义 `MidoriArchive` 从 Cloudflare Workers + D1 边缘无服务器架构迁至香港直连轻量服务器纯自托管架构（Bun 1.x + Hono + `bun:sqlite` WAL + Docker + Caddy）的完整技术方案、安全护栏与三波次并行交付路线。

---

## 1. 背景与决策结论

### 1.1 为什么迁至纯自托管

| 痛点 / 考量维度 | Cloudflare Workers + D1 现状 | 香港轻量纯自托管方案 |
| --- | --- | --- |
| **国内访问稳定性** | 依赖 Cloudflare 免费版 Anycast 泛播节点，国内三网晚高峰丢包与握手抖动明显 | 域名解析启用 Cloudflare **灰云（仅 DNS）**，国内访客三网直连香港轻量服务器，低延迟稳态响应 |
| **海外作品封面裂图** | 数据库直存 TMDB / Bangumi / Steam / AniList 原图 URL，国内浏览器直连海外图床大面积超时裂图 | 容器内置 `/api/media/proxy` 海外图片同域磁盘缓存代理，香港机高速回源落盘，国内访客同域直连秒出 |
| **服务器资源复用** | 受限于 D1/Workers 专有运行时绑定与本地模拟割裂 | 充分复用已有香港直连轻量服务器（2C2G / 50GB SSD / 1TB 月流量 / 30Mbps 峰值，免 ICP 备案，Docker + Caddy 环境完备，内存与磁盘余量充裕） |
| **多协管同好授权与审计** | 绑定 Cloudflare Access Zero Trust，同好协管需配置海外邮箱收验证码，上手门槛高、偶发收信延迟且缺乏细粒度操作留痕 | 自建 **B 站官方客户端扫码验 UID + 协管专属限时一次性登录码 + 两级白名单（`owner` / `editor`）+ 后台写操作全量审计日志**，站长填 UID 即刻授权、可按需签发免扫码一次性登录码、一键秒级吊销且全程可追溯 |

### 1.2 坚守不变的工程与业务红线

本次迁移仅替换底层运行时、数据库驱动、后台鉴权与海外图片加载链路，以下核心基线 **100% 保持不变**：

1. **纯 B 站外链，零音视频托管**：绝不下载、存储、代理或转码任何音视频流；所有录播与切片一律以 `target="_blank" rel="noopener noreferrer"` 新标签页直跳 B 站原稿件，严禁站内 `iframe` 嵌入播放器。
2. **版权缺源保留档案 & `published` 场次保护**：稿件失效（`broken`）完整保留 `works`、`streams` 与幸存 `clips` 档案；`streams.status = 'published'` 场次受严格保护，自动同步仅允许增量补录播源与空白落点/目录，严禁覆盖人工确认过的标题、快捷标签、关联作品、集数或状态。
3. **双域互斥与 `camelCase` JSON 契约**：游戏域（`category = 'game'`）强制清空集数字段，影音域强制清空 `progress_summary`；SQLite 表列名保持 `snake_case`，所有 `*_json` 列内部结构及 HTTP API 请求/响应载荷保持 `camelCase`。
4. **前端三层 Token 双主题与组件纪律**：严格遵守 `primitive.css → semantic.css → component.css` 亮/暗双主题语义变量与 `src/web/components/{ui,domain,admin}/` 组件复用规范，严禁硬编码色值、Emoji 充当图标或调用 `window.alert|confirm|prompt`。
5. **跨仓库职责边界不变**：高频 B 站抓取、WBI 节流熔断、廉价中转 LLM 推理与切片多因子打分继续留在国内 VPS 同级仓库 **`bili-live-tracker`**；`MidoriArchive` 专注前后台站点服务、海外权威元数据检索（TMDB / Bangumi / Steam / AniList）、2 分钟直播状态兜底轮询与 `/api/ingest/*` 幂等入库。

---

## 2. 目标架构与网络拓扑

### 2.1 整体网络与容器拓扑

```text
[国内访客 / 站长与协管同好浏览器]
   │
   ├── 1. B 站封面与头像 (*.hdslb.com / archive.biliimg.com)
   │      └── 浏览器附 referrerPolicy="no-referrer" 直连 B 站国内 CDN（零香港带宽消耗）
   │
   └── 2. 站点页面 / API / 海外作品图代理 (https://<你的域名>)
          │
          ▼  Cloudflare DNS（灰云 DNS Only，严禁开启橙云代理，A/AAAA 直指 <香港服务器 IP>）
[香港直连轻量服务器 (2C2G / 50GB SSD / 1TB 月流量 / 30Mbps)]
   │
   ├── 现有容器：piik-caddy-1 (监听 80 / 443，自动签发续期 HTTPS 证书 & HTTP/3)
   │      ├── 既有站点路由 ──► piik-piik-1（完全隔离，互不干扰）
   │      └── <你的域名>   ──► reverse_proxy midori-archive:3080
   │
   └── 新增单容器：midori-archive (Bun 1.x Alpine，内部端口 3080，限额 256MB RAM / 0.5 CPU)
          ├── 静态资源托管：dist/client（/assets/* immutable 强缓存 + SPA History 路由回退 index.html）
          ├── Hono API 服务：/api/health · /api/public/* · /api/auth/* · /api/admin/* · /api/ingest/*
          ├── 海外图片缓存代理：GET /api/media/proxy?url=...（8 白名单域名回源去重 + 本地磁盘 LRU）
          ├── 进程内定时任务：每 2 分钟直播间状态兜底轮询（防重入锁 + SIGTERM 优雅停机）
          └── 持久化数据卷：./data:/app/data
                 ├── midori.sqlite (+ -wal / -shm，开启 WAL 并发读写与外键约束)
                 ├── image-cache/<sha256>（海外封面/海报磁盘缓存，默认上限 1024MB）
                 └── backups/midori-YYYYMMDD.sqlite（宿主机每日 VACUUM INTO 在线热备，保留 14 天）
                        ▲
                        │ HTTPS POST / GET /api/ingest/* (Authorization: Bearer <LIVE_INGEST_TOKEN>)
[国内 VPS (<国内采集机 IP>): bili-live-tracker]
   ├── 45s 直播心跳模块 ──► POST /api/ingest/live-webhook
   └── archive-sync 扩展模块 ──► /context · /works/resolve · /sync · /availability*
```

### 2.2 图片流量分流原则

| 图片类别 | 典型域名 | 加载路径 | 设计收益 |
| --- | --- | --- | --- |
| **B 站录播封面、切片封面、UP 主头像** | `*.hdslb.com`、`archive.biliimg.com` | 浏览器直连 B 站国内 CDN（保持 `CoverMedia` / `UploaderAvatar` 响应式 `@<w>w_<h>h` 档位与 `referrerPolicy="no-referrer"`） | 充分利用 B 站全国边缘节点，**零消耗**香港机 1TB 月流量与 30Mbps 带宽 |
| **海外权威作品横版封面与竖版海报** | `image.tmdb.org`、`lain.bgm.tv`、`shared.fastly.steamstatic.com`、`s4.anilist.co`、`images.igdb.com`、`cdn2.steamgriddb.com`、`cdn.steamgriddb.com`、`t.vndb.org` | 前端渲染层透明改写为同域 `/api/media/proxy?url=<encoded>` → 香港容器回源落盘 + 浏览器 30 天强缓存 | 彻底根治国内访客看剧/游戏墙大面积裂图，首访回源后全站同域直连秒开 |

---

## 3. 五大核心模块设计

### 3.1 运行时、目录与 SQLite 迁移（彻底去 Cloudflare）

1. **目录重命名与依赖瘦身**
   - 服务端源码目录由 `src/worker/` 整体重命名为 `src/server/`（含 `db/`、`middleware/`、`routes/`、`services/`、`env.ts`、`index.ts`）。
   - 移除 Cloudflare 专属依赖与配置：卸载 `wrangler`、`@cloudflare/vite-plugin`、`@cloudflare/workers-types`（及不再需要的 `vitest` / `jose`），删除 `wrangler.jsonc` 与 `.dev.vars.example`，新增 `.env.example`。
   - `vite.config.ts` 改为标准 `@vitejs/plugin-react` + `@tailwindcss/vite` 纯前端构建配置（产物输出至 `dist/client`），本地开发态通过 `server.proxy` 将 `/api` 转发至本地 Bun 后端端口（默认 `http://127.0.0.1:3080`）。

2. **SQLite 引擎切换与启动自动迁移**
   - 数据库客户端 `src/server/db/index.ts` 切换为 `bun:sqlite` + `drizzle-orm/bun-sqlite` 单例连接（支持测试态注入 `:memory:` 实例）。
   - 连接初始化强制执行三条核心 `PRAGMA`：
     - `PRAGMA journal_mode = WAL;`（允许多个读请求与后台 `ingest` 写入并发执行不阻塞）
     - `PRAGMA foreign_keys = ON;`（确保 `stream_works`、`stream_videos`、`clips` 等级联与置空外键约束严格生效）
     - `PRAGMA busy_timeout = 5000;`（避免突发并发写入立即抛出 `SQLITE_BUSY`）
   - 服务启动时自动调用 `drizzle-orm/bun-sqlite/migrator` 的 `migrate(db, { migrationsFolder: "./drizzle" })`，幂等应用 `drizzle/*.sql` 迁移，容器首次拉起与版本升级零手工 CLI 介入。

3. **D1 特有 API 改造与健康检查**
   - 将现有仅有的 2 处 D1 `db.batch(...)` 调用（分别位于 `src/server/services/admin.ts` 的 `addBlocklistEntry` 联动清理与 `src/server/services/ingestReadResolve.ts` 的 `applyAvailabilityUpdates`）重构为标准同步/原子事务 `db.transaction((tx) => { ... })`，提升真实 ACID 隔离保证。
   - `src/server/routes/health.ts`（`GET /api/health`）改为对本地 SQLite 执行轻量探活查询 `SELECT 1 AS ok`，返回 `{ ok: true, runtime: "bun", db: "ok", timestamp }`。

4. **同容器静态资源托管与进程内直播轮询**
   - 生产模式下，`src/server/index.ts` 使用 `hono/bun` 的 `serveStatic` 直接托管 `dist/client`：
     - `/assets/*` 哈希静态产物附带 `Cache-Control: public, max-age=31536000, immutable`；
     - 所有非 `/api/*` 且未命中静态文件的 `GET` 请求回退至 `dist/client/index.html`（带 `Cache-Control: no-cache`），无缝支撑 `/games`、`/works/:slug`、`/streams`、`/about`、`/admin*` 等 SPA 路由刷新。
   - 原 Cloudflare Cron Trigger（`*/2 * * * *`）改为 `src/server/services/livePollScheduler.ts` 进程内定时器：每 `120_000ms` 调用既有 `pollBilibiliLiveStatus`，内置布尔互斥锁防止慢请求重入，受 `ENABLE_LIVE_POLL_CRON` 开关控制，并监听 `SIGTERM` / `SIGINT` 清理定时器、关闭 SQLite 连接实现零损优雅停机。

5. **工具链全面切换至 Bun**
   - 包管理与脚本统一收口至 Bun（删除 `pnpm-lock.yaml`，生成 `bun.lock`）：
     - `bun install`：安装依赖
     - `bun run dev`：并发启动后端 `bun --watch src/server/index.ts` 与前端 Vite HMR 服务
     - `bun test`：将 `tests/` 下全部 19 个既有测试套件由 Vitest 迁移至 `bun:test`，`tests/helpers/` 直接基于内存 `bun:sqlite` 建库并跑完整 `drizzle/` 迁移，单测零外部模拟层损耗
     - `bun run typecheck`：`tsc -b` 全量类型检查
     - `bun run build`：构建 `dist/client` 前端产物并校验服务端入口
     - `bun run check`：`bun run typecheck && bun test && bun run build` 全量门禁

---

### 3.2 B 站扫码验 UID、协管一次性登录码、两级权限与操作审计体系

彻底移除 Cloudflare Access JWT 校验，改为同好零门槛、无密码泄漏风险、不留存任何 B 站敏感凭据的 **B 站客户端扫码验身 + 协管专属限时一次性登录码 + 本地签名会话 + 后台全量写操作审计** 体系。

#### 3.2.1 新增第 13–15 张核心表（迁移 `0006`，全库共 15 张核心表）

在 `src/server/db/schema.ts` 同批新增 `adminUsers`、`adminLoginCodes`、`adminAuditLogs` 3 张表（全库核心表由 12 张扩展至 **15 张**），并通过 `drizzle-kit generate` 生成 `0006_*.sql` 迁移：

1. **第 13 张核心表：`admin_users`（管理员白名单）**

| 列名 (`snake_case`) | SQLite 类型 | 约束与默认值 | 说明 |
| --- | --- | --- | --- |
| `uid` | `TEXT` | `PRIMARY KEY` | 管理员 B 站数字 UID（唯一主键） |
| `name` | `TEXT` | `NOT NULL` | B 站昵称（添加协管及每次扫码登录时自动刷新） |
| `avatar_url` | `TEXT` | `NULL` | 无 `@` 参数的 `https://` B 站头像原图 URL |
| `role` | `TEXT` | `NOT NULL DEFAULT 'editor'` | 角色枚举：`'owner'` \| `'editor'` |
| `is_active` | `INTEGER` | `NOT NULL DEFAULT 1` | 启用状态：`1` 启用 / `0` 禁用（禁用后既有 Cookie 立即失效） |
| `note` | `TEXT` | `NULL` | 内部备注（如协管分工说明） |
| `last_login_at` | `TEXT` | `NULL` | 最近一次成功登录（扫码或一次性登录码）的 ISO-8601 时间戳 |
| `created_at` | `TEXT` | `NOT NULL` | 创建时间（ISO-8601） |
| `updated_at` | `TEXT` | `NOT NULL` | 更新时间（ISO-8601） |

2. **第 14 张核心表：`admin_login_codes`（协管专属限时一次性登录码）**

| 列名 (`snake_case`) | SQLite 类型 | 约束与默认值 | 说明 |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | 登录码记录唯一主键 |
| `target_uid` | `TEXT` | `NOT NULL REFERENCES admin_users(uid) ON DELETE CASCADE` | 目标协管 B 站数字 UID（外键关联 `admin_users.uid`，级联删除） |
| `code_hash` | `TEXT` | `NOT NULL UNIQUE` | 使用 `HMAC-SHA256(SESSION_SECRET, normalizedCode)` 计算的哈希值，**绝不明文落盘** |
| `issued_by_uid` | `TEXT` | `NULL` | 签发者 UID（应急口令登录或本地开发跳过模式可为 `NULL`） |
| `issued_by_name` | `TEXT` | `NOT NULL` | 签发者当时的昵称快照 |
| `expires_at` | `TEXT` | `NOT NULL` | ISO-8601 过期时间 |
| `used_at` | `TEXT` | `NULL` | 消费核销时间（ISO-8601）；非空表示已核销 |
| `revoked_at` | `TEXT` | `NULL` | 作废/吊销时间（ISO-8601）；非空表示已失效 |
| `created_at` | `TEXT` | `NOT NULL` | 创建时间（ISO-8601） |

- **索引**：`idx_admin_login_codes_target_created` (`target_uid`, `created_at`)

3. **第 15 张核心表：`admin_audit_logs`（后台操作审计日志，Append-Only 只增不改不删）**

| 列名 (`snake_case`) | SQLite 类型 | 约束与默认值 | 说明 |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | 审计日志唯一主键 |
| `actor_uid` | `TEXT` | `NULL` | 操作人 UID（应急口令登录或本地开发跳过模式为 `NULL`） |
| `actor_name` | `TEXT` | `NOT NULL` | 操作当时的昵称快照（防止日后改名或移除协管后无法追溯） |
| `actor_role` | `TEXT` | `NOT NULL` | 操作当时的角色枚举：`'owner'` \| `'editor'` |
| `actor_auth_mode` | `TEXT` | `NOT NULL` | 登录方式枚举：`'bilibili-qr'` \| `'one-time-code'` \| `'emergency-password'` \| `'dev-bypass'` |
| `action` | `TEXT` | `NOT NULL` | 语义化操作枚举（如 `stream.publish`、`stream.archive`、`stream.update`、`stream.delete`、`work.create`、`work.update`、`work.delete`、`video.upsert`、`clip.create`、`clip.delete`、`tracked_up.upsert`、`contributor.upsert`、`blocklist.add`、`blocklist.remove`、`admin_user.create`、`admin_user.update`、`admin_user.delete`、`admin_user.issue_login_code`、`admin_user.revoke_login_code`、`settings.update`、`auth.bilibili_login`、`auth.one_time_login`、`auth.emergency_login` 等） |
| `target_type` | `TEXT` | `NOT NULL` | 目标资源类型：`'stream'` \| `'work'` \| `'video'` \| `'clip'` \| `'tracked_up'` \| `'contributor'` \| `'blocklist'` \| `'admin_user'` \| `'settings'` \| `'auth'` |
| `target_id` | `TEXT` | `NULL` | 目标记录主键或唯一标识 |
| `target_label` | `TEXT` | `NULL` | 目标可读标题/名称快照（即使原记录被删仍可读懂） |
| `detail_json` | `TEXT` | `NULL` | `camelCase` JSON，仅记录精简的关键变更字段/参数摘要，**严禁写入明文登录码、口令、Cookie 等敏感凭据** |
| `created_at` | `TEXT` | `NOT NULL` | 创建时间（ISO-8601） |

- **索引**：
  - `idx_admin_audit_logs_created` (`created_at`)
  - `idx_admin_audit_logs_actor_created` (`actor_uid`, `created_at`)
  - `idx_admin_audit_logs_target` (`target_type`, `target_id`, `created_at`)

#### 3.2.2 共享契约升级与两级角色矩阵

升级 `src/shared/types.ts` 中的管理员身份、协管白名单、一次性登录码与操作审计 DTO 契约：

```ts
export type AdminRole = "owner" | "editor";
export type AdminAuthMode =
  | "bilibili-qr"
  | "one-time-code"
  | "emergency-password"
  | "dev-bypass";

export interface AdminUser {
  uid: string | null;
  name: string;
  avatarUrl: string | null;
  role: AdminRole;
  authMode: AdminAuthMode;
}

export interface AdminUserRecordDto {
  uid: string;
  name: string;
  avatarUrl: string | null;
  role: AdminRole;
  isActive: boolean;
  isEnvOwner: boolean;
  note: string | null;
  lastLoginAt: string | null;
  activeLoginCodeExpiresAt: string | null; // 仅标识是否存在未用且未过期的有效码及过期时间，不含明文
  createdAt: string;
  updatedAt: string;
}

export interface AdminLoginCodeIssueDto {
  targetUid: string;
  code: string; // 仅在签发响应时一次性返回明文（如 MIDORI-XXXX-XXXX-XXXX-XXXX）
  expiresAt: string;
}

export type AdminAuditTargetType =
  | "stream"
  | "work"
  | "video"
  | "clip"
  | "tracked_up"
  | "contributor"
  | "blocklist"
  | "admin_user"
  | "settings"
  | "auth";

export interface AdminAuditLogDto {
  id: string;
  actorUid: string | null;
  actorName: string;
  actorRole: AdminRole;
  actorAuthMode: AdminAuthMode;
  action: string;
  targetType: AdminAuditTargetType;
  targetId: string | null;
  targetLabel: string | null;
  detailJson: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminAuditLogListResponse {
  items: AdminAuditLogDto[];
  total: number;
  page: number;
  pageSize: number;
}
```

| 能力模块 | `owner`（主管理员 / 站长） | `editor`（协管 / 审核同好） | 权限边界与顶导可见性说明 |
| --- | --- | --- | --- |
| **身份来源与登录方式** | 环境变量 `ADMIN_OWNER_UIDS`（逗号分隔，最高优先级保底）扫码登录，或应急口令登录（**严禁使用一次性登录码**） | 站长在后台「管理员」面板录入 UID 授权；支持 B 站扫码或使用站长签发的限时一次性登录码登录 | 环境变量固化的 `owner` 不可被后台误删或降权锁定 |
| **日常编目与运营**（审核收件箱、作品、场次、录播、切片、`tracked_ups`、致谢、黑名单） | 允许 | 允许 | 覆盖全部日常补档审核、元数据换图换源与噪音治理；所有写操作统一写入审计日志 |
| **管理员白名单与协管一次性登录码签发**（`/api/admin/users*`） | **允许（顶导可见「管理员」）** | **禁止（403，顶导隐藏）** | 仅 `owner` 可查看、新增、启停、备注、移除协管，以及为启用态 `editor` 生成/吊销一次性登录码 |
| **独立「操作日志」视图与审计查询**（`/api/admin/audit-logs*`） | **允许（顶导可见「日志」）** | **禁止（403，顶导隐藏）** | 仅 `owner` 可查阅、筛选与展开核对全站后台写操作及登录审计记录 |
| **系统敏感设置**（`/api/admin/settings*`） | **允许（顶导可见「设置」）** | **禁止（403，顶导隐藏）** | 仅 `owner` 可修改全局快捷标签、检索源开关与切片自动上架阈值 |

#### 3.2.3 公开认证路由 `/api/auth/*`、协管一次性登录码与“即验即焚”零凭据设计

1. **`POST /api/auth/bilibili/qr`（申请扫码二维码）**
   - 服务端请求 `GET https://passport.bilibili.com/x/passport-login/web/qrcode/generate`，向前端返回 `{ ok: true, url, qrcodeKey }`（前端使用本地轻量二维码组件渲染，不依赖第三方二维码图片外链）。
   - 接口内置单 IP 速率限制，防止恶意刷码触发服务器出口 IP 风控。

2. **`GET /api/auth/bilibili/poll?qrcodeKey=...`（轮询扫码结果与即验即焚）**
   - 请求 `GET https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=...`：
     - 未扫码（`86101`）/ 已扫码待确认（`86090`）/ 已过期（`86038`）：原样返回对应状态枚举行使前端 UI 更新。
     - 确认成功（`0`）：从响应头 `Set-Cookie` 提取一次性临时 `SESSDATA` 与 `bili_jct`，随即进入严格受控校验块：
       1. **二次权威核验**：携带临时 `SESSDATA` 请求 `GET https://api.bilibili.com/x/web-interface/nav`，获取服务端权威返回的 `mid`（UID）、`uname`（昵称）与 `face`（头像）。
       2. **`finally` 无条件当场销毁 B 站会话**：无论后续白名单比对通过或报错，**必须在 `finally` 块中携带临时 `SESSDATA` + `bili_jct` 调用 `POST https://passport.bilibili.com/login/exit/v2`（表单字段 `biliCSRF=<bili_jct>`）立即注销该次 B 站 Web 登录态**，服务端内存与磁盘**绝不落盘存储任何 B 站 Cookie 或 Token**。
       3. **白名单准入判定**：检查 `String(mid)` 是否命中环境变量 `ADMIN_OWNER_UIDS`（角色定为 `owner`，自动 upsert 同步 `admin_users` 资料）或 `admin_users` 表中 `is_active === 1` 的记录；若未命中或已禁用，返回 `403` 及明确提示 `"当前 B 站账号（UID: <mid>）未获后台授权，请将该 UID 发给站长添加白名单"`。
       4. **签发本地会话与审计留痕**：验证通过后更新 `name`、`avatar_url`（去参数 `https://` 原图）、`last_login_at` 并写入 `auth.bilibili_login` 审计日志，签发基于 `SESSION_SECRET` 的 HMAC-SHA256 签名 Cookie（`midori_admin_session`，含 `uid`、`authMode: "bilibili-qr"`、`iat`、`exp`，30 天有效，属性强制 `HttpOnly; Path=/; SameSite=Lax`，生产环境自动加 `Secure`）。

3. **协管专属「限时一次性登录码」签发、吊销与原子兑换（绕过 B 站扫码，严禁为站长生成）**
   - **签发与吊销接口（仅 `owner` 可调，`requireOwner` 守卫）**：
     - `POST /api/admin/users/:uid/login-code`：为目标协管签发限时一次性登录码；有效期支持站长按需选择（默认 `15 分钟`，可选 `15 分钟` / `1 小时` / `24 小时`，服务端强制硬上限不超过 `24 小时`）。
     - `DELETE /api/admin/users/:uid/login-code`：立即吊销该协管名下当前未使用的有效登录码（标记 `revoked_at`），并写入 `admin_user.revoke_login_code` 审计日志。
   - **严格禁止为站长（`owner`）生成**：服务端接口层强拦截——凡目标 `uid` 命中环境变量 `ADMIN_OWNER_UIDS`、`admin_users.role === "owner"`、或等于当前登录 `owner` 自身 `uid`，一律直接返回 `403` 拒绝；且目标协管必须已存在于 `admin_users` 并处于 `is_active === 1` 启用态。
   - **高熵生成、旧码自动作废与零明文落盘**：
     - 采用不少于 128-bit 熵的密码学安全随机数生成无歧义大写字符集（剔除 `0/O/1/I/L`），格式化为可读分组 `MIDORI-XXXX-XXXX-XXXX-XXXX`。
     - 数据库仅存储 `HMAC-SHA256(SESSION_SECRET, normalizedCode)` 摘要（`code_hash`）；**明文码仅在生成响应（`AdminLoginCodeIssueDto`）中返回一次**供站长复制，此后接口仅在 `AdminUserRecordDto.activeLoginCodeExpiresAt` 返回是否存在未过期有效码及过期时间，绝不支持再次查看明文。
     - 为同一协管签发新登录码时，在同一 SQLite 事务内自动将该协管此前所有未使用且未过期的旧码标记 `revoked_at` 并记录 `admin_user.issue_login_code` 审计日志（`detail_json` 仅记 `expiresAt` 等元数据，严禁写入明文码），杜绝多码并存。
   - **公开兑换接口 `POST /api/auth/one-time-login`**：
     - 请求体 `{ code: string }`，服务端规范化去除空白与连字符 `-` 并忽略大小写后计算 `code_hash`。
     - 施加独立单 IP 滑动窗口防爆破限流（例如 15 分钟内连续失败 5 次即冷却锁定）。
     - **原子防重放消费**：在 SQLite `db.transaction` 事务中执行条件更新（`WHERE code_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?`）并校验受影响行数为 `1`，彻底杜绝并发重放；同时在同一事务内实时复核目标 `target_uid` 依然不是 `owner`（未命中 `ADMIN_OWNER_UIDS` 且 `admin_users.role === 'editor'`）且 `is_active === 1`。
     - 核销通过后更新 `admin_users.last_login_at`、写入 `auth.one_time_login` 审计日志，签发标准 `midori_admin_session` 本地签名 Cookie（`authMode: "one-time-code"`）。

4. **`POST /api/auth/emergency-login`（主管理员应急口令兜底）**
   - 当 B 站通行证接口短暂维护或海外出口偶发波动时，允许站长输入环境变量 `ADMIN_FALLBACK_PASSWORD` 应急登录（若未配置或为空字符串则该端点直接返回 `503` 关闭）。
   - 采用 `crypto.timingSafeEqual` 常量时间摘要比对，并施加严格单 IP 滑动窗口防爆破限流（例如 15 分钟内连续失败 5 次即锁定冷却）；通过后写入 `auth.emergency_login` 审计日志并签发 `role: "owner", authMode: "emergency-password"` 会话。

5. **`POST /api/auth/logout`（安全退出）**
   - 立即清除 `midori_admin_session` Cookie 并返回 `{ ok: true }`。

6. **每次请求实时鉴权与秒级吊销（`src/server/middleware/auth.ts`）**
   - 替代原 `access.ts`：每次请求 `/api/admin/*` 时，除验签会话 Cookie 未篡改且未过期外，对 `bilibili-qr` 与 `one-time-code` 会话**实时查询本地 SQLite**（微秒级开销）核对 `uid` 仍处于启用授权状态（`bilibili-qr` 核对命中 `ADMIN_OWNER_UIDS` 或 `admin_users.is_active === 1`；`one-time-code` 额外强制核对未命中 `ADMIN_OWNER_UIDS` 且 `role === 'editor'` 且 `is_active === 1`）；一旦站长禁用或移除某位协管，其浏览器存量 Cookie **下一秒立即返回 `401/403` 失效**。
   - 本地开发兜底：仅当 `NODE_ENV !== "production"` 且 `DEV_BYPASS_ACCESS=true` 时，无 Cookie 请求自动注入 `{ uid: null, name: "Local Dev", avatarUrl: null, role: "owner", authMode: "dev-bypass" }`；生产环境即使误配该变量也强制忽略。

#### 3.2.4 后台操作审计服务与 `owner` 专属查询接口

1. **统一审计写入服务 `recordAdminAudit(txOrDb, entry)`（`src/server/services/adminAudit.ts`）**
   - **记录范围**：仅记录**后台写操作与关键认证事件**（覆盖场次发布/归档/编辑/删除、作品增删改、录播与切片维护、`tracked_ups`/致谢/黑名单变更、协管增删改与登录码签发/吊销、系统设置更新，以及扫码/一次性码/应急口令登录成功），不记录日常 `GET` 只读查询。
   - **事务一致性**：普通业务写操作尽量在同一 SQLite `db.transaction` 内随主数据原子落库（主操作成功必留痕、主操作报错自动回滚）。
   - **快照留存与脱敏红线**：写入时固化当时的 `actor_name`、`actor_role`、`actor_auth_mode` 与 `target_label` 可读快照，确保日后协管改名、移除或目标记录被删除后依然可读可追；`detail_json` 统一采用 `camelCase` 精简摘要，**严禁写入明文登录码、应急口令、Cookie/Token 等任何敏感凭据**。
   - **Append-Only 不可篡改**：`admin_audit_logs` 严格只增不改不删，服务端不暴露任何编辑或删除审计记录的接口。

2. **审计日志查询接口 `GET /api/admin/audit-logs`（`src/server/routes/adminAuditLogs.ts`）**
   - 仅 `owner` 可访问（`requireOwner` 守卫，`editor` 请求一律返回 `403`）。
   - 默认按 `created_at DESC` 倒序分页返回 `AdminAuditLogListResponse`，支持按 `actorUid`、`targetType`、`action`、起止时间 `from` / `to` 与关键词 `q`（匹配 `actorName` / `targetLabel` / `targetId`）组合筛选。

#### 3.2.5 前台多方式登录视图、协管发码面板与独立「日志」UI

- **未登录拦截与登录视图（`AdminLoginView.tsx`）**：访问 `/admin*` 时若 `GET /api/admin/me` 返回 `401`，在 SPA 内直接渲染符合亮/暗双主题 Token 规范的居中登录卡片：
  - 主视角保持 B 站 APP 扫码框、实时扫码状态提示（待扫码 / 已扫码请在手机确认 / 已过期点击刷新）与透明安全说明（*「仅用于核验你的 B 站 UID 是否在管理员白名单内；核验完成后服务端当场销毁临时登录态，绝不保存任何账号凭据」*）；
  - 底部并列提供两个默认折叠的辅助入口：**「使用一次性登录码登录」**（协管粘贴 `MIDORI-...` 登录码提交核销）与 **「主管理员应急口令登录」**。
- **后台顶栏身份栏与导航裁剪（`AdminStudio.tsx`）**：
  - 右上角展示当前登录管理员头像（复用 `UploaderAvatar`）、昵称、角色与登录方式徽标（`主管理` / `协管` / `一次性码` / `应急模式`）及「退出登录」按钮；
  - `owner` 顶导完整展示包含「管理员」「日志」「设置」在内的全部管理视图；当 `user.role === "editor"` 时，**顶导自动隐藏「管理员」「日志」「设置」三个导航标签**。
- **「管理员」子面板（`AdminUsersManager.tsx`，仅 `owner` 可见）**：
  - 支持输入协管 B 站数字 UID 或空间主页链接（复用后端 `fetchBilibiliUserProfile` 自动拉取昵称与头像落库，拉取失败时允许手动填写昵称兜底）并附备注；
  - 列表清晰区分环境变量固化的 `owner`（显示锁形只读标记）与数据库动态管理的 `editor`，支持一键启用/禁用开关（复用 UI `Switch`）、编辑备注及二次确认移除弹窗（复用 `AlertDialog` / `AdminModal`，严禁 `window.confirm`）；
  - **协管一次性登录码操作**：**仅在 `editor` 行提供「生成登录码」按钮（`owner` 行严禁显示该入口）**；点击后在 `AdminModal` 中选择有效期（15 分钟 / 1 小时 / 24 小时，默认 15 分钟），生成后一次性展示明文码、有效期与一键复制按钮，并明确提示关闭后不再显示明文；若某位协管当前存在未用且未过期的有效登录码，行内展示低调过期提示与「吊销」按钮。
- **独立「日志」视图（`AdminAuditLogsManager.tsx`，仅 `owner` 可见）**：
  - 在 `AdminStudio.tsx` 顶导中作为 **`owner` 专属独立导航视图「日志」**；
  - 提供按操作人、模块（`targetType`）/ 动作（`action`）、时间范围与关键词的轻量筛选栏；
  - 列表展示操作时间、操作人（复用 `UploaderAvatar` + 昵称 + 角色与登录方式徽标）、动作标签、目标对象快照及可按需展开查看的 `detailJson` 精简变更详情（严守三层双主题 Token 与组件复用纪律）。

---

### 3.3 内置海外图片磁盘缓存代理

1. **代理端点契约**
   - 路由：`GET /api/media/proxy?url=<encodeURIComponent(rawHttpsUrl)>`（公开只读，挂载于 `src/server/routes/media.ts`）。

2. **六层纵深安全护栏（防 SSRF / 防滥用 / 防盗链）**
   - **协议与端口限制**：仅允许 `https:` 协议且默认端口（禁止自定义端口、禁止用户名密码段）。
   - **严格 8 域名白名单**（以 `src/shared/mediaProxy.ts` 为唯一真相）：`hostname` 必须精确匹配以下 8 个海外作品图源之一，其余域名（包括 B 站域名或任意外站）一律返回 `403`：
     - `image.tmdb.org`
     - `lain.bgm.tv`
     - `shared.fastly.steamstatic.com`
     - `s4.anilist.co`
     - `images.igdb.com`
     - `cdn2.steamgriddb.com`
     - `cdn.steamgriddb.com`
     - `t.vndb.org`
   - **重定向二次白名单校验**：回源 `fetch` 采用手动受控跟随（最多 3 跳），每一跳 `Location` 目标 URL 必须再次通过 `https:` + 上述 8 域名白名单校验，严禁跳转到非白名单主机或私网/回环 IP（`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7` 等）。
   - **防盗链 Referer / Sec-Fetch-Site 校验**：允许空 `Referer`（兼容开启严格隐私策略的浏览器及站内 `no-referrer` 场景）与同源 `Origin`/`Referer`；若携带非同源第三方站点 `Referer`（或 `Sec-Fetch-Site: cross-site` 且 `Origin` 非本站），直接返回 `403` 拒绝消耗香港服务器流量。
   - **MIME 类型强校验**：上游响应 `Content-Type` 必须以 `image/` 开头（如 `image/jpeg`、`image/png`、`image/webp`、`image/avif`），否则中断读取并返回 `502`。
   - **体积硬上限与超时**：上游超时 `10s`；校验 `Content-Length` 并在流式读取时计字节，单文件超过 **10MB** 立即中止连接并返回 `413`。

3. **并发回源去重（Single-Flight）与磁盘 LRU 缓存**
   - 缓存键取规范化原始 URL 的 `SHA-256` 十六进制摘要，落盘路径 `${DATA_DIR}/image-cache/<sha256>.bin` 与轻量元数据 `<sha256>.json`（记录 `contentType`、`size`、`lastAccessedMs`；采用写临时文件再 `rename` 原子替换避免半写脏读）。
   - 同一冷门 URL 被多个组件同时请求时，通过进程内 `Map<sha256, Promise<...>>` 合并为单次海外回源请求（Single-Flight）。
   - 命中或回源成功后响应头统一返回 `Cache-Control: public, max-age=2592000, immutable`、`X-Content-Type-Options: nosniff` 与真实 `Content-Type`，支持 `ETag`（`"<sha256>"`）协商 `304 Not Modified`。
   - 容量巡检：服务启动及每次新写入超出高水位时，按 `IMAGE_CACHE_MAX_MB`（默认 `1024` MB）扫描缓存文件访问时间，按 LRU 顺序自动淘汰最久未访问条目至水线 `85%` 以下。

4. **前端透明改写与 `anilist` 元数据补齐**
   - 新增纯函数工具 `resolveArtworkDisplayUrl(url)`（放在 `src/shared/` 共享层）：若 URL 命中上述 8 个海外白名单域名，自动转为 `/api/media/proxy?url=${encodeURIComponent(url)}`；若为 B 站图片或其他地址则原样返回。
   - 在 `src/web/components/CoverMedia.tsx` 与后台搜图预览（`src/web/pages/admin/WorkArtworkModal.tsx`、`WorkLookupPicker.tsx` 等）统一接入该改写：**数据库 `works.cover_url` / `works.poster_url` 依然存储纯净原始 `https://` 海外 URL**，存量作品零数据迁移即刻全站生效。
   - 同步在 `src/shared/types.ts`、`src/server/services/siteSettings.ts` 与 `src/server/services/workArtwork.ts` 中为 `WorkLookupConfig.providers.anilist` 补齐可选的 `imageBaseUrl` 配置支持（对齐 `tmdb` / `bangumi` / `steam` 既有能力）。

---

### 3.4 环境变量清单（`.env.example`）

删除原 `.dev.vars.example`，在仓库根目录提供标准 `.env.example`，共 **14 个**环境变量：

| 变量名 | 必填 | 默认值 / 示例 | 用途与安全说明 |
| --- | --- | --- | --- |
| `PORT` | 否 | `3080` | 容器内 Bun HTTP 服务监听端口 |
| `DATA_DIR` | 否 | `./data`（容器内 `/app/data`） | SQLite 数据库文件与 `image-cache/` 持久化根目录 |
| `SESSION_SECRET` | **是（生产）** | `<至少 32 位高熵随机字符串>` | 签发与校验 `midori_admin_session` 会话 Cookie 及计算 `admin_login_codes.code_hash` 的 HMAC-SHA256 密钥（可用 `openssl rand -hex 32` 生成） |
| `ADMIN_OWNER_UIDS` | **是（生产）** | `12345678,87654321` | 主管理员 B 站数字 UID 列表（逗号分隔），扫码命中即享最高 `owner` 权限且不可被后台降权 |
| `ADMIN_FALLBACK_PASSWORD` | 建议配置 | `<高强度应急口令>` | 主管理员应急登录口令；留空则自动禁用 `/api/auth/emergency-login` 端点 |
| `LIVE_INGEST_TOKEN` | **是** | `<高熵 Bearer Token>` | 保护 `/api/ingest/*` 跨仓库写入与巡检接口的共享密钥（与国内 VPS `bili-live-tracker` 保持一致） |
| `TMDB_API_TOKEN` | 建议配置 | `<TMDB Read Access Token>` | 服务端海外直连 TMDB API 检索影视元数据与横竖双图 |
| `IGDB_CLIENT_ID` | 否 | `<Twitch Client ID>` | 可选：IGDB Twitch 应用 Client ID（服务端检索游戏元数据与封面截图） |
| `IGDB_CLIENT_SECRET` | 否 | `<Twitch Client Secret>` | 可选：IGDB Twitch 应用 Client Secret（与 `IGDB_CLIENT_ID` 成对使用） |
| `STEAMGRIDDB_API_KEY` | 否 | `<SteamGridDB API Key>` | 可选：SteamGridDB API Key（检索游戏横竖封面、海报与 Hero 图） |
| `ENABLE_LIVE_POLL_CRON` | 否 | `true` | 是否启用进程内每 2 分钟 B 站直播状态兜底轮询定时器（`true` / `false`） |
| `IMAGE_CACHE_MAX_MB` | 否 | `1024` | `${DATA_DIR}/image-cache` 海外作品图磁盘缓存上限（单位 MB，超限自动 LRU 淘汰） |
| `TRUST_PROXY` | 否 | `true`（容器部署推荐） | 处于本地 Caddy 反代后方时设为 `true`，供限流器与防盗链正确读取 `X-Forwarded-For` / `X-Forwarded-Proto` |
| `DEV_BYPASS_ACCESS` | 否 | `false` | **仅非生产环境（`NODE_ENV !== "production"`）生效**：设为 `true` 时本地开发免扫码直通 `/admin*` |

---

### 3.5 Docker 化、现有 Caddy 接入与备份运维

#### 3.5.1 多阶段 `Dockerfile` 与 `docker-compose.yml`

- **`Dockerfile`**（基于 `oven/bun:1-alpine` 多阶段构建）：
  1. `deps` 阶段：拷贝 `package.json` 与 `bun.lock`，执行 `bun install --frozen-lockfile`；
  2. `build` 阶段：拷贝源码执行 `bun run build` 产出 `dist/client`；
  3. `runtime` 阶段：基于干净的 `oven/bun:1-alpine`，仅拷入运行时依赖、`dist/client`、`src/server`、`src/shared`、`drizzle` 与 `site.config.ts`，创建非特权目录 `/app/data`，声明 `ENV NODE_ENV=production PORT=3080 DATA_DIR=/app/data`，以 `CMD ["bun", "run", "src/server/index.ts"]` 启动。
- **`docker-compose.yml`** 核心约束：
  - 容器名：`midori-archive`，`restart: unless-stopped`，`env_file: .env`；
  - 挂载卷：`./data:/app/data`（持久化 `midori.sqlite` 与 `image-cache/`）；
  - 资源硬限额（保护 2C2G 宿主机上的既有 `piik` 服务）：`mem_limit: 256m`、`cpus: 0.5`；
  - 健康检查：每 `30s` 执行 `wget -qO- http://127.0.0.1:3080/api/health || exit 1`；
  - 网络隔离与互通：**不在宿主机暴露 `3080` 公网端口**，直接挂载至现有 `piik-caddy-1` 所在的外部 Docker 网络（如 `piik_default`，在部署模板中注明通过 `docker inspect piik-caddy-1` 确认网络名），由 Caddy 走容器内网直连 `midori-archive:3080`。

#### 3.5.2 Cloudflare 灰云 DNS 与现有 Caddy 零停机接入

1. **Cloudflare DNS 配置红线**：
   - 在 Cloudflare 域名控制台为 `<你的域名>`（以及如需跳转则补 `www.<你的域名>`）添加 `A` 记录指向 `<香港服务器 IP>`，**代理状态必须切换为「仅限 DNS（灰云）」**，严禁开启橙云 CDN 代理，确保国内访客三网直连香港轻量机并让 Caddy 直接完成 ACME TLS 证书挑战。
   - 若现有 Caddy 仅监听 IPv4（`0.0.0.0:80/443`）或未实测 IPv6 回国线路，**默认仅配置 `A` 记录，不添加 `AAAA` 记录**，避免客户端与 ACME 证书校验优先走 IPv6 导致失败或绕路。
2. **`deploy/Caddyfile.example` 接入模板**（追加至香港机现有 Caddyfile，**严禁改动既有 `piik-piik-1` 配置块**）：
   ```caddyfile
   www.<你的域名> {
       redir https://<你的域名>{uri} 308
   }

   <你的域名> {
       encode zstd gzip
       reverse_proxy midori-archive:3080
   }
   ```
3. **零停机热重载命令**（不中断现有 `piik` 业务连接）：
   ```bash
   docker exec piik-caddy-1 caddy validate --config /etc/caddy/Caddyfile
   docker exec piik-caddy-1 caddy reload --config /etc/caddy/Caddyfile
   ```

#### 3.5.3 SQLite 在线热备脚本（`deploy/backup-sqlite.sh`）

- 优先通过 `docker exec midori-archive bun -e ...` 复用容器内现成的 `bun:sqlite` 执行 SQLite 原生 `VACUUM INTO` 命令（**零宿主机 `sqlite3` CLI 依赖**），在不停服、不锁死线上 WAL 读写的前提下，生成完整一致的单文件快照 `${DATA_DIR}/backups/midori-$(date +%Y%m%d-%H%M%S).sqlite`，并自动清理超过 **14 天**的历史备份文件。
- 宿主机 `crontab` 每日凌晨低峰期定时执行一次；如需将旧 D1 测试/存量数据迁入，使用 `wrangler d1 export` 导出纯数据 SQL 导入新库即可平滑衔接。

---

## 4. 并行实施波次与验收标准

为兼顾改动安全性与多智能体并行效率，整体实施划分为 **3 个严格有序的波次**（波次 1 铺平底座与共享契约 → 波次 2 四泳道无冲突并行开发 → 波次 3 收口合流、全量验证与文档同步）。

### 4.1 波次依赖与并行拓扑图

```text
[波次 1：运行时底座 + SQLite 迁移 + 共享类型契约 + 19 单测迁 Bun]
  │  (产出：src/server/* 骨架、bun:sqlite + 0006 新增 3 张表 [全库 15 张核心表]、认证/登录码/审计新契约、bun test 全绿)
  │
  ├──────────────────────┬──────────────────────┬──────────────────────┐
  ▼                      ▼                      ▼                      ▼
[泳道 2A：鉴权与审计后端] [泳道 2B：管理端 UI]   [泳道 2C：图片缓存代理] [泳道 2D：容器与运维]
B站扫码验UID + 即验即焚   扫码/一次性码登录页 +   /api/media/proxy + LRU  Dockerfile + compose
协管一次性登录码 + 应急口令 顶栏身份栏 + 协管发码  CoverMedia等透明改写 +  Caddyfile模板 + 热备脚本
协管CRUD + 写操作审计日志  独立日志视图 + 权限裁剪 anilist配置补齐 + 单测  .env.example
  │                      │                      │                      │
  └──────────────────────┴──────────┬───────────┴──────────────────────┘
                                    ▼
             (唯一合流点：主控/fixer 在 src/server/index.ts 统一挂载
              authRoutes / mediaRoutes / adminUsersRoutes / adminAuditLogsRoutes)
                                    │
                                    ▼
[波次 3：全量验收与规格文档同步]
  ├── 泳道 3E (writer)：同步更新 SPEC.md、AGENTS.md、README 及各现行 spec/*.md 分册（15 张表）
  └── 泳道 3F (tester)：bun run check + 前后台双主题实机浏览器验收 + Docker 镜像试构建与容器探活
```

### 4.2 各波次详细分工、独占文件边界与验收门槛（Checkpoints）

#### 波次 1：去 Cloudflare 底座、SQLite 事务改造与单测迁移（串行地基）
- **核心任务**：
  1. 将 `src/worker/` 整体重命名为 `src/server/`，移除 `wrangler`、`@cloudflare/*`、`vitest`、`wrangler.jsonc`、`.dev.vars.example`，切换 `package.json`、`tsconfig*.json`、`vite.config.ts` 至纯 Bun + Vite 架构。
  2. 实现 `src/server/db/index.ts`（`bun:sqlite` + WAL/FK/busy_timeout + 启动自动 `migrate`），在 `src/server/db/schema.ts` 同批新增第 13–15 张核心表（`admin_users`、`admin_login_codes`、`admin_audit_logs`，全库共 **15 张**核心表）并生成 `drizzle/0006_*.sql` 迁移。
  3. 将 `src/server/services/admin.ts` 与 `src/server/services/ingestReadResolve.ts` 的 2 处 `db.batch(...)` 改为 `db.transaction(...)`；改造 `src/server/routes/health.ts`、静态托管回退与进程内 2 分钟直播轮询 `livePollScheduler.ts`。
  4. 在 `src/shared/types.ts` 先行定稿 `AdminUser`、`AdminRole`、`AdminAuthMode`（含 `"one-time-code"`）、`AdminUserRecordDto`（含 `activeLoginCodeExpiresAt`）、`AdminLoginCodeIssueDto`、`AdminAuditTargetType`、`AdminAuditLogDto`、`AdminAuditLogListResponse` 及 `WorkLookupConfig.providers.anilist.imageBaseUrl` 全部共享类型契约（供波次 2 各泳道零冲突并行引用）；保留临时开发态鉴权桩使既有单测平滑过渡。
  5. 将 `tests/` 下全部 19 个测试文件及 `tests/helpers/` 迁移至 `bun test` + 内存 `bun:sqlite`。
- **Checkpoint 1（准出标准）**：
  - 仓库内零 `@cloudflare/*` / `wrangler` 残留引用；
  - `0000`–`0006` SQLite 迁移在内存库下完整创建 15 张核心表及对应外键/唯一索引；
  - `bun run typecheck` 零报错、19 个既有测试套件在 `bun test` 下 100% 通过、`bun run build` 成功产出 `dist/client`。

---

#### 波次 2：四泳道无冲突并行交付

> **并行隔离铁律**：波次 2 期间，4 条泳道严格限制在各自独占文件清单内作业，**禁止任何泳道在并行阶段直接修改共享入口 `src/server/index.ts` 或 `src/shared/types.ts`**；待 2A/2B/2C/2D 全部完成后，由单点步骤在 `src/server/index.ts` 集中挂载新路由。

| 并行泳道 | 建议执行角色 | 独占新建 / 修改文件范围 | 核心交付物 |
| --- | --- | --- | --- |
| **泳道 2A：扫码/一次性码鉴权、协管与审计后端** | `fixer` | `src/server/middleware/auth.ts`（替代 `access.ts`）<br>`src/server/services/bilibiliAuth.ts`<br>`src/server/services/adminUsers.ts`<br>`src/server/services/adminLoginCodes.ts`<br>`src/server/services/adminAudit.ts`<br>`src/server/routes/auth.ts`<br>`src/server/routes/adminUsers.ts`<br>`src/server/routes/adminAuditLogs.ts`<br>`src/server/routes/admin.ts` & `src/server/services/admin.ts`（为 `/settings*` 加 `requireOwner` 守卫，并为后台各写操作统一接入 `recordAdminAudit`）<br>`tests/auth-and-admin-users.test.ts`（替代原 `access.test.ts`） | `/api/auth/bilibili/qr`、`/poll`（含 `nav` 二次核验 + `finally` 无条件调 `exit/v2` 即验即焚）、`/one-time-login`（单 IP 限流 + SQLite 事务原子核销防重放 + 实时复核非 `owner` 且启用）、`/emergency-login`（常量时间比对 + IP 限流）、`/logout`；实时查库吊销中间件；仅 `owner` 可调的 `/api/admin/users*`（含仅限 `editor` 的登录码签发/旧码自动作废/吊销，严禁为 `owner` 生成）与 `/api/admin/audit-logs` 查询；`recordAdminAudit` 事务级写操作留痕（Append-Only，零明文凭据）及完整单测 |
| **泳道 2B：登录页、协管发码与独立日志 UI** | `designer`（辅以 `fixer` 接 `api/admin.ts`） | `src/web/api/admin.ts`（认证、协管管理、一次性登录码与操作日志 API 封装，更新 401 文案）<br>`src/web/pages/admin/AdminLoginView.tsx`<br>`src/web/pages/admin/AdminUsersManager.tsx`<br>`src/web/pages/admin/AdminAuditLogsManager.tsx`<br>`src/web/pages/admin/AdminStudio.tsx`<br>`src/web/contexts/AdminHeaderContext.tsx` | 未登录时的双主题登录视图（主视角 B 站扫码 + 底部折叠「使用一次性登录码登录」与「主管理员应急口令登录」）；顶栏当前管理员头像/昵称/角色与登录方式徽标/退出按钮；`AdminStudio` 对 `editor` 自动隐藏「管理员」「日志」「设置」三个导航标签；`owner` 专属「管理员」面板（白名单管理 + 仅 `editor` 行可见的生成/复制一次性登录码弹窗与吊销，严禁对 `owner` 显示发码入口）；`owner` 专属独立「日志」视图（多维筛选 + 可展开 `detailJson` 详情，严守 Design Tokens，零原生弹窗） |
| **泳道 2C：海外图片缓存代理与前端改写** | `fixer` | `src/shared/mediaProxy.ts`<br>`src/server/services/mediaProxy.ts`<br>`src/server/routes/media.ts`<br>`src/server/services/workArtwork.ts` & `siteSettings.ts`（补齐 `anilist.imageBaseUrl`）<br>`src/web/components/CoverMedia.tsx`<br>`src/web/pages/admin/WorkArtworkModal.tsx`<br>`src/web/pages/admin/WorkLookupPicker.tsx`<br>`tests/media-proxy.test.ts` & `tests/work-artwork.test.ts` | `GET /api/media/proxy`（8 白名单域名、重定向二次校验、禁私网 IP、防盗链、10MB 上限、`image/*` 校验、Single-Flight 去重、磁盘缓存 + `IMAGE_CACHE_MAX_MB` LRU 淘汰）；前端作品图透明改写（B 站图保持直连）及单测 |
| **泳道 2D：Docker、Caddy 与备份套件** | `fixer` | `Dockerfile`<br>`.dockerignore`<br>`docker-compose.yml`<br>`.env.example`<br>`deploy/Caddyfile.example`<br>`deploy/backup-sqlite.sh` | `oven/bun:1-alpine` 多阶段最小化镜像、带 `256m`/`0.5` CPU 限额与外部 Caddy 网络接入的 `docker-compose.yml`、11 项环境变量模板、Caddy 接入示例（含 `www` 跳转）与零宿主机 `sqlite3` 依赖的每日 `VACUUM INTO` 14 天滚动热备脚本（零真实 IP） |

- **波次 2 合流动作**：在 `src/server/index.ts` 中挂载 `/api/auth/*`、`/api/media/*`、切换 `/api/admin/*` 至新 `auth` 中间件并挂载 `/api/admin/users*` 与 `/api/admin/audit-logs*`。
- **Checkpoint 2（准出标准）**：
  - `bun run typecheck` 与 `bun test`（含鉴权/协管/一次性登录码/操作审计单测与图片缓存代理安全边界单测）全部通过；
  - 验证 `exit/v2` 注销在白名单通过与 `403` 拒绝两种分支下均 100% 触发；
  - 验证**禁止为站长/`owner` 签发登录码**（命中 `ADMIN_OWNER_UIDS`、`role === "owner"` 或当前登录 `owner` 自身 `uid` 一律返回 `403`）、重发新码自动吊销旧码、**一次性消费防并发重放**（二次或并发核销仅首笔成功）、超时过期/主动吊销/禁用协管（`is_active = 0`）拦截全部生效；
  - 验证**后台写操作与认证事件留痕且不含明文凭据**（`detail_json` 严禁出现明文登录码、口令或 Cookie），且 `editor` 访问 `/api/admin/users*`、`/api/admin/audit-logs*`、`/api/admin/settings*` 一律返回 `403`；
  - 验证非白名单域名、重定向跳私网、超 10MB 响应、非 `image/*` 响应及跨站盗链 Referer 均被 `/api/media/proxy` 精准拦截。

---

#### 波次 3：文档同步、实机视觉复审与容器验收

- **泳道 3E（文档同步，`writer`）**：
  - 将 `SPEC.md`、`AGENTS.md`、`README.md`（如有）及 `spec/data-model.md`（更新至 **15 张核心表**）、`spec/product-and-admin.md`（更新扫码/一次性码登录、协管发码面板与 `owner` 独立操作日志视图）、`spec/automation-and-roadmap.md`（更新站点端架构描述）全面同步至纯自托管现状，并将本规划文档状态更新为 `Implemented`。
- **泳道 3F（全量门禁与实机验收，`tester`）**：
  1. 执行 `bun run check`（`typecheck + test + build`）全绿通过；
  2. 启动本地服务进行浏览器实机验收（覆盖亮/暗双主题与桌面/窄屏尺寸）：核查公开前台影音库/游戏库海外作品封面经 `/api/media/proxy` 正常渲染且 B 站封面保持直连、未登录访问 `/admin` 弹出扫码登录视图（含折叠的「使用一次性登录码登录」与「主管理员应急口令登录」）、应急口令登录与 `DEV_BYPASS_ACCESS` 正常切换、`owner` 添加/禁用协管及**一次性登录码生成/禁止为 `owner` 生成/核销登录/防重放/禁用协管秒级失效**全链路无误、`editor` 视角自动隐藏「管理员」「日志」「设置」三个顶导标签、`owner` 独立「日志」视图核查操作人/时间/动作/目标快照与展开 `detailJson` 详情正常；
  3. 执行本地 Docker 镜像试构建（`docker build`）并拉起临时容器验证：自动跑通 `0000`–`0006` SQLite 迁移（15 张核心表就绪）、`GET /api/health` 返回 `200`、SPA 深层路由刷新正常回退 `index.html`、收到 `SIGTERM` 正常退出。
- **Checkpoint 3（最终交付准出）**：
  - 全量单测、类型检查、前端构建、双主题实机截图核验与 Docker 容器冒烟测试全部零缺陷通过；仓库内无任何真实服务器 IP、密钥或临时缓存文件残留，具备随时推送至香港轻量服务器一键 `docker compose up -d --build` 上线的交付条件。
