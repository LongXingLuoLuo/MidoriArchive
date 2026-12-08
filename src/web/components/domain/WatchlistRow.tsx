import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Clock, Layers } from "lucide-react";
import type {
  PublicWorkStreamEntryDto,
  VideoSourcePriorityItem,
} from "@/shared/types";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { BiliUserChip } from "@/web/components/domain";
import { RecordingJumpButton, RecordingMissingNotice } from "./RecordingItem";
import { MultipartPartPill, useWatchlistEntry, WatchlistSourcePanel } from "./watchlistShared";

export interface WatchlistRowProps {
  entry: PublicWorkStreamEntryDto;
  workId: string;
  orderNumber?: number;
  isGame?: boolean;
  videoSourcePriority?: readonly VideoSourcePriorityItem[];
  defaultExpanded?: boolean;
  className?: string;
}

export function WatchlistRow({
  entry,
  workId,
  isGame = false,
  videoSourcePriority,
  defaultExpanded = false,
  className,
}: WatchlistRowProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const { activeGroups, brokenOnlyGroups, brokenOnlyVideos, selectedGroup, selectedVideo, selectGroup, resolveAnchorForVideo, primaryButtonAction, isMultipartSelected, showMultipartStrip, selectedMissingSummary, singleMultipartNote, hasPlayableVideo, hasMultipleActiveSources, hasExpandablePanel, durationLabel, rangeLabel, isSelectedIncomplete, selectedIncompleteNote, hasExplicitIncomplete } = useWatchlistEntry(entry, workId, isGame, videoSourcePriority);
  const showIncompleteBadge =
    hasPlayableVideo &&
    isSelectedIncomplete &&
    (!selectedMissingSummary &&
      !(isMultipartSelected && selectedGroup && selectedGroup.brokenVideos.length > 0) ||
      hasExplicitIncomplete);

  return (
    <div className={cn(!hasPlayableVideo && "bg-surface-muted/30", className)}>
      {/* 主行区域：可播放时整行 Stretched Link 直跳 B 站 */}
      <div
        className={cn(
          "relative group/row px-4 py-3.5 sm:px-5 sm:py-4",
          showMultipartStrip && "pb-2.5 sm:pb-3",
          hasPlayableVideo
            ? "cursor-pointer transition-colors duration-150 hover:bg-surface-elevated/65 active:bg-surface-elevated/90"
            : "cursor-default",
        )}
      >
        {hasPlayableVideo && primaryButtonAction && selectedVideo && (
          <a
            href={primaryButtonAction.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`前往 B 站观看：${entry.title}（${primaryButtonAction.label}）`}
            className="absolute inset-0 z-0 rounded-control ui-focus-ring focus-visible:-outline-offset-2"
          />
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3.5 min-w-0">
          {/* 自适应范围胶囊（无范围时不渲染占位） */}
          {rangeLabel && (
            <span
              title={rangeLabel}
              className={cn(
                "inline-flex items-center justify-center w-fit shrink-0 min-w-[4.25rem] max-w-[11rem] rounded-control border px-2 py-0.5 text-xs font-semibold leading-snug tabular-nums",
                hasPlayableVideo
                  ? "border-line-accent bg-accent-soft text-ink"
                  : "border-line bg-surface-muted text-ink-secondary",
              )}
            >
              <span className="truncate">{rangeLabel}</span>
            </span>
          )}

          {/* 中间主信息区：主行（标题 + 紧跟录播员） / 次行（日期 · 开播时间 · 时长 · 分段提示） */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <h3
                title={entry.title}
                className={cn(
                  "min-w-0 truncate text-sm font-medium leading-snug",
                  hasPlayableVideo
                    ? "text-ink transition-colors duration-150 group-hover/row:text-accent"
                    : "text-ink-secondary",
                )}
              >
                {entry.title}
              </h3>

              {selectedVideo && (
                <BiliUserChip
                  name={selectedVideo.uploaderName}
                  uid={selectedVideo.uploaderUid}
                  variant="pill"
                  className="relative z-10"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-muted tabular-nums min-w-0">
              <span className="shrink-0">{entry.streamDate}</span>
              {entry.startTime && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-line-strong select-none"
                  >
                    ·
                  </span>
                  <span className="shrink-0">{entry.startTime}</span>
                </>
              )}
              {durationLabel && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-line-strong select-none"
                  >
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    <Clock
                      className="size-3 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{durationLabel}</span>
                  </span>
                </>
              )}

              {showMultipartStrip && selectedGroup && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-line-strong select-none"
                  >
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-control border border-line bg-surface-muted px-1.5 py-0.5 text-[11px] leading-none font-medium text-ink-secondary shrink-0">
                    <Layers
                      className="size-3 shrink-0 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      {selectedGroup.hasGaps
                        ? `${selectedGroup.activeVideos.length} 段可用`
                        : `共 ${selectedGroup.activeVideos.length} 段`}
                    </span>
                  </span>
                </>
              )}

              {singleMultipartNote && (
                <>
                  <span
                    aria-hidden="true"
                    className="text-line-strong select-none"
                  >
                    ·
                  </span>
                  <span className="inline-flex items-center rounded-control border border-line bg-surface-muted px-1.5 py-0.5 text-[11px] leading-none font-medium text-ink-secondary shrink-0">
                    {singleMultipartNote}
                  </span>
                </>
              )}

              {selectedMissingSummary && (
                <span className="inline-flex items-center gap-1 rounded-control border border-status-warn-border bg-status-warn-soft px-1.5 py-0.5 text-[11px] leading-none font-medium text-status-warn shrink-0">
                  <AlertTriangle
                    className="size-3 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{selectedMissingSummary}</span>
                </span>
              )}

              {isMultipartSelected && selectedGroup.brokenVideos.length > 0 && (
                <span className="inline-flex items-center rounded-control border border-status-warn-border bg-status-warn-soft px-1.5 py-0.5 text-[11px] leading-none font-medium text-status-warn shrink-0">
                  {selectedGroup.brokenVideos.length} 段已失效
                </span>
              )}

              {showIncompleteBadge && (
                <span
                  title={selectedIncompleteNote ?? "录播不全"}
                  className="inline-flex items-center gap-1 rounded-control border border-status-warn-border bg-status-warn-soft px-1.5 py-0.5 text-[11px] leading-none font-medium text-status-warn shrink-0 max-w-full"
                >
                  <AlertTriangle
                    className="size-3 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {selectedIncompleteNote
                      ? `录播不全 · ${selectedIncompleteNote}`
                      : "录播不全"}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* 右侧操作区：切换源/历史源按钮 + 当前选中源跳转视觉按钮/缺源警示 */}
          <div className="flex flex-wrap sm:flex-nowrap items-center sm:justify-end gap-2 shrink-0">
            {hasExpandablePanel && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
                className={cn(
                  "relative z-10 tabular-nums",
                  expanded
                    ? "bg-surface-muted text-ink"
                    : "text-ink-secondary",
                )}
              >
                <span>
                  {hasMultipleActiveSources
                    ? `切换源 (${activeGroups.length})`
                    : `历史源 (${brokenOnlyVideos.length})`}
                </span>
                {expanded ? (
                  <ChevronUp
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronDown
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </Button>
            )}

            {primaryButtonAction && selectedVideo ? (
              <RecordingJumpButton
                action={primaryButtonAction}
                uploaderName={selectedVideo.uploaderName}
                interactive={false}
                className="sm:min-w-[120px] justify-center"
              />
            ) : (
              <RecordingMissingNotice
                reason={brokenOnlyGroups.length > 0 ? "broken" : "missing"}
                variant="pill"
              />
            )}
          </div>
        </div>
      </div>

      {/* 分段直跳条（独立于主行 Stretched Link，各段直接可点） */}
      {showMultipartStrip && selectedGroup && (
        <div className="px-4 pb-3.5 sm:px-5 sm:pb-4">
          <div
            aria-label="分段录播直跳"
            className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-line/60"
          >
            <span className="text-[11px] font-medium text-ink-muted mr-0.5 shrink-0">
              分段直达
            </span>
            {selectedGroup.slots.map((slot) => (
              <MultipartPartPill
                key={
                  slot.kind === "video"
                    ? `video-${slot.video.id}`
                    : slot.kind === "missing"
                      ? `missing-${slot.partIndex}`
                      : `missing-range-${slot.fromPart}-${slot.toPart}`
                }
                slot={slot}
                resolveAnchor={resolveAnchorForVideo}
              />
            ))}
          </div>
        </div>
      )}

      {/* 展开的切换源面板与已失效历史源留档 */}
      {expanded && hasExpandablePanel && (
        <div className="px-4 pb-3.5 sm:px-5 sm:pb-4">
          <WatchlistSourcePanel entryStreamId={entry.streamId} activeGroups={activeGroups} brokenOnlyVideos={brokenOnlyVideos} selectedGroup={selectedGroup} onSelectGroup={selectGroup} resolveAnchorForVideo={resolveAnchorForVideo} hasMultipleActiveSources={hasMultipleActiveSources} />
        </div>
      )}
    </div>
  );
}

