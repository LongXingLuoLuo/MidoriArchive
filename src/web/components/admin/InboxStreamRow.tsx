import { useMemo } from "react";
import {
  AlertTriangle,
  Archive,
  Calendar as CalendarIcon,
  Check,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
} from "lucide-react";
import { buildBilibiliUrl } from "@/shared/bilibili";
import { parseStreamAiDraft } from "@/shared/ingest";
import type { StreamDetailDto, StreamStatus } from "@/shared/types";
import {
  formatMissingPartsSummary,
  groupStreamVideos,
} from "@/shared/videoSources";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Badge,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  VIDEO_AVAILABILITY_META,
  formatDurationVerbosePadded,
  formatStreamWorkProgress,
  getWorkCategoryLabel,
} from "@/web/pages/admin/adminUtils";

export const INBOX_STREAM_GRID_COLS =
  "lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.05fr)_auto] lg:items-start lg:gap-4";

export type InboxStreamQuickAction = "works" | "videos" | "clips";

const WEEKDAYS_ZH = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
] as const;

function formatCalendarPlaque(streamDate: string): {
  monthDay: string;
  yearWeekday: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(streamDate.trim());
  if (!match) {
    return {
      monthDay: streamDate.trim() || "--/--",
      yearWeekday: "",
    };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const weekday = WEEKDAYS_ZH[utcDate.getUTCDay()];
  return {
    monthDay: `${match[2]}/${match[3]}`,
    yearWeekday: `${match[1]} · ${weekday}`,
  };
}

export interface InboxStreamRowProps {
  stream: StreamDetailDto;
  selected?: boolean;
  selectionActive?: boolean;
  statusBusy?: boolean;
  onToggleSelect?: (id: string) => void;
  onEdit?: (stream: StreamDetailDto) => void;
  onQuickAction?: (
    stream: StreamDetailDto,
    target: InboxStreamQuickAction,
  ) => void;
  onChangeStatus?: (stream: StreamDetailDto, nextStatus: StreamStatus) => void;
  onRequestDelete?: (stream: StreamDetailDto) => void;
  className?: string;
}

export function InboxStreamRow({
  stream,
  selected = false,
  selectionActive = false,
  statusBusy = false,
  onToggleSelect,
  onEdit,
  onQuickAction,
  onChangeStatus,
  onRequestDelete,
  className,
}: InboxStreamRowProps) {
  const durationVerbose = formatDurationVerbosePadded(stream.durationSec);

  const aiDraft = useMemo(
    () => parseStreamAiDraft(stream.aiDraftJson),
    [stream.aiDraftJson],
  );
  const autoCreatedWorkIdSet = useMemo(
    () => new Set(aiDraft?.autoCreatedWorkIds ?? []),
    [aiDraft],
  );

  const sortedVideos = useMemo(
    () =>
      [...stream.videos].sort(
        (a, b) =>
          VIDEO_AVAILABILITY_META[a.availability].order -
            VIDEO_AVAILABILITY_META[b.availability].order ||
          (a.partIndex != null && b.partIndex != null
            ? a.partIndex - b.partIndex
            : 0),
      ),
    [stream.videos],
  );

  const missingSummary = useMemo(() => {
    const groupsWithMissing = groupStreamVideos(stream.videos).filter(
      (group) => group.missingPartIndexes.length > 0,
    );
    if (groupsWithMissing.length === 0) return null;

    const details = groupsWithMissing
      .map(
        (group) =>
          `${group.uploaderName}：${formatMissingPartsSummary(group.missingPartIndexes)}`,
      )
      .join("；");

    const shortLabel =
      groupsWithMissing.length === 1
        ? (formatMissingPartsSummary(groupsWithMissing[0].missingPartIndexes) ??
          "缺段")
        : "缺段";

    return { label: shortLabel, title: details };
  }, [stream.videos]);

  const coverAsset = useMemo(() => {
    const activeVideoCover =
      stream.videos
        .find((v) => v.availability === "active" && v.coverUrl?.trim())
        ?.coverUrl?.trim() ?? null;
    if (activeVideoCover) {
      return { coverUrl: activeVideoCover, posterUrl: null };
    }

    const anyVideoCover =
      stream.videos.find((v) => v.coverUrl?.trim())?.coverUrl?.trim() ?? null;
    if (anyVideoCover) {
      return { coverUrl: anyVideoCover, posterUrl: null };
    }

    const firstWork =
      stream.works.find(
        (w) => w.work.coverUrl?.trim() || w.work.posterUrl?.trim(),
      )?.work ?? null;
    if (firstWork) {
      return {
        coverUrl: firstWork.coverUrl?.trim() || null,
        posterUrl: firstWork.posterUrl?.trim() || null,
      };
    }

    return { coverUrl: null, posterUrl: null };
  }, [stream.videos, stream.works]);

  const hasCover = Boolean(coverAsset.coverUrl || coverAsset.posterUrl);
  const calendarPlaque = useMemo(
    () => formatCalendarPlaque(stream.streamDate),
    [stream.streamDate],
  );

  const visibleVideos = sortedVideos.slice(0, 3);
  const extraVideoCount = Math.max(
    0,
    sortedVideos.length - visibleVideos.length,
  );
  const isReady = stream.works.length > 0 || stream.videos.length > 0;
  const showDraftEmptyShell = stream.status === "draft" && !isReady;
  const showDraftPublishButton = stream.status === "draft" && isReady;

  const triggerQuickAction = (target: InboxStreamQuickAction) => {
    if (onQuickAction) {
      onQuickAction(stream, target);
    } else {
      onEdit?.(stream);
    }
  };

  return (
    <div
      className={cn(
        "relative group/inbox-row flex items-center gap-3 sm:gap-3.5 px-3.5 py-3.5 transition-colors duration-150 min-w-0 cursor-pointer",
        selected ? "bg-accent-soft/65" : "hover:bg-surface-muted/45",
        className,
      )}
    >
      {/* 整行无障碍主触发按钮（编辑场次） */}
      <button
        type="button"
        disabled={statusBusy}
        onClick={() => onEdit?.(stream)}
        aria-label={`编辑场次：${stream.title}`}
        className="absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-default"
      />

      {/* 左侧多选圆形 Checkbox（垂直居中，未选中且非批量态时柔和弱化） */}
      <div
        className={cn(
          "relative z-10 shrink-0 flex items-center justify-center p-1 -m-1 rounded-full hover:bg-surface-muted/80 transition-[opacity,background-color] duration-150",
          selected || selectionActive
            ? "opacity-100"
            : "opacity-30 sm:opacity-20 group-hover/inbox-row:opacity-100 focus-within:opacity-100",
        )}
      >
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggleSelect?.(stream.id)}
          aria-label={`选择场次 ${stream.title}`}
          className="size-[18px] rounded-full border-line-strong/80 hover:border-ink-muted"
        />
      </div>

      {/* 主体：视觉锚点 + 信息流 + 右侧精简操作区 */}
      <div className="min-w-0 flex-1 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3.5">
        <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1">
          {/* 固定 16:9 视觉锚点（有图用 CoverMedia，无图渲染精致日历牌） */}
          <div className="block w-24 sm:w-28 aspect-video shrink-0 rounded-md overflow-hidden">
            {hasCover ? (
              <CoverMedia
                coverUrl={coverAsset.coverUrl}
                posterUrl={coverAsset.posterUrl}
                sizePreset="thumb"
                sizes="(min-width: 640px) 112px, 96px"
                title={stream.title}
                framed={true}
                className="h-full w-full transition-[border-color] duration-150 group-hover/inbox-row:border-line-strong"
              />
            ) : (
              <div className="h-full w-full rounded-md border border-line bg-surface-muted/75 group-hover/inbox-row:border-line-strong group-hover/inbox-row:bg-surface-muted transition-colors duration-150 flex flex-col items-center justify-center gap-0.5 px-1.5 select-none">
                <span className="text-sm font-semibold font-mono tabular-nums tracking-tight text-ink leading-none">
                  {calendarPlaque.monthDay}
                </span>
                {calendarPlaque.yearWeekday ? (
                  <span className="text-[10px] font-mono tabular-nums text-ink-muted leading-none mt-0.5">
                    {calendarPlaque.yearWeekday}
                  </span>
                ) : null}
              </div>
            )}
          </div>

          {/* 中间主信息流 */}
          <div className="min-w-0 flex-1 space-y-1.5">
            {/* 第 1 行：场次标题 + 自动发布徽章 + 快捷标签胶囊 */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
              <h3
                title={stream.title}
                className="min-w-0 max-w-full text-left text-sm font-medium leading-snug text-ink group-hover/inbox-row:underline underline-offset-4 line-clamp-1"
              >
                {stream.title}
              </h3>

              {stream.status === "published" && stream.autoPublished ? (
                <Badge
                  variant="accent"
                  title="由系统按条件自动发布，可抽检核对；人工编辑或修改状态后将锁定"
                  className="shrink-0"
                >
                  自动发布
                </Badge>
              ) : null}

              {stream.quickTags.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  {stream.quickTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center rounded bg-surface-muted px-1.5 py-0.5 text-[11px] leading-3.5 font-medium text-ink-secondary"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            {/* 第 2 行：日期、时刻、时长 + 可选切片快捷胶囊 */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted min-w-0">
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <CalendarIcon
                  className="size-3 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  {stream.streamDate}
                  {stream.startTime ? ` ${stream.startTime}` : ""}
                </span>
              </span>

              {durationVerbose ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {durationVerbose}
                  </span>
                </>
              ) : null}

              {stream.clips.length > 0 ? (
                <button
                  type="button"
                  onClick={() => triggerQuickAction("clips")}
                  className="relative z-10 inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/60 px-1.5 py-0 text-[11px] leading-4 font-mono tabular-nums text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                >
                  <Scissors
                    className="size-2.5 shrink-0 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{stream.clips.length} 切片</span>
                </button>
              ) : null}
            </div>

            {/* AI 一句话摘要（克制单行次级提示） */}
            {aiDraft?.summary ? (
              <div
                title={aiDraft.summary}
                className="flex items-center gap-1.5 min-w-0"
              >
                <Sparkles
                  className="size-3 text-ink-muted shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <p className="min-w-0 truncate text-xs text-ink-secondary">
                  {aiDraft.summary}
                </p>
              </div>
            ) : null}

            {/* 第 3 行：内容芯片 + 可点击快捷补全槽（零 `—` 占位） */}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 pt-0.5">
              {stream.works.length > 0 ? (
                stream.works.map((link) => {
                  const progressText = formatStreamWorkProgress(
                    link.episodeEnd,
                    link.progressNote,
                  );
                  const isAutoCreated = autoCreatedWorkIdSet.has(link.workId);
                  return (
                    <span
                      key={link.workId}
                      className="inline-flex items-center gap-1.5 max-w-full rounded-md border border-line bg-surface-muted/55 px-2 py-0.5 text-xs min-w-0"
                    >
                      <span className="shrink-0 text-[10px] font-medium text-ink-muted">
                        {getWorkCategoryLabel(link.work.category)}
                      </span>
                      <span
                        title={link.work.title}
                        className="font-medium text-ink truncate max-w-[160px] sm:max-w-[200px]"
                      >
                        {link.work.title}
                      </span>
                      {isAutoCreated ? (
                        <span
                          title="由自动采集新建，点击场次核对或换源/删除"
                          className="rounded bg-accent-soft px-1 text-[10px] font-medium leading-4 text-accent-soft-text shrink-0"
                        >
                          AI新建
                        </span>
                      ) : null}
                      {progressText ? (
                        <span
                          title={progressText}
                          className="shrink-0 max-w-[120px] truncate font-mono tabular-nums text-[11px] text-ink-muted"
                        >
                          {progressText}
                        </span>
                      ) : null}
                    </span>
                  );
                })
              ) : (
                <button
                  type="button"
                  onClick={() => triggerQuickAction("works")}
                  className="relative z-10 inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong/75 bg-transparent px-2 py-0.5 text-[11px] font-medium text-ink-muted hover:border-line-strong hover:bg-surface-muted/70 hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                >
                  <Plus
                    className="size-3 shrink-0"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>关联作品</span>
                </button>
              )}

              {visibleVideos.length > 0 ? (
                <>
                  {visibleVideos.map((video) => {
                    const isBroken = video.availability === "broken";
                    return (
                      <span
                        key={video.id}
                        title={video.title}
                        className="inline-flex items-center gap-1.5 max-w-full rounded-md border border-line bg-surface px-2 py-0.5 text-xs min-w-0"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full shrink-0",
                            isBroken ? "bg-status-danger" : "bg-status-ok",
                          )}
                        />
                        <span
                          className={cn(
                            "truncate max-w-[110px]",
                            isBroken
                              ? "text-ink-muted line-through"
                              : "text-ink-secondary",
                          )}
                        >
                          {video.uploaderName}
                        </span>
                        {video.partIndex != null ? (
                          <span
                            title={
                              video.partLabel
                                ? `第 ${video.partIndex} 段 · ${video.partLabel}`
                                : `第 ${video.partIndex} 段`
                            }
                            className="shrink-0 rounded bg-accent-soft px-1 py-0 text-[10px] font-medium leading-4 text-accent-soft-text tabular-nums"
                          >
                            第{video.partIndex}段
                          </span>
                        ) : null}
                        <span className="shrink-0 font-mono tabular-nums text-[11px] text-ink-muted">
                          {video.pages.length || 1}P
                        </span>
                        <a
                          href={buildBilibiliUrl(video.bvid)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={video.title}
                          className={cn(
                            "relative z-10 shrink-0 font-mono text-[11px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
                            isBroken
                              ? "text-ink-muted line-through"
                              : "text-ink-secondary hover:text-ink",
                          )}
                        >
                          {video.bvid}
                        </a>
                      </span>
                    );
                  })}

                  {extraVideoCount > 0 ? (
                    <span className="inline-flex items-center rounded-md bg-surface-muted px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-ink-muted">
                      +{extraVideoCount} 条录播
                    </span>
                  ) : null}

                  {missingSummary ? (
                    <span
                      title={missingSummary.title}
                      className="inline-flex items-center gap-1 rounded-md border border-status-warn-border bg-status-warn-soft px-1.5 py-0.5 text-[11px] font-medium text-status-warn tabular-nums"
                    >
                      <AlertTriangle
                        className="size-3 shrink-0"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span>{missingSummary.label}</span>
                    </span>
                  ) : null}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => triggerQuickAction("videos")}
                  className="relative z-10 inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong/75 bg-transparent px-2 py-0.5 text-[11px] font-medium text-ink-muted hover:border-line-strong hover:bg-surface-muted/70 hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                >
                  <Plus
                    className="size-3 shrink-0"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>贴录播 BV</span>
                </button>
              )}

              {aiDraft && aiDraft.unresolvedNewWorks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => triggerQuickAction("works")}
                  title={`待确认新作品：${aiDraft.unresolvedNewWorks.map((item) => item.queryTitle).join("、")}`}
                  className="relative z-10 inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong/75 bg-transparent px-2 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-line-strong hover:bg-surface-muted/70 hover:text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent tabular-nums"
                >
                  <Sparkles
                    className="size-3 shrink-0 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>待确认新作品 · {aiDraft.unresolvedNewWorks.length}</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* 右侧操作区（整行已承担编辑，仅保留就绪草稿的发布按钮与 ··· 菜单） */}
        <div className="relative z-10 flex items-center justify-end gap-1 shrink-0">
          {showDraftPublishButton ? (
            <Button
              size="sm"
              disabled={statusBusy}
              onClick={() => onChangeStatus?.(stream, "published")}
            >
              {statusBusy ? (
                <Loader2
                  className="size-3 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Check
                  className="size-3"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              发布
            </Button>
          ) : null}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={statusBusy}
                aria-label={`场次「${stream.title}」更多操作`}
                className="size-7 text-ink-muted hover:text-ink"
              >
                {statusBusy && !showDraftPublishButton ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <MoreHorizontal
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEdit?.(stream)}>
                <Pencil
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                编辑场次
              </DropdownMenuItem>
              {showDraftEmptyShell ? (
                <DropdownMenuItem
                  onSelect={() => onChangeStatus?.(stream, "published")}
                >
                  <Check
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  直接发布
                </DropdownMenuItem>
              ) : null}
              {stream.status === "archived" ? (
                <DropdownMenuItem
                  onSelect={() => onChangeStatus?.(stream, "published")}
                >
                  <Check
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  恢复发布
                </DropdownMenuItem>
              ) : null}
              {stream.status !== "draft" ? (
                <DropdownMenuItem
                  onSelect={() => onChangeStatus?.(stream, "draft")}
                >
                  <RotateCcw
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  退回草稿
                </DropdownMenuItem>
              ) : null}
              {stream.status !== "archived" ? (
                <DropdownMenuItem
                  onSelect={() => onChangeStatus?.(stream, "archived")}
                >
                  <Archive
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  归档隐藏
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => onRequestDelete?.(stream)}
              >
                <Trash2
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                删除场次
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
