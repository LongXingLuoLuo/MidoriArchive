<div align="center">
  <img src="./public/favicon.svg" alt="MidoriArchive" width="72" height="72" />
  <h1>MidoriArchive</h1>
  <p>面向 B 站主播「明前奶绿」的非官方开源直播档案与影音追更 / 游戏索引站</p>
  <p>
    <a href="https://github.com/LongXingLuoLuo/MidoriArchive/actions/workflows/ci.yml"><img src="https://github.com/LongXingLuoLuo/MidoriArchive/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://github.com/LongXingLuoLuo/MidoriArchive/actions/workflows/docker-publish.yml"><img src="https://github.com/LongXingLuoLuo/MidoriArchive/actions/workflows/docker-publish.yml/badge.svg" alt="Docker Publish" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-0DB78B" alt="MIT License" /></a>
  </p>
</div>

接棒停更的看剧补档整理专栏，以轻量自托管的方式持续保存看剧、看番、看电影、视频系列与游戏直播的补档脉络、分 P 落点与精彩切片索引。

## 核心原则

- **纯 B 站外链，零音视频托管**：绝不下载、存储、代理或转码任何音视频内容，所有视频与空降落点均在新标签页直跳 B 站原稿件，不内嵌播放器。
- **版权缺源保留档案**：当录播稿件下架或失效时，仍完整保留作品条目、场次日期、观影/游玩进度与幸存切片记录，并在前台如实提示缺源。
- **尊重原作者与 UP 主意愿（Opt-out）**：支持按 UID 仅隐藏关于页致谢，或按 UID / BV 号移除关联链接并加入过滤名单，防止后续再次收录。

## 主要功能

- **作品追更与游戏索引**：覆盖番剧、电影、剧集/纪录片、视频系列与游戏直播，支持状态筛选、进度记录、全站搜索与随机推荐。
- **直播场次与分 P 落点**：按日期归档直播场次，支持多段录播分组、缺段提示、作品关联与精确分 P / 时间戳跳转。
- **反馈与协作**：支持访客提交漏场线索、集数纠错与缺源反馈，并可在本地查看处理进度。
- **后台管理与自动同步**：内置站点管理工作台，并支持对接 [bili-live-tracker](https://github.com/LongXingLuoLuo/bili-live-tracker) 完成直播台账与公开元数据同步（亦可独立运行）。
- **轻量单容器架构**：亮/暗双主题界面，基于 Bun + Hono + SQLite (WAL) 单容器运行，启动自动执行数据库迁移。

## 技术栈

- **运行时与后端**：[Bun](https://bun.sh/) + [Hono](https://hono.dev/) + SQLite (`bun:sqlite`, WAL) + [Drizzle ORM](https://orm.drizzle.team/)
- **前端**：React 19 + React Router 7 + Vite 7 + Tailwind CSS v4 + Radix UI
- **部署**：Docker + Caddy

## 快速开始

### 本地开发

需要 [Bun](https://bun.sh/) `>= 1.3`：

```bash
bun install
cp .env.example .env
bun run dev
```

常用命令：

```bash
bun run dev          # 同时启动本地前后端开发服务
bun run typecheck    # TypeScript 类型检查
bun test             # 运行单元测试
bun run build        # 构建前端静态资源
bun run check        # 完整校验 (typecheck + test + build)
```

### Docker 部署

本项目通过 GitHub Actions 自动构建并发布预构建镜像：`ghcr.io/longxingluoluo/midoriarchive:latest`。

```bash
cp .env.example .env
# 按 .env.example 中的注释填写必要的站点密钥与管理员配置

mkdir -p data
docker compose pull
docker compose up -d
```

- 反向代理配置可参考 [deploy/Caddyfile.example](./deploy/Caddyfile.example)，数据库热备脚本见 [deploy/backup-sqlite.sh](./deploy/backup-sqlite.sh)。
- 如需本地直接试用（不接入外部 Caddy 网络），可运行：

```bash
docker run --rm -p 3080:3080 --env-file .env -v "$(pwd)/data:/app/data" \
  ghcr.io/longxingluoluo/midoriarchive:latest
```

> 如需为其他主播自建同类档案站，可在 [src/config/site.config.ts](./src/config/site.config.ts) 中调整站点名称、主播信息与默认文案。

## UP 主意愿与移除申请

如果你是录播员或切片 UP 主，不希望作品链接被收录或希望隐藏关于页致谢，可通过站点内的「反馈与协助」入口，或在本仓库提交 **UP 主隐藏 / 移除申请** Issue 告知 UID 或指定 BV 号，站长将按要求尽快处理。

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。作品封面与条目信息参考自 Bilibili、Bangumi、TMDB、Steam、AniList、IGDB、VNDB、SteamGridDB 等公开数据服务，本站与上述平台及主播本人均无官方隶属关系。
