import { useId, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  ListVideo,
  RotateCcw,
  Scissors,
} from "lucide-react";
import { formatSeconds } from "@/shared/bilibili";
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
import { BiliUserChip } from "./BiliUser";
import { ClipCollectionPanel } from "./ClipCollectionPanel";
import {
  BrokenRecordingsDisclosure,
  RecordingMissingNotice,
  RecordingSourceRow,
} from "./RecordingItem";
import { WorkCompactRow } from "./WorkCard";

function MultipartSlotRow({ slot }: { slot: VideoSourceSlot }) {
  if (slot.kind === "missing" || slot.kind === "missing-range") {
    const rangeText =
      slot.kind === "missing"
        ? `第 ${slot.partIndex} 段`
        : `第 ${slot.fromPart}–${slot.toPart} 段`;

    return (
      <li className="px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 rounded-control border border-dashed border-status-warn-border bg-status-warn-soft/55 px-2.5 py-2">
          <span className="inline-flex items-center justify-center shrink-0 rounded-control border border-status-warn-border bg-surface/85 px-2 py-0.5 text-xs font-semibold leading-snug text-status-warn tabular-nums">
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
    slot.partIndex != null ? `第 ${slot.partIndex} 段` : "分段";
  const partNote = video.partLabel?.trim() || null;
  const isActive = video.availability === "active";

  if (!isActive) {
    return (
      <li className="px-3.5 py-2.5 bg-surface-muted/35">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 min-w-0 text-xs text-ink-muted">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
            <span className="inline-flex items-center justify-center w-fit sm:min-w-[4.25rem] shrink-0 rounded-control border border-line bg-surface-muted px-2 py-0.5 text-xs font-medium leading-snug text-ink-muted tabular-nums">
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

  return (
    <li className="px-3.5 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          <span className="inline-flex items-center justify-center w-fit sm:min-w-[4.25rem] shrink-0 rounded-control border border-line-accent bg-accent-soft px-2 py-0.5 text-xs font-semibold leading-snug text-ink tabular-nums">
            {partBadgeText}
          </span>

          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm font-medium text-ink line-clamp-2 leading-snug">
              {video.title}
            </p>
            {metaItems.length > 0 && (
              <p className="text-xs text-ink-muted truncate tabular-nums">
                {metaItems.join(" · ")}
              </p>
            )}
          </div>
        </div>

        <Button
          asChild
          variant="outline"
          size="sm"
          className="shrink-0 self-start sm:self-center tabular-nums"
        >
          <a
            href={safeBuildBilibiliVideoUrl(video.bvid)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>直跳 B 站</span>
            <ExternalLink
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </Button>
      </div>
    </li>
  );
}

function MultipartSourceGroupCard({ group }: { group: VideoSourceGroup }) {
  const missingSummary = formatMissingPartsSummary(group.missingPartIndexes);
  const summaryLabel = group.hasGaps
    ? `分段录播 · ${group.activeVideos.length}/${group.declaredPartCount} 段可用`
    : `分段录播 · 共 ${group.declaredPartCount} 段`;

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
}: StreamDetailDialogProps) {
  const headingIdBase = useId();
  const worksHeadingId = `${headingIdBase}-works`;
  const videosHeadingId = `${headingIdBase}-videos`;
  const chaptersHeadingId = `${headingIdBase}-chapters`;
  const recordingsTabId = `${headingIdBase}-tab-recordings`;
  const clipsTabId = `${headingIdBase}-tab-clips`;
  const recordingsPanelId = `${headingIdBase}-panel-recordings`;
  const clipsPanelId = `${headingIdBase}-panel-clips`;

  const activeDetail = !loading && !error ? detail : null;
  const activeStreamId = activeDetail?.id ?? null;
  const hasClips = (activeDetail?.clips.length ?? 0) > 0;

  const [tabState, setTabState] = useState<{
    streamId: string | null;
    tab: StreamDetailTab;
  }>({
    streamId: null,
    tab: defaultTab,
  });

  const [expandedChapters, setExpandedChapters] = useState<
    Record<string, boolean>
  >({});

  const activeTab: StreamDetailTab = !hasClips
    ? "recordings"
    : tabState.streamId === activeStreamId
      ? tabState.tab
      : defaultTab;

  const videoGroups = useMemo(
    () => (activeDetail ? groupStreamVideos(activeDetail.videos) : []),
    [activeDetail],
  );
  const activeGroups = useMemo(
    () => videoGroups.filter((g) => g.hasActive),
    [videoGroups],
  );
  const singleActiveGroups = useMemo(
    () => activeGroups.filter((g) => g.kind === "single"),
    [activeGroups],
  );
  const multipartActiveGroups = useMemo(
    () => activeGroups.filter((g) => g.kind === "multipart"),
    [activeGroups],
  );
  const brokenOnlyGroups = useMemo(
    () => videoGroups.filter((g) => !g.hasActive),
    [videoGroups],
  );
  const brokenOnlyVideos = useMemo(
    () => brokenOnlyGroups.flatMap((g) => g.videos),
    [brokenOnlyGroups],
  );
  const activeVideos = useMemo(
    () =>
      activeDetail?.videos.filter((v) => v.availability === "active") ?? [],
    [activeDetail],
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

  const recordingsAndChaptersContent = activeDetail ? (
    <div className="space-y-6">
      {/* 2. 完整录播池 */}
      <section aria-labelledby={videosHeadingId} className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3
            id={videosHeadingId}
            className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
          >
            完整录播池
          </h3>
          <span className="text-xs text-ink-muted tabular-nums">
            {activeVideos.length} 条可用
            {brokenVideos.length > 0
              ? ` · ${brokenVideos.length} 条已失效`
              : ""}
          </span>
        </div>

        {activeGroups.length === 0 ? (
          <RecordingMissingNotice
            reason={brokenVideos.length > 0 ? "broken" : "missing"}
            variant="banner"
          />
        ) : (
          <div className="space-y-3">
            {singleActiveGroups.length > 0 && (
              <ul className="divide-y divide-line border-t border-b border-line">
                {singleActiveGroups.map((group) => {
                  const video = group.activeVideos[0] ?? group.videos[0];
                  return (
                    <li key={group.id}>
                      <RecordingSourceRow video={video} />
                    </li>
                  );
                })}
              </ul>
            )}

            {multipartActiveGroups.map((group) => (
              <MultipartSourceGroupCard key={group.id} group={group} />
            ))}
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

      {/* 3. 可选课代表目录（仅当存在条目时渲染） */}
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
              const visibleItems =
                isFoldable && !isExpanded
                  ? notes.items.slice(0, CHAPTER_PREVIEW_LIMIT)
                  : notes.items;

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

                  <ul className="divide-y divide-line border-t border-b border-line">
                    {visibleItems.map((item, idx) => (
                      <li key={`${item.page}-${item.startSec}-${idx}`}>
                        <a
                          href={safeBuildBilibiliVideoUrl(video.bvid, {
                            pageNum: item.page,
                            startSec: item.startSec,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2 flex items-center gap-2.5 min-w-0 hover:bg-surface-elevated/50 transition-colors duration-150 ui-focus-ring"
                        >
                          <span className="ui-timestamp shrink-0 tabular-nums">
                            {hasMultiplePages
                              ? `P${item.page} ${formatSeconds(item.startSec)}`
                              : formatSeconds(item.startSec)}
                          </span>
                          <span className="text-sm text-ink truncate flex-1 min-w-0">
                            {item.title}
                          </span>
                          <ExternalLink
                            className="size-3.5 shrink-0 text-ink-muted"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>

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
                        {isExpanded ? (
                          <>
                            <ChevronUp
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>收起目录</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown
                              className="size-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>
                              展开完整目录（共 {notes.items.length} 条）
                            </span>
                          </>
                        )}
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="3xl"
        className="max-w-3xl max-h-[85vh] sm:max-h-[85vh]"
      >
        <DialogHeader>
          {activeDetail ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted tabular-nums">
                <span className="font-medium text-ink-secondary">
                  {activeDetail.streamDate}
                </span>
                {activeDetail.startTime && (
                  <span>{activeDetail.startTime} 开播</span>
                )}
                {durationLabel && <span>{durationLabel}</span>}
              </div>
              <DialogTitle className="pr-2">{activeDetail.title}</DialogTitle>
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
            </>
          ) : (
            <>
              <DialogTitle>直播场次详情</DialogTitle>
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

        <DialogBody className="space-y-6">
          {loading ? (
            <div aria-label="正在加载直播场次详情" className="space-y-4">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-20 w-full rounded-control" />
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-14 w-full rounded-control" />
              <Skeleton className="h-14 w-full rounded-control" />
            </div>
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
              {/* 1. 当晚关联作品 */}
              {activeDetail.works.length > 0 && (
                <section aria-labelledby={worksHeadingId} className="space-y-2.5">
                  <h3
                    id={worksHeadingId}
                    className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
                  >
                    当晚关联作品
                  </h3>
                  <div className="divide-y divide-line border-t border-b border-line">
                    {activeDetail.works.map((sw) => {
                      const subtitle =
                        sw.progressNote?.trim() ||
                        (sw.episodeEnd !== null ? `EP${sw.episodeEnd}` : null);

                      return (
                        <WorkCompactRow
                          key={sw.workId}
                          work={sw.work}
                          subtitle={subtitle}
                          to={`/works/${encodeURIComponent(sw.work.slug)}`}
                          onNavigate={onNavigateWork}
                        />
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 2. 录播与目录 / 相关切片（按需双分段切换） */}
              {hasClips ? (
                <div className="space-y-4">
                  <div
                    role="tablist"
                    aria-label="直播录播与相关切片切换"
                    className="inline-flex items-center rounded-control border border-line bg-surface-muted p-0.5 shrink-0"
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
                        "inline-flex items-center gap-1.5 h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring tabular-nums",
                        activeTab === "recordings"
                          ? "bg-surface text-ink shadow-card"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      <span>录播与目录</span>
                      <span
                        className={cn(
                          "text-[11px]",
                          activeTab === "recordings"
                            ? "text-ink-secondary"
                            : "text-ink-muted",
                        )}
                      >
                        {activeVideos.length}
                      </span>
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
                        "inline-flex items-center gap-1.5 h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring tabular-nums",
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
  );
}
