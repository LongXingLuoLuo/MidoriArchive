import type { ReactNode } from "react";
import { Clock, ExternalLink } from "lucide-react";
import { formatSeconds } from "@/shared/bilibili";
import { safeBuildBilibiliVideoUrl } from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { BiliUserChip } from "./BiliUser";
import { CoverBadge } from "./CoverBadge";

const CLIP_ROW_TITLE_WIDTHS = [
  "w-4/5 max-w-[420px]",
  "w-2/3 max-w-[340px]",
  "w-3/4 max-w-[380px]",
] as const;

export interface ClipCardData {
  id: string;
  bvid: string;
  title: string;
  uploaderName: string;
  uploaderUid?: string | null;
  coverUrl: string | null;
  durationSec: number | null;
  pubDate?: string | null;
}

export interface ClipCardProps {
  clip: ClipCardData;
  density?: "default" | "compact";
  showPubDate?: boolean;
  className?: string;
}

export function ClipCard({
  clip,
  density = "default",
  showPubDate = true,
  className,
}: ClipCardProps) {
  const isCompact = density === "compact";
  const hasDuration = clip.durationSec !== null && clip.durationSec > 0;

  return (
    <a
      href={safeBuildBilibiliVideoUrl(clip.bvid)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "group block min-w-0 rounded-control ui-focus-ring",
        className,
      )}
    >
      <CoverMedia
        coverUrl={clip.coverUrl}
        sizePreset="card"
        title={clip.title}
        badge={
          hasDuration ? (
            <CoverBadge mono>{formatSeconds(clip.durationSec!)}</CoverBadge>
          ) : null
        }
        className="transition-[border-color] duration-150 group-hover:border-line-strong"
      />
      <div
        className={cn(
          "min-w-0",
          isCompact ? "pt-1.5 space-y-0.5" : "pt-2 space-y-1",
        )}
      >
        <h3
          className={cn(
            "font-medium leading-snug text-ink line-clamp-2 transition-colors duration-150 group-hover:text-accent",
            isCompact ? "text-xs" : "text-sm",
          )}
        >
          {clip.title}
        </h3>
        <p className="text-xs text-ink-muted truncate tabular-nums">
          {clip.uploaderName}
          {showPubDate && clip.pubDate ? ` · ${clip.pubDate.slice(0, 10)}` : ""}
        </p>
      </div>
    </a>
  );
}

export interface ClipCardSkeletonProps {
  density?: "default" | "compact";
  className?: string;
}

export function ClipCardSkeleton({
  density = "default",
  className,
}: ClipCardSkeletonProps) {
  const isCompact = density === "compact";
  return (
    <div className={cn("min-w-0", isCompact ? "space-y-1.5" : "space-y-2", className)}>
      <Skeleton className="w-full aspect-video rounded-control" />
      <div className={cn(isCompact ? "space-y-1" : "space-y-1.5")}>
        <Skeleton className={cn(isCompact ? "h-3.5 w-4/5" : "h-4 w-4/5")} />
        <Skeleton className="h-3 w-1/2" />
      </div>
    </div>
  );
}

export interface ClipRowProps {
  clip: ClipCardData;
  density?: "default" | "compact";
  showPubDate?: boolean;
  showThumb?: boolean;
  trailing?: ReactNode;
  className?: string;
}

export function ClipRow({
  clip,
  density = "default",
  showPubDate = true,
  showThumb = true,
  trailing,
  className,
}: ClipRowProps) {
  const isCompact = density === "compact";
  const hasDuration = clip.durationSec !== null && clip.durationSec > 0;

  return (
    <div
      className={cn(
        "relative group/clip-row flex items-center min-w-0 transition-colors duration-150 hover:bg-surface-elevated/65 active:bg-surface-elevated/90",
        isCompact ? "gap-2.5 px-3 py-2" : "gap-3.5 px-4 py-3",
        className,
      )}
    >
      <a
        href={safeBuildBilibiliVideoUrl(clip.bvid)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`前往 B 站观看切片：${clip.title}`}
        className="absolute inset-0 z-0 rounded-control ui-focus-ring focus-visible:-outline-offset-2"
      />

      {showThumb ? (
        <div
          className={cn(
            "shrink-0 pointer-events-none",
            isCompact ? "w-20 sm:w-24" : "w-28 sm:w-32",
          )}
        >
          <CoverMedia
            coverUrl={clip.coverUrl}
            sizePreset="thumb"
            sizes={isCompact ? "(min-width: 640px) 96px, 80px" : "(min-width: 640px) 128px, 112px"}
            title={clip.title}
            badge={
              hasDuration ? (
                <CoverBadge mono>{formatSeconds(clip.durationSec!)}</CoverBadge>
              ) : null
            }
            className="transition-[border-color] duration-150 group-hover/clip-row:border-line-strong"
          />
        </div>
      ) : null}

      <div
        className={cn(
          "min-w-0 flex-1",
          isCompact ? "space-y-1" : "space-y-1.5",
        )}
      >
        <h3
          className={cn(
            "font-medium leading-snug text-ink transition-colors duration-150 group-hover/clip-row:text-accent",
            isCompact ? "text-xs line-clamp-1" : "text-sm line-clamp-2",
          )}
        >
          {clip.title}
        </h3>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular-nums min-w-0">
          <BiliUserChip
            name={clip.uploaderName}
            uid={clip.uploaderUid}
            variant="pill"
            className="relative z-10"
          />

          {!showThumb && hasDuration ? (
            <span className="inline-flex items-center gap-1 shrink-0">
              <Clock
                className="size-3 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{formatSeconds(clip.durationSec!)}</span>
            </span>
          ) : null}

          {showPubDate && clip.pubDate ? (
            <span className="shrink-0">{clip.pubDate.slice(0, 10)}</span>
          ) : null}
        </div>
      </div>

      {trailing !== undefined ? (
        trailing ? (
          <div className="relative z-10 shrink-0">{trailing}</div>
        ) : null
      ) : (
        <ExternalLink
          className="size-4 shrink-0 text-ink-muted transition-[color,transform] duration-150 group-hover/clip-row:text-ink group-hover/clip-row:translate-x-0.5 group-hover/clip-row:-translate-y-0.5 motion-reduce:transform-none"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export interface ClipRowSkeletonProps {
  density?: "default" | "compact";
  showThumb?: boolean;
  count?: number;
  className?: string;
}

function ClipRowSkeletonItem({
  index,
  density,
  showThumb,
  className,
}: {
  index: number;
  density: "default" | "compact";
  showThumb: boolean;
  className?: string;
}) {
  const isCompact = density === "compact";
  const titleWidth = CLIP_ROW_TITLE_WIDTHS[index % CLIP_ROW_TITLE_WIDTHS.length];

  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex items-center min-w-0",
        isCompact ? "gap-2.5 px-3 py-2" : "gap-3.5 px-4 py-3",
        className,
      )}
    >
      {showThumb ? (
        <Skeleton
          className={cn(
            "shrink-0 aspect-video rounded-control",
            isCompact ? "w-20 sm:w-24" : "w-28 sm:w-32",
          )}
        />
      ) : null}

      <div
        className={cn(
          "min-w-0 flex-1",
          isCompact ? "space-y-1" : "space-y-1.5",
        )}
      >
        <Skeleton className={cn(isCompact ? "h-4" : "h-5", titleWidth)} />
        <div className="flex items-center gap-2 min-w-0">
          <Skeleton className="h-[22px] w-24 max-w-[55%] rounded-control" />
          {!showThumb ? (
            <Skeleton className="h-3.5 w-12 shrink-0" />
          ) : null}
          <Skeleton className="h-3.5 w-20 shrink-0" />
        </div>
      </div>

      <Skeleton className="size-4 shrink-0 rounded-sm" />
    </div>
  );
}

export function ClipRowSkeleton({
  density = "default",
  showThumb = true,
  count = 1,
  className,
}: ClipRowSkeletonProps) {
  const safeCount = Math.max(1, Math.floor(count));

  if (safeCount === 1) {
    return (
      <ClipRowSkeletonItem
        index={0}
        density={density}
        showThumb={showThumb}
        className={className}
      />
    );
  }

  return (
    <>
      {Array.from({ length: safeCount }).map((_, idx) => (
        <ClipRowSkeletonItem
          key={idx}
          index={idx}
          density={density}
          showThumb={showThumb}
          className={className}
        />
      ))}
    </>
  );
}
