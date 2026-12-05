import type { ReactNode } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Pause,
  Play,
  Repeat,
  VideoOff,
} from "lucide-react";
import { Link } from "react-router";
import { getWorkStatusLabel } from "@/config/site.config";
import {
  isGameCategory,
  type WorkCategory,
  type WorkStatus,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { CoverBadge } from "./CoverBadge";
import { FavoriteWorkButton } from "./FavoriteWorkButton";

const CATEGORY_SHORT_LABEL: Record<WorkCategory, string> = {
  game: "游戏",
  movie: "电影",
  series: "剧集",
  anime: "番剧",
  video_series: "视频系列",
  other: "其他",
};

export interface WorkCardData {
  id: string;
  slug: string;
  title: string;
  category: WorkCategory;
  isCommentary?: boolean;
  coverUrl: string | null;
  posterUrl: string | null;
  status: WorkStatus;
  currentEpisode: number | null;
  totalEpisodes: number | null;
  progressSummary?: string | null;
  streamCount: number;
  activeVideoStreamCount: number;
}

export interface WorkCompactRowData {
  slug: string;
  title: string;
  coverUrl: string | null;
  posterUrl: string | null;
}

export interface WorkCardProps {
  work: WorkCardData;
  priority?: boolean;
  className?: string;
  onSelect?: (work: WorkCardData) => void;
  adminActions?: ReactNode;
}

const HOVER_REVEAL_DETAIL_CLASS =
  "ui-cover-meta-detail opacity-0 [@media(hover:hover)]:translate-y-0.5 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-focus-within:translate-y-0 transition-[opacity,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none";

function renderWorkBottomStatus(work: WorkCardData): ReactNode {
  const domain = isGameCategory(work.category) ? "game" : "watch";
  const statusLabel = getWorkStatusLabel(work.status, domain);
  const hasActiveVideo = work.activeVideoStreamCount > 0;

  switch (work.status) {
    case "in_progress":
      return (
        <span
          data-slot="work-card-status"
          data-status={work.status}
          title={statusLabel}
          aria-label={statusLabel}
          className={cn(
            "ui-cover-meta-status",
            hasActiveVideo
              ? "ui-cover-meta-status-live"
              : "ui-cover-meta-status-muted",
          )}
        >
          <Play
            className={cn(
              "size-4 shrink-0",
              hasActiveVideo
                ? "fill-current ui-cover-meta-icon-live"
                : "opacity-80",
            )}
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="sr-only">{statusLabel}</span>
        </span>
      );

    case "recurring":
      return (
        <span
          data-slot="work-card-status"
          data-status={work.status}
          title={statusLabel}
          aria-label={statusLabel}
          className={cn(
            "ui-cover-meta-status",
            hasActiveVideo
              ? "ui-cover-meta-status-recurring"
              : "ui-cover-meta-status-muted",
          )}
        >
          <Repeat
            className={cn(
              "size-4 shrink-0",
              hasActiveVideo ? "ui-cover-meta-icon-recurring" : "opacity-80",
            )}
            strokeWidth={2.25}
            aria-hidden="true"
          />
          <span className="sr-only">{statusLabel}</span>
        </span>
      );

    case "paused":
      return (
        <span
          data-slot="work-card-status"
          data-status={work.status}
          title={statusLabel}
          aria-label={statusLabel}
          className="ui-cover-meta-status ui-cover-meta-status-paused"
        >
          <Pause
            className="size-4 shrink-0 fill-current ui-cover-meta-icon-paused"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="sr-only">{statusLabel}</span>
        </span>
      );

    case "completed":
      return (
        <span
          data-slot="work-card-status"
          data-status={work.status}
          title={statusLabel}
          aria-label={statusLabel}
          className="ui-cover-meta-status ui-cover-meta-status-completed"
        >
          <CheckCircle2
            className="size-4 shrink-0"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="sr-only">{statusLabel}</span>
        </span>
      );
  }
}

function renderWorkBottomDetail(work: WorkCardData): ReactNode {
  const isGame = isGameCategory(work.category);
  const categoryLabel = !isGame && work.isCommentary
    ? `${CATEGORY_SHORT_LABEL[work.category]} · 解说`
    : CATEGORY_SHORT_LABEL[work.category];

  if (
    !isGame &&
    (work.status === "in_progress" || work.status === "paused") &&
    work.currentEpisode !== null
  ) {
    const episodeText =
      work.totalEpisodes !== null && work.totalEpisodes > 0
        ? `${work.currentEpisode}/${work.totalEpisodes}`
        : `第 ${work.currentEpisode} 集`;

    return (
      <span
        data-slot="work-card-detail"
        className="ui-cover-meta-detail tabular-nums"
      >
        {episodeText}
      </span>
    );
  }

  if (isGame) {
    return (
      <span
        data-slot="work-card-detail"
        className={HOVER_REVEAL_DETAIL_CLASS}
      >
        <span>查看详情</span>
        <ChevronRight
          className="size-3 shrink-0"
          strokeWidth={2}
          aria-hidden="true"
        />
      </span>
    );
  }

  if (
    work.status === "completed" &&
    work.totalEpisodes !== null &&
    work.totalEpisodes > 0
  ) {
    return (
      <span
        data-slot="work-card-detail"
        className={cn(HOVER_REVEAL_DETAIL_CLASS, "tabular-nums")}
      >
        {`${categoryLabel} · 全 ${work.totalEpisodes} 集`}
      </span>
    );
  }

  return (
    <span data-slot="work-card-detail" className={HOVER_REVEAL_DETAIL_CLASS}>
      {categoryLabel}
    </span>
  );
}

function renderWorkBottomBar(work: WorkCardData): ReactNode {
  return (
    <>
      {renderWorkBottomStatus(work)}
      {renderWorkBottomDetail(work)}
    </>
  );
}

function resolveWorkProgressPercent(work: WorkCardData): number | null {
  if (isGameCategory(work.category)) {
    return null;
  }

  if (work.status !== "in_progress" && work.status !== "paused") {
    return null;
  }

  if (
    work.activeVideoStreamCount <= 0 ||
    work.totalEpisodes === null ||
    work.totalEpisodes <= 0
  ) {
    return null;
  }

  if (work.currentEpisode !== null && work.currentEpisode > 0) {
    return Math.min(
      100,
      Math.round((work.currentEpisode / work.totalEpisodes) * 100),
    );
  }

  return null;
}

export function WorkCard({
  work,
  priority = false,
  className,
  onSelect,
  adminActions,
}: WorkCardProps) {
  const isGame = isGameCategory(work.category);
  const categoryLabel = CATEGORY_SHORT_LABEL[work.category];
  const missingRecordingBadge = work.activeVideoStreamCount === 0 ? (
    <CoverBadge tone="warn" icon={<VideoOff className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />}>
      暂缺录播
    </CoverBadge>
  ) : null;
  const commentaryBadge = !isGame && work.isCommentary ? <CoverBadge tone="default">解说</CoverBadge> : null;
  const bottomBar = renderWorkBottomBar(work);
  const progressPercent = resolveWorkProgressPercent(work);
  const gameProgressSummary = isGame
    ? work.progressSummary?.trim() || null
    : null;

  const linkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onSelect || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onSelect(work);
  };
  const cover = (
    <div className="relative">
      <CoverMedia
        coverUrl={work.coverUrl}
        posterUrl={work.posterUrl}
        title={work.title}
        fallbackLabel={categoryLabel}
        bottomBar={bottomBar}
        topLeftBadge={missingRecordingBadge && commentaryBadge ? (
          <div className="flex flex-wrap items-center gap-1">
            {missingRecordingBadge}
            {commentaryBadge}
          </div>
        ) : (missingRecordingBadge ?? commentaryBadge)}
        progressPercent={progressPercent}
        progressRevealOnHover
        progressTone={work.status === "paused" ? "muted" : "ok"}
        priority={priority}
        hoverZoom
        className="border-line/90 shadow-card transition-[border-color,box-shadow] duration-200 group-hover:border-accent/60 group-hover:shadow-popover group-focus-within:border-accent/60 group-focus-within:shadow-popover"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-control ring-1 ring-inset ring-accent/0 transition-[box-shadow] duration-200 group-hover:ring-accent/20 group-focus-within:ring-accent/20"
      />
      <FavoriteWorkButton
        workId={work.id}
        title={work.title}
        variant="overlay"
      />
    </div>
  );

  return (
    <div
      className={cn("group relative min-w-0 rounded-control ui-press-card", className)}
    >
      {cover}
      <div className="pt-2.5 space-y-0.5 min-w-0">
        <h2 className="text-[13.5px] sm:text-sm font-semibold tracking-[-0.01em] leading-snug text-ink line-clamp-2 transition-colors duration-150 group-hover:text-accent">
          <Link
            to={`/works/${encodeURIComponent(work.slug)}`}
            onClick={linkClick}
            className="rounded-control ui-focus-ring after:content-[''] after:absolute after:inset-0 after:z-0"
          >
            {work.title}
          </Link>
        </h2>
        {gameProgressSummary && (
          <p
            title={gameProgressSummary}
            className="text-xs text-ink-muted truncate"
          >
            {gameProgressSummary}
          </p>
        )}
      </div>
      {adminActions && (
        <div className="relative z-10 mt-2 flex flex-wrap items-center gap-1">
          {adminActions}
        </div>
      )}
    </div>
  );
}

export interface WorkCompactRowProps {
  work: WorkCompactRowData;
  subtitle?: string | null;
  to?: string;
  onNavigate?: () => void;
  trailing?: ReactNode;
  thumbWidthClass?: string;
  className?: string;
}

export function WorkCompactRow({
  work,
  subtitle,
  to,
  onNavigate,
  trailing,
  thumbWidthClass = "w-24 sm:w-28",
  className,
}: WorkCompactRowProps) {
  const isInteractive = Boolean(to);

  const trailingNode =
    trailing !== undefined ? (
      trailing ? (
        <div className="shrink-0">{trailing}</div>
      ) : null
    ) : isInteractive ? (
      <ChevronRight
        className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors duration-150"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    ) : null;

  const content = (
    <>
      <div className={cn("shrink-0", thumbWidthClass)}>
        <CoverMedia
          coverUrl={work.coverUrl}
          sizePreset="thumb"
          posterUrl={work.posterUrl}
          title={work.title}
          className={cn(
            isInteractive &&
              "transition-[border-color] duration-150 group-hover:border-line-strong",
          )}
        />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <p
          className={cn(
            "text-sm font-medium text-ink truncate",
            isInteractive &&
              "group-hover:text-accent transition-colors duration-150",
          )}
        >
          {work.title}
        </p>
        {subtitle ? (
          <p className="text-xs text-ink-secondary truncate tabular-nums">
            {subtitle}
          </p>
        ) : null}
      </div>
      {trailingNode}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        onClick={onNavigate}
        className={cn(
          "group py-2.5 flex items-center gap-3 min-w-0 hover:bg-surface-elevated/50 transition-colors duration-150 ui-focus-ring",
          className,
        )}
      >
        {content}
      </Link>
    );
  }

  return (
    <div className={cn("py-2.5 flex items-center gap-3 min-w-0", className)}>
      {content}
    </div>
  );
}

export interface WorkCardSkeletonProps {
  className?: string;
}

export function WorkCardSkeleton({ className }: WorkCardSkeletonProps) {
  return (
    <div className={cn("min-w-0 space-y-2", className)}>
      <Skeleton className="w-full aspect-video rounded-control" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  );
}
