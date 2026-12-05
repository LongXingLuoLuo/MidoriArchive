import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  Database,
  Film,
  Gamepad2,
  HeartHandshake,
  History,
  MessageSquarePlus,
  Radio,
  RotateCcw,
  Scale,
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
import type { PublicAboutDto } from "@/shared/types";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { Button, Skeleton, toast } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AboutRichText } from "./AboutRichText";
import { BiliUserCard } from "./BiliUser";

export type AboutSectionTab = "about" | "credits" | "faq";

const ROLE_LABEL = { archiver: "录播员", clipper: "切片同好" } as const;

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

  const statItems = [
    {
      label: "影视与番剧收录",
      value: stats.watchWorkCount,
      to: "/",
      icon: Film,
      sub: null as string | null,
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
      to: "/streams?hasActiveVideo=1",
      icon: Video,
      sub:
        stats.activeClipCount > 0
          ? `录播 ${stats.activeVideoCount} · 切片 ${stats.activeClipCount}`
          : null,
    },
  ] as const;

  return (
    <div className="space-y-8 min-w-0">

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

      {/* 1. 页头与主播信息条 */}
      <section aria-labelledby="about-overview-heading" className="space-y-4">
        <div className="space-y-1.5">
          <h1
            id="about-overview-heading"
            className="text-2xl sm:text-[26px] font-semibold tracking-tight ui-display-heading"
          >
            {config.pageTitle.trim() || site.name}
          </h1>
          {(config.pageSubtitle.trim() || site.subtitle) ? (
            <p className="text-sm text-ink-muted">
              {config.pageSubtitle.trim() || site.subtitle}
            </p>
          ) : null}
        </div>

        {(displayStreamerName || streamerSpaceUrl || streamerLiveUrl) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface px-3.5 py-2.5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <UploaderAvatar
                url={streamerAvatarUrl}
                name={displayStreamerName || "主播"}
                size="sm"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink truncate">
                  {displayStreamerName}
                </p>
                {streamerUid ? (
                  <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                    UID {streamerUid}
                  </p>
                ) : null}
              </div>
            </div>

            {(streamerSpaceUrl || streamerLiveUrl) ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {streamerSpaceUrl ? (
                  <a
                    href={streamerSpaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted/60 px-2.5 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink transition-colors duration-150 ui-focus-ring"
                  >
                    <span>B 站主页</span>
                    <ArrowUpRight className="size-3.5 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                ) : null}
                {streamerLiveUrl ? (
                  <a
                    href={streamerLiveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted/60 px-2.5 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink transition-colors duration-150 ui-focus-ring"
                  >
                    <Radio className="size-3.5 text-status-ok" strokeWidth={1.75} aria-hidden="true" />
                    <span>直播间</span>
                    <ArrowUpRight className="size-3.5 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 2. 站点数据概览 */}
      {config.showStats ? (
        <section aria-labelledby="about-stats-heading" className="space-y-2.5">
          <h2 id="about-stats-heading" className="sr-only">
            站点数据概览
          </h2>
          <div className={cn("grid grid-cols-2 gap-3", !previewMode && "sm:grid-cols-4")}>
            {statItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group ui-card-interactive p-3.5 flex flex-col justify-start gap-2 min-w-0 ui-focus-ring"
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary min-w-0 truncate">
                      <Icon className="size-3.5 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <ArrowUpRight
                      className="size-3.5 shrink-0 text-ink-muted opacity-60 group-hover:opacity-100 group-hover:text-accent transition-[opacity,color] duration-150"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-xl font-semibold tracking-tight text-ink tabular-nums">
                      {item.value}
                    </div>
                    {item.sub ? (
                      <p className="text-[11px] text-ink-muted tabular-nums truncate">
                        {item.sub}
                      </p>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>

          {stats.earliestStreamDate || stats.latestStreamDate ? (
            <p className="text-xs text-ink-muted tabular-nums">
              {stats.earliestStreamDate && stats.latestStreamDate
                ? stats.earliestStreamDate === stats.latestStreamDate
                  ? `归档场次日期：${stats.earliestStreamDate}`
                  : `归档时间跨度：${stats.earliestStreamDate} — ${stats.latestStreamDate}`
                : `归档场次日期：${stats.earliestStreamDate ?? stats.latestStreamDate}`}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* 3. 项目初衷与运行原则 */}
      <section
        aria-labelledby="about-principles-heading"
        className="border-t border-line pt-7 space-y-4"
      >
        <h2
          id="about-principles-heading"
          className="text-base sm:text-lg font-semibold ui-display-heading"
        >
          项目初衷与运行原则
        </h2>

        <AboutRichText
          text={config.introBody}
          directory={resolvedDirectory}
          paragraphClassName="text-sm sm:text-[15px] text-ink-secondary leading-relaxed"
        />

        {visiblePrinciples.length > 0 ? (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pt-1 text-sm text-ink">
            {visiblePrinciples.map((principle, index) => (
              <li key={`${index}-${principle}`} className="flex items-start gap-2 min-w-0">
                <Check
                  className="size-4 mt-0.5 shrink-0 text-accent"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="leading-snug break-words">{principle}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* 4. 致谢名单与反馈入口 */}
      <section
        aria-labelledby="about-entries-heading"
        className="border-t border-line pt-7 space-y-3"
      >
        <h2 id="about-entries-heading" className="sr-only">
          致谢与反馈入口
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {onNavigateTab ? (
            <button
              type="button"
              onClick={() => onNavigateTab("credits")}
              className="group ui-card-interactive p-4 flex flex-col justify-between gap-3 text-left min-w-0 cursor-pointer ui-focus-ring"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink group-hover:text-accent transition-colors">
                    <HeartHandshake className="size-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <span>致谢名单</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  查看录播员、切片同好、档案贡献者与开放数据来源鸣谢。
                </p>
              </div>
              <span className="text-xs font-medium text-ink-secondary group-hover:text-ink">
                查看致谢名单
              </span>
            </button>
          ) : (
            <Link
              to="/credits"
              className="group ui-card-interactive p-4 flex flex-col justify-between gap-3 min-w-0 ui-focus-ring"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink group-hover:text-accent transition-colors">
                    <HeartHandshake className="size-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                    <span>致谢名单</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  查看录播员、切片同好、档案贡献者与开放数据来源鸣谢。
                </p>
              </div>
              <span className="text-xs font-medium text-ink-secondary group-hover:text-ink">
                查看致谢名单
              </span>
            </Link>
          )}

          <div className="rounded-control border border-line bg-surface p-4 flex flex-col justify-between gap-3 min-w-0">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <MessageSquarePlus className="size-4 shrink-0 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                <span>反馈与协助</span>
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                发现漏场、失效链接或进度偏差，欢迎免登录提交反馈与补充。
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
                  <span className="tabular-nums">查看我的反馈记录 ({receiptCount})</span>
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-ink-muted">
          <span>了解常见使用问题、UP 主移除说明与合规声明</span>
          {onNavigateTab ? (
            <button
              type="button"
              onClick={() => onNavigateTab("faq")}
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink underline-offset-4 hover:underline cursor-pointer ui-focus-ring rounded-xs"
            >
              <span>前往常见问题与声明</span>
              <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : (
            <Link
              to="/faq"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink underline-offset-4 hover:underline ui-focus-ring rounded-xs"
            >
              <span>前往常见问题与声明</span>
              <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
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
}

export function CreditsOverviewView({
  data,
  loading = false,
  loadFailed = false,
  onRetry,
  directory,
}: CreditsOverviewViewProps) {
  const { config, trackedUps, contributors } = data;
  const resolvedDirectory = useMemo(
    () => directory ?? buildAboutMentionDirectory(data),
    [data, directory],
  );
  const visibleCredits = config.openDataCredits.filter(
    (item) => item.name.trim() || item.desc.trim(),
  );

  return (
    <div className="space-y-8 min-w-0">

      <header className="space-y-1.5">
        <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight ui-display-heading">
          致谢名单
        </h1>
        <p className="text-sm text-ink-muted">
          感谢录播员、切片同好、档案贡献者与开放数据服务对本站的支持。
        </p>
      </header>

      {/* 1. 录播员与切片同好 */}
      <section
        aria-labelledby="credits-tracked-ups-heading"
        className="border-t border-line pt-7 space-y-4"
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
          <AboutRichText
            text={config.creditsIntro}
            directory={resolvedDirectory}
            paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
          />
        </div>

        {loading ? (
          <AvatarGridSkeleton count={4} />
        ) : loadFailed ? (
          <div className="py-5 px-4 rounded-control border border-line bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
        ) : trackedUps.length === 0 ? (
          <p className="text-sm text-ink-muted py-1">录播员与切片同好名单整理中。</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {trackedUps.map((up) => (
              <BiliUserCard
                key={up.uid}
                user={{
                  name: up.name,
                  uid: up.uid,
                  avatarUrl: up.avatarUrl,
                  roleLabel: ROLE_LABEL[up.role],
                }}
                avatarSize="md"
              />
            ))}
          </div>
        )}
      </section>

      {/* 2. 贡献者与特别鸣谢 */}
      <section
        aria-labelledby="credits-contributors-heading"
        className="border-t border-line pt-7 space-y-4"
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
          <AboutRichText
            text={config.contributorsIntro}
            directory={resolvedDirectory}
            paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
          />
        </div>

        {loading ? (
          <AvatarGridSkeleton count={2} />
        ) : loadFailed ? (
          <p className="text-xs text-ink-muted">名单加载失败，可点击上方重试按钮刷新。</p>
        ) : contributors.length === 0 ? (
          <p className="text-sm text-ink-muted py-1">贡献者与特别鸣谢名单持续补充中。</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

      {/* 3. 开放数据来源鸣谢 */}
      <section
        aria-labelledby="credits-open-data-heading"
        className="border-t border-line pt-7 space-y-4"
      >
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visibleCredits.map((credit) => {
              const safe = credit.url ? sanitizeAboutLinkHref(credit.url) : null;
              if (safe && safe.external) {
                return (
                  <a
                    key={credit.id}
                    href={safe.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group ui-card-interactive p-3.5 space-y-1 block min-w-0 ui-focus-ring"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink group-hover:text-accent transition-colors truncate">
                        {credit.name || "未命名来源"}
                      </span>
                      <ArrowUpRight
                        className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                    {credit.desc.trim() ? (
                      <p className="text-xs text-ink-secondary leading-relaxed">
                        {credit.desc}
                      </p>
                    ) : null}
                  </a>
                );
              }

              if (safe && !safe.external) {
                return (
                  <Link
                    key={credit.id}
                    to={safe.href}
                    className="group ui-card-interactive p-3.5 space-y-1 block min-w-0 ui-focus-ring"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink group-hover:text-accent transition-colors truncate">
                        {credit.name || "未命名来源"}
                      </span>
                      <ArrowRight
                        className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                    {credit.desc.trim() ? (
                      <p className="text-xs text-ink-secondary leading-relaxed">
                        {credit.desc}
                      </p>
                    ) : null}
                  </Link>
                );
              }

              return (
                <div
                  key={credit.id}
                  className="rounded-control border border-line bg-surface p-3.5 space-y-1 min-w-0"
                >
                  <div className="text-sm font-medium text-ink truncate">
                    {credit.name || "未命名来源"}
                  </div>
                  {credit.desc.trim() ? (
                    <p className="text-xs text-ink-secondary leading-relaxed">
                      {credit.desc}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {config.openDataFootnote.trim() ? (
          <AboutRichText
            text={config.openDataFootnote}
            directory={resolvedDirectory}
            paragraphClassName="text-xs text-ink-muted leading-relaxed pt-1"
          />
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

  return (
    <div className="space-y-8 min-w-0">

      <header className="space-y-1.5">
        <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight ui-display-heading">
          常见问题与声明
        </h1>
        {config.faqIntro.trim() ? (
          <AboutRichText
            text={config.faqIntro}
            directory={resolvedDirectory}
            paragraphClassName="text-sm text-ink-muted"
          />
        ) : null}
      </header>

      {/* 1. 常见问题手风琴 */}
      <section aria-labelledby="faq-list-heading" className="border-t border-line pt-7 space-y-4">
        <div className="flex items-center gap-2">
          <CircleHelp className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <h2 id="faq-list-heading" className="text-base sm:text-lg font-semibold ui-display-heading">
            常见问题
          </h2>
        </div>

        {visibleFaqs.length === 0 ? (
          <p className="text-sm text-ink-muted py-1">暂无常见问题条目。</p>
        ) : (
          <div className="rounded-card border border-line bg-surface divide-y divide-line">
            {visibleFaqs.map((faq, index) => {
              const isOpen = openIds.includes(faq.id);
              const buttonId = `${idPrefix}-faq-btn-${index}`;
              const panelId = `${idPrefix}-faq-panel-${index}`;
              return (
                <div key={faq.id}>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleFaq(faq.id)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-surface-elevated/60 transition-colors duration-150 cursor-pointer ui-focus-ring"
                  >
                    <span className="text-sm font-medium text-ink leading-snug">
                      {faq.question.trim() || "未填写问题"}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-ink-muted transition-transform duration-150 motion-reduce:transition-none",
                        isOpen && "rotate-180",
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
                      className="px-4 pb-4 pt-0.5"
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

      {/* 2. UP 主意愿与移除说明 */}
      <section aria-labelledby="faq-optout-heading" className="border-t border-line pt-7 space-y-4">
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

        <div className="rounded-card border border-line bg-surface divide-y divide-line">
          <div className="p-4 space-y-1">
            <p className="text-sm font-medium text-ink">
              {config.optOutHideTitle.trim() || "仅隐藏致谢展示"}
            </p>
            <AboutRichText
              text={config.optOutHideDesc}
              directory={resolvedDirectory}
              paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
            />
          </div>
          <div className="p-4 space-y-1">
            <p className="text-sm font-medium text-ink">
              {config.optOutRemoveTitle.trim() || "彻底移除链接并停止再次收录"}
            </p>
            <AboutRichText
              text={config.optOutRemoveDesc}
              directory={resolvedDirectory}
              paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {safeRepo ? (
            safeRepo.external ? (
              <Button asChild variant="outline" size="sm">
                <a href={safeRepo.href} target="_blank" rel="noopener noreferrer">
                  <span>前往开源仓库</span>
                  <ArrowUpRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </a>
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link to={safeRepo.href}>
                  <span>前往开源仓库</span>
                  <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </Button>
            )
          ) : null}

          <Button type="button" variant="outline" size="sm" onClick={handleFeedback}>
            <MessageSquarePlus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>提交移除或反馈</span>
          </Button>
        </div>
      </section>

      {/* 3. 合规声明与开源信息 */}
      <section aria-labelledby="faq-compliance-heading" className="border-t border-line pt-7 space-y-3">
        <div className="flex items-center gap-2">
          <Scale className="size-4 text-ink-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <h2 id="faq-compliance-heading" className="text-base sm:text-lg font-semibold ui-display-heading">
            合规声明与开源信息
          </h2>
        </div>

        <AboutRichText
          text={config.disclaimer}
          directory={resolvedDirectory}
          paragraphClassName="text-xs sm:text-sm text-ink-secondary leading-relaxed"
        />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted pt-0.5">
          <span>开源协议：{config.license.trim() || site.license}</span>
          <span aria-hidden="true">·</span>
          <span>记录时区：{site.timezone}</span>
        </div>
      </section>
    </div>
  );
}
