import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  User,
} from "lucide-react";
import { buildBilibiliSpaceUrl } from "@/shared/bilibili";
import type { PublicWorkStreamEntryDto, StreamVideoDto } from "@/shared/types";
import { formatStreamDuration, resolveWorkAnchorAction } from "@/web/api/public";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  BrokenRecordingsDisclosure,
  RecordingJumpButton,
  RecordingMissingNotice,
} from "./RecordingItem";

export interface WatchlistRowProps {
  entry: PublicWorkStreamEntryDto;
  workId: string;
  orderNumber?: number;
  defaultExpanded?: boolean;
  className?: string;
}

export function WatchlistRow({
  entry,
  workId,
  defaultExpanded = false,
  className,
}: WatchlistRowProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const activeVideos = useMemo(
    () => entry.videos.filter((v) => v.availability === "active"),
    [entry.videos],
  );
  const brokenVideos = useMemo(
    () => entry.videos.filter((v) => v.availability !== "active"),
    [entry.videos],
  );

  const defaultVideoId = entry.primaryVideo?.id ?? activeVideos[0]?.id ?? null;

  const [selection, setSelection] = useState<{
    streamId: string;
    videoId: string | null;
  }>(() => ({
    streamId: entry.streamId,
    videoId: defaultVideoId,
  }));

  const effectiveSelectedId =
    selection.streamId === entry.streamId ? selection.videoId : defaultVideoId;

  const selectedVideo = useMemo(() => {
    if (effectiveSelectedId) {
      const matched = activeVideos.find((v) => v.id === effectiveSelectedId);
      if (matched) return matched;
    }
    if (entry.primaryVideo && entry.primaryVideo.availability === "active") {
      return entry.primaryVideo;
    }
    return activeVideos[0] ?? null;
  }, [activeVideos, effectiveSelectedId, entry.primaryVideo]);

  const resolveAnchorForVideo = (video: StreamVideoDto) => {
    const anchor =
      video.workAnchors[workId] ??
      (video.id === entry.primaryVideo?.id ? entry.primaryAnchor : null);
    return resolveWorkAnchorAction(video.bvid, anchor);
  };

  const selectedAction = selectedVideo
    ? resolveAnchorForVideo(selectedVideo)
    : null;

  const hasPlayableVideo = Boolean(selectedAction && selectedVideo);
  const hasMultipleActiveSources = activeVideos.length > 1;
  const hasExpandablePanel =
    hasMultipleActiveSources || brokenVideos.length > 0;

  const durationLabel = formatStreamDuration(entry.durationSec);
  const rangeLabel =
    entry.progressNote?.trim() ||
    (entry.episodeEnd !== null ? `EP${entry.episodeEnd}` : null);

  const uploaderUid = selectedVideo?.uploaderUid?.trim() || null;
  const uploaderSpaceUrl = uploaderUid
    ? buildBilibiliSpaceUrl(uploaderUid)
    : null;

  return (
    <div className={cn(!hasPlayableVideo && "bg-surface-muted/30", className)}>
      {/* 主行区域：可播放时整行 Stretched Link 直跳 B 站 */}
      <div
        className={cn(
          "relative group/row px-4 py-3.5 sm:px-5 sm:py-4",
          hasPlayableVideo
            ? "cursor-pointer transition-colors duration-150 hover:bg-surface-elevated/65 active:bg-surface-elevated/90"
            : "cursor-default",
        )}
      >
        {hasPlayableVideo && selectedAction && selectedVideo && (
          <a
            href={selectedAction.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`前往 B 站观看：${entry.title}（${selectedAction.label}）`}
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

          {/* 中间主信息区：主行（标题 + 紧跟录播员） / 次行（日期 · 开播时间 · 时长） */}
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

              {selectedVideo &&
                (uploaderSpaceUrl ? (
                  <a
                    href={uploaderSpaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`查看 UP 主主页：${selectedVideo.uploaderName}`}
                    className="relative z-10 inline-flex items-center gap-1 shrink-0 max-w-[9.5rem] sm:max-w-[12rem] rounded-control border border-line/70 bg-surface-muted/80 px-1.5 py-0.5 text-xs font-medium leading-tight text-ink-secondary hover:border-line-strong hover:bg-surface-elevated hover:text-ink transition-colors duration-150 ui-focus-ring"
                  >
                    <User
                      className="size-3 shrink-0 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {selectedVideo.uploaderName}
                    </span>
                  </a>
                ) : (
                  <span
                    title={`当前录播来源：${selectedVideo.uploaderName}`}
                    className="inline-flex items-center gap-1 shrink-0 max-w-[9.5rem] sm:max-w-[12rem] rounded-control border border-line/70 bg-surface-muted/80 px-1.5 py-0.5 text-xs font-medium leading-tight text-ink-secondary"
                  >
                    <User
                      className="size-3 shrink-0 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {selectedVideo.uploaderName}
                    </span>
                  </span>
                ))}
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
                    ? `切换源 (${activeVideos.length})`
                    : `历史源 (${brokenVideos.length})`}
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

            {selectedAction && selectedVideo ? (
              <RecordingJumpButton
                action={selectedAction}
                uploaderName={selectedVideo.uploaderName}
                interactive={false}
                className="sm:min-w-[120px] justify-center"
              />
            ) : (
              <RecordingMissingNotice
                reason={brokenVideos.length > 0 ? "broken" : "missing"}
                variant="pill"
              />
            )}
          </div>
        </div>
      </div>

      {/* 展开的切换源面板与已失效历史源留档 */}
      {expanded && hasExpandablePanel && (
        <div className="px-4 pb-3.5 sm:px-5 sm:pb-4">
          <div className="pt-3 border-t border-line space-y-2.5 text-xs">
          {hasMultipleActiveSources && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-ink-secondary tabular-nums">
                选择本场录播源（共 {activeVideos.length} 个可用）
              </p>

              <ul className="space-y-1.5">
                {activeVideos.map((video) => {
                  const action = resolveAnchorForVideo(video);
                  const isSelected = selectedVideo?.id === video.id;

                  return (
                    <li
                      key={video.id}
                      className={cn(
                        "flex items-center gap-1.5 rounded-control border transition-colors duration-150 min-w-0",
                        isSelected
                          ? "border-line-accent bg-accent-soft/75"
                          : "border-line bg-surface hover:border-line-strong hover:bg-surface-elevated/60",
                      )}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setSelection({
                            streamId: entry.streamId,
                            videoId: video.id,
                          })
                        }
                        className="flex items-start sm:items-center gap-2.5 flex-1 min-w-0 px-2.5 py-2 text-left cursor-pointer rounded-control ui-focus-ring"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-0.5 sm:mt-0 inline-flex size-4 shrink-0 items-center justify-center rounded-pill border transition-colors duration-150",
                            isSelected
                              ? "border-line-accent bg-surface text-status-ok"
                              : "border-line-strong bg-surface",
                          )}
                        >
                          {isSelected && (
                            <Check className="size-3" strokeWidth={2.5} />
                          )}
                        </span>

                        <span className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                          <span className="min-w-0 flex-1 space-y-0.5">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={cn(
                                  "truncate text-xs",
                                  isSelected
                                    ? "font-semibold text-ink"
                                    : "font-medium text-ink",
                                )}
                              >
                                {video.title}
                              </span>
                              {isSelected && (
                                <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-control border border-line-accent bg-surface text-[11px] leading-none font-medium text-status-ok">
                                  当前
                                </span>
                              )}
                            </span>
                            <span className="block truncate text-xs text-ink-muted tabular-nums">
                              UP 主：{video.uploaderName}
                              {video.pages.length > 1
                                ? ` · 共 ${video.pages.length}P`
                                : ""}
                            </span>
                          </span>

                          <span
                            className={cn(
                              "self-start sm:self-center shrink-0 inline-flex items-center px-2 py-0.5 rounded-control border text-[11px] font-medium tabular-nums",
                              action.level === 4
                                ? "border-line bg-surface-muted/70 text-ink-secondary"
                                : isSelected
                                  ? "border-line-accent bg-surface text-ink"
                                  : "border-line bg-surface-muted text-ink-secondary",
                            )}
                          >
                            {action.label}
                          </span>
                        </span>
                      </button>

                      <a
                        href={action.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="直接打开此稿件"
                        title={`直接打开：${video.title}（${action.label}）`}
                        className="shrink-0 mr-1.5 inline-flex size-7 items-center justify-center rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors duration-150 ui-focus-ring"
                      >
                        <ExternalLink
                          className="size-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {brokenVideos.length > 0 && (
            <BrokenRecordingsDisclosure
              videos={brokenVideos}
              collapsible={hasMultipleActiveSources}
              defaultOpen={!hasMultipleActiveSources}
              collapsedLabel={`展开已失效历史源（${brokenVideos.length}）`}
              expandedLabel={
                hasMultipleActiveSources
                  ? `收起已失效历史源（${brokenVideos.length}）`
                  : `已失效历史源留档（${brokenVideos.length}）`
              }
              density="compact"
              className={hasMultipleActiveSources ? "pt-1" : undefined}
            />
          )}
          </div>
        </div>
      )}
    </div>
  );
}

