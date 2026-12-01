import { Skeleton } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

const WATCHLIST_TITLE_WIDTHS = [
  "w-3/5 max-w-[260px]",
  "w-2/3 max-w-[300px]",
  "w-1/2 max-w-[220px]",
] as const;

const STREAM_TITLE_WIDTHS = [
  "w-3/4 max-w-[420px]",
  "w-2/3 max-w-[360px]",
  "w-4/5 max-w-[460px]",
] as const;

export interface WatchlistRowSkeletonProps {
  count?: number;
  className?: string;
}

function WatchlistRowSkeletonItem({
  index,
  className,
}: {
  index: number;
  className?: string;
}) {
  const titleWidth =
    WATCHLIST_TITLE_WIDTHS[index % WATCHLIST_TITLE_WIDTHS.length];

  return (
    <div
      aria-hidden="true"
      className={cn("px-4 py-3.5 sm:px-5 sm:py-4", className)}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5 min-w-0">
        {/* 范围胶囊占位：与 WatchlistRow min-w-[4.25rem] 高度 1:1 对齐 */}
        <Skeleton className="h-6 w-[4.5rem] shrink-0 rounded-control" />

        {/* 标题 + UP 主胶囊与日期元数据 */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 min-w-0">
            <Skeleton className={cn("h-5", titleWidth)} />
            <Skeleton className="h-5 w-16 shrink-0 rounded-pill" />
          </div>
          <Skeleton className="h-4 w-44 max-w-full" />
        </div>

        {/* 右侧按钮占位：与 RecordingJumpButton size="sm" (h-7, sm:min-w-[120px]) 1:1 对齐 */}
        <div className="flex items-center sm:justify-end gap-2 shrink-0">
          <Skeleton className="h-7 w-[120px] rounded-md" />
        </div>
      </div>
    </div>
  );
}

export function WatchlistRowSkeleton({
  count = 1,
  className,
}: WatchlistRowSkeletonProps) {
  const safeCount = Math.max(1, Math.floor(count));

  if (safeCount === 1) {
    return <WatchlistRowSkeletonItem index={0} className={className} />;
  }

  return (
    <>
      {Array.from({ length: safeCount }).map((_, idx) => (
        <WatchlistRowSkeletonItem
          key={idx}
          index={idx}
          className={className}
        />
      ))}
    </>
  );
}

export interface StreamRowSkeletonProps {
  count?: number;
  className?: string;
}

function StreamRowSkeletonItem({
  index,
  className,
}: {
  index: number;
  className?: string;
}) {
  const titleWidth = STREAM_TITLE_WIDTHS[index % STREAM_TITLE_WIDTHS.length];

  return (
    <div
      aria-hidden="true"
      className={cn(
        "p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-3 min-w-0",
        className,
      )}
    >
      {/* 左侧日期与时刻 */}
      <div className="flex sm:flex-col items-baseline sm:items-start gap-2 sm:gap-1 sm:w-28 shrink-0">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-4 w-16" />
      </div>

      {/* 中间标题与关联作品/快捷标签胶囊 */}
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className={cn("h-5", titleWidth)} />
        <div className="flex flex-wrap items-center gap-1.5">
          <Skeleton className="h-[22px] w-20 rounded-pill" />
          <Skeleton className="h-[22px] w-14 rounded-pill" />
        </div>
      </div>

      {/* 右侧录播统计与详情按钮 */}
      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-7 w-12 rounded-md" />
      </div>
    </div>
  );
}

export function StreamRowSkeleton({
  count = 1,
  className,
}: StreamRowSkeletonProps) {
  const safeCount = Math.max(1, Math.floor(count));

  if (safeCount === 1) {
    return <StreamRowSkeletonItem index={0} className={className} />;
  }

  return (
    <>
      {Array.from({ length: safeCount }).map((_, idx) => (
        <StreamRowSkeletonItem key={idx} index={idx} className={className} />
      ))}
    </>
  );
}
