import { useId, useMemo } from "react";
import {
  AlertCircle,
  ExternalLink,
  ListVideo,
  RotateCcw,
  Scissors,
} from "lucide-react";
import { formatSeconds } from "@/shared/bilibili";
import type { PublicStreamDetailDto } from "@/shared/types";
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
import { BiliUserChip } from "./BiliUser";
import { ClipRow } from "./ClipCard";
import {
  BrokenRecordingsDisclosure,
  RecordingMissingNotice,
  RecordingSourceRow,
} from "./RecordingItem";
import { WorkCompactRow } from "./WorkCard";

export interface StreamDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: PublicStreamDetailDto | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onNavigateWork?: () => void;
}

export function StreamDetailDialog({
  open,
  onOpenChange,
  detail,
  loading = false,
  error = null,
  onRetry,
  onNavigateWork,
}: StreamDetailDialogProps) {
  const headingIdBase = useId();
  const worksHeadingId = `${headingIdBase}-works`;
  const videosHeadingId = `${headingIdBase}-videos`;
  const chaptersHeadingId = `${headingIdBase}-chapters`;
  const clipsHeadingId = `${headingIdBase}-clips`;

  const activeDetail = !loading && !error ? detail : null;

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="2xl" className="max-h-[85vh] sm:max-h-[85vh]">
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

              {/* 2. 完整录播池 */}
              <section
                aria-labelledby={videosHeadingId}
                className="space-y-2.5"
              >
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

                {activeVideos.length === 0 ? (
                  <RecordingMissingNotice
                    reason={brokenVideos.length > 0 ? "broken" : "missing"}
                    variant="banner"
                  />
                ) : (
                  <ul className="divide-y divide-line border-t border-b border-line">
                    {activeVideos.map((video) => (
                      <li key={video.id}>
                        <RecordingSourceRow video={video} />
                      </li>
                    ))}
                  </ul>
                )}

                {brokenVideos.length > 0 && (
                  <BrokenRecordingsDisclosure
                    key={activeDetail.id}
                    videos={brokenVideos}
                    collapsedLabel={`展开已失效录播（${brokenVideos.length}）`}
                    expandedLabel="收起已失效录播"
                    density="default"
                    className="pt-1"
                  />
                )}
              </section>

              {/* 3. 可选课代表目录（仅当存在条目时渲染） */}
              {videosWithChapters.length > 0 && (
                <section
                  aria-labelledby={chaptersHeadingId}
                  className="space-y-3"
                >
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
                            </span>
                          </div>

                          <ul className="divide-y divide-line border-t border-b border-line">
                            {notes.items.map((item, idx) => (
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
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 4. 本场相关切片 */}
              {activeDetail.clips.length > 0 && (
                <section
                  aria-labelledby={clipsHeadingId}
                  className="space-y-2.5"
                >
                  <div className="flex items-center gap-1.5">
                    <Scissors
                      className="size-4 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h3
                      id={clipsHeadingId}
                      className="text-xs font-semibold uppercase tracking-wide text-ink-muted tabular-nums"
                    >
                      本场相关切片（{activeDetail.clips.length}）
                    </h3>
                  </div>

                  <div className="divide-y divide-line border-t border-b border-line">
                    {activeDetail.clips.map((clip) => (
                      <ClipRow
                        key={clip.id}
                        clip={clip}
                        density="compact"
                        showPubDate={false}
                        className="px-1.5"
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
