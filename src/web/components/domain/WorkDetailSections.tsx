import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowUpDown, ArrowUpRight, Scissors } from "lucide-react";
import { Link } from "react-router";
import { getWorkStatusLabel, siteConfig } from "@/config/site.config";
import { CLIPS_ENABLED } from "@/shared/features";
import {
  isGameCategory,
  type PublicWorkDetailDto,
  type PublicWorkSummaryDto,
  type WorkDto,
  type WorkStatus,
} from "@/shared/types";
import { formatWorkProgressSummary } from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Badge, Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { ClipCollectionPanel } from "./ClipCollectionPanel";
import { RecordingCard } from "./RecordingCard";
import { StateView } from "./StateView";

export type WorkDetailStatusBadgeVariant =
  | "accent"
  | "success"
  | "warn"
  | "default";

export function getWorkDetailStatusBadgeVariant(
  status: WorkStatus,
): WorkDetailStatusBadgeVariant {
  if (status === "in_progress" || status === "recurring") return "accent";
  if (status === "completed") return "success";
  if (status === "paused") return "warn";
  return "default";
}

export interface WorkDetailMeta {
  isGame: boolean;
  categoryLabel: string;
  statusLabel: string;
  statusVariant: WorkDetailStatusBadgeVariant;
  progressText: string | null;
  progressPercent: number | null;
}

export function getWorkDetailMeta(work: WorkDto): WorkDetailMeta {
  const isGame = isGameCategory(work.category);
  const categoryLabel = siteConfig.workCategories[work.category].label;
  const statusLabel = getWorkStatusLabel(work.status, work.category);
  const statusVariant = getWorkDetailStatusBadgeVariant(work.status);
  const progressText = isGame
    ? work.progressSummary?.trim() || null
    : work.status === "completed"
      ? work.currentEpisode !== null
        ? formatWorkProgressSummary(work)
        : work.totalEpisodes !== null
          ? `共 ${work.totalEpisodes} 集`
          : null
      : formatWorkProgressSummary(work);
  const progressPercent =
    isGame || work.status === "completed"
      ? null
      : work.currentEpisode !== null &&
          work.currentEpisode > 0 &&
          work.totalEpisodes !== null &&
          work.totalEpisodes > 0
        ? Math.min(
            100,
            Math.max(
              0,
              Math.round((work.currentEpisode / work.totalEpisodes) * 100),
            ),
          )
        : null;

  return {
    isGame,
    categoryLabel,
    statusLabel,
    statusVariant,
    progressText,
    progressPercent,
  };
}

export interface WorkDetailHeaderSummaryProps {
  work: WorkDto &
    Partial<Pick<PublicWorkSummaryDto, "firstStreamDate" | "latestStreamDate">>;
  clipCount?: number;
  variant?: "page" | "dialog";
  className?: string;
  editControls?: ReactNode;
}

interface ArchiveSummaryPart {
  key: string;
  text: string;
  warn?: boolean;
}

function buildArchiveSummaryParts(
  work: WorkDetailHeaderSummaryProps["work"],
): ArchiveSummaryPart[] {
  const parts: ArchiveSummaryPart[] = [];
  const firstDate = work.firstStreamDate?.trim() || null;
  const latestDate = work.latestStreamDate?.trim() || null;

  if (firstDate && latestDate) {
    parts.push({
      key: "date-span",
      text: firstDate === latestDate ? firstDate : `${firstDate} – ${latestDate}`,
    });
  } else if (firstDate || latestDate) {
    parts.push({
      key: "date-span",
      text: (firstDate ?? latestDate) as string,
    });
  }

  if (work.streamCount > 0) {
    parts.push({
      key: "stream-count",
      text: `共 ${work.streamCount} 场`,
    });
    if (work.activeVideoStreamCount > 0) {
      parts.push({
        key: "active-video-count",
        text: `有效录播 ${work.activeVideoStreamCount} 场`,
      });
    } else {
      parts.push({
        key: "no-active-video",
        text: "暂缺可用录播",
        warn: true,
      });
    }
  }

  return parts;
}

export function WorkDetailHeaderSummary({
  work,
  variant = "page",
  className,
  editControls,
}: WorkDetailHeaderSummaryProps) {
  const {
    isGame,
    categoryLabel,
    statusLabel,
    statusVariant,
    progressText,
    progressPercent,
  } = getWorkDetailMeta(work);
  const aliasesText = work.aliases.length > 0 ? work.aliases.join(" / ") : null;
  const archiveSummaryParts =
    variant === "page" ? buildArchiveSummaryParts(work) : [];

  const archiveSummaryLine =
    archiveSummaryParts.length > 0 ? (
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted tabular-nums leading-relaxed">
        {archiveSummaryParts.map((part, idx) => (
          <span key={part.key} className="inline-flex items-center gap-1.5">
            {idx > 0 && (
              <span aria-hidden="true" className="text-line-strong select-none">
                ·
              </span>
            )}
            <span className={part.warn ? "text-status-warn" : undefined}>
              {part.text}
            </span>
          </span>
        ))}
      </div>
    ) : null;

  const progressAndStatsBlock = (
    <div className={cn("space-y-2.5 max-w-md", variant === "page" && "pt-0.5")}>
      {progressText && (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm tabular-nums">
          <span className="font-medium text-ink leading-relaxed break-words">
            {progressText}
          </span>
          {progressPercent !== null && (
            <span className="text-xs font-medium text-ink-secondary shrink-0">
              {progressPercent}%
            </span>
          )}
        </div>
      )}
      {progressPercent !== null && (
        <div
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="观看进度"
          className="ui-progress-track h-1.5"
        >
          <div
            className="ui-progress-bar"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}
      {archiveSummaryLine}
      {work.streamCount > 0 && work.activeVideoStreamCount > 0 && work.activeVideoStreamCount < work.streamCount && (
        <p className="text-xs text-status-warn tabular-nums leading-relaxed">其中 {work.streamCount - work.activeVideoStreamCount} 场暂缺可用录播</p>
      )}
      {editControls ? <div className="pt-0.5">{editControls}</div> : null}
    </div>
  );

  if (variant === "dialog") {
    return (
      <div
        className={cn(
          "grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-4 sm:gap-5 items-start pb-5 border-b border-line",
          className,
        )}
      >
        <CoverMedia
          sizePreset="detail"
          coverUrl={work.coverUrl}
          posterUrl={work.posterUrl}
          title={work.title}
          fallbackLabel={categoryLabel}
          className="shadow-card"
        />

        <div className="min-w-0 space-y-3 pt-0.5">
          {aliasesText && (
            <p
              title={aliasesText}
              className="text-xs leading-relaxed text-ink-muted line-clamp-2"
            >
              别称：{aliasesText}
            </p>
          )}
          {progressAndStatsBlock}
        </div>
      </div>
    );
  }

  return (
    <header
      className={cn(
        "grid grid-cols-1 md:grid-cols-[248px_1fr] lg:grid-cols-[276px_1fr] gap-5 sm:gap-6 items-start md:items-center pb-6 border-b border-line",
        className,
      )}
    >
      <CoverMedia
        sizePreset="detail"
        coverUrl={work.coverUrl}
        posterUrl={work.posterUrl}
        title={work.title}
        fallbackLabel={categoryLabel}
        priority
        className="shadow-card"
      />

      <div className="min-w-0 space-y-3">
        <div className="space-y-1.5">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight ui-display-heading break-words">
            {work.title}
          </h1>
          {aliasesText && (
            <p title={aliasesText} className="text-xs text-ink-muted truncate">
              别称：{aliasesText}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="default">{categoryLabel}</Badge>
          {!isGame && work.isCommentary && <Badge variant="accent">解说</Badge>}
          <Badge variant={statusVariant}>{statusLabel}</Badge>
        </div>

        {progressAndStatsBlock}
      </div>
    </header>
  );
}

export type WorkDetailTab = "streams" | "clips";

export interface WorkDetailStreamsAndClipsProps {
  detail: PublicWorkDetailDto;
  headingLevel?: "h2" | "h3";
  variant?: "page" | "dialog";
  defaultTab?: WorkDetailTab;
  standaloneHref?: string;
  returnTo?: string;
  className?: string;
  onEditStream?: (streamId: string) => void;
}

interface WorkDetailPanelState {
  workId: string;
  tab: WorkDetailTab;
  sortOrder: "asc" | "desc";
  visibleStreamCount: number;
}

export function WorkDetailStreamsAndClips({
  detail,
  headingLevel = "h2",
  variant = "page",
  defaultTab = "streams",
  standaloneHref,
  returnTo,
  className,
  onEditStream,
}: WorkDetailStreamsAndClipsProps) {
  const { work, streams, clips, videoSourcePriority } = detail;
  const isGame = isGameCategory(work.category);
  const streamsLabel = isGame ? "游玩记录" : "录播清单";
  const streamBatchSize = variant === "dialog" ? 16 : 32;

  const idBase = useId();
  const streamsHeadingId = `${idBase}-heading-streams`;
  const streamsTabId = `${idBase}-tab-streams`;
  const clipsTabId = `${idBase}-tab-clips`;
  const streamsPanelId = `${idBase}-panel-streams`;
  const clipsPanelId = `${idBase}-panel-clips`;
  const normalizedDefaultTab: WorkDetailTab = CLIPS_ENABLED
    ? defaultTab
    : "streams";

  const [panelState, setPanelState] = useState<WorkDetailPanelState>(() => ({
    workId: work.id,
    tab: normalizedDefaultTab,
    sortOrder: "asc",
    visibleStreamCount: streamBatchSize,
  }));

  const isSameWork = panelState.workId === work.id;
  const activeTab: WorkDetailTab = CLIPS_ENABLED
    ? isSameWork
      ? panelState.tab
      : normalizedDefaultTab
    : "streams";
  const sortOrder: "asc" | "desc" = isSameWork ? panelState.sortOrder : "asc";
  const visibleStreamCount = isSameWork
    ? panelState.visibleStreamCount
    : streamBatchSize;

  const updatePanelState = (
    patch: Partial<Omit<WorkDetailPanelState, "workId">>,
  ) => {
    setPanelState({
      workId: work.id,
      tab: patch.tab !== undefined ? patch.tab : activeTab,
      sortOrder: patch.sortOrder !== undefined ? patch.sortOrder : sortOrder,
      visibleStreamCount:
        patch.visibleStreamCount !== undefined
          ? patch.visibleStreamCount
          : visibleStreamCount,
    });
  };

  const orderedStreams = useMemo(() => {
    const indexed = streams.map((entry, idx) => ({
      entry,
      orderNumber: idx + 1,
    }));
    return sortOrder === "asc" ? indexed : [...indexed].reverse();
  }, [streams, sortOrder]);

  const visibleStreams = useMemo(
    () => orderedStreams.slice(0, visibleStreamCount),
    [orderedStreams, visibleStreamCount],
  );
  const remainingStreams = orderedStreams.length - visibleStreams.length;

  const HeadingTag = headingLevel;

  const sortButton =
    streams.length > 1 ? (
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          updatePanelState({
            sortOrder: sortOrder === "asc" ? "desc" : "asc",
            visibleStreamCount: streamBatchSize,
          })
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
    ) : null;

  const streamsContent = (
    <div className="space-y-3">
      {orderedStreams.length === 0 ? (
        <div className="rounded-card border border-line bg-surface">
          <StateView
            variant="empty"
            message="该作品暂未关联公开直播场次。"
            className="py-12"
          />
        </div>
      ) : variant === "dialog" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {visibleStreams.map(({ entry, orderNumber }) => (
            <RecordingCard
              key={entry.streamId}
              layout="horizontal"
              entry={entry}
              workId={work.id}
              orderNumber={orderNumber}
              isGame={isGame}
              videoSourcePriority={videoSourcePriority}
              fallbackCoverUrl={work.coverUrl}
              fallbackPosterUrl={work.posterUrl}
              onEditStream={onEditStream}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {visibleStreams.map(({ entry, orderNumber }) => (
            <RecordingCard
              key={entry.streamId}
              layout="vertical"
              entry={entry}
              workId={work.id}
              orderNumber={orderNumber}
              isGame={isGame}
              videoSourcePriority={videoSourcePriority}
              fallbackCoverUrl={work.coverUrl}
              fallbackPosterUrl={work.posterUrl}
              onEditStream={onEditStream}
            />
          ))}
        </div>
      )}

      {remainingStreams > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              updatePanelState({
                visibleStreamCount: visibleStreamCount + streamBatchSize,
              })
            }
            className="tabular-nums"
          >
            展开更多（剩余 {remainingStreams} 场）
          </Button>

          {variant === "dialog" && standaloneHref && (
            <Link
              to={standaloneHref}
              state={returnTo ? { returnTo } : undefined}
              className="inline-flex items-center gap-1 rounded-control px-1.5 py-1 text-xs text-ink-secondary hover:text-ink transition-colors duration-150 ui-focus-ring"
            >
              <span>在独立页查看全部</span>
              <ArrowUpRight
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Link>
          )}
        </div>
      )}
    </div>
  );

  if (!CLIPS_ENABLED) {
    return (
      <section
        aria-labelledby={streamsHeadingId}
        className={cn("min-w-0 space-y-3", className)}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 min-h-8">
          <div className="flex items-center gap-2 min-w-0">
            <HeadingTag
              id={streamsHeadingId}
              className={cn(
                "font-semibold tracking-tight text-ink",
                variant === "page" ? "text-[15px]" : "text-sm",
              )}
            >
              {streamsLabel}
            </HeadingTag>
            {streams.length > 0 && (
              <Badge variant="default" className="tabular-nums">
                {streams.length} 场
              </Badge>
            )}
          </div>

          {sortButton}
        </div>

        {streamsContent}
      </section>
    );
  }

  return (
    <div className={cn("min-w-0 space-y-3.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-h-9">
        <div
          role="tablist"
          aria-label="作品记录与相关切片切换"
          className="inline-flex items-center rounded-control border border-line bg-surface-muted p-0.5 shrink-0"
        >
          <button
            id={streamsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "streams"}
            aria-controls={streamsPanelId}
            onClick={() => updatePanelState({ tab: "streams" })}
            className={cn(
              "inline-flex items-center gap-1.5 h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ui-press ui-focus-ring tabular-nums",
              activeTab === "streams"
                ? "bg-surface text-ink shadow-card"
                : "text-ink-secondary hover:text-ink",
            )}
          >
            <span>{streamsLabel}</span>
          </button>

          <button
            id={clipsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "clips"}
            aria-controls={clipsPanelId}
            onClick={() => updatePanelState({ tab: "clips" })}
            className={cn(
              "inline-flex items-center gap-1.5 h-8 px-3 rounded-[calc(var(--radius-control)-2px)] text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ui-press ui-focus-ring tabular-nums",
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
            {clips.length > 0 && <span
              className={cn(
                "text-[11px]",
                activeTab === "clips" ? "text-ink-secondary" : "text-ink-muted",
              )}
            >
              {clips.length}
            </span>}
          </button>
        </div>

        {activeTab === "streams" ? sortButton : null}
      </div>

      {activeTab === "streams" ? (
        <div
          id={streamsPanelId}
          role="tabpanel"
          aria-labelledby={streamsTabId}
        >
          <HeadingTag className="sr-only">{streamsLabel}</HeadingTag>
          {streamsContent}
        </div>
      ) : (
        <div
          id={clipsPanelId}
          role="tabpanel"
          aria-labelledby={clipsTabId}
        >
          <HeadingTag className="sr-only">相关切片（自动收录）</HeadingTag>
          <ClipCollectionPanel
            clips={clips}
            scopeKey={work.id}
            pageSize={12}
            filterThreshold={10}
            showPubDate
            layout="grid"
          />
        </div>
      )}
    </div>
  );
}
