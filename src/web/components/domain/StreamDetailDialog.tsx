import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  ListVideo,
  MessageSquarePlus,
  RotateCcw,
  Scissors,
  User,
} from "lucide-react";
import { Link } from "react-router";
import { formatSeconds } from "@/shared/bilibili";
import { CLIPS_ENABLED } from "@/shared/features";
import type { PublicStreamDetailDto } from "@/shared/types";
import {
  formatMissingPartsSummary,
  formatVideoPartLabel,
  groupStreamVideos,
  type VideoSourceGroup,
  type VideoSourceSlot,
} from "@/shared/videoSources";
import {
  formatStreamDuration,
  safeBuildBilibiliVideoUrl,
} from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { Collapsible } from "../ui/collapsible";
import { BiliUserChip } from "./BiliUser";
import { ClipCollectionPanel } from "./ClipCollectionPanel";
import { FeedbackDialog } from "./FeedbackDialog";
import {
  BrokenRecordingsDisclosure,
  RecordingMissingNotice,
} from "./RecordingItem";

const WEEKDAY_LABELS = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
] as const;

function formatStreamDateWithWeekday(streamDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(streamDate);
  if (!match) return streamDate;
  const [, y, m, d] = match;
  const dow = new Date(
    Date.UTC(Number(y), Number(m) - 1, Number(d)),
  ).getUTCDay();
  const weekday = WEEKDAY_LABELS[dow];
  return weekday ? `${streamDate} ${weekday}` : streamDate;
}

function formatWorkProgressSubtitle(
  progressNote: string | null,
  episodeEnd: number | null,
): string | null {
  const trimmed = progressNote?.trim();
  if (trimmed) {
    return trimmed.replace(/\b(EP\s*)(\d+)\s*[-–—~]\s*\2\b/gi, "$1$2");
  }
  return episodeEnd !== null ? `EP${episodeEnd}` : null;
}

function StreamDetailDialogSkeleton() {
  return (
    <div aria-label="正在加载直播场次详情" className="space-y-5">
      {/* 关联作品 2 列卡片骨架 */}
      <div className="space-y-2.5">
        <Skeleton className="h-3.5 w-20" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 p-2 rounded-control border border-line bg-surface-muted/35"
            >
              <Skeleton className="w-20 sm:w-24 aspect-video shrink-0 rounded-control" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 录播列表骨架（启用切片时额外展示双分段 Tab 骨架） */}
      <div className={CLIPS_ENABLED ? "space-y-3.5" : "space-y-2.5"}>
        {CLIPS_ENABLED ? (
          <Skeleton className="h-9 w-48 rounded-lg" />
        ) : (
          <Skeleton className="h-3.5 w-20" />
        )}
        <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 sm:gap-3.5 p-2.5 sm:p-3"
            >
              <Skeleton className="w-28 sm:w-32 aspect-video shrink-0 rounded-control" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MultipartSlotRow({ slot }: { slot: VideoSourceSlot }) {
  if (slot.kind === "missing" || slot.kind === "missing-range") {
    const rangeText =
      slot.kind === "missing"
        ? `#${slot.partIndex}`
        : `#${slot.fromPart}–${slot.toPart}`;

    return (
      <li className="px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 rounded-control border border-dashed border-status-warn-border bg-status-warn-soft/55 px-2.5 py-2">
          <span className="inline-flex items-center justify-center shrink-0 rounded-control border border-status-warn-border bg-surface/85 px-2 py-0.5 text-xs font-semibold leading-snug text-status-warn font-mono tabular-nums">
            {rangeText}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-status-warn">
            <AlertTriangle
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>暂缺录播</span>
          </span>
        </div>
      </li>
    );
  }

  const { video } = slot;
  const partBadgeText =
    slot.partIndex != null ? `#${slot.partIndex}` : "分段";
  const partNote = video.partLabel?.trim() || null;
  const isActive = video.availability === "active";

  if (!isActive) {
    return (
      <li className="px-3.5 py-2.5 bg-surface-muted/35">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 min-w-0 text-xs text-ink-muted">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
            <span className="inline-flex items-center justify-center w-fit sm:min-w-[2.75rem] shrink-0 rounded-control border border-line bg-surface-muted px-2 py-0.5 text-xs font-medium leading-snug text-ink-muted font-mono tabular-nums">
              {partBadgeText}
            </span>

            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate line-through">{video.title}</p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                <span className="inline-flex items-center rounded-control border border-line bg-surface px-1.5 py-0.5 leading-none font-medium text-ink-muted">
                  已失效
                </span>
                {partNote && <span className="truncate">{partNote}</span>}
                {video.pages.length > 1 && <span>共 {video.pages.length}P</span>}
              </div>
            </div>
          </div>

          <a
            href={safeBuildBilibiliVideoUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-ink-muted hover:text-ink shrink-0 self-start sm:self-center transition-colors duration-150 ui-focus-ring rounded-control"
          >
            <span>查看原稿链接</span>
            <ExternalLink
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </div>
      </li>
    );
  }

  const metaItems: string[] = [];
  if (partNote) {
    metaItems.push(partNote);
  }
  if (video.pages.length > 1) {
    metaItems.push(`共 ${video.pages.length}P`);
  }
  const incompleteNote = video.incompleteNote?.trim() || null;

  return (
    <li>
      <a
        href={safeBuildBilibiliVideoUrl(video.bvid)}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-2.5 sm:gap-3 px-3.5 py-2.5 min-w-0 hover:bg-surface-muted/50 transition-colors duration-150 ui-focus-ring focus-visible:-outline-offset-2"
      >
        <span className="inline-flex items-center justify-center shrink-0 sm:min-w-[2.75rem] rounded-control border border-line-accent bg-accent-soft px-2 py-0.5 text-xs font-semibold leading-snug text-accent-soft-text font-mono tabular-nums">
          {partBadgeText}
        </span>

        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium text-ink line-clamp-2 leading-snug group-hover:text-accent transition-colors duration-150">
            {video.title}
          </p>
          {(metaItems.length > 0 || video.isIncomplete) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular-nums">
              {metaItems.length > 0 && (
                <span className="truncate">{metaItems.join(" · ")}</span>
              )}
              {video.isIncomplete && (
                <Badge
                  variant="warn"
                  title={incompleteNote ?? "录播不全"}
                  className="max-w-full"
                >
                  <AlertTriangle
                    className="size-3 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {incompleteNote ? `录播不全 · ${incompleteNote}` : "录播不全"}
                  </span>
                </Badge>
              )}
            </div>
          )}
        </div>

        <ExternalLink
          className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors duration-150"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </a>
    </li>
  );
}

function MultipartSourceGroupCard({ group }: { group: VideoSourceGroup }) {
  const missingSummary = formatMissingPartsSummary(group.missingPartIndexes);
  const summaryLabel = group.hasGaps
    ? `分段录播 · ${group.activeVideos.length}/${group.declaredPartCount} 段可用`
    : `分段录播 · 共 ${group.declaredPartCount} 段`;
  const hasExplicitIncomplete = group.activeVideos.some((v) => v.isIncomplete);
  const showIncompleteBadge =
    group.isIncomplete && (!group.hasGaps || hasExplicitIncomplete);
  const incompleteNoteText = group.incompleteNotes.join("；");

  return (
    <div className="rounded-card border border-line bg-surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-surface-muted/50 border-b border-line">
        <div className="flex items-center gap-2 min-w-0">
          <Layers
            className="size-3.5 shrink-0 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <BiliUserChip
            name={group.uploaderName}
            uid={group.uploaderUid}
            variant="inline"
            className="text-sm font-medium text-ink"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <Badge variant="outline" className="bg-surface">
            {summaryLabel}
          </Badge>
          {missingSummary && <Badge variant="warn">{missingSummary}</Badge>}
          {group.brokenVideos.length > 0 && (
            <Badge variant="warn">{group.brokenVideos.length} 段已失效</Badge>
          )}
          {showIncompleteBadge && (
            <Badge
              variant="warn"
              title={incompleteNoteText || "录播不全"}
              className="max-w-full"
            >
              <AlertTriangle
                className="size-3 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="truncate">
                {incompleteNoteText
                  ? `录播不全 · ${incompleteNoteText}`
                  : "录播不全"}
              </span>
            </Badge>
          )}
        </div>
      </div>

      <ol className="divide-y divide-line">
        {group.slots.map((slot) => (
          <MultipartSlotRow
            key={
              slot.kind === "video"
                ? `video-${slot.video.id}`
                : slot.kind === "missing"
                  ? `missing-${slot.partIndex}`
                  : `missing-range-${slot.fromPart}-${slot.toPart}`
            }
            slot={slot}
          />
        ))}
      </ol>
    </div>
  );
}

export type StreamDetailTab = "recordings" | "clips";

const CHAPTER_PREVIEW_LIMIT = 8;

export interface StreamDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: PublicStreamDetailDto | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onNavigateWork?: () => void;
  defaultTab?: StreamDetailTab;
  headerActions?: ReactNode;
}

export function StreamDetailDialog({
  open,
  onOpenChange,
  detail,
  loading = false,
  error = null,
  onRetry,
  onNavigateWork,
  defaultTab = "recordings",
  headerActions,
}: StreamDetailDialogProps) {
  const headingIdBase = useId();
  const worksHeadingId = `${headingIdBase}-works`;
  const chaptersHeadingId = `${headingIdBase}-chapters`;
  const recordingsTabId = `${headingIdBase}-tab-recordings`;
  const clipsTabId = `${headingIdBase}-tab-clips`;
  const recordingsPanelId = `${headingIdBase}-panel-recordings`;
  const clipsPanelId = `${headingIdBase}-panel-clips`;

  const activeDetail = !loading && !error ? detail : null;
  const activeStreamId = activeDetail?.id ?? null;
  const normalizedDefaultTab: StreamDetailTab = CLIPS_ENABLED
    ? defaultTab
    : "recordings";

  const [tabState, setTabState] = useState<{
    streamId: string | null;
    tab: StreamDetailTab;
  }>({
    streamId: null,
    tab: normalizedDefaultTab,
  });

  const [expandedChapters, setExpandedChapters] = useState<
    Record<string, boolean>
  >({});
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  useEffect(() => {
    if (!open) setFeedbackOpen(false);
  }, [open]);

  const activeTab: StreamDetailTab = CLIPS_ENABLED
    ? tabState.streamId === activeStreamId
      ? tabState.tab
      : normalizedDefaultTab
    : "recordings";

  const videoGroups = useMemo(
    () =>
      activeDetail
        ? groupStreamVideos(activeDetail.videos, {
            priorityOrder: activeDetail.videoSourcePriority,
          })
        : [],
    [activeDetail],
  );
  const activeGroups = useMemo(
    () => videoGroups.filter((g) => g.hasActive),
    [videoGroups],
  );
  const orderedActiveBlocks = useMemo(() => {
    const blocks: Array<
      | { kind: "single-list"; key: string; groups: VideoSourceGroup[] }
      | { kind: "multipart"; key: string; group: VideoSourceGroup }
    > = [];
    for (const group of activeGroups) {
      if (group.kind === "single") {
        const last = blocks[blocks.length - 1];
        if (last && last.kind === "single-list") {
          last.groups.push(group);
        } else {
          blocks.push({
            kind: "single-list",
            key: `single-list:${group.id}`,
            groups: [group],
          });
        }
      } else {
        blocks.push({ kind: "multipart", key: group.id, group });
      }
    }
    return blocks;
  }, [activeGroups]);
  const brokenOnlyGroups = useMemo(
    () => videoGroups.filter((g) => !g.hasActive),
    [videoGroups],
  );
  const brokenOnlyVideos = useMemo(
    () => brokenOnlyGroups.flatMap((g) => g.videos),
    [brokenOnlyGroups],
  );
  const brokenVideos = useMemo(
    () =>
      activeDetail?.videos.filter((v) => v.availability !== "active") ?? [],
    [activeDetail],
  );
  const videosWithChapters = useMemo(
    () =>
      activeDetail?.videos.filter(
        (v) => v.chapterNotes && v.chapterNotes.items.length > 0,
      ) ?? [],
    [activeDetail],
  );
  const durationLabel = activeDetail
    ? formatStreamDuration(activeDetail.durationSec)
    : null;
  const formattedDateWithWeekday = activeDetail
    ? formatStreamDateWithWeekday(activeDetail.streamDate)
    : null;

  const fallbackWork = activeDetail?.works[0]?.work ?? null;
  const fallbackWorkCoverUrl = fallbackWork?.coverUrl ?? null;
  const fallbackWorkPosterUrl = fallbackWork?.posterUrl ?? null;

  const recordingsTabLabel =
    videosWithChapters.length > 0 ? "录播与目录" : "完整录播";

  const recordingsAndChaptersContent = activeDetail ? (
    <div className="space-y-5">
      {/* 完整录播（启用切片或无关联作品时由 Tab/弹窗标题承接，隐藏切片且有关联作品时展示轻量小标题） */}
      <section aria-label="完整录播" className="space-y-2.5">
        {!CLIPS_ENABLED && activeDetail.works.length > 0 && (
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            完整录播
          </h3>
        )}
        {activeGroups.length === 0 ? (
          <RecordingMissingNotice
            reason={brokenVideos.length > 0 ? "broken" : "missing"}
            variant="banner"
          />
        ) : (
          <div className="space-y-3">
            {orderedActiveBlocks.map((block) =>
              block.kind === "multipart" ? (
                <MultipartSourceGroupCard
                  key={block.key}
                  group={block.group}
                />
              ) : (
                <ul
                  key={block.key}
                  className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line"
                >
                  {block.groups.map((group) => {
                    const video = group.activeVideos[0] ?? group.videos[0];
                    const isIncomplete =
                      group.isIncomplete || video.isIncomplete;
                    const incompleteNote =
                      video.incompleteNote?.trim() ||
                      group.incompleteNotes.join("；") ||
                      null;
                    return (
                      <li key={group.id}>
                        <a
                          href={safeBuildBilibiliVideoUrl(video.bvid)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex items-center gap-3 sm:gap-3.5 p-2.5 sm:p-3 min-w-0 hover:bg-surface-muted/50 transition-colors duration-150 ui-focus-ring focus-visible:-outline-offset-2"
                        >
                          <div className="w-28 sm:w-32 shrink-0">
                            <CoverMedia
                              sizePreset="thumb"
                              sizes="(min-width: 640px) 128px, 112px"
                              framed
                              coverUrl={
                                video.coverUrl?.trim() || fallbackWorkCoverUrl
                              }
                              posterUrl={fallbackWorkPosterUrl}
                              title={video.title}
                              fallbackLabel="录播"
                              className="transition-[border-color] duration-150 group-hover:border-line-strong"
                            />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm font-medium text-ink leading-snug line-clamp-2 group-hover:text-accent transition-colors duration-150">
                              {video.title}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular-nums">
                              <span className="inline-flex items-center gap-1 min-w-0">
                                <User
                                  className="size-3 shrink-0"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span className="truncate">
                                  {video.uploaderName}
                                </span>
                              </span>
                              {video.pages.length > 1 && (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="text-line-strong select-none"
                                  >
                                    ·
                                  </span>
                                  <span className="shrink-0">
                                    共 {video.pages.length}P
                                  </span>
                                </>
                              )}
                              {isIncomplete && (
                                <Badge
                                  variant="warn"
                                  title={incompleteNote ?? "录播不全"}
                                  className="max-w-full"
                                >
                                  <AlertTriangle
                                    className="size-3 shrink-0"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">
                                    {incompleteNote
                                      ? `录播不全 · ${incompleteNote}`
                                      : "录播不全"}
                                  </span>
                                </Badge>
                              )}
                            </div>
                          </div>

                          <ExternalLink
                            className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors duration-150"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              ),
            )}
          </div>
        )}

        {brokenOnlyVideos.length > 0 && (
          <BrokenRecordingsDisclosure
            key={activeDetail.id}
            videos={brokenOnlyVideos}
            collapsedLabel={`展开已失效录播（${brokenOnlyVideos.length}）`}
            expandedLabel="收起已失效录播"
            density="default"
            className="pt-1"
          />
        )}
      </section>

      {/* 可选课代表目录（仅当存在条目时渲染） */}
      {videosWithChapters.length > 0 && (
        <section aria-labelledby={chaptersHeadingId} className="space-y-3">
          <div className="flex items-center gap-1.5">
            <ListVideo
              className="size-4 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h3
              id={chaptersHeadingId}
              className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
            >
              课代表目录
            </h3>
          </div>

          <div className="space-y-4">
            {videosWithChapters.map((video) => {
              const notes = video.chapterNotes!;
              const hasMultiplePages =
                video.pages.length > 1 ||
                notes.items.some((item) => item.page > 1);
              const partLabel = formatVideoPartLabel(video);
              const chapterKey = `${activeDetail.id}:${video.id}`;
              const isFoldable = notes.items.length > CHAPTER_PREVIEW_LIMIT;
              const isExpanded = Boolean(expandedChapters[chapterKey]);
              const previewItems = isFoldable
                ? notes.items.slice(0, CHAPTER_PREVIEW_LIMIT)
                : notes.items;
              const overflowItems = isFoldable
                ? notes.items.slice(CHAPTER_PREVIEW_LIMIT)
                : [];

              const renderChapterItem = (
                item: (typeof notes.items)[number],
                idx: number,
              ) => (
                <li key={`${item.page}-${item.startSec}-${idx}`}>
                  <a
                    href={safeBuildBilibiliVideoUrl(video.bvid, {
                      pageNum: item.page,
                      startSec: item.startSec,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group px-3 py-2 flex items-center gap-2.5 min-w-0 hover:bg-surface-muted/50 transition-colors duration-150 ui-focus-ring focus-visible:-outline-offset-2"
                  >
                    <span className="shrink-0 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-mono text-ink-secondary tabular-nums">
                      {hasMultiplePages
                        ? `P${item.page} ${formatSeconds(item.startSec)}`
                        : formatSeconds(item.startSec)}
                    </span>
                    <span className="text-sm text-ink truncate flex-1 min-w-0 group-hover:text-accent transition-colors duration-150">
                      {item.title}
                    </span>
                    <ExternalLink
                      className="size-3.5 shrink-0 text-ink-muted group-hover:text-ink transition-colors duration-150"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </a>
                </li>
              );

              return (
                <div key={video.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <BiliUserChip
                      name={notes.authorName}
                      uid={notes.authorUid}
                      variant="inline"
                      prefix="整理："
                    />
                    <span className="truncate">
                      对应稿件：{video.uploaderName}
                      {partLabel ? ` · ${partLabel}` : ""}
                    </span>
                  </div>

                  <div className="rounded-card border border-line bg-surface overflow-hidden">
                    <ul className="divide-y divide-line">
                      {previewItems.map((item, idx) =>
                        renderChapterItem(item, idx),
                      )}
                    </ul>
                    {overflowItems.length > 0 && (
                      <Collapsible open={isExpanded}>
                        <ul className="divide-y divide-line border-t border-line">
                          {overflowItems.map((item, idx) =>
                            renderChapterItem(
                              item,
                              CHAPTER_PREVIEW_LIMIT + idx,
                            ),
                          )}
                        </ul>
                      </Collapsible>
                    )}
                  </div>

                  {isFoldable && (
                    <div className="pt-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedChapters((prev) => ({
                            ...prev,
                            [chapterKey]: !prev[chapterKey],
                          }))
                        }
                        className="text-ink-secondary hover:text-ink tabular-nums"
                      >
                        <ChevronDown
                          className={cn(
                            "size-3.5 transition-transform duration-150 ease-out motion-reduce:transition-none",
                            isExpanded && "rotate-180",
                          )}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>
                          {isExpanded
                            ? "收起目录"
                            : `展开完整目录（共 ${notes.items.length} 条）`}
                        </span>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  ) : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="3xl" align="top" className="max-w-3xl">
          <DialogHeader className={activeDetail ? "pr-12 sm:pr-14" : undefined}>
            {activeDetail ? (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-muted tabular-nums">
                    <span className="font-medium text-ink-secondary">
                      {formattedDateWithWeekday}
                    </span>
                    {activeDetail.startTime && (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-line-strong select-none"
                        >
                          ·
                        </span>
                        <span>{activeDetail.startTime} 开播</span>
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
                        <span>{durationLabel}</span>
                      </>
                    )}
                  </div>
                  <DialogTitle className="text-base sm:text-[17px] font-semibold leading-snug break-words">
                    {activeDetail.title}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    单场直播详情与录播源列表
                  </DialogDescription>
                  {activeDetail.quickTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {activeDetail.quickTags.map((tag) => (
                        <Badge key={tag} variant="default">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0 -mt-0.5 sm:-mt-1">
                  {headerActions}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setFeedbackOpen(true)}
                    aria-label={`纠错或补充本场资料：${activeDetail.title}`}
                    title="纠错 / 补充"
                    className="h-8 sm:h-7 px-2 sm:px-2.5 gap-1.5 text-ink-secondary hover:text-ink shrink-0"
                  >
                    <MessageSquarePlus
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">纠错 / 补充</span>
                  </Button>
                </div>
              </div>
            ) : (
            <>
              <DialogTitle className="text-base sm:text-[17px] font-semibold leading-snug pr-8">
                直播场次详情
              </DialogTitle>
              <DialogDescription className="sr-only">
                {loading
                  ? "正在读取直播场次详情"
                  : error
                    ? "直播场次详情加载失败"
                    : "未找到该直播场次记录"}
              </DialogDescription>
            </>
          )}
        </DialogHeader>

        <DialogBody className="space-y-5 [scrollbar-gutter:stable]">
          {loading ? (
            <StreamDetailDialogSkeleton />
          ) : error ? (
            <div
              role="alert"
              className="py-10 text-center flex flex-col items-center gap-3"
            >
              <AlertCircle
                className="size-5 text-status-danger"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <p className="text-sm text-ink-secondary">{error}</p>
              {onRetry && (
                <Button variant="outline" size="sm" onClick={onRetry}>
                  <RotateCcw
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>重试</span>
                </Button>
              )}
            </div>
          ) : !activeDetail ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-ink-secondary">
                未找到该直播场次记录。
              </p>
            </div>
          ) : (
            <>
              {/* 1. 当晚关联作品（2 列紧凑小卡网格） */}
              {activeDetail.works.length > 0 && (
                <section aria-labelledby={worksHeadingId} className="space-y-2.5">
                  <h3
                    id={worksHeadingId}
                    className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
                  >
                    当晚关联作品
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeDetail.works.map((sw) => {
                      const subtitle = formatWorkProgressSubtitle(
                        sw.progressNote,
                        sw.episodeEnd,
                      );

                      return (
                        <Link
                          key={sw.workId}
                          to={`/works/${encodeURIComponent(sw.work.slug)}`}
                          onClick={onNavigateWork}
                          className="group flex items-center gap-3 min-w-0 p-2 rounded-control border border-line bg-surface-muted/35 hover:bg-surface-muted/70 hover:border-line-strong transition-colors duration-150 ui-focus-ring"
                        >
                          <div className="w-20 sm:w-24 shrink-0">
                            <CoverMedia
                              sizePreset="thumb"
                              sizes="(min-width: 640px) 96px, 80px"
                              coverUrl={sw.work.coverUrl}
                              posterUrl={sw.work.posterUrl}
                              title={sw.work.title}
                              className="transition-[border-color] duration-150 group-hover:border-line-strong"
                            />
                          </div>

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-sm font-medium text-ink leading-snug line-clamp-2 group-hover:text-accent transition-colors duration-150">
                              {sw.work.title}
                            </p>
                            {subtitle && (
                              <p className="text-xs text-ink-secondary truncate tabular-nums">
                                {subtitle}
                              </p>
                            )}
                          </div>

                          <ChevronRight
                            className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors duration-150"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </Link>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 2. 录播与目录（启用切片时保留双分段切换，禁用切片时直接呈现） */}
              {CLIPS_ENABLED ? (
                <div className="space-y-3.5">
                  <div
                    role="tablist"
                    aria-label="直播录播与相关切片切换"
                    className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface-muted/70 p-0.5 shrink-0"
                  >
                    <button
                      id={recordingsTabId}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "recordings"}
                      aria-controls={recordingsPanelId}
                      onClick={() =>
                        setTabState({
                          streamId: activeDetail.id,
                          tab: "recordings",
                        })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ui-focus-ring tabular-nums",
                        activeTab === "recordings"
                          ? "bg-surface text-ink shadow-card"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      <span>{recordingsTabLabel}</span>
                    </button>

                    <button
                      id={clipsTabId}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "clips"}
                      aria-controls={clipsPanelId}
                      onClick={() =>
                        setTabState({
                          streamId: activeDetail.id,
                          tab: "clips",
                        })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ui-focus-ring tabular-nums",
                        activeTab === "clips"
                          ? "bg-surface text-ink shadow-card"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      <Scissors
                        className="size-3.5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>相关切片</span>
                      {activeDetail.clips.length > 0 && (
                        <span
                          className={cn(
                            "text-[11px]",
                            activeTab === "clips"
                              ? "text-ink-secondary"
                              : "text-ink-muted",
                          )}
                        >
                          {activeDetail.clips.length}
                        </span>
                      )}
                    </button>
                  </div>

                  {activeTab === "recordings" ? (
                    <div
                      id={recordingsPanelId}
                      role="tabpanel"
                      aria-labelledby={recordingsTabId}
                    >
                      {recordingsAndChaptersContent}
                    </div>
                  ) : (
                    <div
                      id={clipsPanelId}
                      role="tabpanel"
                      aria-labelledby={clipsTabId}
                    >
                      <ClipCollectionPanel
                        clips={activeDetail.clips}
                        scopeKey={activeDetail.id}
                        pageSize={12}
                        filterThreshold={10}
                        showPubDate={false}
                        layout="grid"
                      />
                    </div>
                  )}
                </div>
              ) : (
                recordingsAndChaptersContent
              )}
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>

    {activeDetail && (
      <FeedbackDialog
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        context={{ kind: "stream", detail: activeDetail }}
      />
    )}
    </>
  );
}
