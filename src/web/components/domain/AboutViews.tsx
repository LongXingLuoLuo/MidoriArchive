import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Database,
  Film,
  Gamepad2,
  HeartHandshake,
  Layers,
  MessageSquarePlus,
  Plus,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
} from "lucide-react";
import { Link } from "react-router";
import { buildBilibiliSpaceUrl, normalizeBilibiliUid } from "@/shared/bilibili";
import {
  sanitizeAboutLinkHref,
  type AboutMentionDirectoryEntry,
} from "@/shared/aboutRichText";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import {
  normalizeTrackedUpRoles,
  type PublicAboutDto,
  type TrackedUpDto,
  type TrackedUpRole,
} from "@/shared/types";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { Button, Skeleton, toast } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AboutRichText } from "./AboutRichText";
import { resolveUserProfileUrl } from "./BiliUser";

export type AboutSectionTab = "about" | "credits" | "faq";

const ROLE_LABEL: Record<TrackedUpRole, string> = {
  archiver: "录播员",
  clipper: "切片同好",
};

interface CreditPersonTag {
  key: string;
  label: string;
  accent?: boolean;
}

function AnimatedStatNumber({
  value,
  immediate = false,
}: {
  value: number;
  immediate?: boolean;
}) {
  const [displayValue, setDisplayValue] = useState(() => (immediate ? value : 0));

  useEffect(() => {
    if (immediate || value <= 0) {
      setDisplayValue(value);
      return;
    }

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setDisplayValue(value);
      return;
    }

    let frameId = 0;
    const duration = 680;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(value * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, immediate]);

  return <>{displayValue.toLocaleString("zh-CN")}</>;
}

function CreditPersonItem({
  name,
  avatarUrl,
  href,
  tags = [],
  note,
}: {
  name: string;
  avatarUrl?: string | null;
  href?: string | null;
  tags?: CreditPersonTag[];
  note?: string | null;
}) {
  const trimmedNote = note?.trim() || null;

  const content = (
    <>
      <span
        className={cn(
          "rounded-pill shrink-0 ring-2 ring-line/50 transition-[transform,box-shadow] duration-200 motion-reduce:transition-none",
          href &&
            "group-hover:scale-105 group-hover:ring-accent/55 motion-reduce:transform-none",
        )}
      >
        <UploaderAvatar url={avatarUrl} name={name} size="md" />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span
            title={name}
            className={cn(
              "min-w-0 truncate text-sm font-semibold leading-snug text-ink",
              href &&
                "transition-colors duration-150 motion-reduce:transition-none group-hover:text-accent",
            )}
          >
            {name}
          </span>

          {tags.length > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-1 min-w-0">
              {tags.map((tag) => (
                <span
                  key={tag.key}
                  className={cn(
                    "inline-flex items-center rounded-pill px-2 py-0.5 text-[11px] font-medium leading-none shrink-0",
                    tag.accent
                      ? "bg-accent-soft/85 text-accent-soft-text"
                      : "bg-surface-muted/85 text-ink-secondary",
                  )}
                >
                  {tag.label}
                </span>
              ))}
            </span>
          ) : null}
        </div>

        {trimmedNote ? (
          <p className="text-xs text-ink-secondary leading-relaxed line-clamp-2 break-words">
            {trimmedNote}
          </p>
        ) : null}
      </div>

      {href ? (
        <ArrowUpRight
          className="size-3.5 shrink-0 text-ink-muted/60 opacity-0 -translate-x-0.5 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-accent group-focus-visible:opacity-100 motion-reduce:transform-none"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const plateClass =
    "flex items-center gap-3.5 rounded-2xl bg-surface/75 px-4 py-3.5 min-w-0 shadow-card ring-1 ring-line/45 transition-[transform,background-color,box-shadow,border-color] duration-200 motion-reduce:transition-none";

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`前往 ${name} 的主页`}
        title={name}
        className={cn(
          plateClass,
          "group hover:bg-surface hover:shadow-popover hover:ring-line-accent/65 hover:-translate-y-0.5 motion-reduce:transform-none ui-focus-ring",
        )}
      >
        {content}
      </a>
    );
  }

  return <div className={plateClass}>{content}</div>;
}

function TrackedUpCreditItem({ up }: { up: TrackedUpDto }) {
  const href = resolveUserProfileUrl({ uid: up.uid });
  const roles = normalizeTrackedUpRoles(up.roles);
  const tags: CreditPersonTag[] = roles.map((role) => ({
    key: role,
    label: ROLE_LABEL[role],
    accent: role === "archiver",
  }));

  return (
    <CreditPersonItem
      name={up.name}
      avatarUrl={up.avatarUrl}
      href={href}
      tags={tags}
    />
  );
}

export function buildAboutMentionDirectory(
  data: Pick<PublicAboutDto, "config" | "trackedUps" | "contributors">,
): AboutMentionDirectoryEntry[] {
  const entries: AboutMentionDirectoryEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (entry: AboutMentionDirectoryEntry) => {
    const name = entry.name.trim();
    if (!name) return;
    const uid = entry.uid?.trim() || null;
    const linkUrl = entry.linkUrl?.trim() || null;
    const key = `${name}::${uid ?? ""}::${linkUrl ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({ name, uid, linkUrl });
  };

  if (data.config.streamerName.trim()) {
    const uid =
      normalizeBilibiliUid(data.config.streamerUid) ??
      (data.config.streamerUid.trim() || null);
    pushEntry({
      name: data.config.streamerName,
      uid,
      linkUrl: uid ? buildBilibiliSpaceUrl(uid) : null,
    });
  }

  for (const up of data.trackedUps) {
    pushEntry({ name: up.name, uid: up.uid });
  }

  for (const item of data.contributors) {
    pushEntry({ name: item.name, uid: item.uid, linkUrl: item.linkUrl });
  }

  return entries;
}

const FAVICON_SPECIAL_PATHS: Record<string, readonly string[]> = {
  "bgm.tv": ["https://bgm.tv/img/favicon.ico"],
  "anilist.co": ["https://anilist.co/img/icons/favicon-32x32.png"],
  "store.steampowered.com": [
    "https://store.fastly.steamstatic.com/favicon.ico",
    "https://store.akamai.steamstatic.com/favicon.ico",
    "https://store.steampowered.com/favicon.ico",
  ],
};

function buildFaviconCandidates(url?: string | null): string[] {
  if (!url?.trim()) return [];
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return [];
    const cleanHost = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const candidates: string[] = [];
    const specials = FAVICON_SPECIAL_PATHS[cleanHost];
    if (specials) {
      for (const item of specials) {
        if (!candidates.includes(item)) candidates.push(item);
      }
    }
    const defaultIco = `${parsed.origin}/favicon.ico`;
    if (!candidates.includes(defaultIco)) candidates.push(defaultIco);
    return candidates;
  } catch {
    return [];
  }
}

function SiteFavicon({
  url,
  name,
}: {
  url?: string | null;
  name: string;
}) {
  const candidates = useMemo(() => buildFaviconCandidates(url), [url]);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  useEffect(() => {
    setCandidateIndex(0);
    setLoadedSrc(null);
  }, [url]);

  const currentSrc = candidates[candidateIndex] ?? null;
  const isLoaded = Boolean(currentSrc && loadedSrc === currentSrc);
  const initial = (name.trim().slice(0, 1) || "?").toUpperCase();

  return (
    <span
      aria-hidden="true"
      className="relative size-8 rounded-control bg-surface-muted/80 ring-1 ring-line/40 flex items-center justify-center overflow-hidden shrink-0"
    >
      <span
        className={cn(
          "text-xs font-mono font-semibold text-ink-secondary uppercase select-none leading-none transition-opacity duration-150",
          isLoaded && "opacity-0",
        )}
      >
        {initial}
      </span>
      {currentSrc ? (
        <img
          key={currentSrc}
          src={currentSrc}
          alt=""
          referrerPolicy="no-referrer"
          decoding="async"
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth > 0) {
              setLoadedSrc(currentSrc);
            } else {
              setCandidateIndex((prev) => prev + 1);
            }
          }}
          onError={() => setCandidateIndex((prev) => prev + 1)}
          className={cn(
            "absolute inset-0 m-auto size-4 object-contain transition-opacity duration-150",
            isLoaded ? "opacity-100" : "opacity-0",
          )}
        />
      ) : null}
    </span>
  );
}

function AvatarGridSkeleton({
  count = 6,
  previewMode = false,
}: {
  count?: number;
  previewMode?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 sm:grid-cols-2 gap-3.5",
        !previewMode && count >= 3 && "lg:grid-cols-3",
      )}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center gap-3.5 rounded-2xl bg-surface/65 px-4 py-3.5 ring-1 ring-line/40"
        >
          <Skeleton className="h-10 w-10 rounded-pill shrink-0" />
          <div className="flex-1 space-y-1.5 min-w-0">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================================
 * 1. 关于页 (/about) — 杂志扉页 × 灵动数据展陈
 * ========================================================================== */

export interface AboutOverviewViewProps {
  data: PublicAboutDto;
  directory?: readonly AboutMentionDirectoryEntry[];
  receiptCount?: number;
  onOpenFeedback?: (tab: "submit" | "receipts") => void;
  onNavigateTab?: (tab: AboutSectionTab) => void;
  isLive?: boolean;
  previewMode?: boolean;
}

export function AboutOverviewView({
  data,
  directory,
  isLive = false,
  previewMode = false,
}: AboutOverviewViewProps) {
  const { config, site, stats } = data;
  const resolvedDirectory = useMemo(
    () => directory ?? buildAboutMentionDirectory(data),
    [data, directory],
  );
  const resolvedHeroUrl = resolveArtworkDisplayUrl(config.heroImageUrl);
  const [failedHeroUrl, setFailedHeroUrl] = useState<string | null>(null);
  const showHeroImage = Boolean(resolvedHeroUrl) && failedHeroUrl !== resolvedHeroUrl;

  const streamerUid = normalizeBilibiliUid(config.streamerUid);
  const streamerSpaceUrl = streamerUid ? buildBilibiliSpaceUrl(streamerUid) : null;
  const trimmedRoomId = config.streamerRoomId.trim();
  const streamerLiveUrl = /^\d{1,20}$/.test(trimmedRoomId)
    ? `https://live.bilibili.com/${encodeURIComponent(trimmedRoomId)}`
    : null;
  const streamerAvatarUrl = resolveArtworkDisplayUrl(config.streamerAvatarUrl);
  const displayStreamerName = config.streamerName.trim() || site.streamerName;
  const hasStreamerCard = Boolean(displayStreamerName || streamerSpaceUrl || streamerLiveUrl);

  const activeMediaCount = stats.activeVideoCount + stats.activeClipCount;

  const startYear = useMemo(() => {
    const match = stats.earliestStreamDate?.match(/^(\d{4})/);
    return match ? match[1] : "2022";
  }, [stats.earliestStreamDate]);

  const statItems: Array<{
    label: string;
    value: number;
    to: string | null;
    icon: typeof Film;
    sub: string | null;
  }> = [
    {
      label: "影视与番剧收录",
      value: stats.watchWorkCount,
      to: "/watch",
      icon: Film,
      sub: null,
    },
    {
      label: "游戏收录",
      value: stats.gameWorkCount,
      to: "/games",
      icon: Gamepad2,
      sub: null,
    },
    {
      label: "已归档场次",
      value: stats.publishedStreamCount,
      to: "/streams",
      icon: CalendarDays,
      sub: null,
    },
    {
      label: "有效录播与切片",
      value: activeMediaCount,
      to: null,
      icon: Video,
      sub:
        stats.activeClipCount > 0
          ? `录播 ${stats.activeVideoCount} · 切片 ${stats.activeClipCount}`
          : null,
    },
  ];

  const hasDateSpan = Boolean(stats.earliestStreamDate || stats.latestStreamDate);
  const dateSpanValue =
    stats.earliestStreamDate && stats.latestStreamDate
      ? stats.earliestStreamDate === stats.latestStreamDate
        ? stats.earliestStreamDate
        : `${stats.earliestStreamDate} — ${stats.latestStreamDate}`
      : (stats.earliestStreamDate ?? stats.latestStreamDate ?? "");

  return (
    <div
      className={cn(
        "min-w-0",
        previewMode ? "space-y-8" : "space-y-12 sm:space-y-16",
      )}
    >
      {showHeroImage && resolvedHeroUrl ? (
        <div className="rounded-2xl bg-surface-muted overflow-hidden shadow-card ring-1 ring-line/40">
          <img
            src={resolvedHeroUrl}
            alt={config.pageTitle.trim() || "关于本站顶部配图"}
            referrerPolicy="no-referrer"
            loading="eager"
            decoding="async"
            onError={() => setFailedHeroUrl(resolvedHeroUrl)}
            className="w-full max-h-56 sm:max-h-64 object-cover block"
          />
        </div>
      ) : null}

      {/* 1. 顶部开篇：杂志扉页大留白 + 极简暖纸主播铭牌 */}
      <section
        aria-labelledby="about-overview-heading"
        className={cn(
          "grid grid-cols-1 gap-8 items-center",
          !previewMode && hasStreamerCard && "lg:grid-cols-12 lg:gap-10",
        )}
      >
        <div
          className={cn(
            "space-y-5 min-w-0",
            !previewMode && "ui-editorial-reveal",
            !previewMode && hasStreamerCard && "lg:col-span-7",
          )}
        >
          <div className="inline-flex items-center gap-2 rounded-pill bg-accent-soft/75 px-3 py-1 text-[11px] font-mono font-medium tracking-[0.16em] uppercase text-accent-soft-text">
            <span className="size-1.5 rounded-full bg-accent shrink-0" aria-hidden="true" />
            <span>ARCHIVE · {startYear} — NOW</span>
          </div>

          <div className="space-y-2.5">
            <h1
              id="about-overview-heading"
              className={cn(
                "font-semibold tracking-tight text-ink leading-[1.15]",
                previewMode ? "text-2xl sm:text-3xl" : "text-3xl sm:text-4xl lg:text-[42px]",
              )}
            >
              {config.pageTitle.trim() || site.name}
            </h1>
            {(config.pageSubtitle.trim() || site.subtitle) ? (
              <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
                {config.pageSubtitle.trim() || site.subtitle}
              </p>
            ) : null}
          </div>

          {config.introBody.trim() ? (
            <div className="max-w-2xl pt-0.5">
              <AboutRichText
                text={config.introBody}
                directory={resolvedDirectory}
                paragraphClassName="text-sm sm:text-[15px] text-ink-secondary leading-[1.8]"
              />
            </div>
          ) : null}
        </div>

        {hasStreamerCard ? (
          <aside
            aria-label="主播主页与直播间"
            className={cn(
              "min-w-0 w-full",
              !previewMode && "ui-editorial-reveal ui-reveal-d1 lg:col-span-5 lg:justify-self-end lg:max-w-xs",
            )}
          >
            <div
              className="relative rounded-2xl bg-surface/75 backdrop-blur-sm px-5 py-4 shadow-popover ring-1 ring-line/55"
              style={{
                boxShadow:
                  "inset 0 1px 0 0 color-mix(in srgb, var(--bg-surface) 80%, transparent), var(--shadow-popover)",
              }}
            >
              <div className="flex items-center justify-between gap-4 min-w-0">
                {streamerSpaceUrl ? (
                  <a
                    href={streamerSpaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`前往 ${displayStreamerName || "主播"} 的 B 站主页`}
                    title={`前往 ${displayStreamerName || "主播"} 的 B 站主页`}
                    className="group flex items-center gap-3.5 min-w-0 flex-1 rounded-control py-0.5 -my-0.5 ui-focus-ring"
                  >
                    <span className="inline-flex items-center justify-center shrink-0 aspect-square rounded-full overflow-hidden ring-1 ring-line/60 transition-[box-shadow,transform] duration-200 group-hover:ring-accent/60 group-hover:scale-105 motion-reduce:transform-none">
                      <UploaderAvatar
                        url={streamerAvatarUrl}
                        name={displayStreamerName || "主播"}
                        size={previewMode ? "md" : "lg"}
                      />
                    </span>
                    <span className="text-base sm:text-lg font-semibold text-ink truncate leading-snug transition-colors duration-150 group-hover:text-accent">
                      {displayStreamerName}
                    </span>
                  </a>
                ) : (
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <span className="inline-flex items-center justify-center shrink-0 aspect-square rounded-full overflow-hidden ring-1 ring-line/60">
                      <UploaderAvatar
                        url={streamerAvatarUrl}
                        name={displayStreamerName || "主播"}
                        size={previewMode ? "md" : "lg"}
                      />
                    </span>
                    <span className="text-base sm:text-lg font-semibold text-ink truncate leading-snug">
                      {displayStreamerName}
                    </span>
                  </div>
                )}

                {streamerLiveUrl ? (
                  <a
                    href={streamerLiveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={isLive ? "前往直播间（直播中）" : "前往直播间"}
                    title={isLive ? "前往直播间（直播中）" : "前往直播间"}
                    className={cn(
                      "group relative inline-flex items-center justify-center size-10 shrink-0 rounded-pill transition-all duration-200 ui-focus-ring",
                      isLive
                        ? "bg-accent-soft/85 text-accent-soft-text hover:bg-accent hover:text-accent-ink hover:shadow-popover"
                        : "bg-surface-muted/75 text-ink-secondary hover:bg-accent-soft/85 hover:text-accent-soft-text",
                    )}
                  >
                    {isLive && !previewMode ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-pill border border-accent/45 ui-live-pulse-ring"
                      />
                    ) : null}
                    <Radio
                      className="relative size-[18px] transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                  </a>
                ) : null}
              </div>
            </div>
          </aside>
        ) : null}
      </section>

      {/* 2. 展示级大数字展陈（零横线 + ease-out 滚动计数） */}
      {config.showStats ? (
        <section
          aria-labelledby="about-stats-heading"
          className={cn("space-y-5", !previewMode && "ui-editorial-reveal ui-reveal-d2")}
        >
          <h2 id="about-stats-heading" className="sr-only">
            站点数据概览
          </h2>

          <div
            className={cn(
              "grid grid-cols-2 gap-4 sm:gap-5",
              !previewMode && "lg:grid-cols-4",
            )}
          >
            {statItems.map((item) => {
              const Icon = item.icon;
              const tileInner = (
                <>
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary min-w-0 truncate transition-colors duration-150 group-hover:text-ink">
                      <Icon
                        className="size-3.5 shrink-0 text-ink-muted transition-colors duration-150 group-hover:text-accent"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.to ? (
                      <ArrowRight
                        className="size-3.5 shrink-0 text-ink-muted/60 opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-accent motion-reduce:transform-none"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>

                  <div className="space-y-1.5 pt-3">
                    <div
                      className={cn(
                        "font-semibold tracking-tight text-ink tabular-nums leading-none transition-colors duration-200",
                        item.to && "group-hover:text-accent",
                        previewMode ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl",
                      )}
                    >
                      <AnimatedStatNumber value={item.value} immediate={previewMode} />
                    </div>
                    {item.sub ? (
                      <p className="text-[11px] text-ink-muted tabular-nums truncate">
                        {item.sub}
                      </p>
                    ) : null}
                  </div>
                </>
              );

              if (item.to) {
                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    className="group flex flex-col justify-between rounded-2xl bg-surface/55 hover:bg-surface/95 p-4 sm:p-5 shadow-card/60 hover:shadow-popover ring-1 ring-line/35 hover:ring-line-accent/60 transition-[transform,background-color,box-shadow,border-color] duration-200 hover:-translate-y-1 motion-reduce:transform-none motion-reduce:transition-none min-w-0 ui-focus-ring"
                  >
                    {tileInner}
                  </Link>
                );
              }

              return (
                <div
                  key={item.label}
                  className="flex flex-col justify-between rounded-2xl bg-surface/45 p-4 sm:p-5 ring-1 ring-line/30 min-w-0"
                >
                  {tileInner}
                </div>
              );
            })}
          </div>

          {hasDateSpan ? (
            <div className="flex justify-end">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-pill bg-surface-muted/75 px-3.5 py-1.5 text-[11px] text-ink-muted tabular-nums ring-1 ring-line/35">
                <CalendarDays className="size-3 text-accent shrink-0" strokeWidth={1.85} aria-hidden="true" />
                <span>归档跨度</span>
                <span className="font-mono font-medium text-ink-secondary">{dateSpanValue}</span>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/* ============================================================================
 * 2. 致谢页 (/credits) — 交互式「数据生态框图」× 悬浮人物铭牌墙
 * ========================================================================== */

type OpenDataCreditItem = PublicAboutDto["config"]["openDataCredits"][number];

interface DataEcosystemLayer {
  key: "source" | "watch" | "game" | "extra";
  title: string;
  caption: string;
  icon: typeof Radio;
  items: OpenDataCreditItem[];
}

function classifyOpenDataCredits(
  credits: readonly OpenDataCreditItem[],
): DataEcosystemLayer[] {
  const buckets: Record<DataEcosystemLayer["key"], OpenDataCreditItem[]> = {
    source: [],
    watch: [],
    game: [],
    extra: [],
  };

  for (const item of credits) {
    const haystack = `${item.name} ${item.url} ${item.desc}`.toLowerCase();
    if (
      /bilibili|b站|哔哩哔哩|danmakus|弹幕|直播|录播/.test(haystack)
    ) {
      buckets.source.push(item);
    } else if (
      /bangumi|bgm\.tv|tmdb|themoviedb|anilist|番剧|影视|动画|电影/.test(haystack)
    ) {
      buckets.watch.push(item);
    } else if (
      /steam|igdb|vndb|steamgriddb|游戏|视觉小说/.test(haystack)
    ) {
      buckets.game.push(item);
    } else {
      buckets.extra.push(item);
    }
  }

  const definitions: Array<Omit<DataEcosystemLayer, "items">> = [
    {
      key: "source",
      title: "源头承载层",
      caption: "直播场次与视频原稿",
      icon: Radio,
    },
    {
      key: "watch",
      title: "影音图谱层",
      caption: "番剧与影视元数据",
      icon: Film,
    },
    {
      key: "game",
      title: "游戏档案层",
      caption: "游戏库与视觉图集",
      icon: Gamepad2,
    },
    {
      key: "extra",
      title: "扩展资料层",
      caption: "补充与协同数据源",
      icon: Sparkles,
    },
  ];

  return definitions
    .map((def) => ({ ...def, items: buckets[def.key] }))
    .filter((layer) => layer.items.length > 0);
}

function OpenDataEcosystemDiagram({
  credits,
  previewMode = false,
}: {
  credits: readonly OpenDataCreditItem[];
  previewMode?: boolean;
}) {
  const layers = useMemo(() => classifyOpenDataCredits(credits), [credits]);
  const [activeLayerKey, setActiveLayerKey] = useState<string | null>(null);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);

  if (layers.length === 0) {
    return (
      <p className="text-sm text-ink-muted py-2">暂无开放数据来源条目。</p>
    );
  }

  const layerCount = layers.length;
  const svgWidth = 900;
  const svgHeight = 104;
  const targetX = svgWidth / 2;

  const renderSourceNode = (credit: OpenDataCreditItem, layerKey: string) => {
    const safe = credit.url ? sanitizeAboutLinkHref(credit.url) : null;
    const isNodeActive = activeNodeId === credit.id;

    const inner = (
      <>
        <SiteFavicon
          url={safe?.external ? safe.href : null}
          name={credit.name || "?"}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-1 min-w-0">
            <span
              className={cn(
                "text-sm font-medium text-ink truncate leading-snug transition-colors duration-150",
                safe && "group-hover/node:text-accent",
              )}
            >
              {credit.name || "未命名来源"}
            </span>
            {safe?.external ? (
              <ArrowUpRight
                className="size-3 shrink-0 text-accent opacity-0 transition-opacity duration-150 group-hover/node:opacity-90 group-focus-visible/node:opacity-90"
                strokeWidth={1.85}
                aria-hidden="true"
              />
            ) : safe ? (
              <ArrowRight
                className="size-3 shrink-0 text-accent opacity-0 transition-opacity duration-150 group-hover/node:opacity-90 group-focus-visible/node:opacity-90"
                strokeWidth={1.85}
                aria-hidden="true"
              />
            ) : null}
          </div>
          {credit.desc.trim() ? (
            <p className="text-xs text-ink-secondary leading-relaxed break-words">
              {credit.desc}
            </p>
          ) : null}
        </div>
      </>
    );

    const nodeClass = cn(
      "group/node flex items-start gap-3 rounded-xl px-3 py-2.5 min-w-0 transition-[transform,background-color,box-shadow,border-color] duration-200 motion-reduce:transition-none",
      isNodeActive
        ? "bg-accent-soft/55 ring-1 ring-line-accent/70 -translate-y-0.5 shadow-card motion-reduce:transform-none"
        : "bg-surface-muted/45 hover:bg-accent-soft/45 ring-1 ring-line/35 hover:ring-line-accent/60 hover:-translate-y-0.5 motion-reduce:transform-none",
    );

    const handlers = {
      onMouseEnter: () => {
        setActiveLayerKey(layerKey);
        setActiveNodeId(credit.id);
      },
      onMouseLeave: () => {
        setActiveNodeId(null);
      },
      onFocus: () => {
        setActiveLayerKey(layerKey);
        setActiveNodeId(credit.id);
      },
      onBlur: () => {
        setActiveNodeId(null);
        setActiveLayerKey(null);
      },
    };

    if (safe && safe.external) {
      return (
        <a
          key={credit.id}
          href={safe.href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(nodeClass, "ui-focus-ring")}
          {...handlers}
        >
          {inner}
        </a>
      );
    }

    if (safe && !safe.external) {
      return (
        <Link
          key={credit.id}
          to={safe.href}
          className={cn(nodeClass, "ui-focus-ring")}
          {...handlers}
        >
          {inner}
        </Link>
      );
    }

    return (
      <div
        key={credit.id}
        className={nodeClass}
        onMouseEnter={handlers.onMouseEnter}
        onMouseLeave={handlers.onMouseLeave}
      >
        {inner}
      </div>
    );
  };

  return (
    <div className="min-w-0">
      {/* 上层：按职责自动分层的交互式框图模块 */}
      <div
        className={cn(
          "grid grid-cols-1 gap-4 lg:items-end",
          !previewMode && layerCount === 2 && "lg:grid-cols-2 lg:gap-5",
          !previewMode && layerCount === 3 && "lg:grid-cols-3 lg:gap-5",
          !previewMode && layerCount >= 4 && "lg:grid-cols-4 lg:gap-4",
        )}
      >
        {layers.map((layer) => {
          const Icon = layer.icon;
          const isLayerActive = activeLayerKey === layer.key;
          return (
            <div
              key={layer.key}
              onMouseEnter={() => setActiveLayerKey(layer.key)}
              onMouseLeave={() => {
                setActiveLayerKey(null);
                setActiveNodeId(null);
              }}
              className={cn(
                "relative flex flex-col gap-3.5 rounded-2xl bg-surface/75 backdrop-blur-sm p-4 sm:p-5 transition-[background-color,box-shadow,border-color] duration-200 min-w-0",
                isLayerActive
                  ? "bg-surface shadow-popover ring-1 ring-line-accent/80"
                  : "shadow-card ring-1 ring-line/50",
              )}
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={cn(
                      "inline-flex size-8 items-center justify-center rounded-xl shrink-0 transition-colors duration-200",
                      isLayerActive
                        ? "bg-accent text-accent-ink"
                        : "bg-accent-soft/80 text-accent-soft-text",
                    )}
                  >
                    <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-ink truncate leading-snug">
                      {layer.title}
                    </h3>
                    <p className="text-[11px] text-ink-muted truncate">
                      {layer.caption}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 min-w-0">
                {layer.items.map((credit) => renderSourceNode(credit, layer.key))}
              </div>
            </div>
          );
        })}
      </div>

      {/* 桌面端（lg+）优雅 SVG 贝塞尔连线 + 流动虚线光效 */}
      {!previewMode ? (
        <div
          aria-hidden="true"
          className="hidden lg:block w-full h-24 relative pointer-events-none select-none"
        >
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            preserveAspectRatio="none"
            className="w-full h-full overflow-visible"
          >
            {layers.map((layer, index) => {
              const startX = (svgWidth / layerCount) * (index + 0.5);
              const isLayerActive = activeLayerKey === layer.key;
              const isAnyActive = activeLayerKey !== null;
              const pathD = `M ${startX} 0 C ${startX} 56, ${targetX} 44, ${targetX} ${svgHeight}`;
              return (
                <g key={layer.key}>
                  {/* 柔和底层轨道 */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="var(--border-strong)"
                    strokeWidth={isLayerActive ? 2 : 1.5}
                    strokeOpacity={isLayerActive ? 0.55 : isAnyActive ? 0.22 : 0.42}
                    vectorEffect="non-scaling-stroke"
                    className="transition-[stroke-opacity,stroke-width] duration-200"
                  />
                  {/* 流动虚线光效 */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="var(--accent-primary)"
                    strokeWidth={isLayerActive ? 2.25 : 1.5}
                    strokeLinecap="round"
                    strokeOpacity={isLayerActive ? 0.95 : isAnyActive ? 0.18 : 0.48}
                    vectorEffect="non-scaling-stroke"
                    className={cn(
                      "transition-[stroke-opacity,stroke-width] duration-200",
                      isLayerActive ? "ui-flow-dash-active" : "ui-flow-dash",
                    )}
                  />
                  {/* 顶部输出端口锚点 */}
                  <circle
                    cx={startX}
                    cy={2}
                    r={isLayerActive ? 4 : 3}
                    fill="var(--accent-primary)"
                    fillOpacity={isLayerActive ? 0.95 : 0.45}
                    className="transition-all duration-200"
                  />
                </g>
              );
            })}
            {/* 底部汇聚锚点 */}
            <circle
              cx={targetX}
              cy={svgHeight - 2}
              r={activeLayerKey ? 5 : 4}
              fill="var(--accent-primary)"
              fillOpacity={activeLayerKey ? 1 : 0.75}
              className="transition-all duration-200"
            />
          </svg>
        </div>
      ) : null}

      {/* 移动端与预览态纵向汇聚指示 */}
      <div
        aria-hidden="true"
        className={cn(
          "flex flex-col items-center py-3 text-accent/70",
          !previewMode && "lg:hidden",
        )}
      >
        <span className="h-6 w-px border-l border-dashed border-accent/60" />
        <ArrowDown className="size-4 -mt-1" strokeWidth={1.8} />
      </div>

      {/* 下层正中：雕塑感「MidoriArchive 索引引擎」核心节点 */}
      <div className="flex justify-center">
        <div
          className={cn(
            "relative w-full max-w-md rounded-2xl bg-surface/90 backdrop-blur-sm px-5 sm:px-6 py-4 transition-[box-shadow,border-color,transform] duration-200",
            activeLayerKey
              ? "shadow-popover ring-1 ring-accent/70"
              : "shadow-card ring-1 ring-line-accent/55",
          )}
          style={{
            boxShadow:
              "inset 0 1px 0 0 color-mix(in srgb, var(--bg-surface) 85%, transparent), var(--shadow-popover)",
          }}
        >
          <div className="flex items-center justify-center gap-3.5 text-center sm:text-left">
            <span
              className={cn(
                "inline-flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-200",
                activeLayerKey
                  ? "bg-accent text-accent-ink"
                  : "bg-accent-soft text-accent-soft-text",
              )}
            >
              <Layers className="size-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm sm:text-base font-semibold tracking-tight text-ink">
                MidoriArchive 索引引擎
              </p>
              <p className="text-xs text-ink-secondary">
                多源资料聚合 · 场次落点关联 · 本地归档目录
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface CreditsOverviewViewProps {
  data: PublicAboutDto;
  loading?: boolean;
  loadFailed?: boolean;
  onRetry?: () => void;
  directory?: readonly AboutMentionDirectoryEntry[];
  onNavigateTab?: (tab: AboutSectionTab) => void;
  previewMode?: boolean;
}

export function CreditsOverviewView({
  data,
  loading = false,
  loadFailed = false,
  onRetry,
  directory,
  previewMode = false,
}: CreditsOverviewViewProps) {
  const { config, trackedUps, contributors } = data;
  const dedupedTrackedUps = useMemo(() => {
    const map = new Map<string, TrackedUpDto>();
    for (const up of trackedUps) {
      const existing = map.get(up.uid);
      if (existing) {
        map.set(up.uid, {
          ...existing,
          roles: normalizeTrackedUpRoles([...existing.roles, ...up.roles]),
        });
      } else {
        map.set(up.uid, {
          ...up,
          roles: normalizeTrackedUpRoles(up.roles),
        });
      }
    }
    return Array.from(map.values());
  }, [trackedUps]);

  const resolvedDirectory = useMemo(
    () => directory ?? buildAboutMentionDirectory(data),
    [data, directory],
  );
  const visibleCredits = config.openDataCredits.filter(
    (item) => item.name.trim() || item.desc.trim(),
  );

  const showTrackedUpsSection = loading || loadFailed || dedupedTrackedUps.length > 0;
  const showContributorsSection = loading || loadFailed || contributors.length > 0;

  return (
    <div
      className={cn(
        "min-w-0",
        previewMode ? "space-y-9" : "space-y-12 sm:space-y-16",
      )}
    >
      {/* 杂志风页头 */}
      <header className={cn("space-y-2.5", !previewMode && "ui-editorial-reveal")}>
        <p className="text-[11px] font-mono font-medium tracking-[0.16em] uppercase text-accent-soft-text">
          CREDITS & ECOSYSTEM
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
          致谢名单
        </h1>
        <p className="text-sm sm:text-base text-ink-muted max-w-2xl leading-relaxed">
          感谢录播员、切片同好、档案贡献者与开放数据服务对本站的支持。
        </p>
      </header>

      {/* 1. 录播员与切片同好 — 悬浮人物铭牌墙 */}
      {showTrackedUpsSection ? (
        <section
          aria-labelledby="credits-tracked-ups-heading"
          className={cn("space-y-5", !previewMode && "ui-editorial-reveal ui-reveal-d1")}
        >
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft/80 text-accent-soft-text shrink-0">
                <Users className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <h2
                id="credits-tracked-ups-heading"
                className="text-lg sm:text-xl font-semibold tracking-tight text-ink"
              >
                录播员与切片同好致谢
              </h2>
            </div>
            {config.creditsIntro.trim() ? (
              <div className="max-w-3xl">
                <AboutRichText
                  text={config.creditsIntro}
                  directory={resolvedDirectory}
                  paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
                />
              </div>
            ) : null}
          </div>

          {loading ? (
            <AvatarGridSkeleton count={previewMode ? 4 : 6} previewMode={previewMode} />
          ) : loadFailed ? (
            <div className="rounded-2xl bg-surface/75 px-5 py-4 ring-1 ring-line/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-ink-secondary">
                <AlertCircle
                  className="size-4 shrink-0 text-status-danger"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>致谢名单暂时无法加载。</span>
              </div>
              {onRetry ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start sm:self-auto"
                  onClick={onRetry}
                >
                  <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>重试</span>
                </Button>
              ) : null}
            </div>
          ) : (
            <div
              className={cn(
                "grid grid-cols-1 gap-3.5",
                dedupedTrackedUps.length === 1
                  ? "max-w-sm"
                  : dedupedTrackedUps.length === 2
                    ? "sm:grid-cols-2 max-w-2xl"
                    : cn("sm:grid-cols-2", !previewMode && "lg:grid-cols-3"),
              )}
            >
              {dedupedTrackedUps.map((up) => (
                <TrackedUpCreditItem key={up.uid} up={up} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* 2. 贡献者与特别鸣谢 — 悬浮人物铭牌墙 */}
      {showContributorsSection ? (
        <section
          aria-labelledby="credits-contributors-heading"
          className={cn("space-y-5", !previewMode && "ui-editorial-reveal ui-reveal-d2")}
        >
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft/80 text-accent-soft-text shrink-0">
                <HeartHandshake className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <h2
                id="credits-contributors-heading"
                className="text-lg sm:text-xl font-semibold tracking-tight text-ink"
              >
                贡献者与特别鸣谢
              </h2>
            </div>
            {config.contributorsIntro.trim() ? (
              <div className="max-w-3xl">
                <AboutRichText
                  text={config.contributorsIntro}
                  directory={resolvedDirectory}
                  paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
                />
              </div>
            ) : null}
          </div>

          {loading ? (
            <AvatarGridSkeleton count={previewMode ? 2 : 3} previewMode={previewMode} />
          ) : loadFailed ? (
            <p className="text-xs text-ink-muted">名单加载失败，可点击上方重试按钮刷新。</p>
          ) : (
            <div
              className={cn(
                "grid grid-cols-1 gap-3.5",
                contributors.length === 1
                  ? "max-w-sm"
                  : contributors.length === 2
                    ? "sm:grid-cols-2 max-w-2xl"
                    : cn("sm:grid-cols-2", !previewMode && "lg:grid-cols-3"),
              )}
            >
              {contributors.map((item) => {
                const href = resolveUserProfileUrl({
                  uid: item.uid,
                  linkUrl: item.linkUrl,
                });
                const roleLabel = item.role?.trim();
                return (
                  <CreditPersonItem
                    key={item.id}
                    name={item.name}
                    avatarUrl={item.avatarUrl}
                    href={href}
                    tags={roleLabel ? [{ key: "role", label: roleLabel }] : []}
                    note={item.contributionNote}
                  />
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* 3. 开放数据来源 → 交互式数据生态框图 */}
      <section
        aria-labelledby="credits-open-data-heading"
        className={cn("space-y-6", !previewMode && "ui-editorial-reveal ui-reveal-d3")}
      >
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-accent-soft/80 text-accent-soft-text shrink-0">
              <Database className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <h2
              id="credits-open-data-heading"
              className="text-lg sm:text-xl font-semibold tracking-tight text-ink"
            >
              开放数据生态
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-ink-secondary">
            <span className="hidden lg:inline">
              悬停任意来源节点可追踪其数据流向，点击直达对应开放平台。
            </span>
            <span className="lg:hidden">
              点击任意来源节点直达对应开放平台。
            </span>
          </p>
        </div>

        <OpenDataEcosystemDiagram credits={visibleCredits} previewMode={previewMode} />

        {config.openDataFootnote.trim() ? (
          <footer className="pt-4 text-center max-w-2xl mx-auto">
            <AboutRichText
              text={config.openDataFootnote}
              directory={resolvedDirectory}
              paragraphClassName="text-xs text-ink-muted/85 leading-relaxed text-center"
            />
          </footer>
        ) : null}
      </section>
    </div>
  );
}

/* ============================================================================
 * 3. 常见问题页 (/faq) — 居中阅读主轴 + 纸卡抬起手风琴 + 轻盈收口行动条
 * ========================================================================== */

export interface FaqOverviewViewProps {
  data: PublicAboutDto;
  directory?: readonly AboutMentionDirectoryEntry[];
  onOpenFeedback?: (tab: "submit" | "receipts") => void;
  onNavigateTab?: (tab: AboutSectionTab) => void;
  previewMode?: boolean;
}

export function FaqOverviewView({
  data,
  directory,
  onOpenFeedback,
  previewMode = false,
}: FaqOverviewViewProps) {
  const idPrefix = useId();
  const { config, site } = data;
  const resolvedDirectory = useMemo(
    () => directory ?? buildAboutMentionDirectory(data),
    [data, directory],
  );

  const visibleFaqs = useMemo(
    () => config.faqs.filter((f) => f.question.trim() || f.answer.trim()),
    [config.faqs],
  );

  const firstFaqId = visibleFaqs[0]?.id ?? null;
  const [openIds, setOpenIds] = useState<string[]>(() =>
    firstFaqId ? [firstFaqId] : [],
  );
  const userToggledRef = useRef(false);

  useEffect(() => {
    if (!userToggledRef.current && firstFaqId) {
      setOpenIds([firstFaqId]);
    }
  }, [firstFaqId]);

  const toggleFaq = (id: string) => {
    userToggledRef.current = true;
    setOpenIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleFeedback = () => {
    if (onOpenFeedback) {
      onOpenFeedback("submit");
      return;
    }
    if (previewMode) {
      toast.info("预览模式：前台点击将打开移除或反馈弹窗");
    }
  };

  const safeRepo = config.repositoryUrl.trim()
    ? sanitizeAboutLinkHref(config.repositoryUrl)
    : null;

  const trimmedConfigDisclaimer = config.disclaimer.trim();
  const trimmedSiteDisclaimer = site.disclaimer.trim();
  const hasCustomDisclaimer =
    Boolean(trimmedConfigDisclaimer) &&
    trimmedConfigDisclaimer !== trimmedSiteDisclaimer;

  return (
    <div
      className={cn(
        "min-w-0",
        previewMode ? "space-y-8" : "space-y-10 sm:space-y-12",
      )}
    >
      {/* 1. 居中大呼吸感编辑页头 */}
      <header
        className={cn(
          "max-w-3xl mx-auto text-center space-y-3",
          !previewMode && "ui-editorial-reveal",
        )}
      >
        <p className="text-[11px] font-mono font-medium tracking-[0.16em] uppercase text-accent-soft-text">
          FAQ & NOTICE
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
          常见问题与声明
        </h1>
        {config.faqIntro.trim() ? (
          <div className="max-w-xl mx-auto">
            <AboutRichText
              text={config.faqIntro}
              directory={resolvedDirectory}
              paragraphClassName="text-sm sm:text-[15px] text-ink-muted leading-relaxed text-center"
            />
          </div>
        ) : null}
      </header>

      {/* 2. 悬浮平滑手风琴（零下划线，纸卡抬起动效） */}
      <section
        aria-label="常见问题列表"
        className={cn(
          "max-w-3xl mx-auto",
          !previewMode && "ui-editorial-reveal ui-reveal-d1",
        )}
      >
        {visibleFaqs.length === 0 ? (
          <p className="text-sm text-ink-muted text-center py-6">
            暂无常见问题条目。
          </p>
        ) : (
          <div className="space-y-3">
            {visibleFaqs.map((faq, index) => {
              const isOpen = openIds.includes(faq.id);
              const buttonId = `${idPrefix}-faq-btn-${index}`;
              const panelId = `${idPrefix}-faq-panel-${index}`;
              return (
                <div
                  key={faq.id}
                  className={cn(
                    "rounded-2xl transition-[transform,background-color,box-shadow,border-color] duration-200 motion-reduce:transition-none",
                    isOpen
                      ? "bg-surface shadow-popover ring-1 ring-line-accent/55 -translate-y-0.5 motion-reduce:transform-none"
                      : "bg-surface/40 hover:bg-surface/80 ring-1 ring-transparent hover:ring-line/50",
                  )}
                >
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleFaq(faq.id)}
                    className="group w-full flex items-center justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 text-left cursor-pointer ui-focus-ring rounded-2xl"
                  >
                    <span
                      className={cn(
                        "text-sm sm:text-[15px] font-medium leading-snug transition-colors duration-150",
                        isOpen ? "text-ink" : "text-ink group-hover:text-accent",
                      )}
                    >
                      {faq.question.trim() || "未填写问题"}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex size-7 shrink-0 items-center justify-center rounded-pill transition-colors duration-200",
                        isOpen
                          ? "bg-accent-soft text-accent"
                          : "bg-surface-muted/75 text-ink-muted group-hover:bg-accent-soft/75 group-hover:text-accent",
                      )}
                    >
                      <Plus
                        className={cn(
                          "size-4 transition-transform duration-200 motion-reduce:transition-none",
                          isOpen && "rotate-45",
                        )}
                        strokeWidth={1.85}
                      />
                    </span>
                  </button>

                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    data-open={isOpen ? "true" : "false"}
                    className="ui-faq-accordion"
                  >
                    <div className="ui-collapsible-inner">
                      <div className="px-5 sm:px-6 pb-5 sm:pb-6 pt-0.5">
                        <AboutRichText
                          text={faq.answer}
                          directory={resolvedDirectory}
                          paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-[1.8]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. UP 主意愿与移除说明：单层克制横向收口条（零套娃） */}
      <section
        aria-label={config.optOutTitle.trim() || "UP 主意愿与移除说明"}
        className={cn(
          "max-w-3xl mx-auto rounded-2xl bg-surface/55 px-5 sm:px-6 py-4 sm:py-5 ring-1 ring-line/45 flex flex-col sm:flex-row sm:items-center justify-between gap-4",
          !previewMode && "ui-editorial-reveal ui-reveal-d2",
        )}
      >
        <div className="flex items-start gap-3 min-w-0">
          <span className="inline-flex size-8 items-center justify-center rounded-xl bg-accent-soft/80 text-accent-soft-text shrink-0 mt-0.5">
            <ShieldCheck className="size-4" strokeWidth={1.85} aria-hidden="true" />
          </span>
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
            录播或切片 UP 主如需隐藏致谢展示或彻底移除外链并停止收录，可直接提交说明。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleFeedback}
          >
            <MessageSquarePlus className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            <span>提交移除或反馈</span>
          </Button>
          {safeRepo ? (
            safeRepo.external ? (
              <Button asChild variant="ghost" size="sm">
                <a href={safeRepo.href} target="_blank" rel="noopener noreferrer">
                  <span>开源仓库</span>
                  <ArrowUpRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </a>
              </Button>
            ) : (
              <Button asChild variant="ghost" size="sm">
                <Link to={safeRepo.href}>
                  <span>开源仓库</span>
                  <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </Button>
            )
          ) : null}
        </div>
      </section>

      {/* 4. 页底极简居中注脚 */}
      <footer className="max-w-2xl mx-auto text-center space-y-2 pb-2">
        {hasCustomDisclaimer ? (
          <AboutRichText
            text={trimmedConfigDisclaimer}
            directory={resolvedDirectory}
            paragraphClassName="text-xs text-ink-muted leading-relaxed text-center"
          />
        ) : null}
        <p className="text-xs font-mono text-ink-muted/85">
          {config.license.trim() || site.license} · {site.timezone}
        </p>
      </footer>
    </div>
  );
}
