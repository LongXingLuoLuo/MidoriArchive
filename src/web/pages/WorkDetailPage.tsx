import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Film,
  RotateCcw,
  Scissors,
} from "lucide-react";
import { Link, useParams } from "react-router";
import { siteConfig } from "@/config/site.config";
import type {
  PublicWorkDetailDto,
  PublicWorkStreamEntryDto,
  WorkStatus,
} from "@/shared/types";
import {
  fetchPublicWorkDetail,
  formatStreamDuration,
  formatWorkProgressSummary,
  isAbortError,
  PublicApiError,
  resolveWorkAnchorAction,
} from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  BrokenRecordingsDisclosure,
  ClipCard,
  RecordingJumpButton,
  RecordingMissingNotice,
  RecordingSourceRow,
} from "@/web/components/domain";
import { Badge, Button, Skeleton } from "@/web/components/ui";

function statusBadgeVariant(
  status: WorkStatus,
): "accent" | "success" | "warn" {
  if (status === "completed") return "success";
  if (status === "paused") return "warn";
  return "accent";
}

function WorkDetailSkeleton() {
  return (
    <div aria-label="正在加载作品详情" className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] gap-5 sm:gap-6 pb-6 border-b border-line">
        <Skeleton className="w-full aspect-video rounded-control" />
        <div className="space-y-3">
          <Skeleton className="h-7 w-2/3" />
          <div className="flex gap-2">
            <Skeleton className="h-5 w-16 rounded-pill" />
            <Skeleton className="h-5 w-16 rounded-pill" />
          </div>
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-2 w-full max-w-md rounded-pill" />
        </div>
      </div>
      <div className="rounded-card border border-line bg-surface divide-y divide-line">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-2 flex-1">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-4 w-3/4" />
            </div>
            <Skeleton className="h-8 w-28" />
          </div>
        ))}
      </div>
    </div>
  );
}

interface WatchlistRowProps {
  entry: PublicWorkStreamEntryDto;
  workId: string;
  orderNumber: number;
}

function WatchlistRow({ entry, workId, orderNumber }: WatchlistRowProps) {
  const [expanded, setExpanded] = useState(false);

  const activeVideos = useMemo(
    () => entry.videos.filter((v) => v.availability === "active"),
    [entry.videos],
  );
  const brokenVideos = useMemo(
    () => entry.videos.filter((v) => v.availability !== "active"),
    [entry.videos],
  );

  const primaryAction = entry.primaryVideo
    ? resolveWorkAnchorAction(entry.primaryVideo.bvid, entry.primaryAnchor)
    : null;

  const extraActiveVideos = useMemo(
    () =>
      entry.primaryVideo
        ? activeVideos.filter((v) => v.id !== entry.primaryVideo?.id)
        : activeVideos,
    [activeVideos, entry.primaryVideo],
  );

  const backupCount = extraActiveVideos.length + brokenVideos.length;
  const durationLabel = formatStreamDuration(entry.durationSec);

  return (
    <div className="px-4 py-3.5 sm:px-5 sm:py-4 transition-colors duration-150 hover:bg-surface-elevated/45">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        {/* 左侧信息区 */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted tabular-nums">
            <span className="font-mono font-medium text-ink-secondary">
              #{String(orderNumber).padStart(2, "0")}
            </span>
            <span className="text-ink-secondary font-medium">
              {entry.streamDate}
            </span>
            {entry.startTime && <span>{entry.startTime}</span>}
            {durationLabel && <span>{durationLabel}</span>}
            {entry.episodeEnd !== null && (
              <span className="text-accent font-medium">
                看到第 {entry.episodeEnd} 集
              </span>
            )}
            {entry.progressNote && (
              <span className="text-ink-secondary truncate max-w-full">
                {entry.progressNote}
              </span>
            )}
          </div>

          <h3 className="text-sm font-medium text-ink leading-snug line-clamp-2">
            {entry.title}
          </h3>
        </div>

        {/* 右侧主操作与备用源展开 */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          {primaryAction && entry.primaryVideo ? (
            <RecordingJumpButton
              action={primaryAction}
              uploaderName={entry.primaryVideo.uploaderName}
            />
          ) : (
            <RecordingMissingNotice
              reason={brokenVideos.length > 0 ? "broken" : "missing"}
              variant="pill"
            />
          )}

          {backupCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="text-ink-secondary tabular-nums"
            >
              <span>
                {extraActiveVideos.length > 0
                  ? `备用源 (${backupCount})`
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
        </div>
      </div>

      {/* 行内展开的备用源与失效源留档（单层分割线，不嵌套卡片） */}
      {expanded && backupCount > 0 && (
        <div className="mt-3 pt-3 border-t border-line space-y-2.5 text-xs">
          {entry.primaryVideo && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-ink-muted">
              <span className="truncate min-w-0">
                主录播来源：{entry.primaryVideo.uploaderName}
              </span>
              <Link
                to={`/streams?stream=${encodeURIComponent(entry.streamId)}`}
                className="text-accent hover:underline shrink-0 ui-focus-ring rounded-control"
              >
                查看当场完整记录
              </Link>
            </div>
          )}

          {extraActiveVideos.length > 0 && (
            <ul className="divide-y divide-line">
              {extraActiveVideos.map((video) => {
                const action = resolveWorkAnchorAction(
                  video.bvid,
                  video.workAnchors[workId],
                );
                return (
                  <li
                    key={video.id}
                    className="first:[&>div]:pt-0 last:[&>div]:pb-0"
                  >
                    <RecordingSourceRow
                      video={video}
                      density="compact"
                      action={{
                        href: action.href,
                        label: action.label,
                        style: "link",
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {brokenVideos.length > 0 && (
            <BrokenRecordingsDisclosure
              videos={brokenVideos}
              collapsible={extraActiveVideos.length > 0}
              defaultOpen={extraActiveVideos.length === 0}
              collapsedLabel={`展开已失效历史源（${brokenVideos.length}）`}
              expandedLabel={
                extraActiveVideos.length > 0
                  ? `收起已失效历史源（${brokenVideos.length}）`
                  : `已失效历史源留档（${brokenVideos.length}）`
              }
              density="compact"
              className="pt-1"
            />
          )}
        </div>
      )}
    </div>
  );
}

export function WorkDetailPage() {
  const { slug = "" } = useParams();
  const [detail, setDetail] = useState<PublicWorkDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!slug) {
      setLoading(false);
      setNotFound(true);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setNotFound(false);
    setError(null);

    fetchPublicWorkDetail(slug, controller.signal)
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
            : "作品详情加载失败，请稍后重试。",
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
  }, [slug, reloadTick]);

  const orderedStreams = useMemo(() => {
    if (!detail) return [];
    const indexed = detail.streams.map((entry, idx) => ({
      entry,
      orderNumber: idx + 1,
    }));
    return sortOrder === "asc" ? indexed : [...indexed].reverse();
  }, [detail, sortOrder]);

  if (loading) {
    return <WorkDetailSkeleton />;
  }

  if (notFound) {
    return (
      <div className="py-16 px-4 text-center flex flex-col items-center gap-3">
        <Film
          className="size-5 text-ink-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p className="text-sm text-ink-secondary">未找到该作品档案。</p>
        <Button asChild variant="outline" size="sm">
          <Link to="/">
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>返回作品库</span>
          </Link>
        </Button>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div
        role="alert"
        className="py-16 px-4 text-center flex flex-col items-center gap-3"
      >
        <AlertCircle
          className="size-5 text-status-danger"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p className="text-sm text-ink-secondary">
          {error ?? "作品详情加载失败，请稍后重试。"}
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>重试</span>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to="/">返回作品库</Link>
          </Button>
        </div>
      </div>
    );
  }

  const { work, streams, clips } = detail;
  const categoryLabel = siteConfig.workCategories[work.category].label;
  const statusLabel = siteConfig.workStatuses[work.status].label;
  const progressText = formatWorkProgressSummary(work);
  const progressPercent =
    work.currentEpisode !== null &&
    work.totalEpisodes !== null &&
    work.totalEpisodes > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((work.currentEpisode / work.totalEpisodes) * 100)),
        )
      : work.status === "completed"
        ? 100
        : null;

  return (
    <div className="min-w-0 space-y-7">
      {/* 顶部返回 */}
      <div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
          <span>返回作品库</span>
        </Link>
      </div>

      {/* 紧凑作品头部 */}
      <header className="grid grid-cols-1 md:grid-cols-[300px_1fr] lg:grid-cols-[340px_1fr] gap-5 sm:gap-6 items-start pb-6 border-b border-line">
        <CoverMedia
          coverUrl={work.coverUrl}
          posterUrl={work.posterUrl}
          title={work.title}
          fallbackLabel={categoryLabel}
          priority
        />

        <div className="min-w-0 space-y-3">
          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight ui-display-heading break-words">
              {work.title}
            </h1>
            {work.aliases.length > 0 && (
              <p className="text-xs text-ink-muted truncate">
                别称：{work.aliases.join(" / ")}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">{categoryLabel}</Badge>
            <Badge variant={statusBadgeVariant(work.status)}>
              {statusLabel}
            </Badge>
          </div>

          <div className="space-y-2 max-w-md pt-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm tabular-nums">
              <span className="font-medium text-ink">{progressText}</span>
              {progressPercent !== null && (
                <span className="text-xs text-ink-muted">
                  {progressPercent}%
                </span>
              )}
            </div>
            {progressPercent !== null && (
              <div
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="观看进度"
                className="ui-progress-track"
              >
                <div
                  className="ui-progress-bar"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
            <p className="text-xs text-ink-secondary tabular-nums">
              共 {work.streamCount} 场记录 · {work.activeVideoStreamCount}{" "}
              场有可用录播
              {clips.length > 0 ? ` · ${clips.length} 条相关切片` : ""}
            </p>
          </div>
        </div>
      </header>

      {/* 核心区：扁平单列追更清单 */}
      <section aria-labelledby="watchlist-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <h2
              id="watchlist-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              追更清单
            </h2>
            <span className="text-xs text-ink-muted tabular-nums">
              {streams.length} 场
            </span>
          </div>

          {streams.length > 1 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"))
              }
            >
              <ArrowUpDown
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                {sortOrder === "asc" ? "正序 · 从头补档" : "倒序 · 最新优先"}
              </span>
            </Button>
          )}
        </div>

        {orderedStreams.length === 0 ? (
          <div className="rounded-card border border-line bg-surface py-12 px-4 text-center">
            <p className="text-sm text-ink-secondary">
              该作品暂未关联公开直播场次。
            </p>
          </div>
        ) : (
          <div className="rounded-card border border-line bg-surface divide-y divide-line overflow-hidden">
            {orderedStreams.map(({ entry, orderNumber }) => (
              <WatchlistRow
                key={entry.streamId}
                entry={entry}
                workId={work.id}
                orderNumber={orderNumber}
              />
            ))}
          </div>
        )}
      </section>

      {/* 底部附属区：相关切片（自动收录） */}
      {clips.length > 0 && (
        <section
          aria-labelledby="related-clips-heading"
          className="pt-2 space-y-3"
        >
          <div className="flex items-baseline gap-2">
            <Scissors
              className="size-4 text-ink-muted self-center"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h2
              id="related-clips-heading"
              className="text-base sm:text-lg font-semibold ui-display-heading"
            >
              相关切片（自动收录）
            </h2>
            <span className="text-xs text-ink-muted tabular-nums">
              {clips.length} 条
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-5">
            {clips.map((clip) => (
              <ClipCard key={clip.id} clip={clip} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
