import type { ReactNode } from "react";
import { Check, ChevronRight, Pause, Play, VideoOff } from "lucide-react";
import { Link } from "react-router";
import type { WorkCategory, WorkStatus } from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { CoverBadge } from "./CoverBadge";

const CATEGORY_SHORT_LABEL: Record<WorkCategory, string> = {
  game: "游戏",
  movie: "电影",
  series: "剧集",
  anime: "番剧",
  other: "其他",
};

export interface WorkCardData {
  id: string;
  slug: string;
  title: string;
  category: WorkCategory;
  coverUrl: string | null;
  posterUrl: string | null;
  status: WorkStatus;
  currentEpisode: number | null;
  totalEpisodes: number | null;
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
}

function renderWorkCoverBadge(work: WorkCardData): ReactNode {
  if (work.status === "in_progress" || work.status === "paused") {
    let label = work.status === "in_progress" ? "正在看" : "断章中";
    if (
      work.currentEpisode !== null &&
      work.totalEpisodes !== null &&
      work.totalEpisodes > 0
    ) {
      label += ` · ${work.currentEpisode}/${work.totalEpisodes}`;
    } else if (work.currentEpisode !== null) {
      label += ` · 第 ${work.currentEpisode} 集`;
    }
    const hasActiveVideo = work.activeVideoStreamCount > 0;
    const icon = work.status === "paused" ? (
      <Pause className="size-3 shrink-0 opacity-85" strokeWidth={2} aria-hidden="true" />
    ) : hasActiveVideo ? (
      <Play className="size-3 shrink-0 text-status-ok fill-current" strokeWidth={2} aria-hidden="true" />
    ) : (
      <Play className="size-3 shrink-0 opacity-80" strokeWidth={2} aria-hidden="true" />
    );
    return <CoverBadge tone={work.status === "in_progress" && hasActiveVideo ? "live" : "muted"} icon={icon}>{label}</CoverBadge>;
  }

  if (work.status === "completed") {
    return <CoverBadge tone="default" icon={<Check className="size-3 shrink-0" strokeWidth={2.25} aria-hidden="true" />}>已看完</CoverBadge>;
  }

  return null;
}

function resolveWorkProgressPercent(work: WorkCardData): number | null {
  if (
    work.activeVideoStreamCount <= 0 ||
    work.totalEpisodes === null ||
    work.totalEpisodes <= 0
  ) {
    return null;
  }

  if (work.status === "completed") {
    return 100;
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
}: WorkCardProps) {
  const categoryLabel = CATEGORY_SHORT_LABEL[work.category];
  const isMissingRecording = work.activeVideoStreamCount === 0;
  const coverBadge = renderWorkCoverBadge(work);
  const progressPercent = resolveWorkProgressPercent(work);

  const metaParts = [
    categoryLabel,
    work.streamCount > 0 ? `${work.streamCount} 场` : null,
  ].filter(Boolean);

  return (
    <Link
      to={`/works/${encodeURIComponent(work.slug)}`}
      className={cn(
        "group block min-w-0 rounded-control ui-focus-ring",
        className,
      )}
    >
      <CoverMedia
        coverUrl={work.coverUrl}
        posterUrl={work.posterUrl}
        title={work.title}
        fallbackLabel={categoryLabel}
        badge={coverBadge}
        topRightBadge={
          isMissingRecording ? (
            <CoverBadge
              tone="warn"
              icon={<VideoOff className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
            >
              暂缺录播
            </CoverBadge>
          ) : null
        }
        progressPercent={progressPercent}
        priority={priority}
        className="transition-[border-color] duration-150 group-hover:border-line-strong"
      />
      <div className="pt-2.5 space-y-1 min-w-0">
        <h2 className="text-sm sm:text-[15px] font-semibold leading-snug text-ink line-clamp-2 transition-colors duration-150 group-hover:text-accent">
          {work.title}
        </h2>
        <p className="text-xs text-ink-secondary truncate tabular-nums">
          {metaParts.join(" · ")}
        </p>
      </div>
    </Link>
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
    <div className={cn("min-w-0 space-y-2.5", className)}>
      <Skeleton className="w-full aspect-video rounded-control" />
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-3.5 w-3/5" />
      </div>
    </div>
  );
}
