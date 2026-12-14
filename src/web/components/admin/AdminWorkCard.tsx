import type { KeyboardEvent } from "react";
import {
  Clapperboard,
  Image,
  Link2,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import {
  isGameCategory,
  type WorkDto,
  type WorkStatus,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { CoverBadge } from "@/web/components/domain";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  WORK_STATUS_VARIANT,
  getWorkCategoryLabel,
  getWorkStatusLabel,
} from "@/web/pages/admin/adminUtils";

function getWorkStatusDotClass(status: WorkStatus): string {
  switch (status) {
    case "completed":
      return "bg-status-ok";
    case "paused":
      return "bg-status-warn";
    case "in_progress":
    case "recurring":
      return "bg-accent";
  }
}

function getExternalSourceLabel(externalRef: string | null): string {
  const ref = externalRef?.trim().toLowerCase() ?? "";
  if (!ref) return "手动";
  if (ref.startsWith("bgm:") || ref.startsWith("bangumi:")) return "Bangumi";
  if (ref.startsWith("tmdb:")) return "TMDB";
  if (ref.startsWith("steam:")) return "Steam";
  if (ref.startsWith("anilist:")) return "AniList";
  if (ref.startsWith("igdb:")) return "IGDB";
  if (ref.startsWith("vndb:")) return "VNDB";
  return "外部";
}

function formatWatchProgress(work: WorkDto): string | null {
  if (work.currentEpisode !== null && work.totalEpisodes !== null) {
    return `已看 ${work.currentEpisode}/${work.totalEpisodes} 集`;
  }
  if (work.currentEpisode !== null) {
    return `已看第 ${work.currentEpisode} 集`;
  }
  if (work.totalEpisodes !== null) {
    return `共 ${work.totalEpisodes} 集`;
  }
  return null;
}

export type AdminWorkCardViewMode = "list" | "grid";

export interface AdminWorkCardProps {
  work: WorkDto;
  /** 视图模式：列表行（默认）或封面网格卡片 */
  viewMode?: AdminWorkCardViewMode;
  /** 首屏高优先级加载封面 */
  priority?: boolean;
  /** @deprecated 行内编辑已收敛至统一编辑弹窗，保留以兼容既有调用 */
  episodeDraft?: string;
  /** @deprecated 行内编辑已收敛至统一编辑弹窗，保留以兼容既有调用 */
  progressSummaryDraft?: string;
  /** @deprecated */
  statusBusy?: boolean;
  /** @deprecated */
  episodeBusy?: boolean;
  /** @deprecated */
  progressSummaryBusy?: boolean;
  /** @deprecated */
  onStatusChange?: (work: WorkDto, nextStatus: WorkStatus) => void;
  /** @deprecated */
  onEpisodeChange?: (work: WorkDto, value: string) => void;
  /** @deprecated */
  onEpisodeCommit?: (work: WorkDto) => void;
  /** @deprecated */
  onEpisodeStep?: (work: WorkDto, delta: -1 | 1) => void;
  /** @deprecated */
  onProgressSummaryChange?: (work: WorkDto, value: string) => void;
  /** @deprecated */
  onProgressSummaryCommit?: (work: WorkDto) => void;
  onOpenArtwork?: (work: WorkDto) => void;
  onOpenRebind?: (work: WorkDto) => void;
  onOpenClips?: (work: WorkDto) => void;
  /** @deprecated 外部与手录统一走 onOpenEdit；未传 onOpenEdit 时作为回退 */
  onOpenReclassify?: (work: WorkDto) => void;
  /** 打开统一「编辑作品」弹窗 */
  onOpenEdit?: (work: WorkDto) => void;
  onRequestDelete?: (work: WorkDto) => void;
  className?: string;
}

export function AdminWorkCard({
  work,
  viewMode = "list",
  priority = false,
  onOpenArtwork,
  onOpenRebind,
  onOpenClips,
  onOpenReclassify,
  onOpenEdit,
  onRequestDelete,
  className,
}: AdminWorkCardProps) {
  const isGame = isGameCategory(work.category);
  const sourceLabel = getExternalSourceLabel(work.externalRef);
  const clipCount = work.clipCount ?? 0;
  const latestStreamDate = work.latestStreamDate?.trim() || null;
  const isMissingVideo =
    work.streamCount > 0 && work.activeVideoStreamCount === 0;
  const isNoActiveVideo = work.activeVideoStreamCount === 0;
  const isMissingCover = !work.coverUrl?.trim() && !work.posterUrl?.trim();

  const progressText = isGame
    ? work.progressSummary?.trim() || null
    : formatWatchProgress(work);

  const editHandler = onOpenEdit ?? onOpenReclassify;

  const attentionLabel =
    isMissingCover && isNoActiveVideo
      ? "缺封面 · 缺录播"
      : isMissingCover
        ? "缺封面"
        : isNoActiveVideo
          ? "暂缺录播"
          : null;

  const statusBadge = (
    <Badge
      variant={WORK_STATUS_VARIANT[work.status]}
      className="gap-1.5 shrink-0"
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full shrink-0",
          getWorkStatusDotClass(work.status),
        )}
      />
      <span>{getWorkStatusLabel(work.status, work.category)}</span>
    </Badge>
  );

  const renderMoreMenu = (buttonClassName?: string) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`更多操作：${work.title}`}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "text-ink-muted hover:text-ink shrink-0",
            buttonClassName,
          )}
        >
          <MoreHorizontal
            className="size-4"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onSelect={() => onOpenRebind?.(work)}>
          <Link2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          更换外部数据源
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => onRequestDelete?.(work)}
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          删除作品
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const interactiveCardProps = editHandler
    ? {
        role: "button" as const,
        tabIndex: 0,
        "aria-label": `编辑《${work.title}》`,
        onClick: () => editHandler(work),
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            editHandler(work);
          }
        },
      }
    : {};

  if (viewMode === "grid") {
    const streamBadge =
      work.streamCount === 0 ? (
        <CoverBadge tone="muted">0 场</CoverBadge>
      ) : work.activeVideoStreamCount === work.streamCount ? (
        <CoverBadge tone="default">{work.streamCount} 场</CoverBadge>
      ) : (
        <CoverBadge tone="default">
          {work.activeVideoStreamCount}/{work.streamCount} 场可用
        </CoverBadge>
      );

    return (
      <article
        {...interactiveCardProps}
        className={cn(
          "group/work-card flex flex-col rounded-card border border-line bg-surface overflow-hidden min-w-0 transition-[border-color,box-shadow] duration-150",
          editHandler &&
            "cursor-pointer hover:border-line-strong hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          className,
        )}
      >
        <CoverMedia
          coverUrl={work.coverUrl}
          posterUrl={work.posterUrl}
          orientation="landscape"
          sizePreset="card"
          sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          title={work.title}
          fallbackLabel={getWorkCategoryLabel(work.category)}
          topLeftBadge={
            attentionLabel ? (
              <CoverBadge tone="warn">{attentionLabel}</CoverBadge>
            ) : null
          }
          badge={streamBadge}
          framed={false}
          priority={priority}
          hoverZoom
          className="w-full border-b border-line/60"
        />

        <div className="flex flex-1 flex-col gap-2.5 p-3.5 min-w-0">
          {/* 标题 + 解说标记 */}
          <div className="flex items-center gap-1.5 min-w-0">
            <h2
              title={work.title}
              className={cn(
                "text-sm font-semibold text-ink truncate leading-snug min-w-0 flex-1 transition-colors duration-150",
                editHandler && "group-hover/work-card:text-accent",
              )}
            >
              {work.title}
            </h2>
            {!isGame && work.isCommentary ? (
              <Badge variant="accent" className="shrink-0">
                解说
              </Badge>
            ) : null}
          </div>

          {/* 状态徽章 + 进度纯展示（固定行高保证网格等高） */}
          <div className="flex items-center gap-2 min-h-[22px] min-w-0">
            {statusBadge}
            {progressText ? (
              <span
                title={progressText}
                className="text-xs text-ink-secondary truncate tabular-nums min-w-0"
              >
                {progressText}
              </span>
            ) : null}
          </div>

          {/* 分类 + 来源 + 最近播出日期 */}
          <div className="flex items-center gap-1.5 text-[11px] text-ink-muted tabular-nums min-w-0 overflow-hidden">
            {!isGame ? (
              <span className="inline-flex items-center rounded bg-surface-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-ink-secondary shrink-0">
                {getWorkCategoryLabel(work.category)}
              </span>
            ) : null}
            <span className="truncate">
              <span>{sourceLabel}</span>
              {latestStreamDate ? ` · ${latestStreamDate}` : ""}
            </span>
          </div>

          {/* 底部精致快捷操作栏（点击整卡即编辑，仅保留快捷子操作） */}
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="mt-auto flex items-center justify-between gap-1 border-t border-line/60 pt-2.5"
          >
            <div className="-ml-1.5 flex items-center gap-1 min-w-0">
              {onOpenArtwork ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`更换《${work.title}》封面或海报`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenArtwork(work);
                  }}
                  className="h-8 px-2.5 text-xs text-ink-secondary hover:text-ink"
                >
                  <Image
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>封面</span>
                </Button>
              ) : null}
              {onOpenClips ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`管理《${work.title}》切片`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenClips(work);
                  }}
                  className="h-8 px-2.5 text-xs text-ink-secondary hover:text-ink tabular-nums"
                >
                  <Clapperboard
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{clipCount > 0 ? `切片 ${clipCount}` : "切片"}</span>
                </Button>
              ) : null}
            </div>
            <div className="-mr-1 shrink-0">{renderMoreMenu("size-8")}</div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      {...interactiveCardProps}
      className={cn(
        "group/work-row flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between lg:gap-5 px-4 py-3.5 sm:px-5 sm:py-4 min-w-0 transition-colors duration-150",
        editHandler &&
          "cursor-pointer hover:bg-surface-muted/45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
        className,
      )}
    >
      {/* 左侧主信息：放大 16:9 封面 + 舒展双行排版 */}
      <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
        <div className="w-36 sm:w-44 aspect-video shrink-0 rounded-lg overflow-hidden border border-line/70 bg-surface-muted/40 transition-colors duration-150 group-hover/work-row:border-line-strong">
          <CoverMedia
            coverUrl={work.coverUrl}
            posterUrl={work.posterUrl}
            orientation="landscape"
            sizePreset="card"
            sizes="(min-width: 640px) 176px, 144px"
            title={work.title}
            fallbackLabel={getWorkCategoryLabel(work.category)}
            topLeftBadge={
              attentionLabel ? (
                <CoverBadge tone="warn">{attentionLabel}</CoverBadge>
              ) : null
            }
            framed={false}
            priority={priority}
            hoverZoom
            className="h-full w-full"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          {/* 第 1 行：标题 + 分类标签 + 次级纯文本来源 */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <h2
              title={work.title}
              className={cn(
                "text-[15px] sm:text-base font-semibold text-ink truncate leading-snug max-w-full transition-colors duration-150",
                editHandler && "group-hover/work-row:text-accent",
              )}
            >
              {work.title}
            </h2>
            {!isGame ? (
              <span className="inline-flex items-center rounded-md bg-surface-muted px-2 py-0.5 text-[11px] leading-4 font-medium text-ink-secondary shrink-0">
                {getWorkCategoryLabel(work.category)}
              </span>
            ) : null}
            {!isGame && work.isCommentary ? (
              <Badge variant="accent" className="shrink-0">
                解说
              </Badge>
            ) : null}
            <span className="text-xs text-ink-muted shrink-0">
              {sourceLabel}
            </span>
          </div>

          {/* 第 2 行：状态徽章 + 集数/游玩进度纯展示 + 关联场次/有效录播 + 最近播出日期 */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-ink-muted tabular-nums min-w-0">
            {statusBadge}

            {progressText ? (
              <span
                title={progressText}
                className="text-ink-secondary font-medium truncate max-w-[260px]"
              >
                {progressText}
              </span>
            ) : null}

            <span className="text-ink-muted">
              {work.streamCount === 0 ? (
                "关联 0 场"
              ) : isMissingVideo ? (
                <>
                  关联 {work.streamCount} 场 ·{" "}
                  <span className="text-status-warn font-medium">
                    可用 0 场
                  </span>
                </>
              ) : (
                `关联 ${work.streamCount} 场 · 可用 ${work.activeVideoStreamCount} 场`
              )}
            </span>

            {latestStreamDate ? (
              <span>最近 {latestStreamDate}</span>
            ) : null}
          </div>
        </div>
      </div>

      {/* 右侧快捷操作按钮组（点击整行即编辑，子按钮阻止冒泡） */}
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="flex items-center justify-end gap-1.5 pt-3 border-t border-line/60 lg:pt-0 lg:border-t-0 shrink-0"
      >
        {onOpenArtwork ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`更换《${work.title}》封面或海报`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenArtwork(work);
            }}
            className="h-8 sm:h-9 px-2.5 text-xs sm:text-[13px] text-ink-secondary hover:text-ink"
          >
            <Image
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>封面</span>
          </Button>
        ) : null}

        {onOpenClips ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`管理《${work.title}》切片`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenClips(work);
            }}
            className="h-8 sm:h-9 px-2.5 text-xs sm:text-[13px] text-ink-secondary hover:text-ink tabular-nums"
          >
            <Clapperboard
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{clipCount > 0 ? `切片 ${clipCount}` : "切片"}</span>
          </Button>
        ) : null}

        {renderMoreMenu("size-8 sm:size-9")}
      </div>
    </article>
  );
}
