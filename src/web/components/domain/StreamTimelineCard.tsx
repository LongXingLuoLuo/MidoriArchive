import type { ReactNode } from "react";
import { AlertTriangle, Gamepad2, Radio, Tv, VideoOff } from "lucide-react";
import { Link } from "react-router";
import {
  isGameCategory,
  type PublicStreamSummaryDto,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Badge, Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { CoverBadge } from "./CoverBadge";

export interface StreamTimelineCardProps {
  stream: PublicStreamSummaryDto;
  onOpenDetail: (id: string) => void;
  priority?: boolean;
  headerAction?: ReactNode;
  className?: string;
}

export interface StreamTimelineCardSkeletonProps {
  count?: number;
  className?: string;
}

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const SKELETON_TITLE_WIDTHS = ["w-4/5", "w-3/4", "w-2/3"] as const;

function formatCompactDateParts(
  streamDate: string,
  startTime: string | null,
): { dateLabel: string; timeLabel: string | null } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(streamDate);
  if (!match) {
    return { dateLabel: streamDate, timeLabel: startTime };
  }
  const [, y, m, d] = match;
  const dow = new Date(
    Date.UTC(Number(y), Number(m) - 1, Number(d)),
  ).getUTCDay();
  return {
    dateLabel: `${m}-${d} ${WEEKDAY_LABELS[dow] ?? ""}`.trim(),
    timeLabel: startTime,
  };
}

function formatMonthDayShort(streamDate: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(streamDate);
  if (!match) return streamDate;
  return `${match[1]}/${match[2]}`;
}

function formatCompactDuration(durationSec: number | null): string | null {
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  const totalMinutes = Math.round(durationSec / 60);
  if (totalMinutes < 1) return "<1m";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

/**
 * 封面优先级（作品封面优先）：
 * 1. 首个带横版 coverUrl 的关联作品（同作品 posterUrl 与 firstVideoCoverUrl 兜底）
 * 2. 首个带竖版 posterUrl 的关联作品（交由 CoverMedia 虚化铺底居中展示）
 * 3. stream.firstVideoCoverUrl（录播封面）
 * 4. 全无图时返回 null，交由极简排版占位块渲染
 */
function resolveStreamCover(stream: PublicStreamSummaryDto): {
  coverUrl: string | null;
  posterUrl: string | null;
} {
  const videoCover = stream.firstVideoCoverUrl?.trim() || null;

  const workWithLandscape = stream.works.find(
    (w) => Boolean(w.coverUrl?.trim()),
  );
  if (workWithLandscape) {
    return {
      coverUrl: workWithLandscape.coverUrl!.trim(),
      posterUrl: workWithLandscape.posterUrl?.trim() || videoCover,
    };
  }

  const workWithPoster = stream.works.find(
    (w) => Boolean(w.posterUrl?.trim()),
  );
  if (workWithPoster) {
    return {
      coverUrl: null,
      posterUrl: workWithPoster.posterUrl!.trim(),
    };
  }

  if (videoCover) {
    return {
      coverUrl: videoCover,
      posterUrl: null,
    };
  }

  return { coverUrl: null, posterUrl: null };
}

export function StreamTimelineCard({
  stream,
  onOpenDetail,
  priority = false,
  headerAction,
  className,
}: StreamTimelineCardProps) {
  const { dateLabel, timeLabel } = formatCompactDateParts(
    stream.streamDate,
    stream.startTime,
  );
  const compactDuration = formatCompactDuration(stream.durationSec);
  const { coverUrl, posterUrl } = resolveStreamCover(stream);
  const hasAnyArtwork = Boolean(coverUrl || posterUrl);

  const isMissingRecording = stream.activeVideoCount === 0;
  const isIncompleteRecording =
    stream.activeVideoCount > 0 && stream.allActiveVideosIncomplete;
  const topLeftBadge = isMissingRecording ? (
    <CoverBadge
      tone="warn"
      icon={
        <VideoOff
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      }
    >
      暂缺录播
    </CoverBadge>
  ) : isIncompleteRecording ? (
    <CoverBadge
      tone="warn"
      icon={
        <AlertTriangle
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      }
    >
      录播不全
    </CoverBadge>
  ) : null;

  const durationBadge = compactDuration ? (
    <CoverBadge mono>{compactDuration}</CoverBadge>
  ) : null;

  // 右上微计数去重：单录播默认静默，暂缺录播已由封面角标承载，不重复复读
  const metaCountParts: string[] = [];
  if (stream.activeVideoCount >= 2) {
    metaCountParts.push(`${stream.activeVideoCount} 录播`);
  }
  if (stream.clipCount > 0) {
    metaCountParts.push(`${stream.clipCount} 切片`);
  }
  const metaCountText = metaCountParts.join(" · ");

  const hasBottomChips =
    stream.works.length > 0 || stream.quickTags.length > 0;

  return (
    <article
      data-slot="stream-timeline-card"
      className={cn(
        "relative group overflow-hidden rounded-card border border-line bg-surface p-3 sm:p-3.5 transition-[border-color,background-color,box-shadow] duration-150 hover:border-line-strong hover:bg-surface-elevated/45 hover:shadow-card ui-press-card min-w-0",
        className,
      )}
    >
      {/* 悬停/聚焦左侧细微强调边条 */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      />
      <div className="flex items-start gap-3 sm:gap-4 min-w-0">
        {/* 左侧 16:9 封面区 */}
        <div className="shrink-0 w-28 sm:w-40 md:w-44 pointer-events-none">
          {hasAnyArtwork ? (
            <CoverMedia
              sizePreset="thumb"
              sizes="(min-width: 768px) 176px, (min-width: 640px) 160px, 112px"
              framed
              priority={priority}
              coverUrl={coverUrl}
              posterUrl={posterUrl}
              title={stream.title}
              topLeftBadge={topLeftBadge}
              badge={durationBadge}
              className="transition-[border-color] duration-150 group-hover:border-line-strong"
            />
          ) : (
            <div className="relative w-full aspect-video overflow-hidden rounded-control border border-line bg-surface-muted select-none transition-[border-color] duration-150 group-hover:border-line-strong">
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center">
                <div className="inline-flex items-center gap-1 text-ink-secondary">
                  <Radio
                    className="size-3.5 shrink-0 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-sm sm:text-base font-semibold tracking-tight tabular-nums">
                    {formatMonthDayShort(stream.streamDate)}
                  </span>
                </div>
                {stream.quickTags[0] ? (
                  <span className="max-w-full truncate text-[11px] text-ink-muted">
                    {stream.quickTags[0]}
                  </span>
                ) : null}
              </div>

              {topLeftBadge ? (
                <div className="pointer-events-none absolute top-2 left-2 z-20 flex max-w-[calc(100%-1rem)]">
                  {topLeftBadge}
                </div>
              ) : null}

              {durationBadge ? (
                <div className="pointer-events-none absolute right-2 bottom-2 z-20">
                  {durationBadge}
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* 右侧正文区 */}
        <div className="min-w-0 flex-1 flex flex-col justify-between gap-2 self-stretch">
          <div className="space-y-1 min-w-0">
            {/* 顶行：等宽日期星期时刻 + 极简计数 + 可选操作槽 */}
            <div className="flex items-center justify-between gap-2 text-xs tabular-nums min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 truncate font-mono">
                <span className="font-medium text-ink-secondary shrink-0">
                  {dateLabel}
                </span>
                {timeLabel ? (
                  <>
                    <span aria-hidden="true" className="text-line-strong">
                      ·
                    </span>
                    <span className="text-ink-muted shrink-0">{timeLabel}</span>
                  </>
                ) : null}
              </div>
              {(metaCountText || headerAction) ? (
                <div className="flex items-center gap-2 shrink-0">
                  {metaCountText ? (
                    <span className="text-ink-muted font-medium">
                      {metaCountText}
                    </span>
                  ) : null}
                  {headerAction ? (
                    <div className="relative z-10 shrink-0">
                      {headerAction}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* 主标题：第一视觉焦点 + 无障碍整卡点击热区 */}
            <h3 className="min-w-0">
              <button
                type="button"
                onClick={() => onOpenDetail(stream.id)}
                className="block w-full text-left text-sm sm:text-[15px] font-semibold leading-snug text-ink line-clamp-2 transition-colors duration-150 group-hover:text-accent cursor-pointer rounded-control ui-focus-ring after:content-[''] after:absolute after:inset-0 after:z-0 after:rounded-card"
              >
                {stream.title}
              </button>
            </h3>
          </div>

          {/* 底行：关联作品芯片（独立跳转） + 低饱和快捷标签 */}
          {hasBottomChips && (
            <div className="relative z-10 flex flex-wrap items-center gap-1.5 min-w-0">
              {stream.works.map((work) => {
                const isGame = isGameCategory(work.category);
                const progressText = work.progressNote?.trim() || null;

                return (
                  <Link
                    key={work.id}
                    to={`/works/${encodeURIComponent(work.slug)}`}
                    title={
                      progressText
                        ? `${work.title} · ${progressText}`
                        : work.title
                    }
                    className="inline-flex items-center gap-1 max-w-[210px] sm:max-w-[260px] h-6 px-2 rounded-control border border-line bg-surface-muted/75 text-xs text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink transition-colors duration-150 ui-press ui-focus-ring"
                  >
                    {isGame ? (
                      <Gamepad2
                        className="size-3 shrink-0 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Tv
                        className="size-3 shrink-0 text-ink-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{work.title}</span>
                    {progressText ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-line-strong shrink-0 select-none"
                        >
                          ·
                        </span>
                        <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                          {progressText}
                        </span>
                      </>
                    ) : null}
                  </Link>
                );
              })}

              {stream.quickTags.map((tag) => (
                <Badge
                  key={tag}
                  variant="default"
                  className="h-6 px-2 py-0 text-[11px] font-normal"
                >
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function StreamTimelineCardSkeletonItem({
  index,
  className,
}: {
  index: number;
  className?: string;
}) {
  const titleWidth =
    SKELETON_TITLE_WIDTHS[index % SKELETON_TITLE_WIDTHS.length];

  return (
    <div
      aria-hidden="true"
      className={cn(
        "rounded-card border border-line bg-surface p-3 sm:p-3.5 min-w-0",
        className,
      )}
    >
      <div className="flex items-start gap-3 sm:gap-4 min-w-0">
        <Skeleton className="shrink-0 w-28 sm:w-40 md:w-44 aspect-video rounded-control" />

        <div className="min-w-0 flex-1 flex flex-col justify-between gap-2.5 py-0.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3.5 w-14" />
            </div>
            <Skeleton className={cn("h-4", titleWidth)} />
            <Skeleton className="h-4 w-1/2 hidden sm:block" />
          </div>

          <div className="flex items-center gap-1.5">
            <Skeleton className="h-6 w-28 rounded-control" />
            <Skeleton className="h-6 w-14 rounded-pill" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function StreamTimelineCardSkeleton({
  count = 1,
  className,
}: StreamTimelineCardSkeletonProps) {
  const safeCount = Math.max(1, Math.floor(count));

  if (safeCount === 1) {
    return <StreamTimelineCardSkeletonItem index={0} className={className} />;
  }

  return (
    <>
      {Array.from({ length: safeCount }).map((_, idx) => (
        <StreamTimelineCardSkeletonItem
          key={idx}
          index={idx}
          className={className}
        />
      ))}
    </>
  );
}
