import { formatSeconds } from "@/shared/bilibili";
import { safeBuildBilibiliVideoUrl } from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { CoverBadge } from "./CoverBadge";

export interface ClipCardData {
  id: string;
  bvid: string;
  title: string;
  uploaderName: string;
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
