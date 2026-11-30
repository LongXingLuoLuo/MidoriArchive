import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  List,
  ListVideo,
  RotateCcw,
  Scissors,
  Search,
  VideoOff,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { buildBilibiliSpaceUrl, formatSeconds } from "@/shared/bilibili";
import type {
  PublicCalendarDayDto,
  PublicStreamDetailDto,
  PublicStreamSummaryDto,
} from "@/shared/types";
import {
  fetchPublicStreamDetail,
  fetchPublicStreams,
  formatStreamDuration,
  isAbortError,
  PublicApiError,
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
  Input,
  Skeleton,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

type ViewMode = "list" | "calendar";

const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"] as const;
const LIST_PAGE_SIZE = 30;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

function getCurrentBeijingMonth(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    if (year && month) return `${year}-${month}`;
  } catch {
    // Fallback to local clock if Intl timeZone is unavailable
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function getCurrentBeijingDate(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function parseMonth(raw: string | null): string {
  if (raw && MONTH_REGEX.test(raw)) return raw;
  return getCurrentBeijingMonth();
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthHeading(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}

interface CalendarCell {
  key: string;
  date: string | null;
  dayNumber: number | null;
}

function buildMonthGrid(month: string): CalendarCell[] {
  const [year, monthNum] = month.split("-").map(Number);
  const firstDow = new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay();
  const leadingBlanks = (firstDow + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const trailingBlanks = (7 - ((leadingBlanks + daysInMonth) % 7)) % 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({ key: `lead-${i}`, date: null, dayNumber: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(monthNum).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ key: date, date, dayNumber: day });
  }
  for (let i = 0; i < trailingBlanks; i++) {
    cells.push({ key: `trail-${i}`, date: null, dayNumber: null });
  }
  return cells;
}

function StreamListSkeleton() {
  return (
    <div
      aria-label="正在加载直播记录"
      className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden"
    >
      {Array.from({ length: 6 }).map((_, idx) => (
        <div
          key={idx}
          className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-3"
        >
          <div className="sm:w-28 space-y-1.5 shrink-0">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-16" />
          </div>
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <div className="flex gap-1.5">
              <Skeleton className="h-5 w-16 rounded-pill" />
              <Skeleton className="h-5 w-14 rounded-pill" />
            </div>
          </div>
          <Skeleton className="h-8 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

interface StreamRowProps {
  stream: PublicStreamSummaryDto;
  onOpenDetail: (id: string) => void;
}

function StreamRow({ stream, onOpenDetail }: StreamRowProps) {
  const durationLabel = formatStreamDuration(stream.durationSec);

  return (
    <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center gap-3 transition-colors duration-150 hover:bg-surface-elevated/45 min-w-0">
      {/* 左侧日期与时刻 */}
      <div className="flex sm:flex-col items-baseline sm:items-start gap-2 sm:gap-0.5 sm:w-28 shrink-0 tabular-nums">
        <span className="text-sm font-semibold text-ink">
          {stream.streamDate}
        </span>
        <span className="text-xs text-ink-muted">
          {[stream.startTime, durationLabel].filter(Boolean).join(" · ") ||
            "北京时间"}
        </span>
      </div>

      {/* 中间标题、关联作品与快捷标签 */}
      <div className="min-w-0 flex-1 space-y-2">
        <button
          type="button"
          onClick={() => onOpenDetail(stream.id)}
          className="block max-w-full text-left text-sm sm:text-[15px] font-medium text-ink leading-snug line-clamp-2 hover:text-accent transition-colors duration-150 cursor-pointer rounded-control ui-focus-ring"
        >
          {stream.title}
        </button>

        {(stream.works.length > 0 || stream.quickTags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {stream.works.map((work) => (
              <Link
                key={work.id}
                to={`/works/${encodeURIComponent(work.slug)}`}
                className="inline-flex items-center gap-1 max-w-[200px] px-2 py-0.5 rounded-pill border border-line bg-surface-muted text-xs text-ink-secondary hover:border-line-strong hover:text-ink transition-colors duration-150 ui-focus-ring"
              >
                <Film
                  className="size-3 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="truncate">{work.title}</span>
              </Link>
            ))}
            {stream.quickTags.map((tag) => (
              <Badge key={tag} variant="default">
                {tag}
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* 右侧录播计数与详情入口 */}
      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0">
        <div className="flex items-center gap-2 text-xs tabular-nums">
          {stream.activeVideoCount > 0 ? (
            <span className="text-ink-secondary">
              {stream.activeVideoCount} 录播
              {stream.clipCount > 0 ? ` · ${stream.clipCount} 切片` : ""}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-ink-muted">
              <VideoOff
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>暂缺录播</span>
              {stream.clipCount > 0 ? ` · ${stream.clipCount} 切片` : ""}
            </span>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => onOpenDetail(stream.id)}
        >
          详情
        </Button>
      </div>
    </div>
  );
}

interface StreamDetailDialogProps {
  streamId: string | null;
  onClose: () => void;
}

function StreamDetailDialog({ streamId, onClose }: StreamDetailDialogProps) {
  const [detail, setDetail] = useState<PublicStreamDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [showBroken, setShowBroken] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!streamId) {
      setDetail(null);
      setError(null);
      setNotFound(false);
      setLoading(false);
      setShowBroken(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setNotFound(false);
    setShowBroken(false);

    fetchPublicStreamDetail(streamId, controller.signal)
      .then((item) => {
        setDetail(item);
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        if (err instanceof PublicApiError && err.status === 404) {
          setNotFound(true);
          return;
        }
        setError(
          err instanceof Error && err.message
            ? err.message
            : "场次详情加载失败，请稍后重试。",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [streamId, reloadTick]);

  const activeVideos = useMemo(
    () => detail?.videos.filter((v) => v.availability === "active") ?? [],
    [detail],
  );
  const brokenVideos = useMemo(
    () => detail?.videos.filter((v) => v.availability !== "active") ?? [],
    [detail],
  );
  const videosWithChapters = useMemo(
    () =>
      detail?.videos.filter(
        (v) => v.chapterNotes && v.chapterNotes.items.length > 0,
      ) ?? [],
    [detail],
  );
  const durationLabel = detail ? formatStreamDuration(detail.durationSec) : null;

  return (
    <Dialog
      open={Boolean(streamId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="2xl">
        <DialogHeader>
          {detail ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted tabular-nums">
                <span className="font-medium text-ink-secondary">
                  {detail.streamDate}
                </span>
                {detail.startTime && <span>{detail.startTime} 开播</span>}
                {durationLabel && <span>{durationLabel}</span>}
              </div>
              <DialogTitle className="pr-2">{detail.title}</DialogTitle>
              {detail.quickTags.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {detail.quickTags.map((tag) => (
                    <Badge key={tag} variant="default">
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : (
                <DialogDescription className="sr-only">
                  单场直播详情与录播源列表
                </DialogDescription>
              )}
            </>
          ) : (
            <>
              <DialogTitle>直播场次详情</DialogTitle>
              <DialogDescription className="sr-only">
                正在读取直播场次详情
              </DialogDescription>
            </>
          )}
        </DialogHeader>

        <DialogBody className="space-y-6">
          {loading ? (
            <div className="space-y-4">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-20 w-full rounded-control" />
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-14 w-full rounded-control" />
              <Skeleton className="h-14 w-full rounded-control" />
            </div>
          ) : notFound ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-ink-secondary">
                未找到该直播场次记录。
              </p>
            </div>
          ) : error || !detail ? (
            <div className="py-10 text-center flex flex-col items-center gap-3">
              <AlertCircle
                className="size-5 text-status-danger"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <p className="text-sm text-ink-secondary">
                {error ?? "场次详情加载失败。"}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setReloadTick((n) => n + 1)}
              >
                <RotateCcw
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>重试</span>
              </Button>
            </div>
          ) : (
            <>
              {/* 1. 当晚关联作品 */}
              {detail.works.length > 0 && (
                <section aria-labelledby="dialog-works-heading" className="space-y-2.5">
                  <h3
                    id="dialog-works-heading"
                    className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
                  >
                    当晚关联作品
                  </h3>
                  <div className="divide-y divide-line border-t border-b border-line">
                    {detail.works.map((sw) => (
                      <Link
                        key={sw.workId}
                        to={`/works/${encodeURIComponent(sw.work.slug)}`}
                        onClick={onClose}
                        className="group py-2.5 flex items-center gap-3 min-w-0 hover:bg-surface-elevated/50 transition-colors duration-150 ui-focus-ring"
                      >
                        <div className="w-24 sm:w-28 shrink-0">
                          <CoverMedia
                            coverUrl={sw.work.coverUrl}
                            posterUrl={sw.work.posterUrl}
                            title={sw.work.title}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-medium text-ink truncate group-hover:text-accent transition-colors">
                            {sw.work.title}
                          </p>
                          {(sw.episodeEnd !== null || sw.progressNote) && (
                            <p className="text-xs text-ink-secondary truncate tabular-nums">
                              {[
                                sw.episodeEnd !== null
                                  ? `看到第 ${sw.episodeEnd} 集`
                                  : null,
                                sw.progressNote,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                        </div>
                        <ChevronRight
                          className="size-4 shrink-0 text-ink-muted group-hover:text-accent transition-colors"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {/* 2. 完整录播池 */}
              <section aria-labelledby="dialog-videos-heading" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3
                    id="dialog-videos-heading"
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
                  <div className="py-4 px-3 rounded-control border border-line bg-surface-muted flex items-center gap-2 text-xs text-ink-muted">
                    <VideoOff
                      className="size-4 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>本场暂无可用 B 站录播。</span>
                  </div>
                ) : (
                  <ul className="divide-y divide-line border-t border-b border-line">
                    {activeVideos.map((video) => (
                      <li
                        key={video.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-medium text-ink line-clamp-2 leading-snug">
                            {video.title}
                          </p>
                          <p className="text-xs text-ink-muted truncate tabular-nums">
                            UP 主：{video.uploaderName}
                            {video.pages.length > 1
                              ? ` · 共 ${video.pages.length}P`
                              : ""}
                          </p>
                        </div>
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="shrink-0 self-start sm:self-center"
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
                      </li>
                    ))}
                  </ul>
                )}

                {brokenVideos.length > 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowBroken((prev) => !prev)}
                      aria-expanded={showBroken}
                      className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink cursor-pointer transition-colors ui-focus-ring rounded-control"
                    >
                      <span>
                        {showBroken
                          ? "收起已失效录播"
                          : `展开已失效录播（${brokenVideos.length}）`}
                      </span>
                      {showBroken ? (
                        <ChevronUp
                          className="size-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="size-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    {showBroken && (
                      <ul className="mt-2 divide-y divide-line border-t border-line">
                        {brokenVideos.map((video) => (
                          <li
                            key={video.id}
                            className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0 text-xs text-ink-muted"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate line-through">
                                {video.title}
                              </p>
                              <p className="truncate">
                                UP 主：{video.uploaderName} · 已失效
                              </p>
                            </div>
                            <a
                              href={safeBuildBilibiliVideoUrl(video.bvid)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 hover:text-ink shrink-0 ui-focus-ring rounded-control"
                            >
                              <span>原稿链接</span>
                              <ExternalLink
                                className="size-3.5"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </section>

              {/* 3. 可选课代表目录（仅当存在条目时渲染） */}
              {videosWithChapters.length > 0 && (
                <section
                  aria-labelledby="dialog-chapters-heading"
                  className="space-y-3"
                >
                  <div className="flex items-center gap-1.5">
                    <ListVideo
                      className="size-4 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h3
                      id="dialog-chapters-heading"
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
                            <span className="truncate">
                              整理：
                              {notes.authorUid ? (
                                <a
                                  href={buildBilibiliSpaceUrl(notes.authorUid)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-ink-secondary hover:text-accent hover:underline"
                                >
                                  {notes.authorName}
                                </a>
                              ) : (
                                <span className="text-ink-secondary">
                                  {notes.authorName}
                                </span>
                              )}
                            </span>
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
                                  className="py-2 flex items-center gap-2.5 min-w-0 hover:bg-surface-elevated/50 transition-colors ui-focus-ring"
                                >
                                  <span className="ui-timestamp shrink-0">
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
              {detail.clips.length > 0 && (
                <section
                  aria-labelledby="dialog-clips-heading"
                  className="space-y-2.5"
                >
                  <div className="flex items-center gap-1.5">
                    <Scissors
                      className="size-4 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h3
                      id="dialog-clips-heading"
                      className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
                    >
                      本场相关切片（{detail.clips.length}）
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {detail.clips.map((clip) => (
                      <a
                        key={clip.id}
                        href={safeBuildBilibiliVideoUrl(clip.bvid)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block min-w-0 rounded-control ui-focus-ring"
                      >
                        <CoverMedia
                          coverUrl={clip.coverUrl}
                          title={clip.title}
                          badge={
                            clip.durationSec !== null && clip.durationSec > 0 ? (
                              <span className="inline-block rounded-control border border-line bg-surface/90 px-1.5 py-0.5 font-mono text-[11px] leading-none text-ink tabular-nums backdrop-blur-xs">
                                {formatSeconds(clip.durationSec)}
                              </span>
                            ) : null
                          }
                        />
                        <div className="pt-1.5 space-y-0.5 min-w-0">
                          <p className="text-xs sm:text-sm font-medium text-ink line-clamp-2 group-hover:text-accent transition-colors">
                            {clip.title}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            {clip.uploaderName}
                          </p>
                        </div>
                      </a>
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

export function StreamsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const view: ViewMode =
    searchParams.get("view") === "calendar" ? "calendar" : "list";
  const month = parseMonth(searchParams.get("month"));
  const quickTag = searchParams.get("quickTag") ?? "";
  const qParam = searchParams.get("q") ?? "";
  const activeStreamId = searchParams.get("stream");

  const [searchInput, setSearchInput] = useState(qParam);
  const [items, setItems] = useState<PublicStreamSummaryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [availableQuickTags, setAvailableQuickTags] = useState<string[]>([]);
  const [calendarDays, setCalendarDays] = useState<PublicCalendarDayDto[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const debounceRef = useRef<number | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const todayBeijing = useMemo(() => getCurrentBeijingDate(), []);
  const currentMonthBeijing = useMemo(() => getCurrentBeijingMonth(), []);

  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

  const updateParams = useCallback(
    (patch: {
      view?: ViewMode;
      month?: string | null;
      quickTag?: string;
      q?: string;
      stream?: string | null;
    }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          if (patch.view !== undefined) {
            if (patch.view === "list") {
              next.delete("view");
              next.delete("month");
            } else {
              next.set("view", "calendar");
              if (!next.get("month") && patch.month === undefined) {
                next.set("month", getCurrentBeijingMonth());
              }
            }
          }

          if (patch.month !== undefined) {
            if (patch.month) next.set("month", patch.month);
            else next.delete("month");
          }

          if (patch.quickTag !== undefined) {
            if (patch.quickTag) next.set("quickTag", patch.quickTag);
            else next.delete("quickTag");
          }

          if (patch.q !== undefined) {
            const trimmed = patch.q.trim();
            if (trimmed) next.set("q", trimmed);
            else next.delete("q");
          }

          if (patch.stream !== undefined) {
            if (patch.stream) next.set("stream", patch.stream);
            else next.delete("stream");
          }

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    if (searchInput.trim() === qParam.trim()) {
      return;
    }

    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      updateParams({ q: searchInput });
    }, 300);

    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [searchInput, qParam, updateParams]);

  useEffect(() => {
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchPublicStreams(
      {
        month: view === "calendar" ? month : null,
        quickTag: quickTag || null,
        q: qParam,
        limit: view === "calendar" ? 100 : LIST_PAGE_SIZE,
        offset: 0,
      },
      controller.signal,
    )
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setAvailableQuickTags(res.availableQuickTags);
        setCalendarDays(res.calendarDays);

        if (view === "calendar") {
          setSelectedDate((prev) => {
            if (prev && res.calendarDays.some((d) => d.date === prev)) {
              return prev;
            }
            const latestDay = res.calendarDays[res.calendarDays.length - 1];
            return latestDay ? latestDay.date : null;
          });
        }
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : "直播记录加载失败，请稍后重试。",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [view, month, quickTag, qParam, reloadTick]);

  const handleLoadMore = async () => {
    if (loadingMore || items.length >= total) return;
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    setLoadingMore(true);

    try {
      const res = await fetchPublicStreams(
        {
          month: null,
          quickTag: quickTag || null,
          q: qParam,
          limit: LIST_PAGE_SIZE,
          offset: items.length,
        },
        controller.signal,
      );
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const appended = res.items.filter((x) => !seen.has(x.id));
        return [...prev, ...appended];
      });
      setTotal(res.total);
    } catch (err: unknown) {
      if (isAbortError(err)) return;
    } finally {
      if (!controller.signal.aborted) {
        setLoadingMore(false);
      }
    }
  };

  const openStreamDetail = useCallback(
    (id: string) => {
      updateParams({ stream: id });
    },
    [updateParams],
  );

  const closeStreamDetail = useCallback(() => {
    updateParams({ stream: null });
  }, [updateParams]);

  const handleSearchKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      updateParams({ q: searchInput });
    }
  };

  const handleClearSearch = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSearchInput("");
    updateParams({ q: "" });
  };

  const hasFilters = Boolean(quickTag || qParam.trim());

  const handleClearFilters = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSearchInput("");
    updateParams({ quickTag: "", q: "" });
  };

  const calendarDayMap = useMemo(() => {
    const map = new Map<string, PublicCalendarDayDto>();
    for (const day of calendarDays) {
      map.set(day.date, day);
    }
    return map;
  }, [calendarDays]);

  const calendarCells = useMemo(() => buildMonthGrid(month), [month]);

  const selectedDayStreams = useMemo(() => {
    if (!selectedDate) return [];
    return items.filter((s) => s.streamDate === selectedDate);
  }, [items, selectedDate]);

  const handleDayClick = (date: string) => {
    const day = calendarDayMap.get(date);
    if (!day) return;
    setSelectedDate(date);
    if (day.streamIds.length === 1) {
      openStreamDetail(day.streamIds[0]);
    }
  };

  return (
    <div className="min-w-0">
      <h1 className="sr-only">直播记录</h1>

      {/* 吸顶筛选栏 */}
      <section
        aria-label="直播记录筛选"
        className="sticky top-14 z-20 -mx-3 sm:-mx-6 px-3 sm:px-6 py-3 mb-5 bg-canvas/95 backdrop-blur-md border-b border-line space-y-2.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* 列表 / 月度日历视图切换 */}
          <div
            role="group"
            aria-label="切换视图模式"
            className="inline-flex items-center self-start rounded-control border border-line bg-surface-muted p-0.5 shrink-0"
          >
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => updateParams({ view: "list" })}
              className={cn(
                "inline-flex items-center gap-1.5 h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                view === "list"
                  ? "bg-surface text-ink shadow-card"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <List className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span>列表</span>
            </button>
            <button
              type="button"
              aria-pressed={view === "calendar"}
              onClick={() => updateParams({ view: "calendar", month })}
              className={cn(
                "inline-flex items-center gap-1.5 h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium cursor-pointer transition-colors duration-150 ui-focus-ring",
                view === "calendar"
                  ? "bg-surface text-ink shadow-card"
                  : "text-ink-secondary hover:text-ink",
              )}
            >
              <CalendarDays
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>月历</span>
            </button>
          </div>

          {/* 即时搜索框 */}
          <div className="relative flex-1 min-w-0 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="搜索场次标题、作品或标签..."
              aria-label="搜索直播记录"
              className="pl-9 pr-9"
            />
            {searchInput.length > 0 && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="清空搜索"
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* 动态快捷标签筛选芯片 */}
        {availableQuickTags.length > 0 && (
          <div
            role="group"
            aria-label="快捷标签筛选"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              aria-pressed={!quickTag}
              onClick={() => updateParams({ quickTag: "" })}
              className={cn(
                "inline-flex shrink-0 items-center h-7 px-2.5 rounded-pill border text-xs font-medium cursor-pointer select-none whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                !quickTag
                  ? "bg-accent border-accent text-accent-ink"
                  : "bg-surface border-line text-ink-secondary hover:border-line-strong hover:text-ink",
              )}
            >
              全部场次
            </button>
            {availableQuickTags.map((tag) => {
              const active = quickTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    updateParams({ quickTag: active ? "" : tag })
                  }
                  className={cn(
                    "inline-flex shrink-0 items-center h-7 px-2.5 rounded-pill border text-xs font-medium cursor-pointer select-none whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                    active
                      ? "bg-accent border-accent text-accent-ink"
                      : "bg-surface border-line text-ink-secondary hover:border-line-strong hover:text-ink",
                  )}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 主体内容：列表视图 vs 月度日历视图 */}
      {error ? (
        <div
          role="alert"
          className="py-16 px-4 text-center flex flex-col items-center gap-3"
        >
          <AlertCircle
            className="size-5 text-status-danger"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="text-sm text-ink-secondary">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            <RotateCcw
              className="size-4"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>重试</span>
          </Button>
        </div>
      ) : view === "list" ? (
        loading ? (
          <StreamListSkeleton />
        ) : items.length === 0 ? (
          <div className="py-16 px-4 text-center flex flex-col items-center gap-3">
            <Clock
              className="size-5 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm text-ink-secondary">
              {hasFilters
                ? "没有找到符合当前筛选条件的直播记录。"
                : "暂未收录公开直播记录。"}
            </p>
            {hasFilters && (
              <Button variant="outline" size="sm" onClick={handleClearFilters}>
                清空筛选
              </Button>
            )}
          </div>
        ) : (
          <section aria-label="直播记录列表" className="space-y-4">
            <p className="text-xs text-ink-muted tabular-nums">
              共 {total} 场记录 · 按开播时间倒序
            </p>

            <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
              {items.map((stream) => (
                <StreamRow
                  key={stream.id}
                  stream={stream}
                  onOpenDetail={openStreamDetail}
                />
              ))}
            </div>

            {items.length < total && (
              <div className="flex justify-center pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                >
                  {loadingMore ? "加载中..." : `加载更多（已显示 ${items.length} / ${total}）`}
                </Button>
              </div>
            )}
          </section>
        )
      ) : (
        <section aria-label="月度直播日历" className="space-y-5">
          {/* 月份切换头 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-base sm:text-lg font-semibold ui-display-heading tabular-nums">
                {formatMonthHeading(month)}
              </h2>
              {!loading && (
                <span className="text-xs text-ink-muted tabular-nums">
                  本月 {total} 场直播
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="icon"
                className="size-8"
                aria-label="上个月"
                onClick={() =>
                  updateParams({
                    view: "calendar",
                    month: shiftMonth(month, -1),
                  })
                }
              >
                <ChevronLeft
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={month === currentMonthBeijing}
                onClick={() =>
                  updateParams({
                    view: "calendar",
                    month: currentMonthBeijing,
                  })
                }
              >
                回到本月
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="size-8"
                aria-label="下个月"
                onClick={() =>
                  updateParams({
                    view: "calendar",
                    month: shiftMonth(month, 1),
                  })
                }
              >
                <ChevronRight
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </div>

          {/* 7 列月历网格（周一至周日） */}
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <div className="grid grid-cols-7 border-b border-line bg-surface-muted text-center text-xs font-medium text-ink-muted">
              {WEEKDAY_LABELS.map((label) => (
                <div key={label} className="py-2">
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {calendarCells.map((cell, index) => {
                const isLastCol = (index + 1) % 7 === 0;
                const isLastRow = index >= calendarCells.length - 7;
                const borderClasses = cn(
                  !isLastCol && "border-r border-line",
                  !isLastRow && "border-b border-line",
                );

                if (!cell.date || cell.dayNumber === null) {
                  return (
                    <div
                      key={cell.key}
                      aria-hidden="true"
                      className={cn(
                        "min-h-[60px] sm:min-h-[88px] bg-surface-muted/40",
                        borderClasses,
                      )}
                    />
                  );
                }

                const dayInfo = calendarDayMap.get(cell.date);
                const isSelected = selectedDate === cell.date;
                const isToday = cell.date === todayBeijing;
                const summaryHint =
                  dayInfo?.workTitles[0] ?? dayInfo?.quickTags[0] ?? null;

                if (!dayInfo) {
                  return (
                    <div
                      key={cell.key}
                      className={cn(
                        "min-h-[60px] sm:min-h-[88px] p-1.5 sm:p-2 flex flex-col justify-between",
                        borderClasses,
                      )}
                    >
                      <span
                        className={cn(
                          "text-xs tabular-nums",
                          isToday
                            ? "font-semibold text-accent"
                            : "text-ink-muted",
                        )}
                      >
                        {cell.dayNumber}
                      </span>
                    </div>
                  );
                }

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => handleDayClick(cell.date!)}
                    aria-pressed={isSelected}
                    aria-label={`${cell.date}，共 ${dayInfo.streamCount} 场直播`}
                    className={cn(
                      "min-h-[60px] sm:min-h-[88px] p-1.5 sm:p-2 text-left flex flex-col justify-between gap-1 cursor-pointer transition-colors duration-150 min-w-0 ui-focus-ring",
                      borderClasses,
                      isSelected
                        ? "bg-accent-soft"
                        : "hover:bg-surface-elevated",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={cn(
                          "text-xs font-semibold tabular-nums",
                          isSelected || isToday ? "text-accent" : "text-ink",
                        )}
                      >
                        {cell.dayNumber}
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 rounded-pill shrink-0",
                          dayInfo.hasActiveVideo
                            ? "bg-accent"
                            : "bg-line-strong",
                        )}
                      />
                    </div>

                    <div className="space-y-0.5 min-w-0 w-full">
                      <span className="block text-[11px] font-medium text-ink-secondary tabular-nums truncate">
                        {dayInfo.streamCount} 场
                      </span>
                      {summaryHint && (
                        <span className="hidden sm:block text-[11px] text-ink-muted truncate">
                          {summaryHint}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 日历下方：当日场次列表 */}
          {loading ? (
            <StreamListSkeleton />
          ) : selectedDate && selectedDayStreams.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink tabular-nums">
                  {selectedDate} 当日场次
                </h3>
                <span className="text-xs text-ink-muted tabular-nums">
                  {selectedDayStreams.length} 场
                </span>
              </div>
              <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
                {selectedDayStreams.map((stream) => (
                  <StreamRow
                    key={stream.id}
                    stream={stream}
                    onOpenDetail={openStreamDetail}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="py-10 px-4 text-center flex flex-col items-center gap-3">
              <p className="text-sm text-ink-secondary">
                {hasFilters
                  ? `${formatMonthHeading(month)}没有符合当前筛选条件的直播记录。`
                  : `${formatMonthHeading(month)}暂无公开直播记录。`}
              </p>
              {hasFilters && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearFilters}
                >
                  清空筛选
                </Button>
              )}
            </div>
          )}
        </section>
      )}

      {/* 单场直播详情宽幅居中弹窗（同步 URL Query ?stream=<id>） */}
      <StreamDetailDialog
        streamId={activeStreamId}
        onClose={closeStreamDetail}
      />
    </div>
  );
}
