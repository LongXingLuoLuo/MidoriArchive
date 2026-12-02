import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Layers,
} from "lucide-react";
import type { PublicWorkStreamEntryDto, StreamVideoDto } from "@/shared/types";
import {
  buildWorkVideoSourceGroups,
  formatMissingPartsSummary,
  formatVideoPartLabel,
  type VideoSourceSlot,
  type WorkVideoSourceGroup,
} from "@/shared/videoSources";
import {
  formatStreamDuration,
  resolveWorkAnchorAction,
  safeBuildBilibiliVideoUrl,
  type AnchorActionMeta,
} from "@/web/api/public";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { BiliUserChip } from "@/web/components/domain";
import {
  BrokenRecordingsDisclosure,
  RecordingJumpButton,
  RecordingMissingNotice,
} from "./RecordingItem";

function formatCompactAnchorLabel(action: AnchorActionMeta): string {
  if (action.level === 3) {
    return action.label.replace(/^空降\s*/, "");
  }
  if (action.level === 2) {
    return action.label.replace(/\s*直达$/, "");
  }
  if (action.level === 1) {
    return "独立";
  }
  return "开头";
}

function MultipartPartPill({
  slot,
  resolveAnchor,
}: {
  slot: VideoSourceSlot;
  resolveAnchor: (video: StreamVideoDto) => AnchorActionMeta;
}) {
  if (slot.kind === "missing" || slot.kind === "missing-range") {
    const label =
      slot.kind === "missing"
        ? `第 ${slot.partIndex} 段 缺失`
        : `第 ${slot.fromPart}–${slot.toPart} 段 缺失`;

    return (
      <span
        aria-label={label}
        className="inline-flex items-center gap-1 max-w-full rounded-control border border-dashed border-status-warn-border bg-status-warn-soft/75 px-2 py-1 text-xs leading-none font-medium text-status-warn tabular-nums"
      >
        <AlertTriangle
          className="size-3 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>{label}</span>
      </span>
    );
  }

  const { video } = slot;
  const partNumLabel =
    slot.partIndex != null ? `第 ${slot.partIndex} 段` : "分段";
  const partNote = video.partLabel?.trim() || null;

  if (video.availability !== "active") {
    const brokenTitle = `${partNumLabel}${partNote ? ` · ${partNote}` : ""}（已失效）：${video.title}`;
    return (
      <a
        href={safeBuildBilibiliVideoUrl(video.bvid)}
        target="_blank"
        rel="noopener noreferrer"
        title={brokenTitle}
        aria-label={`${partNumLabel} 已失效，查看原稿链接`}
        className="inline-flex items-center gap-1.5 max-w-full rounded-control border border-line bg-surface-muted/60 px-2 py-1 text-xs leading-none text-ink-muted hover:text-ink-secondary hover:border-line-strong tabular-nums transition-colors duration-150 ui-focus-ring"
      >
        <span className="line-through shrink-0">{partNumLabel}</span>
        <span className="shrink-0">已失效</span>
        <ExternalLink
          className="size-3 shrink-0 opacity-65"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </a>
    );
  }

  const action = resolveAnchor(video);
  const compactAnchor = formatCompactAnchorLabel(action);
  const isPrecise = action.level !== 4;
  const fullLabel = `${partNumLabel}${partNote ? ` · ${partNote}` : ""}（${action.label}）`;

  return (
    <a
      href={action.href}
      target="_blank"
      rel="noopener noreferrer"
      title={`${fullLabel} — ${video.title}`}
      aria-label={`前往 B 站观看 ${fullLabel}`}
      className={cn(
        "group/part inline-flex items-center gap-1 max-w-full rounded-control border px-2 py-1 text-xs leading-none tabular-nums transition-colors duration-150 ui-focus-ring",
        isPrecise
          ? "border-line-accent bg-surface text-ink hover:bg-accent-soft hover:border-line-strong"
          : "border-line bg-surface text-ink hover:bg-surface-elevated hover:border-line-strong",
      )}
    >
      <span className="font-semibold shrink-0">{partNumLabel}</span>
      {partNote && (
        <span className="text-ink-secondary truncate max-w-[6.5rem]">
          {partNote}
        </span>
      )}
      <span aria-hidden="true" className="text-line-strong select-none shrink-0">
        ·
      </span>
      <span
        className={cn(
          "shrink-0",
          isPrecise ? "text-ink-secondary font-medium" : "text-ink-muted",
        )}
      >
        {compactAnchor}
      </span>
      <ExternalLink
        className="size-3 shrink-0 text-ink-muted opacity-70 transition-transform duration-150 group-hover/part:opacity-100 group-hover/part:translate-x-0.5 group-hover/part:-translate-y-0.5 motion-reduce:transform-none"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </a>
  );
}

function buildMultipartGroupSubline(group: WorkVideoSourceGroup): string {
  const parts: string[] = [];
  const activePartNums = group.activeVideos
    .map((v) => v.partIndex)
    .filter((n): n is number => n != null);
  if (activePartNums.length > 0) {
    parts.push(`可用：第 ${activePartNums.join("、")} 段`);
  }
  const missingSummary = formatMissingPartsSummary(group.missingPartIndexes);
  if (missingSummary) {
    parts.push(missingSummary);
  }
  if (group.brokenVideos.length > 0) {
    parts.push(`${group.brokenVideos.length} 段已失效`);
  }
  return parts.join(" · ");
}

export interface WatchlistRowProps {
  entry: PublicWorkStreamEntryDto;
  workId: string;
  orderNumber?: number;
  isGame?: boolean;
  defaultExpanded?: boolean;
  className?: string;
}

export function WatchlistRow({
  entry,
  workId,
  isGame = false,
  defaultExpanded = false,
  className,
}: WatchlistRowProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const sourceGroups = useMemo(
    () => buildWorkVideoSourceGroups(entry.videos, workId),
    [entry.videos, workId],
  );
  const activeGroups = useMemo(() => {
    const active = sourceGroups.filter((g) => g.hasActive);
    if (!entry.primaryVideo) return active;
    const primaryIndex = active.findIndex((g) =>
      g.activeVideos.some((v) => v.id === entry.primaryVideo?.id),
    );
    if (primaryIndex <= 0) return active;
    return [
      active[primaryIndex],
      ...active.slice(0, primaryIndex),
      ...active.slice(primaryIndex + 1),
    ];
  }, [entry.primaryVideo, sourceGroups]);
  const brokenOnlyGroups = useMemo(
    () => sourceGroups.filter((g) => !g.hasActive),
    [sourceGroups],
  );
  const brokenOnlyVideos = useMemo(
    () => brokenOnlyGroups.flatMap((g) => g.videos),
    [brokenOnlyGroups],
  );

  const defaultGroupId = useMemo(() => {
    if (entry.primaryVideo) {
      const matched = activeGroups.find((g) =>
        g.activeVideos.some((v) => v.id === entry.primaryVideo?.id),
      );
      if (matched) return matched.id;
    }
    return activeGroups[0]?.id ?? null;
  }, [activeGroups, entry.primaryVideo]);

  const [selection, setSelection] = useState<{
    streamId: string;
    groupId: string | null;
  }>(() => ({
    streamId: entry.streamId,
    groupId: defaultGroupId,
  }));

  const effectiveSelectedGroupId =
    selection.streamId === entry.streamId ? selection.groupId : defaultGroupId;

  const selectedGroup = useMemo(() => {
    if (effectiveSelectedGroupId) {
      const matched = activeGroups.find(
        (g) => g.id === effectiveSelectedGroupId,
      );
      if (matched) return matched;
    }
    if (defaultGroupId) {
      const fallback = activeGroups.find((g) => g.id === defaultGroupId);
      if (fallback) return fallback;
    }
    return activeGroups[0] ?? null;
  }, [activeGroups, defaultGroupId, effectiveSelectedGroupId]);

  const selectedVideo = selectedGroup?.primaryVideo ?? null;

  const resolveAnchorForVideo = (video: StreamVideoDto) => {
    const anchor =
      video.workAnchors[workId] ??
      (video.id === entry.primaryVideo?.id ? entry.primaryAnchor : null);
    return resolveWorkAnchorAction(video.bvid, anchor);
  };

  const selectedAction = selectedVideo
    ? resolveAnchorForVideo(selectedVideo)
    : null;

  const isMultipartSelected = selectedGroup?.kind === "multipart";
  const showMultipartStrip =
    isMultipartSelected && selectedGroup.slots.length > 1;
  const selectedMissingSummary = isMultipartSelected
    ? formatMissingPartsSummary(selectedGroup.missingPartIndexes)
    : null;

  const primaryButtonAction = useMemo(() => {
    if (!selectedAction || !selectedVideo) return null;
    if (isMultipartSelected && selectedVideo.partIndex != null) {
      return {
        ...selectedAction,
        label: `第 ${selectedVideo.partIndex} 段 · ${selectedAction.label}`,
      };
    }
    return selectedAction;
  }, [isMultipartSelected, selectedAction, selectedVideo]);

  const singleMultipartNote =
    isMultipartSelected && !showMultipartStrip && selectedVideo
      ? formatVideoPartLabel(selectedVideo)
      : null;

  const hasPlayableVideo = Boolean(primaryButtonAction && selectedVideo);
  const hasMultipleActiveSources = activeGroups.length > 1;
  const hasExpandablePanel =
    hasMultipleActiveSources || brokenOnlyGroups.length > 0;

  const durationLabel = formatStreamDuration(entry.durationSec);
  const rangeLabel =
    entry.progressNote?.trim() ||
    (!isGame && entry.episodeEnd !== null ? `EP${entry.episodeEnd}` : null);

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
          <div className="pt-3 border-t border-line space-y-2.5 text-xs">
            {hasMultipleActiveSources && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-secondary tabular-nums">
                  选择本场录播源（共 {activeGroups.length} 个可用）
                </p>

                <ul className="space-y-1.5">
                  {activeGroups.map((group) => {
                    const primaryVideo = group.primaryVideo;
                    if (!primaryVideo) return null;

                    const action = resolveAnchorForVideo(primaryVideo);
                    const isSelected = selectedGroup?.id === group.id;

                    if (group.kind === "multipart") {
                      const missingSummary = formatMissingPartsSummary(
                        group.missingPartIndexes,
                      );
                      const subline = buildMultipartGroupSubline(group);

                      return (
                        <li
                          key={group.id}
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
                                groupId: group.id,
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
                                <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span
                                    className={cn(
                                      "truncate text-xs",
                                      isSelected
                                        ? "font-semibold text-ink"
                                        : "font-medium text-ink",
                                    )}
                                  >
                                    {group.uploaderName}
                                  </span>
                                  <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-control border border-line bg-surface text-[11px] leading-none font-medium text-ink-secondary tabular-nums">
                                    <Layers
                                      className="size-3 shrink-0 text-ink-muted"
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      分段录播（{group.activeVideos.length}/
                                      {group.declaredPartCount} 段）
                                    </span>
                                  </span>
                                  {isSelected && (
                                    <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-control border border-line-accent bg-surface text-[11px] leading-none font-medium text-status-ok">
                                      当前
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={cn(
                                    "block truncate text-xs tabular-nums",
                                    group.hasGaps
                                      ? "text-status-warn"
                                      : "text-ink-muted",
                                  )}
                                >
                                  {subline || primaryVideo.title}
                                </span>
                              </span>

                              <span
                                className={cn(
                                  "self-start sm:self-center shrink-0 inline-flex items-center px-2 py-0.5 rounded-control border text-[11px] font-medium tabular-nums",
                                  missingSummary
                                    ? "border-status-warn-border bg-status-warn-soft text-status-warn"
                                    : action.level === 4
                                      ? "border-line bg-surface-muted/70 text-ink-secondary"
                                      : isSelected
                                        ? "border-line-accent bg-surface text-ink"
                                        : "border-line bg-surface-muted text-ink-secondary",
                                )}
                              >
                                {missingSummary ?? action.label}
                              </span>
                            </span>
                          </button>

                          <a
                            href={action.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="直接打开此稿件"
                            title={`直接打开首段：${primaryVideo.title}（${action.label}）`}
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
                    }

                    return (
                      <li
                        key={group.id}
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
                              groupId: group.id,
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
                                  {primaryVideo.title}
                                </span>
                                {isSelected && (
                                  <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-control border border-line-accent bg-surface text-[11px] leading-none font-medium text-status-ok">
                                    当前
                                  </span>
                                )}
                              </span>
                              <span className="block truncate text-xs text-ink-muted tabular-nums">
                                UP 主：{primaryVideo.uploaderName}
                                {primaryVideo.pages.length > 1
                                  ? ` · 共 ${primaryVideo.pages.length}P`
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
                          title={`直接打开：${primaryVideo.title}（${action.label}）`}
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

            {brokenOnlyVideos.length > 0 && (
              <BrokenRecordingsDisclosure
                videos={brokenOnlyVideos}
                collapsible={hasMultipleActiveSources}
                defaultOpen={!hasMultipleActiveSources}
                collapsedLabel={`展开已失效历史源（${brokenOnlyVideos.length}）`}
                expandedLabel={
                  hasMultipleActiveSources
                    ? `收起已失效历史源（${brokenOnlyVideos.length}）`
                    : `已失效历史源留档（${brokenOnlyVideos.length}）`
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

