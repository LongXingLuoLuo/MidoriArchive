import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  HeartHandshake,
  RotateCcw,
  Scale,
  ShieldCheck,
  Users,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import { buildBilibiliSpaceUrl } from "@/shared/bilibili";
import type { PublicAboutDto } from "@/shared/types";
import { fetchPublicAbout, isAbortError } from "@/web/api/public";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { Badge, Button, Skeleton } from "@/web/components/ui";

const FALLBACK_ABOUT: PublicAboutDto = {
  site: {
    name: siteConfig.name,
    subtitle: siteConfig.subtitle,
    streamerName: siteConfig.streamerName,
    disclaimer: siteConfig.disclaimer,
    license: siteConfig.license,
    timezone: siteConfig.timezone,
    purpose: siteConfig.aboutPurpose,
    principles: siteConfig.aboutPrinciples,
  },
  trackedUps: [],
  contributors: [],
};

const OPEN_DATA_CREDITS = [
  {
    name: "Bilibili",
    url: "https://www.bilibili.com/",
    desc: "直播录播与切片原稿件承载平台，本站仅提供直达原稿外链。",
  },
  {
    name: "Danmakus",
    url: "https://danmakus.com/",
    desc: "直播开播时间、时长与场次骨架信息参考来源。",
  },
  {
    name: "Bangumi",
    url: "https://bgm.tv/",
    desc: "番剧、剧集与作品中文译名及条目信息参考来源。",
  },
  {
    name: "TMDB",
    url: "https://www.themoviedb.org/",
    desc: "电影、剧集与番剧横竖封面海报及集数信息参考来源。",
  },
  {
    name: "Steam",
    url: "https://store.steampowered.com/",
    desc: "游戏条目信息、横版封面与发行日期参考来源。",
  },
  {
    name: "AniList",
    url: "https://anilist.co/",
    desc: "动画作品横版封面与海报补充参考来源。",
  },
] as const;

function AvatarGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center gap-3 p-3.5 rounded-control border border-line bg-surface"
        >
          <Skeleton className="h-11 w-11 rounded-pill shrink-0" />
          <div className="flex-1 space-y-2 min-w-0">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3.5 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AboutPage() {
  const [data, setData] = useState<PublicAboutDto>(FALLBACK_ABOUT);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);

    fetchPublicAbout(controller.signal)
      .then((res) => {
        setData(res);
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const { site, trackedUps, contributors } = data;

  return (
    <div className="max-w-3xl mx-auto min-w-0 space-y-9 pb-4">
      {/* 1. 项目初衷 */}
      <section aria-labelledby="about-intro-heading" className="space-y-4">
        <div className="space-y-1.5">
          <h1
            id="about-intro-heading"
            className="text-2xl sm:text-[26px] font-semibold tracking-tight ui-display-heading"
          >
            关于 {site.name}
          </h1>
          <p className="text-sm text-ink-muted">{site.subtitle}</p>
        </div>

        <p className="text-sm sm:text-[15px] text-ink-secondary leading-relaxed">
          {site.purpose}
          过去 B 站上由同好手工维护的「{site.streamerName}
          」看剧整理专栏因精力负担较重而停更；本站希望以更轻量的整理方式接棒，把看剧、看番、看电影与打游戏的补档脉络持续保存下来，方便同好随时按作品与日期回看。
        </p>

        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pt-1 text-sm text-ink">
          {site.principles.map((principle) => (
            <li key={principle} className="flex items-start gap-2 min-w-0">
              <Check
                className="size-4 mt-0.5 shrink-0 text-accent"
                strokeWidth={2}
                aria-hidden="true"
              />
              <span className="leading-snug">{principle}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* 2. 录播员与切片同好致谢 */}
      <section
        aria-labelledby="about-tracked-ups-heading"
        className="border-t border-line pt-7 space-y-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Users
              className="size-4 text-ink-muted shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h2
              id="about-tracked-ups-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              录播员与切片同好致谢
            </h2>
            {!loading && !loadFailed && trackedUps.length > 0 && (
              <span className="text-xs text-ink-muted tabular-nums">
                {trackedUps.length} 位
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
            感谢长期留存完整录播与剪辑精彩切片的各位 UP
            主；本站仅提供直达 B 站原稿与个人主页的外链。
          </p>
        </div>

        {loading ? (
          <AvatarGridSkeleton count={4} />
        ) : loadFailed ? (
          <div className="py-6 px-4 rounded-control border border-line bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm text-ink-secondary">
              <AlertCircle
                className="size-4 shrink-0 text-status-danger"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>致谢名单暂时无法加载。</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="self-start sm:self-auto"
              onClick={() => setReloadTick((n) => n + 1)}
            >
              <RotateCcw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>重试</span>
            </Button>
          </div>
        ) : trackedUps.length === 0 ? (
          <p className="text-sm text-ink-muted py-2">
            录播员与切片同好名单整理中。
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {trackedUps.map((up) => (
              <a
                key={up.uid}
                href={buildBilibiliSpaceUrl(up.uid)}
                target="_blank"
                rel="noopener noreferrer"
                className="group ui-card-interactive p-3.5 flex items-center gap-3 min-w-0 ui-focus-ring"
              >
                <UploaderAvatar url={up.avatarUrl} name={up.name} size="md" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-ink truncate group-hover:text-accent transition-colors">
                      {up.name}
                    </span>
                    <ArrowUpRight
                      className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </div>
                  <Badge variant="default">
                    {up.role === "archiver" ? "录播员" : "切片同好"}
                  </Badge>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* 3. 贡献者与特别鸣谢 */}
      <section
        aria-labelledby="about-contributors-heading"
        className="border-t border-line pt-7 space-y-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <HeartHandshake
              className="size-4 text-ink-muted shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h2
              id="about-contributors-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              贡献者与特别鸣谢
            </h2>
            {!loading && !loadFailed && contributors.length > 0 && (
              <span className="text-xs text-ink-muted tabular-nums">
                {contributors.length} 位
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
            感谢原看剧整理专栏作者，以及提供资料、协助测试、整理课代表目录与参与项目建设的各位同好。
          </p>
        </div>

        {loading ? (
          <AvatarGridSkeleton count={2} />
        ) : loadFailed ? (
          <p className="text-xs text-ink-muted">
            名单加载失败，可点击上方重试按钮刷新。
          </p>
        ) : contributors.length === 0 ? (
          <p className="text-sm text-ink-muted py-2">
            贡献者与特别鸣谢名单持续补充中。
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {contributors.map((item) => {
              const href =
                item.linkUrl ||
                (item.uid ? buildBilibiliSpaceUrl(item.uid) : null);

              const content = (
                <>
                  <UploaderAvatar
                    url={item.avatarUrl}
                    name={item.name}
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium text-ink truncate group-hover:text-accent transition-colors">
                          {item.name}
                        </span>
                        <Badge variant="default" className="shrink-0">
                          {item.role}
                        </Badge>
                      </div>
                      {href && (
                        <ArrowUpRight
                          className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    {item.contributionNote && (
                      <p className="text-xs text-ink-secondary line-clamp-2 leading-relaxed">
                        {item.contributionNote}
                      </p>
                    )}
                  </div>
                </>
              );

              return href ? (
                <a
                  key={item.id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group ui-card-interactive p-3.5 flex items-start gap-3 min-w-0 ui-focus-ring"
                >
                  {content}
                </a>
              ) : (
                <div
                  key={item.id}
                  className="p-3.5 rounded-control border border-line bg-surface flex items-start gap-3 min-w-0"
                >
                  {content}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. 温和 Opt-out 说明 */}
      <section
        aria-labelledby="about-optout-heading"
        className="border-t border-line pt-7 space-y-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className="size-4 text-ink-muted shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h2
              id="about-optout-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              UP 主意愿与移除说明
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
            {siteConfig.optOutNotice}
          </p>
        </div>

        <div className="rounded-card border border-line bg-surface divide-y divide-line">
          <div className="p-4 space-y-1">
            <p className="text-sm font-medium text-ink">
              仅隐藏关于页致谢展示
            </p>
            <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
              若允许保留稿件外链但希望低调不露面，告知 UID
              后将立即隐藏致谢展示。
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="text-sm font-medium text-ink">
              彻底移除链接并停止再次收录
            </p>
            <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
              提供 B 站 UID 或指定 BV
              号后，将清理站内全部相关录播、切片与目录外链，并加入过滤名单避免后续再次收录。
            </p>
          </div>
        </div>

        {siteConfig.repositoryUrl && (
          <div>
            <Button asChild variant="outline" size="sm">
              <a
                href={siteConfig.repositoryUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>前往开源仓库反馈</span>
                <ArrowUpRight
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </a>
            </Button>
          </div>
        )}
      </section>

      {/* 5. 合规声明与开放数据鸣谢 */}
      <section
        aria-labelledby="about-compliance-heading"
        className="border-t border-line pt-7 space-y-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Scale
              className="size-4 text-ink-muted shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h2
              id="about-compliance-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              合规声明与开放数据鸣谢
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
            {site.disclaimer} 本项目以 {site.license} 协议开源。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {OPEN_DATA_CREDITS.map((credit) => (
            <a
              key={credit.name}
              href={credit.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group ui-card-interactive p-3.5 space-y-1 block min-w-0 ui-focus-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink group-hover:text-accent transition-colors">
                  {credit.name}
                </span>
                <ArrowUpRight
                  className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                {credit.desc}
              </p>
            </a>
          ))}
        </div>

        <p className="text-xs text-ink-muted leading-relaxed pt-1">
          作品影视资料与封面信息部分参考自 TMDB 公开数据服务，本站与 TMDB
          无官方隶属或认证关系。
        </p>
      </section>
    </div>
  );
}
