import { useState } from "react";
import { AlertTriangle, ChevronDown, Pencil, User, VideoOff } from "lucide-react";
import type {
  PublicWorkStreamEntryDto,
  StreamVideoDto,
  VideoSourcePriorityItem,
} from "@/shared/types";
import type { VideoSourceSlot } from "@/shared/videoSources";
import {
  safeBuildBilibiliVideoUrl,
  type AnchorActionMeta,
} from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Popover,
  Button,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { BiliUserChip } from "./BiliUser";
import { CoverBadge } from "./CoverBadge";
import {
  formatCompactAnchorLabel,
  useWatchlistEntry,
  WatchlistSourcePanel,
} from "./watchlistShared";

export type RecordingCardLayout = "vertical" | "horizontal";

export interface RecordingCardProps {
  entry: PublicWorkStreamEntryDto;
  workId: string;
  layout?: RecordingCardLayout;
  orderNumber?: number;
  isGame?: boolean;
  videoSourcePriority?: readonly VideoSourcePriorityItem[];
  fallbackCoverUrl?: string | null;
  fallbackPosterUrl?: string | null;
  className?: string;
  onEditStream?: (streamId: string) => void;
}

export interface RecordingCardSkeletonProps {
  layout?: RecordingCardLayout;
  count?: number;
  className?: string;
}

const SKELETON_TITLE_WIDTHS = ["w-4/5", "w-2/3", "w-3/4"] as const;

function RecordingPartPills({
  slots,
  resolveAnchor,
  className,
}: {
  slots: readonly VideoSourceSlot[];
  resolveAnchor: (video: StreamVideoDto) => AnchorActionMeta;
  className?: string;
}) {
  return (
    <div
      aria-label="分段录播直跳"
      className={cn(
        "relative z-10 flex flex-wrap items-center gap-1.5 min-w-0",
        className,
      )}
    >
      {slots.map((slot) => {
        if (slot.kind === "missing" || slot.kind === "missing-range") {
          const label =
            slot.kind === "missing"
              ? `缺第 ${slot.partIndex} 段`
              : `缺第 ${slot.fromPart}–${slot.toPart} 段`;
          const key =
            slot.kind === "missing"
              ? `missing-${slot.partIndex}`
              : `missing-range-${slot.fromPart}-${slot.toPart}`;

          return (
            <span
              key={key}
              aria-label={label}
              className="inline-flex items-center rounded-control border border-dashed border-status-warn-border bg-status-warn-soft/60 px-2 py-0.5 text-[11px] leading-snug font-medium text-status-warn tabular-nums"
            >
              {label}
            </span>
          );
        }

        const { video } = slot;
        const partNumLabel =
          slot.partIndex != null ? `第 ${slot.partIndex} 段` : "分段";

        if (video.availability !== "active") {
          return (
            <a
              key={`video-${video.id}`}
              href={safeBuildBilibiliVideoUrl(video.bvid)}
              target="_blank"
              rel="noopener noreferrer"
              title={`${partNumLabel}（已失效）：${video.title}`}
              aria-label={`${partNumLabel} 已失效，查看原稿链接`}
              className="inline-flex items-center rounded-control border border-line bg-surface-muted/50 px-2 py-0.5 text-[11px] leading-snug text-ink-muted line-through hover:text-ink-secondary hover:border-line-strong tabular-nums transition-colors duration-150 ui-press ui-focus-ring"
            >
              {partNumLabel}
            </a>
          );
        }

        const action = resolveAnchor(video);
        const showAnchorSuffix = action.level === 2 || action.level === 3;
        const compactAnchor = showAnchorSuffix
          ? formatCompactAnchorLabel(action)
          : null;
        const fullLabel = showAnchorSuffix
          ? `${partNumLabel}（${action.label}）`
          : partNumLabel;

        return (
          <a
            key={`video-${video.id}`}
            href={action.href}
            target="_blank"
            rel="noopener noreferrer"
            title={`${fullLabel} — ${video.title}`}
            aria-label={`前往 B 站观看 ${fullLabel}`}
            className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted/65 hover:bg-accent-soft hover:border-line-accent hover:text-ink px-2 py-0.5 text-[11px] leading-snug font-medium text-ink-secondary tabular-nums transition-colors duration-150 ui-press ui-focus-ring"
          >
            <span>{partNumLabel}</span>
            {compactAnchor && (
              <>
                <span
                  aria-hidden="true"
                  className="text-line-strong select-none"
                >
                  ·
                </span>
                <span>{compactAnchor}</span>
              </>
            )}
          </a>
        );
      })}
    </div>
  );
}

export function RecordingCard({
  entry,
  workId,
  layout = "vertical",
  isGame = false,
  videoSourcePriority,
  fallbackCoverUrl,
  fallbackPosterUrl,
  className,
  onEditStream,
}: RecordingCardProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);

  const {
    activeGroups,
    brokenOnlyGroups,
    brokenOnlyVideos,
    selectedGroup,
    selectedVideo,
    selectGroup,
    resolveAnchorForVideo,
    primaryButtonAction,
    isMultipartSelected,
    showMultipartStrip,
    hasPlayableVideo,
    hasMultipleActiveSources,
    durationLabel,
    rangeLabel,
    coverUrl,
    isSelectedIncomplete,
    selectedIncompleteNote,
  } = useWatchlistEntry(entry, workId, isGame, videoSourcePriority);

  const resolvedCoverUrl = coverUrl ?? fallbackCoverUrl ?? null;
  const resolvedPosterUrl = fallbackPosterUrl ?? null;

  const singlePartNumberNote =
    isMultipartSelected &&
    !showMultipartStrip &&
    selectedVideo?.partIndex != null
      ? `第 ${selectedVideo.partIndex} 段`
      : null;

  const rangeTagNode = rangeLabel ? (
    <div className="min-w-0 flex items-center">
      <span
        title={rangeLabel}
        className="inline-flex items-center max-w-full rounded-control border border-line bg-surface-muted/75 px-1.5 py-0.5 text-[11px] leading-tight font-medium text-ink-secondary tabular-nums"
      >
        <span className="truncate">{rangeLabel}</span>
      </span>
    </div>
  ) : null;

  const durationCoverBadge =
    hasPlayableVideo && durationLabel ? (
      <CoverBadge mono>{durationLabel}</CoverBadge>
    ) : null;

  const missingCoverBadge = !hasPlayableVideo ? (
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
      {layout === "vertical"
        ? brokenOnlyGroups.length > 0
          ? "录播已失效"
          : "暂缺录播"
        : brokenOnlyGroups.length > 0
          ? "已失效"
          : "暂缺"}
    </CoverBadge>
  ) : null;

  const verticalStatusCoverBadge =
    missingCoverBadge ??
    (hasPlayableVideo && isSelectedIncomplete ? (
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
    ) : null);

  const horizontalIncompleteBadge =
    layout === "horizontal" && hasPlayableVideo && isSelectedIncomplete ? (
      <span
        title={selectedIncompleteNote ?? "录播不全"}
        className="relative z-10 inline-flex items-center gap-1 h-6 max-w-full px-1.5 rounded-control border border-status-warn-border bg-status-warn-soft text-[11px] leading-none font-medium text-status-warn shrink-0"
      >
        <AlertTriangle
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className="truncate">录播不全</span>
      </span>
    ) : null;

  const sourcePopoverContent = (
    <PopoverContent
      align="start"
      className="z-[60] w-[min(26rem,calc(100vw-2rem))] p-3.5"
    >
      <WatchlistSourcePanel
        entryStreamId={entry.streamId}
        activeGroups={activeGroups}
        brokenOnlyVideos={brokenOnlyVideos}
        selectedGroup={selectedGroup}
        onSelectGroup={selectGroup}
        resolveAnchorForVideo={resolveAnchorForVideo}
        hasMultipleActiveSources={hasMultipleActiveSources}
        className="pt-0 border-t-0"
        onAfterSelect={() => setPopoverOpen(false)}
      />
    </PopoverContent>
  );

  const switcherPillClass = cn(
    "relative z-10 inline-flex items-center gap-1 h-6 max-w-full px-2 rounded-control border text-xs tabular-nums transition-[color,background-color,border-color] duration-150 cursor-pointer ui-press ui-focus-ring",
    popoverOpen
      ? "border-line-strong bg-surface-muted text-ink shadow-card"
      : "border-line bg-surface-muted/70 text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink",
  );

  const uploaderOrSourceControl =
    hasMultipleActiveSources && selectedVideo ? (
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`切换录播源，当前 ${selectedVideo.uploaderName}，共 ${activeGroups.length} 个可用源`}
            className={switcherPillClass}
          >
            <User
              className="size-3 shrink-0 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span
              className={cn(
                "truncate font-medium",
                layout === "horizontal" ? "max-w-[6.5rem]" : "max-w-[9rem]",
              )}
            >
              {selectedVideo.uploaderName}
            </span>
            <span
              aria-hidden="true"
              className="text-line-strong select-none shrink-0"
            >
              ·
            </span>
            <span className="shrink-0 text-ink-muted">
              {activeGroups.length} 源
            </span>
            <ChevronDown
              className={cn(
                "size-3 shrink-0 text-ink-muted transition-transform duration-150 motion-reduce:transition-none",
                popoverOpen && "rotate-180",
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        </PopoverTrigger>
        {sourcePopoverContent}
      </Popover>
    ) : selectedVideo ? (
      <>
        <BiliUserChip
          name={selectedVideo.uploaderName}
          uid={selectedVideo.uploaderUid}
          variant="pill"
          className="relative z-10"
        />
        {brokenOnlyVideos.length > 0 && (
          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <PopoverTrigger asChild>
              <button type="button" className={cn(switcherPillClass, "shrink-0")}>
                <span>历史源 ({brokenOnlyVideos.length})</span>
                <ChevronDown
                  className={cn(
                    "size-3 shrink-0 text-ink-muted transition-transform duration-150 motion-reduce:transition-none",
                    popoverOpen && "rotate-180",
                  )}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </PopoverTrigger>
            {sourcePopoverContent}
          </Popover>
        )}
      </>
    ) : brokenOnlyVideos.length > 0 ? (
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <button type="button" className={cn(switcherPillClass, "shrink-0")}>
            <span>查看历史源 ({brokenOnlyVideos.length})</span>
            <ChevronDown
              className={cn(
                "size-3 shrink-0 text-ink-muted transition-transform duration-150 motion-reduce:transition-none",
                popoverOpen && "rotate-180",
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        </PopoverTrigger>
        {sourcePopoverContent}
      </Popover>
    ) : (
      <span className="text-xs text-ink-muted">暂无可用 B 站录播</span>
    );

  const metaDateLine = (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-ink-muted tabular-nums min-w-0",
        layout === "horizontal" ? "text-[11px]" : "text-xs",
      )}
    >
      <span className="shrink-0">{entry.streamDate}</span>
      {entry.startTime && (
        <>
          <span aria-hidden="true" className="text-line-strong select-none">
            ·
          </span>
          <span className="shrink-0">{entry.startTime}</span>
        </>
      )}
      {singlePartNumberNote && (
        <>
          <span aria-hidden="true" className="text-line-strong select-none">
            ·
          </span>
          <span className="shrink-0">{singlePartNumberNote}</span>
        </>
      )}
      {hasPlayableVideo && isSelectedIncomplete && selectedIncompleteNote && (
        <>
          <span aria-hidden="true" className="text-line-strong select-none">
            ·
          </span>
          <span
            title={selectedIncompleteNote}
            className="truncate text-status-warn"
          >
            {selectedIncompleteNote}
          </span>
        </>
      )}
    </div>
  );

  const titleNode = (
    <h3
      title={entry.title}
      className={cn(
        "font-semibold leading-snug line-clamp-2",
        layout === "horizontal" ? "text-[13px]" : "text-[13px] sm:text-sm",
        hasPlayableVideo
          ? "text-ink transition-colors duration-150 group-hover/row:text-accent"
          : "text-ink-secondary",
      )}
    >
      {entry.title}
    </h3>
  );

  const partPillsNode =
    showMultipartStrip && selectedGroup ? (
      <RecordingPartPills
        slots={selectedGroup.slots}
        resolveAnchor={resolveAnchorForVideo}
      />
    ) : null;
  const editButton = onEditStream ? (
    <Button variant="ghost" size="icon" className="relative z-10 size-7 text-ink-muted hover:text-ink" aria-label={`编辑场次：${entry.title}`} title="编辑场次" onClick={() => onEditStream(entry.streamId)}>
      <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
    </Button>
  ) : null;

  if (layout === "horizontal") {
    return (
      <article
        data-slot="recording-card"
        data-layout="horizontal"
        className={cn(
          "rounded-card border border-line bg-surface overflow-hidden flex flex-col min-w-0 transition-[border-color,background-color,box-shadow] duration-150",
          hasPlayableVideo
            ? "ui-press-card hover:border-line-strong hover:bg-surface-elevated/45 hover:shadow-card"
            : "bg-surface-muted/35",
          className,
        )}
      >
        <div
          className={cn(
            "relative group/row flex-1 flex items-stretch p-2.5",
            hasPlayableVideo ? "cursor-pointer" : "cursor-default",
          )}
        >
          {hasPlayableVideo && primaryButtonAction && selectedVideo && (
            <a
              href={primaryButtonAction.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`前往 B 站观看：${entry.title}（${primaryButtonAction.label}）`}
              className="absolute inset-0 z-0 rounded-card ui-focus-ring focus-visible:-outline-offset-2"
            />
          )}

          <div className="flex flex-1 items-stretch gap-2.5 min-w-0">
            {/* 左侧 16:9 视频封面 */}
            <div className="shrink-0 w-28 sm:w-32 self-center pointer-events-none">
              <CoverMedia
                sizePreset="thumb"
                sizes="(min-width: 640px) 128px, 112px"
                framed
                coverUrl={resolvedCoverUrl}
                posterUrl={resolvedPosterUrl}
                title={entry.title}
                badge={durationCoverBadge ?? missingCoverBadge}
                className="transition-[border-color] duration-150 group-hover/row:border-line-strong"
              />
            </div>

            {/* 右侧文案与交互区 */}
            <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5 py-0.5">
              <div className="space-y-1 min-w-0">
                {rangeTagNode}
                {titleNode}
                {metaDateLine}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {uploaderOrSourceControl}
                {horizontalIncompleteBadge}
                {partPillsNode}
                {editButton}
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-slot="recording-card"
      data-layout="vertical"
      className={cn(
        "rounded-card border border-line bg-surface overflow-hidden flex flex-col min-w-0 transition-[border-color,box-shadow] duration-150",
        hasPlayableVideo
          ? "ui-press-card hover:border-line-strong hover:shadow-card"
          : "bg-surface-muted/35",
        className,
      )}
    >
      <div
        className={cn(
          "relative group/row flex-1 flex flex-col min-w-0",
          hasPlayableVideo ? "cursor-pointer" : "cursor-default",
        )}
      >
        {hasPlayableVideo && primaryButtonAction && selectedVideo && (
          <a
            href={primaryButtonAction.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`前往 B 站观看：${entry.title}（${primaryButtonAction.label}）`}
            className="absolute inset-0 z-0 rounded-card ui-focus-ring focus-visible:-outline-offset-2"
          />
        )}

        {/* 顶部 16:9 封面 */}
        <CoverMedia
          framed={false}
          sizePreset="card"
          coverUrl={resolvedCoverUrl}
          posterUrl={resolvedPosterUrl}
          title={entry.title}
          badge={durationCoverBadge}
          topRightBadge={verticalStatusCoverBadge}
          className="border-b border-line pointer-events-none"
        />

        {/* 正文区 */}
        <div className="p-3 flex-1 flex flex-col justify-between gap-2 min-w-0">
          <div className="space-y-1 min-w-0">
            {rangeTagNode}
            {titleNode}
            {metaDateLine}
          </div>

          <div className="space-y-1.5 min-w-0">
            {partPillsNode}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {uploaderOrSourceControl}
              {editButton}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

function RecordingCardSkeletonItem({
  layout,
  index,
  className,
}: {
  layout: RecordingCardLayout;
  index: number;
  className?: string;
}) {
  const titleWidth = SKELETON_TITLE_WIDTHS[index % SKELETON_TITLE_WIDTHS.length];

  if (layout === "horizontal") {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "rounded-card border border-line bg-surface p-2.5 min-w-0",
          className,
        )}
      >
        <div className="flex items-stretch gap-2.5 min-w-0">
          <Skeleton className="shrink-0 w-28 sm:w-32 aspect-video rounded-control self-center" />

          <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5 py-0.5">
            <div className="space-y-1">
              <Skeleton className={cn("h-4", titleWidth)} />
              <Skeleton className="h-3 w-20" />
            </div>

            <div className="flex items-center gap-1.5">
              <Skeleton className="h-6 w-20 rounded-control shrink-0" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        "rounded-card border border-line bg-surface overflow-hidden flex flex-col min-w-0",
        className,
      )}
    >
      <Skeleton className="w-full aspect-video rounded-none border-b border-line" />
      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
        <div className="space-y-1.5">
          <Skeleton className={cn("h-4", titleWidth)} />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <Skeleton className="h-6 w-24 rounded-control" />
      </div>
    </div>
  );
}

export function RecordingCardSkeleton({
  layout = "vertical",
  count = 1,
  className,
}: RecordingCardSkeletonProps) {
  const safeCount = Math.max(1, Math.floor(count));

  if (safeCount === 1) {
    return (
      <RecordingCardSkeletonItem
        layout={layout}
        index={0}
        className={className}
      />
    );
  }

  return (
    <>
      {Array.from({ length: safeCount }).map((_, idx) => (
        <RecordingCardSkeletonItem
          key={idx}
          layout={layout}
          index={idx}
          className={className}
        />
      ))}
    </>
  );
}
