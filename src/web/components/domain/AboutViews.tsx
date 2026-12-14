import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Database,
  EyeOff,
  Film,
  Gamepad2,
  HeartHandshake,
  History,
  MessageSquarePlus,
  Radio,
  RotateCcw,
  ShieldBan,
  ShieldCheck,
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
import { Badge, Button, Skeleton, toast } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AboutRichText } from "./AboutRichText";
import { BiliUserCard, resolveUserProfileUrl } from "./BiliUser";

export type AboutSectionTab = "about" | "credits" | "faq";

const ROLE_LABEL: Record<TrackedUpRole, string> = {
  archiver: "录播员",
  clipper: "切片同好",
};

function TrackedUpCreditCard({ up }: { up: TrackedUpDto }) {
  const href = resolveUserProfileUrl({ uid: up.uid });
  const roles = normalizeTrackedUpRoles(up.roles);

  const content = (
    <>
      <UploaderAvatar url={up.avatarUrl} name={up.name} size="md" />

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span
            title={up.name}
            className={cn(
              "min-w-0 truncate text-sm font-medium leading-snug text-ink",
              href &&
                "transition-colors duration-150 motion-reduce:transition-none group-hover:text-accent",
            )}
          >
            {up.name}
          </span>

          {href ? (
            <ArrowUpRight
              className="size-4 shrink-0 text-ink-muted transition-[transform,color] duration-150 ease-out motion-reduce:transition-none group-hover:text-accent group-hover:translate-x-[1.5px] group-hover:-translate-y-[1.5px] motion-reduce:group-hover:translate-x-0 motion-reduce:group-hover:translate-y-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : null}
        </div>

        {roles.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {roles.map((role) => (
              <Badge
                key={role}
                variant={role === "archiver" ? "accent" : "default"}
                className="shrink-0"
              >
                {ROLE_LABEL[role]}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="group ui-card-interactive p-3.5 flex items-center gap-3 min-w-0 ui-focus-ring"
      >
        {content}
      </a>
    );
  }

  return (
    <div className="p-3.5 rounded-control border border-line bg-surface flex items-center gap-3 min-w-0">
      {content}
    </div>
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

const FAVICON_SPECIAL_PATHS: Record<string, string> = {
  "bgm.tv": "https://bgm.tv/img/favicon.ico",
  "anilist.co": "https://anilist.co/img/icons/favicon-32x32.png",
};

function buildFaviconCandidates(url?: string | null): string[] {
  if (!url?.trim()) return [];
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return [];
    const cleanHost = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const candidates: string[] = [];
    const special = FAVICON_SPECIAL_PATHS[cleanHost];
    if (special) candidates.push(special);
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
  interactive = false,
}: {
  url?: string | null;
  name: string;
  interactive?: boolean;
}) {
  const candidates = useMemo(() => buildFaviconCandidates(url), [url]);
  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [url]);

  const currentSrc = candidates[candidateIndex] ?? null;
  const initial = (name.trim().slice(0, 1) || "?").toUpperCase();

  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-7 rounded-md bg-surface-muted/80 border border-line/60 flex items-center justify-center overflow-hidden shrink-0 transition-colors duration-150",
        interactive && "group-hover:border-line-strong",
      )}
    >
      {currentSrc ? (
        <img
          src={currentSrc}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setCandidateIndex((prev) => prev + 1)}
          className="size-4 object-contain"
        />
      ) : (
        <span className="text-xs font-mono font-semibold text-ink-secondary uppercase select-none leading-none">
          {initial}
        </span>
      )}
    </span>
  );
}

function extractCleanHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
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
        "grid grid-cols-1 sm:grid-cols-2 gap-3",
        !previewMode && "lg:grid-cols-3",
      )}
    >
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

export interface AboutOverviewViewProps {
  data: PublicAboutDto;
  directory?: readonly AboutMentionDirectoryEntry[];
  receiptCount?: number;
  onOpenFeedback?: (tab: "submit" | "receipts") => void;
  onNavigateTab?: (tab: AboutSectionTab) => void;
  previewMode?: boolean;
}

export function AboutOverviewView({
  data,
  directory,
  receiptCount = 0,
  onOpenFeedback,
  onNavigateTab,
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
  const streamerActionCount = Number(Boolean(streamerSpaceUrl)) + Number(Boolean(streamerLiveUrl));

  const visiblePrinciples = config.principles.filter((p) => p.trim().length > 0);
  const activeMediaCount = stats.activeVideoCount + stats.activeClipCount;

  const handleFeedback = (tab: "submit" | "receipts") => {
    if (onOpenFeedback) {
      onOpenFeedback(tab);
      return;
    }
    if (previewMode) {
      toast.info("预览模式：前台点击将打开粉丝反馈与回执弹窗");
    }
  };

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
  const dateSpanLabel =
    stats.earliestStreamDate &&
    stats.latestStreamDate &&
    stats.earliestStreamDate !== stats.latestStreamDate
      ? "归档时间跨度"
      : "归档场次日期";
  const dateSpanValue =
    stats.earliestStreamDate && stats.latestStreamDate
      ? stats.earliestStreamDate === stats.latestStreamDate
        ? stats.earliestStreamDate
        : `${stats.earliestStreamDate} — ${stats.latestStreamDate}`
      : (stats.earliestStreamDate ?? stats.latestStreamDate ?? "");

  return (
    <div className={cn("min-w-0", previewMode ? "space-y-6" : "space-y-7 sm:space-y-8")}>
      {showHeroImage && resolvedHeroUrl ? (
        <div className="rounded-card border border-line bg-surface-muted overflow-hidden">
          <img
            src={resolvedHeroUrl}
            alt={config.pageTitle.trim() || "关于本站顶部配图"}
            referrerPolicy="no-referrer"
            loading="eager"
            decoding="async"
            onError={() => setFailedHeroUrl(resolvedHeroUrl)}
            className="w-full max-h-52 sm:max-h-60 object-cover block"
          />
        </div>
      ) : null}

      {/* 1. 非对称扉页双栏：左 7 列扉页叙事 + 右 5 列主播档案名片 */}
      <section
        aria-labelledby="about-overview-heading"
        className={cn(
          "grid grid-cols-1 gap-6 items-start",
          !previewMode && hasStreamerCard && "lg:grid-cols-12",
        )}
      >
        <div
          className={cn(
            "space-y-4 min-w-0",
            !previewMode && hasStreamerCard && "lg:col-span-7",
          )}
        >
          <div className="space-y-1.5">
            <h1
              id="about-overview-heading"
              className={cn(
                "font-semibold tracking-tight ui-display-heading",
                previewMode ? "text-2xl" : "text-2xl sm:text-[28px]",
              )}
            >
              {config.pageTitle.trim() || site.name}
            </h1>
            {(config.pageSubtitle.trim() || site.subtitle) ? (
              <p className="text-sm text-ink-muted">
                {config.pageSubtitle.trim() || site.subtitle}
              </p>
            ) : null}
          </div>

          {config.introBody.trim() ? (
            <AboutRichText
              text={config.introBody}
              directory={resolvedDirectory}
              paragraphClassName="text-sm sm:text-[15px] text-ink-secondary leading-relaxed"
            />
          ) : null}
        </div>

        {hasStreamerCard ? (
          <aside
            aria-label="主播档案名片"
            className={cn(
              "rounded-card border border-line bg-surface shadow-card min-w-0",
              previewMode ? "p-4 space-y-3.5" : "p-5 space-y-4 lg:col-span-5",
            )}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <UploaderAvatar
                url={streamerAvatarUrl}
                name={displayStreamerName || "主播"}
                size={previewMode ? "md" : "lg"}
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[11px] font-medium text-ink-muted">
                  档案记录对象
                </p>
                <p className="text-base font-semibold text-ink truncate leading-snug">
                  {displayStreamerName}
                </p>
                {streamerUid ? (
                  <p className="text-xs font-mono tabular-nums text-ink-muted">
                    UID {streamerUid}
                  </p>
                ) : null}
              </div>
            </div>

            {(streamerSpaceUrl || streamerLiveUrl) ? (
              <div
                className={cn(
                  "border-t border-line/70 pt-3.5 grid gap-2",
                  streamerActionCount > 1 ? "grid-cols-2" : "grid-cols-1",
                )}
              >
                {streamerSpaceUrl ? (
                  <a
                    href={streamerSpaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-control border border-line bg-surface-muted/50 px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-elevated hover:border-line-strong hover:text-ink transition-colors duration-150 ui-press ui-focus-ring"
                  >
                    <span>B 站主页</span>
                    <ArrowUpRight className="size-3.5 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                ) : null}
                {streamerLiveUrl ? (
                  <a
                    href={streamerLiveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-control border border-line bg-surface-muted/50 px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-elevated hover:border-line-strong hover:text-ink transition-colors duration-150 ui-press ui-focus-ring"
                  >
                    <Radio className="size-3.5 text-status-ok shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>直播间</span>
                    <ArrowUpRight className="size-3.5 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </aside>
        ) : null}
      </section>

      {/* 2. 中部全宽一体式 4 格数据指标带 */}
      {config.showStats ? (
        <section aria-labelledby="about-stats-heading">
          <h2 id="about-stats-heading" className="sr-only">
            站点数据概览
          </h2>
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <div
              className={cn(
                "grid grid-cols-2 -mr-px -mb-px",
                !previewMode && "sm:grid-cols-4",
              )}
            >
              {statItems.map((item) => {
                const Icon = item.icon;
                const cellContent = (
                  <>
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary min-w-0 truncate">
                        <Icon className="size-3.5 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.to ? (
                        <ArrowUpRight
                          className="size-3.5 shrink-0 text-ink-muted opacity-50 group-hover:opacity-100 group-hover:text-accent group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[opacity,color,transform] duration-150 motion-reduce:transform-none"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <div
                        className={cn(
                          "font-semibold tracking-tight text-ink tabular-nums leading-none",
                          previewMode ? "text-xl" : "text-2xl sm:text-[26px]",
                        )}
                      >
                        {item.value}
                      </div>
                      {item.sub ? (
                        <p className="text-[11px] text-ink-muted tabular-nums truncate">
                          {item.sub}
                        </p>
                      ) : null}
                    </div>
                  </>
                );

                const baseCellClass =
                  "border-r border-b border-line bg-surface px-4 sm:px-5 py-4 flex flex-col justify-between gap-3 min-w-0";

                if (item.to) {
                  return (
                    <Link
                      key={item.label}
                      to={item.to}
                      className={cn(
                        baseCellClass,
                        "group hover:bg-surface-elevated/60 transition-colors duration-150 ui-focus-ring focus-visible:relative focus-visible:z-10",
                      )}
                    >
                      {cellContent}
                    </Link>
                  );
                }

                return (
                  <div key={item.label} className={baseCellClass}>
                    {cellContent}
                  </div>
                );
              })}
            </div>

            {hasDateSpan ? (
              <div className="border-t border-line bg-surface-muted/40 px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted tabular-nums">
                <span>{dateSpanLabel}</span>
                <span className="font-mono text-[11px] text-ink-secondary">
                  {dateSpanValue}
                </span>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 3. 下部非对称双栏收口：左 7 列运行原则（无外框轻分割紧凑列表） + 右 5 列站点入口与反馈面板 */}
      <section
        aria-labelledby="about-principles-heading"
        className={cn(
          "grid grid-cols-1 gap-6 items-start",
          !previewMode && visiblePrinciples.length > 0 && "lg:grid-cols-12",
        )}
      >
        {visiblePrinciples.length > 0 ? (
          <div
            className={cn(
              "space-y-2.5 min-w-0",
              !previewMode && "lg:col-span-7",
            )}
          >
            <h2
              id="about-principles-heading"
              className="text-sm font-semibold text-ink tracking-tight"
            >
              运行原则
            </h2>
            <ul className="border-t border-line/70 divide-y divide-line/70 text-sm text-ink-secondary">
              {visiblePrinciples.map((principle, index) => (
                <li
                  key={`${index}-${principle}`}
                  className="py-3 flex items-start gap-2.5 min-w-0"
                >
                  <span
                    aria-hidden="true"
                    className="mt-2 size-1.5 rounded-full bg-ink-muted/50 shrink-0"
                  />
                  <span className="leading-relaxed text-ink break-words">
                    {principle}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <h2 id="about-principles-heading" className="sr-only">
            站点入口与反馈
          </h2>
        )}

        <div
          className={cn(
            "rounded-card border border-line bg-surface divide-y divide-line overflow-hidden min-w-0",
            !previewMode && visiblePrinciples.length > 0 && "lg:col-span-5",
          )}
        >
          {/* 上：致谢名单紧凑入口行 */}
          {onNavigateTab ? (
            <button
              type="button"
              onClick={() => onNavigateTab("credits")}
              className="group w-full px-4 py-3.5 flex items-start justify-between gap-3 text-left hover:bg-surface-elevated/60 transition-colors duration-150 cursor-pointer ui-focus-ring"
            >
              <div className="space-y-1 min-w-0">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-ink group-hover:text-accent transition-colors">
                  <HeartHandshake className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors" strokeWidth={1.75} aria-hidden="true" />
                  <span>致谢名单</span>
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  录播员、切片同好、贡献者与开放数据来源鸣谢。
                </p>
              </div>
              <ArrowRight
                className="size-4 mt-0.5 shrink-0 text-ink-muted group-hover:text-accent group-hover:translate-x-0.5 transition-[color,transform] duration-150 motion-reduce:transform-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          ) : (
            <Link
              to="/credits"
              className="group px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-surface-elevated/60 transition-colors duration-150 ui-focus-ring"
            >
              <div className="space-y-1 min-w-0">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-ink group-hover:text-accent transition-colors">
                  <HeartHandshake className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors" strokeWidth={1.75} aria-hidden="true" />
                  <span>致谢名单</span>
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  录播员、切片同好、贡献者与开放数据来源鸣谢。
                </p>
              </div>
              <ArrowRight
                className="size-4 mt-0.5 shrink-0 text-ink-muted group-hover:text-accent group-hover:translate-x-0.5 transition-[color,transform] duration-150 motion-reduce:transform-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Link>
          )}

          {/* 中：反馈与协助说明 + 按钮 */}
          <div className="px-4 py-3.5 space-y-2.5 min-w-0">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                <MessageSquarePlus className="size-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                <span>反馈与协助</span>
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                发现漏场、失效链接或进度偏差，欢迎免登录提交补充。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleFeedback("submit")}
              >
                <MessageSquarePlus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>提交反馈</span>
              </Button>
              {receiptCount > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleFeedback("receipts")}
                >
                  <History className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span className="tabular-nums">我的反馈 ({receiptCount})</span>
                </Button>
              ) : null}
            </div>
          </div>

          {/* 底：常见问题与声明快捷行 */}
          {onNavigateTab ? (
            <button
              type="button"
              onClick={() => onNavigateTab("faq")}
              className="group w-full px-4 py-3 flex items-center justify-between gap-2 text-left bg-surface-muted/35 hover:bg-surface-elevated/60 transition-colors duration-150 cursor-pointer ui-focus-ring"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary group-hover:text-ink transition-colors">
                <CircleHelp className="size-3.5 shrink-0 text-ink-muted group-hover:text-accent transition-colors" strokeWidth={1.75} aria-hidden="true" />
                <span>常见问题与声明</span>
              </span>
              <ArrowRight
                className="size-3.5 shrink-0 text-ink-muted group-hover:text-accent group-hover:translate-x-0.5 transition-[color,transform] duration-150 motion-reduce:transform-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          ) : (
            <Link
              to="/faq"
              className="group px-4 py-3 flex items-center justify-between gap-2 bg-surface-muted/35 hover:bg-surface-elevated/60 transition-colors duration-150 ui-focus-ring"
            >
              <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary group-hover:text-ink transition-colors">
                <CircleHelp className="size-3.5 shrink-0 text-ink-muted group-hover:text-accent transition-colors" strokeWidth={1.75} aria-hidden="true" />
                <span>常见问题与声明</span>
              </span>
              <ArrowRight
                className="size-3.5 shrink-0 text-ink-muted group-hover:text-accent group-hover:translate-x-0.5 transition-[color,transform] duration-150 motion-reduce:transform-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Link>
          )}
        </div>
      </section>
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
    <div className={cn("min-w-0", previewMode ? "space-y-7" : "space-y-9 sm:space-y-10")}>
      <header className="space-y-1.5">
        <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight ui-display-heading">
          致谢名单
        </h1>
        <p className="text-sm text-ink-muted">
          感谢录播员、切片同好、档案贡献者与开放数据服务对本站的支持。
        </p>
      </header>

      {/* 1. 录播员与切片同好 */}
      {showTrackedUpsSection ? (
        <section
          aria-labelledby="credits-tracked-ups-heading"
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <h2
                id="credits-tracked-ups-heading"
                className="text-base sm:text-lg font-semibold ui-display-heading"
              >
                录播员与切片同好致谢
              </h2>
            </div>
            <div className="max-w-3xl">
              <AboutRichText
                text={config.creditsIntro}
                directory={resolvedDirectory}
                paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
              />
            </div>
          </div>

          {loading ? (
            <AvatarGridSkeleton count={previewMode ? 4 : 6} previewMode={previewMode} />
          ) : loadFailed ? (
            <div className="py-5 px-4 rounded-card border border-line bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-ink-secondary">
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
                "grid grid-cols-1 sm:grid-cols-2 gap-3",
                !previewMode && "lg:grid-cols-3",
              )}
            >
              {dedupedTrackedUps.map((up) => (
                <TrackedUpCreditCard key={up.uid} up={up} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* 2. 贡献者与特别鸣谢 */}
      {showContributorsSection ? (
        <section
          aria-labelledby="credits-contributors-heading"
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <HeartHandshake className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <h2
                id="credits-contributors-heading"
                className="text-base sm:text-lg font-semibold ui-display-heading"
              >
                贡献者与特别鸣谢
              </h2>
            </div>
            <div className="max-w-3xl">
              <AboutRichText
                text={config.contributorsIntro}
                directory={resolvedDirectory}
                paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
              />
            </div>
          </div>

          {loading ? (
            <AvatarGridSkeleton count={previewMode ? 2 : 3} previewMode={previewMode} />
          ) : loadFailed ? (
            <p className="text-xs text-ink-muted">名单加载失败，可点击上方重试按钮刷新。</p>
          ) : (
            <div
              className={cn(
                "grid grid-cols-1 sm:grid-cols-2 gap-3",
                !previewMode && "lg:grid-cols-3",
              )}
            >
              {contributors.map((item) => (
                <BiliUserCard
                  key={item.id}
                  user={{
                    name: item.name,
                    uid: item.uid,
                    avatarUrl: item.avatarUrl,
                    linkUrl: item.linkUrl,
                    roleLabel: item.role,
                    note: item.contributionNote,
                  }}
                  avatarSize="md"
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* 3. 开放数据来源鸣谢：3×3 一体化精密技术生态矩阵 */}
      <section aria-labelledby="credits-open-data-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Database className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <h2
            id="credits-open-data-heading"
            className="text-base sm:text-lg font-semibold ui-display-heading"
          >
            开放数据来源鸣谢
          </h2>
        </div>

        {visibleCredits.length === 0 ? (
          <p className="text-sm text-ink-muted py-1">暂无开放数据来源条目。</p>
        ) : (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <div
              className={cn(
                "grid grid-cols-1 sm:grid-cols-2 -mr-px -mb-px",
                !previewMode && "lg:grid-cols-3",
              )}
            >
              {visibleCredits.map((credit) => {
                const safe = credit.url ? sanitizeAboutLinkHref(credit.url) : null;
                const hostLabel = safe?.external ? extractCleanHost(safe.href) : null;

                const cellContent = (
                  <>
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SiteFavicon
                          url={safe?.external ? safe.href : null}
                          name={credit.name || "?"}
                          interactive={Boolean(safe)}
                        />
                        <div className="min-w-0">
                          <div
                            className={cn(
                              "text-sm font-medium text-ink truncate leading-tight",
                              safe && "group-hover:text-accent transition-colors duration-150",
                            )}
                          >
                            {credit.name || "未命名来源"}
                          </div>
                          {hostLabel ? (
                            <div className="text-[11px] font-mono text-ink-muted truncate mt-0.5 leading-tight">
                              {hostLabel}
                            </div>
                          ) : !safe ? (
                            <span className="inline-flex items-center rounded-sm bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-ink-muted leading-none mt-1">
                              历史归档
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {safe?.external ? (
                        <ArrowUpRight
                          className="size-3.5 mt-1 shrink-0 text-ink-muted opacity-55 group-hover:opacity-100 group-hover:text-accent group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-[opacity,color,transform] duration-150 motion-reduce:transform-none"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : safe ? (
                        <ArrowRight
                          className="size-3.5 mt-1 shrink-0 text-ink-muted opacity-55 group-hover:opacity-100 group-hover:text-accent group-hover:translate-x-0.5 transition-[opacity,color,transform] duration-150 motion-reduce:transform-none"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>

                    {credit.desc.trim() ? (
                      <p className="text-xs text-ink-secondary leading-relaxed line-clamp-2">
                        {credit.desc}
                      </p>
                    ) : null}
                  </>
                );

                const baseCellClass =
                  "border-r border-b border-line p-4 sm:p-5 flex flex-col gap-2.5 min-w-0 bg-surface";

                if (safe && safe.external) {
                  return (
                    <a
                      key={credit.id}
                      href={safe.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        baseCellClass,
                        "group hover:bg-surface-elevated/60 transition-colors duration-150 ui-focus-ring focus-visible:relative focus-visible:z-10",
                      )}
                    >
                      {cellContent}
                    </a>
                  );
                }

                if (safe && !safe.external) {
                  return (
                    <Link
                      key={credit.id}
                      to={safe.href}
                      className={cn(
                        baseCellClass,
                        "group hover:bg-surface-elevated/60 transition-colors duration-150 ui-focus-ring focus-visible:relative focus-visible:z-10",
                      )}
                    >
                      {cellContent}
                    </Link>
                  );
                }

                return (
                  <div key={credit.id} className={baseCellClass}>
                    {cellContent}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {config.openDataFootnote.trim() ? (
          <div className="rounded-control bg-surface-muted/45 px-3.5 py-2.5">
            <AboutRichText
              text={config.openDataFootnote}
              directory={resolvedDirectory}
              paragraphClassName="text-xs text-ink-muted leading-relaxed"
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}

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

  const faqListAnchorId = `${idPrefix}-faq-list`;
  const optOutAnchorId = `${idPrefix}-faq-optout`;

  return (
    <div
      className={cn(
        "grid grid-cols-1 items-start min-w-0",
        previewMode
          ? "gap-7"
          : "gap-8 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-10",
      )}
    >
      {/* 左侧粘性边栏：页头 + 锚点目录 + 行动卡 + 极简开源元信息 */}
      <aside
        className={cn(
          "space-y-5 min-w-0",
          !previewMode && "lg:sticky lg:top-20",
        )}
      >
        <header className="space-y-1.5">
          <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight ui-display-heading">
            常见问题与声明
          </h1>
          {config.faqIntro.trim() ? (
            <AboutRichText
              text={config.faqIntro}
              directory={resolvedDirectory}
              paragraphClassName="text-sm text-ink-muted leading-relaxed"
            />
          ) : null}
        </header>

        {!previewMode ? (
          <nav
            aria-label="本页目录"
            className="hidden lg:flex flex-col border-l border-line pl-3 space-y-1 text-xs"
          >
            <a
              href={`#${faqListAnchorId}`}
              className="py-1 text-ink-secondary hover:text-ink transition-colors duration-150 ui-focus-ring rounded-xs"
            >
              常见问题
            </a>
            <a
              href={`#${optOutAnchorId}`}
              className="py-1 text-ink-secondary hover:text-ink transition-colors duration-150 ui-focus-ring rounded-xs"
            >
              {config.optOutTitle.trim() || "UP 主意愿与移除说明"}
            </a>
          </nav>
        ) : null}

        {/* 柔和浅底行动卡 */}
        <div className="rounded-card bg-surface-muted/55 border border-line/70 p-4 space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-ink">需要移除或反馈？</p>
            <p className="text-xs text-ink-secondary leading-relaxed">
              录播/切片 UP 主如需隐藏或移除外链，或同好发现疏漏，可直接提交说明。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleFeedback}>
              <MessageSquarePlus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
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
        </div>

        {/* 极简协议与时区元信息（不复读 Footer 默认免责声明） */}
        <div className="pt-2 border-t border-line/60 space-y-2 text-xs text-ink-muted">
          {hasCustomDisclaimer ? (
            <AboutRichText
              text={trimmedConfigDisclaimer}
              directory={resolvedDirectory}
              paragraphClassName="text-xs text-ink-secondary leading-relaxed"
            />
          ) : null}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>开源协议：{config.license.trim() || site.license}</span>
            <span aria-hidden="true">·</span>
            <span>时区：{site.timezone}</span>
          </div>
        </div>
      </aside>

      {/* 右侧专注阅读区 */}
      <div className="space-y-8 min-w-0">
        {/* 1. 常见问题手风琴 */}
        <section
          id={faqListAnchorId}
          aria-labelledby="faq-list-heading"
          className="space-y-3.5 scroll-mt-20"
        >
          <div className="flex items-center gap-2">
            <CircleHelp className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <h2 id="faq-list-heading" className="text-base sm:text-lg font-semibold ui-display-heading">
              常见问题
            </h2>
          </div>

          {visibleFaqs.length === 0 ? (
            <p className="text-sm text-ink-muted py-1">暂无常见问题条目。</p>
          ) : (
            <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
              {visibleFaqs.map((faq, index) => {
                const isOpen = openIds.includes(faq.id);
                const buttonId = `${idPrefix}-faq-btn-${index}`;
                const panelId = `${idPrefix}-faq-panel-${index}`;
                return (
                  <div
                    key={faq.id}
                    className={cn(
                      "relative transition-colors duration-150",
                      isOpen && "bg-surface-muted/35",
                    )}
                  >
                    {isOpen ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 w-0.5 bg-accent"
                      />
                    ) : null}
                    <button
                      id={buttonId}
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => toggleFaq(faq.id)}
                      className={cn(
                        "w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 text-left transition-colors duration-150 cursor-pointer ui-focus-ring",
                        !isOpen && "hover:bg-surface-elevated/60",
                      )}
                    >
                      <span className="text-sm font-medium text-ink leading-snug">
                        {faq.question.trim() || "未填写问题"}
                      </span>
                      <ChevronDown
                        className={cn(
                          "size-4 shrink-0 text-ink-muted transition-[transform,color] duration-150 motion-reduce:transition-none",
                          isOpen && "rotate-180 text-accent",
                        )}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                    {isOpen ? (
                      <div
                        id={panelId}
                        role="region"
                        aria-labelledby={buttonId}
                        className="px-4 sm:px-5 pb-4 sm:pb-5 pt-0.5"
                      >
                        <AboutRichText
                          text={faq.answer}
                          directory={resolvedDirectory}
                          paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. UP 主意愿与移除说明：左右 2 列等高对比卡 */}
        <section
          id={optOutAnchorId}
          aria-labelledby="faq-optout-heading"
          className="space-y-4 scroll-mt-20"
        >
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <h2 id="faq-optout-heading" className="text-base sm:text-lg font-semibold ui-display-heading">
                {config.optOutTitle.trim() || "UP 主意愿与移除说明"}
              </h2>
            </div>
            <AboutRichText
              text={config.optOutNotice}
              directory={resolvedDirectory}
              paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
            />
          </div>

          <div
            className={cn(
              "grid grid-cols-1 gap-3",
              !previewMode && "sm:grid-cols-2",
            )}
          >
            <div className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-2.5 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="size-7 rounded-md bg-surface-muted border border-line/70 flex items-center justify-center text-ink-secondary shrink-0"
                >
                  <EyeOff className="size-3.5" strokeWidth={1.75} />
                </span>
                <p className="text-sm font-medium text-ink leading-snug">
                  {config.optOutHideTitle.trim() || "仅隐藏关于页致谢展示"}
                </p>
              </div>
              <AboutRichText
                text={config.optOutHideDesc}
                directory={resolvedDirectory}
                paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
              />
            </div>

            <div className="rounded-card border border-line bg-surface p-4 sm:p-5 flex flex-col gap-2.5 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="size-7 rounded-md bg-surface-muted border border-line/70 flex items-center justify-center text-ink-secondary shrink-0"
                >
                  <ShieldBan className="size-3.5" strokeWidth={1.75} />
                </span>
                <p className="text-sm font-medium text-ink leading-snug">
                  {config.optOutRemoveTitle.trim() || "彻底移除链接并停止再次收录"}
                </p>
              </div>
              <AboutRichText
                text={config.optOutRemoveDesc}
                directory={resolvedDirectory}
                paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
