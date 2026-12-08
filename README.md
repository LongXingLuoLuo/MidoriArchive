<div align="center">
  <img src="./public/favicon.svg" alt="MidoriArchive" width="84" height="84" />
  <h1>MidoriArchive</h1>
  <p>面向 B 站主播「明前奶绿」的非官方开源直播档案与影音追更 / 游戏索引站</p>

  <p>
    <a href="https://github.com/LongXingLuoLuo/MidoriArchive/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/LongXingLuoLuo/MidoriArchive/ci.yml?style=flat-square&label=CI" alt="CI" /></a>
    <a href="https://github.com/LongXingLuoLuo/MidoriArchive/actions/workflows/docker-publish.yml"><img src="https://img.shields.io/github/actions/workflow/status/LongXingLuoLuo/MidoriArchive/docker-publish.yml?style=flat-square&label=Docker" alt="Docker Publish" /></a>
    <a href="https://github.com/LongXingLuoLuo/MidoriArchive/pkgs/container/midoriarchive"><img src="https://img.shields.io/badge/GHCR-midoriarchive-0DB78B?style=flat-square&logo=docker&logoColor=white" alt="GHCR" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-0DB78B?style=flat-square" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#快速部署docker"><strong>快速部署</strong></a> ·
    <a href="#功能特性">功能特性</a> ·
    <a href="#架构概览">架构概览</a> ·
    <a href="#本地开发">本地开发</a> ·
    <a href="#为其他主播复刻">复刻定制</a> ·
    <a href="#up-主意愿与移除申请">Opt-out</a>
  </p>
</div>

---

> [!NOTE]
> **纯索引，零音视频托管**：MidoriArchive 仅整理直播场次、作品进度、分 P 时间戳与切片目录，**绝不下载、存储、代理或转码任何音视频内容**。所有视频链接均在新标签页直跳 B 站原稿件，不内嵌播放器。

MidoriArchive 旨在接棒停更的看剧补档整理专栏，以轻量单容器自托管的方式，持续保存看剧、看番、看电影、视频系列与游戏直播的补档脉络，方便同好按作品或日期快速回看。

## 功能特性

| 模块 | 说明 |
| --- | --- |
| **影音追更 & 游戏索引** | 覆盖番剧、电影、剧集/纪录片、视频系列与游戏直播，支持状态筛选、进度记录、全站搜索与随机推荐 |
| **直播场次 & 分 P 空降** | 按日期归档直播场次，支持多段同 UP 录播分组、缺段提示、作品关联与精确分 P / 时间戳跳转 |
| **版权缺源保留档案** | 录播稿件失效或下架时，完整保留作品条目、场次记录、观影/游玩进度与幸存切片，前台诚实提示缺源 |
| **访客反馈与协作** | 支持访客免登录提交漏场线索、集数纠错与缺源反馈，并可在本地查看处理进展 |
| **自动同步生态** | 内置站点管理工作台，可选对接 [bili-live-tracker](https://github.com/LongXingLuoLuo/bili-live-tracker) 同步直播台账与公开元数据（亦可完全独立运行） |
| **轻量单容器与双主题** | 亮/暗双主题界面，基于 Bun + Hono + SQLite (WAL) 单容器运行，启动自动执行数据库迁移，低内存占用 |

## 架构概览

```mermaid
flowchart LR
  User["访客 / 浏览器"] --> Caddy["Caddy 反向代理"]
  Caddy --> App["MidoriArchive 单容器\n(Bun + Hono + React)"]
  App --> DB[("SQLite (WAL)\n./data")]
  Tracker["bili-live-tracker (可选)\n直播台账与公开元数据"] -.-> App
  User -. "新标签页直跳原稿件" .-> Bili["Bilibili"]
```

- **运行时与后端**：[Bun](https://bun.sh/) · [Hono](https://hono.dev/) · SQLite (`bun:sqlite`, WAL) · [Drizzle ORM](https://orm.drizzle.team/)
- **前端**：React 19 · React Router 7 · Vite 7 · Tailwind CSS v4 · Radix UI
- **部署与镜像**：Docker · GHCR 预构建镜像 · Caddy

## 快速部署（Docker）

预构建镜像托管于 GitHub Container Registry：`ghcr.io/longxingluoluo/midoriarchive:latest`（同时提供语义化版本 tag 与 `sha-xxxxxxx` 固定版本）。

### 1. 生产部署（搭配 Caddy 反向代理）

```bash
git clone https://github.com/LongXingLuoLuo/MidoriArchive.git
cd MidoriArchive

cp .env.example .env
# 按 .env.example 中的注释填写必要的站点密钥与管理员配置

mkdir -p data
docker compose pull
docker compose up -d
```

- 反向代理配置可参考 [deploy/Caddyfile.example](./deploy/Caddyfile.example)，按需通过 `CADDY_DOCKER_NETWORK` 指定现有 Caddy 容器所在网络。
- 定时在线热备脚本见 [deploy/backup-sqlite.sh](./deploy/backup-sqlite.sh)（基于 SQLite `VACUUM INTO`）。

### 2. 日常更新

```bash
# 建议更新前先执行一次数据库备份
./deploy/backup-sqlite.sh

docker compose pull
docker compose up -d
```

### 3. 最小本地试用（不依赖外部 Caddy）

```bash
docker run --rm -p 3080:3080 --env-file .env -v "$(pwd)/data:/app/data" \
  ghcr.io/longxingluoluo/midoriarchive:latest
```

启动后访问 `http://localhost:3080` 即可。

## 本地开发

需要 [Bun](https://bun.sh/) `>= 1.3`：

```bash
bun install
cp .env.example .env
bun run dev
```

服务启动时会自动执行 `drizzle/` 目录下的 SQLite 迁移，无需手动建表。常用命令：

```bash
bun run dev          # 同时启动本地前后端开发服务
bun run typecheck    # TypeScript 类型检查
bun test             # 运行单元测试
bun run build        # 构建前端静态资源
bun run check        # 完整校验 (typecheck + test + build)
```

## 为其他主播复刻

如果你想为其他 B 站主播搭建同类补档与追更索引站：

1. Fork 本仓库并修改 [src/config/site.config.ts](./src/config/site.config.ts) 中的站点名称、主播信息、UID、直播间号与默认文案；
2. 替换 [public/favicon.svg](./public/favicon.svg) 等站点图标；
3. 参考上方 Docker 流程配置 `.env` 并启动即可（无需对接外部同步服务也可作为纯手工档案站独立使用）。

## UP 主意愿与移除申请

本站尊重各位录播员、切片员与贡献者的意愿。如果你不希望作品链接被收录，或希望隐藏关于页致谢，可通过站点内的「反馈与协助」入口，或直接提交 [**UP 主隐藏 / 移除申请 Issue**](https://github.com/LongXingLuoLuo/MidoriArchive/issues/new?template=opt_out.yml) 告知 UID 或指定 BV 号，站长将按要求处理并防止后续再次收录。

## 参与贡献

欢迎通过 [Issues](https://github.com/LongXingLuoLuo/MidoriArchive/issues) 提交 Bug 反馈或功能建议，也欢迎提交 Pull Request（提交前请先通过 `bun run check`）。如发现安全漏洞，请参阅 [SECURITY.md](./SECURITY.md) 私下报告。

## 免责声明与开源协议

- 本项目基于 [MIT License](./LICENSE) 开源。
- 作品封面与条目信息参考自 Bilibili、Bangumi、TMDB、Steam、AniList、IGDB、VNDB、SteamGridDB 等公开数据服务，本站与上述平台及主播本人均无官方隶属关系。
