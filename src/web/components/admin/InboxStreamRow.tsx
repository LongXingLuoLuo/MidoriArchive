import { useMemo } from "react";
import {
  AlertTriangle,
  Archive,
  Calendar as CalendarIcon,
  Check,
  Loader2,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { buildBilibiliUrl } from "@/shared/bilibili";
import type { StreamDetailDto, StreamStatus } from "@/shared/types";
import {
  formatMissingPartsSummary,
  groupStreamVideos,
} from "@/shared/videoSources";
import {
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

export interface InboxStreamRowProps {
  stream: StreamDetailDto;
  selected?: boolean;
  statusBusy?: boolean;
  onToggleSelect?: (id: string) => void;
  onEdit?: (stream: StreamDetailDto) => void;
  onChangeStatus?: (stream: StreamDetailDto, nextStatus: StreamStatus) => void;
  onRequestDelete?: (stream: StreamDetailDto) => void;
  className?: string;
}

export function InboxStreamRow({
  stream,
  selected = false,
  statusBusy = false,
  onToggleSelect,
  onEdit,
  onChangeStatus,
  onRequestDelete,
  className,
}: InboxStreamRowProps) {
  const durationVerbose = formatDurationVerbosePadded(stream.durationSec);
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
  const visibleVideos = sortedVideos.slice(0, 3);
  const extraVideoCount = Math.max(0, sortedVideos.length - visibleVideos.length);

  return (
    <div
      className={cn(
        "px-2 py-3 flex flex-col gap-2.5 transition-colors duration-150 min-w-0",
        INBOX_STREAM_GRID_COLS,
        selected ? "bg-accent-soft/65" : "hover:bg-surface-muted/50",
        className,
      )}
    >
      {/* 第 1 列 · 场次 */}
      <div className="flex items-start gap-3 min-w-0">
        <div className="pt-0.5 shrink-0">
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelect?.(stream.id)}
            aria-label={`选择场次 ${stream.title}`}
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <button
            type="button"
            title={stream.title}
            onClick={() => onEdit?.(stream)}
            className="block max-w-full text-left text-[13px] font-medium leading-snug text-ink hover:underline underline-offset-4 line-clamp-2 lg:truncate cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent rounded-[2px]"
          >
            {stream.title}
          </button>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-muted min-w-0">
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
                <span className="tabular-nums">{durationVerbose}</span>
              </>
            ) : null}
          </div>

          {stream.quickTags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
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
      </div>

      {/* 第 2 列 · 关联作品 */}
      <div className="pl-7 lg:pl-0 min-w-0">
        {stream.works.length > 0 ? (
          <ul className="space-y-1 min-w-0">
            {stream.works.map((link) => {
              const progressText = formatStreamWorkProgress(
                link.episodeEnd,
                link.progressNote,
              );
              return (
                <li
                  key={link.workId}
                  className="flex items-center justify-between gap-2 min-w-0 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="inline-flex shrink-0 items-center rounded bg-surface-muted px-1.5 py-0.5 text-[11px] leading-3.5 text-ink-muted">
                      {getWorkCategoryLabel(link.work.category)}
                    </span>
                    <span
                      title={link.work.title}
                      className="font-medium text-ink truncate min-w-0"
                    >
                      {link.work.title}
                    </span>
                  </div>
                  {progressText ? (
                    <span
                      title={progressText}
                      className="shrink-0 max-w-[110px] truncate font-mono tabular-nums text-[11px] text-ink-muted"
                    >
                      {progressText}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="block text-xs text-ink-muted/75 lg:pt-0.5">—</span>
        )}
      </div>

      {/* 第 3 列 · 关联录播 */}
      <div className="pl-7 lg:pl-0 min-w-0">
        {visibleVideos.length > 0 ? (
          <div className="space-y-1 min-w-0">
            <ul className="space-y-1 min-w-0">
              {visibleVideos.map((video) => {
                const isBroken = video.availability === "broken";
                return (
                  <li
                    key={video.id}
                    title={video.title}
                    className="flex items-center gap-1.5 min-w-0 text-xs"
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
                        "truncate min-w-0",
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
                        "shrink-0 font-mono text-[11px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent rounded-[2px]",
                        isBroken
                          ? "text-ink-muted line-through"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      {video.bvid}
                    </a>
                  </li>
                );
              })}
            </ul>
            {extraVideoCount > 0 || missingSummary ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {extraVideoCount > 0 ? (
                  <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                    +{extraVideoCount} 条录播
                  </p>
                ) : null}
                {missingSummary ? (
                  <span
                    title={missingSummary.title}
                    className="inline-flex items-center gap-1 rounded border border-status-warn-border bg-status-warn-soft px-1.5 py-0 text-[10px] font-medium leading-4 text-status-warn tabular-nums"
                  >
                    <AlertTriangle
                      className="size-2.5 shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span>{missingSummary.label}</span>
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <span className="block text-xs text-ink-muted/75 lg:pt-0.5">—</span>
        )}
      </div>

      {/* 第 4 列 · 操作 */}
      <div className="flex items-center justify-end gap-1 shrink-0 pl-7 lg:pl-0 lg:w-[156px]">
        <Button
          variant="ghost"
          size="sm"
          disabled={statusBusy}
          onClick={() => onEdit?.(stream)}
          className="text-ink-secondary hover:text-ink"
        >
          <Pencil
            className="size-3"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          编辑
        </Button>

        {stream.status === "draft" ? (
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
              <MoreHorizontal
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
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
  );
}
