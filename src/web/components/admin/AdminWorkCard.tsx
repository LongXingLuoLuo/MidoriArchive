import {
  Check,
  ChevronDown,
  Edit3,
  Image as ImageIcon,
  Link2,
  Loader2,
  Minus,
  MoreHorizontal,
  Pencil,
  Plus,
  Scissors,
  Tag,
  Trash2,
} from "lucide-react";
import {
  getAllowedWorkStatuses,
  isGameCategory,
  type WorkDto,
  type WorkStatus,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  computeEpisodePercent,
  getWorkCategoryLabel,
  getWorkStatusLabel,
} from "@/web/pages/admin/adminUtils";

function getWorkStatusDotClass(status: WorkStatus): string {
  switch (status) {
    case "completed":
    case "completed_offline":
      return "bg-status-ok";
    case "paused":
      return "bg-status-warn";
    case "in_progress":
    case "recurring":
      return "bg-accent";
    case "tried":
    case "dropped":
      return "bg-ink-muted/65";
  }
}

function getExternalSourceLabel(externalRef: string | null): string {
  const ref = externalRef?.trim().toLowerCase() ?? "";
  if (!ref) return "手动";
  if (ref.startsWith("bgm:") || ref.startsWith("bangumi:")) return "Bangumi";
  if (ref.startsWith("tmdb:")) return "TMDB";
  if (ref.startsWith("steam:")) return "Steam";
  if (ref.startsWith("anilist:")) return "AniList";
  return "外部";
}

export interface AdminWorkCardProps {
  work: WorkDto;
  /** 受控已看集数草稿值；缺省时回退到 work.currentEpisode */
  episodeDraft?: string;
  /** 受控游戏进度摘要草稿值；缺省时回退到 work.progressSummary */
  progressSummaryDraft?: string;
  statusBusy?: boolean;
  episodeBusy?: boolean;
  progressSummaryBusy?: boolean;
  onStatusChange?: (work: WorkDto, nextStatus: WorkStatus) => void;
  onEpisodeChange?: (work: WorkDto, value: string) => void;
  onEpisodeCommit?: (work: WorkDto) => void;
  onEpisodeStep?: (work: WorkDto, delta: -1 | 1) => void;
  onProgressSummaryChange?: (work: WorkDto, value: string) => void;
  onProgressSummaryCommit?: (work: WorkDto) => void;
  onOpenArtwork?: (work: WorkDto) => void;
  onOpenRebind?: (work: WorkDto) => void;
  onOpenClips?: (work: WorkDto) => void;
  /** 外部托管作品「调整分类与状态」；未传入时回退调用 onOpenEdit */
  onOpenReclassify?: (work: WorkDto) => void;
  /** 手动录入作品「编辑元数据」 */
  onOpenEdit?: (work: WorkDto) => void;
  onRequestDelete?: (work: WorkDto) => void;
  className?: string;
}

export function AdminWorkCard({
  work,
  episodeDraft,
  progressSummaryDraft,
  statusBusy = false,
  episodeBusy = false,
  progressSummaryBusy = false,
  onStatusChange,
  onEpisodeChange,
  onEpisodeCommit,
  onEpisodeStep,
  onProgressSummaryChange,
  onProgressSummaryCommit,
  onOpenArtwork,
  onOpenRebind,
  onOpenClips,
  onOpenReclassify,
  onOpenEdit,
  onRequestDelete,
  className,
}: AdminWorkCardProps) {
  const isManaged = work.externalRef !== null;
  const isGame = isGameCategory(work.category);
  const allowedStatuses = getAllowedWorkStatuses(work.category);
  // 影音按实际 currentEpisode / totalEpisodes 展示（completed_offline 与 dropped 不强拉 100%）；游戏隐藏进度条
  const percent = isGame
    ? null
    : computeEpisodePercent(work.currentEpisode, work.totalEpisodes);
  const draftEp =
    episodeDraft ??
    (work.currentEpisode !== null ? String(work.currentEpisode) : "");
  const draftSummary = progressSummaryDraft ?? work.progressSummary ?? "";
  const sourceLabel = getExternalSourceLabel(work.externalRef);
  const isMissingVideo =
    work.streamCount > 0 && work.activeVideoStreamCount === 0;
  const isMissingCover = !work.coverUrl?.trim() && !work.posterUrl?.trim();

  return (
    <article
      className={cn(
        "group/work-row flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 px-3.5 py-2.5 min-w-0 transition-colors duration-150 hover:bg-surface-muted/35",
        className,
      )}
    >
      {/* 左侧主信息：16:9 精致缩略图 + 双行文本与进度 */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="w-24 sm:w-[104px] aspect-video shrink-0 rounded-md overflow-hidden border border-line/70 bg-surface-muted/40">
          <CoverMedia
            coverUrl={work.coverUrl}
            posterUrl={work.posterUrl}
            sizePreset="thumb"
            sizes="(min-width: 640px) 104px, 96px"
            title={work.title}
            fallbackLabel={getWorkCategoryLabel(work.category)}
            framed={false}
            className="h-full w-full"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          {/* 第 1 行：单行截断标题 + 影音分类标（游戏域省略冗余标签） */}
          <div className="flex items-center gap-1.5 min-w-0">
            <h2
              title={work.title}
              className="text-[13px] font-semibold text-ink truncate leading-snug min-w-0"
            >
              {work.title}
            </h2>
            {!isGame ? (
              <span className="inline-flex items-center rounded bg-surface-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-ink-secondary shrink-0">
                {getWorkCategoryLabel(work.category)}
              </span>
            ) : null}
          </div>

          {/* 第 2 行：纯净场次统计 + 缺源/缺封面轻提醒 + 数据源轻标 + 影音紧凑进度条 */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted tabular-nums min-w-0">
            <span className="truncate">
              {isMissingVideo ? (
                <>
                  关联 {work.streamCount} 场 ·{" "}
                  <span className="text-status-warn font-medium">
                    可用 0 场
                  </span>
                </>
              ) : (
                `关联 ${work.streamCount} 场 · 可用 ${work.activeVideoStreamCount} 场`
              )}
              {isMissingCover ? (
                <span className="text-ink-muted/70"> · 缺封面</span>
              ) : null}
            </span>

            <span className="inline-flex items-center rounded bg-surface-muted/70 px-1.5 py-0.5 text-[10px] leading-none font-mono text-ink-muted shrink-0">
              {sourceLabel}
            </span>

            {!isGame && percent !== null ? (
              <div className="inline-flex items-center gap-1.5 shrink-0">
                <div
                  className="ui-progress-track h-1 w-20 sm:w-24"
                  role="progressbar"
                  aria-valuenow={percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="ui-progress-bar"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <span className="font-mono tabular-nums text-[11px] text-ink-muted">
                  {percent}%
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* 右侧列对齐控制区：状态切换 + 集数步进 / 游戏 Ghost 备注 + 高频快捷操作与更多菜单 */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-2 lg:gap-2.5 pt-2 border-t border-line/60 lg:w-auto lg:pt-0 lg:border-t-0 shrink-0 min-w-0">
        {/* 状态下拉槽位（保留列对齐，按钮本身紧凑包裹文字与箭头） */}
        <div className="lg:w-[92px] flex items-center shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={statusBusy}
                aria-label={
                  isGame
                    ? `切换《${work.title}》游玩状态`
                    : `切换《${work.title}》追更状态`
                }
                className="inline-flex h-7 items-center justify-start gap-1 rounded-md px-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full shrink-0 mr-0.5",
                    getWorkStatusDotClass(work.status),
                  )}
                />
                <span>{getWorkStatusLabel(work.status, work.category)}</span>
                <ChevronDown
                  className="size-3 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-36">
              {allowedStatuses.map((st) => (
                <DropdownMenuItem
                  key={st}
                  onSelect={() => onStatusChange?.(work, st)}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 rounded-full shrink-0",
                      getWorkStatusDotClass(st),
                    )}
                  />
                  <span className="flex-1">
                    {getWorkStatusLabel(st, work.category)}
                  </span>
                  {work.status === st ? (
                    <Check
                      className="size-3.5 text-ink"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* 进度微调槽位：游戏为 Ghost 点击即改输入框，影音为紧凑集数步进器 */}
        {isGame ? (
          <div className="group/summary relative flex items-center flex-1 lg:flex-none lg:w-48 xl:w-52 h-7 rounded-md border border-transparent bg-transparent px-2 transition-colors hover:bg-surface-muted/60 hover:border-line/80 focus-within:bg-surface focus-within:border-line-strong min-w-0">
            <input
              id={`work-summary-inline-${work.id}`}
              type="text"
              aria-label={`《${work.title}》进度摘要`}
              placeholder="添加进度备注..."
              value={draftSummary}
              disabled={progressSummaryBusy}
              onChange={(e) => onProgressSummaryChange?.(work, e.target.value)}
              onBlur={() => onProgressSummaryCommit?.(work)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              className="h-full w-full min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-muted/65 focus:outline-none disabled:opacity-60"
            />
            {progressSummaryBusy ? (
              <Loader2
                className="size-3 ml-1.5 shrink-0 animate-spin text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <Pencil
                className="size-3 ml-1.5 shrink-0 text-ink-muted/70 opacity-0 group-hover/work-row:opacity-100 group-hover/summary:opacity-100 group-focus-within/summary:opacity-0 transition-opacity duration-150 pointer-events-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
          </div>
        ) : (
          <div className="lg:w-[116px] flex lg:justify-end shrink-0">
            <div className="inline-flex items-center h-7 rounded-md border border-line/80 bg-surface-muted/40 px-0.5 transition-colors hover:border-line-strong focus-within:border-line-strong focus-within:bg-surface">
              <button
                type="button"
                disabled={episodeBusy || (work.currentEpisode ?? 0) <= 0}
                onClick={() => onEpisodeStep?.(work, -1)}
                aria-label={`减少《${work.title}》已看集数`}
                className="inline-flex size-6 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <Minus
                  className="size-3"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
              <input
                id={`work-ep-inline-${work.id}`}
                type="text"
                inputMode="numeric"
                aria-label={`《${work.title}》已看集数`}
                placeholder="—"
                value={draftEp}
                disabled={episodeBusy}
                onChange={(e) =>
                  onEpisodeChange?.(work, e.target.value.replace(/\D/g, ""))
                }
                onBlur={() => onEpisodeCommit?.(work)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                className="h-full w-7 bg-transparent text-center font-mono tabular-nums text-xs text-ink placeholder:text-ink-muted/70 focus:outline-none"
              />
              {work.totalEpisodes !== null ? (
                <span className="pr-1 font-mono tabular-nums text-[11px] text-ink-muted select-none">
                  /{work.totalEpisodes}
                </span>
              ) : null}
              <button
                type="button"
                disabled={episodeBusy}
                onClick={() => onEpisodeStep?.(work, 1)}
                aria-label={`增加《${work.title}》已看集数`}
                className="inline-flex size-6 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                {episodeBusy ? (
                  <Loader2
                    className="size-3 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Plus
                    className="size-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>
          </div>
        )}

        {/* 高频快捷图标 + 更多操作菜单 */}
        <div className="flex items-center gap-0.5 shrink-0">
          {onOpenArtwork ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="更换封面 / 海报"
              aria-label={`更换《${work.title}》封面或海报`}
              onClick={() => onOpenArtwork(work)}
              className="size-7 text-ink-muted hover:text-ink"
            >
              <ImageIcon
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>
          ) : null}

          {onOpenClips ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="管理切片"
              aria-label={`管理《${work.title}》切片`}
              onClick={() => onOpenClips(work)}
              className="size-7 text-ink-muted hover:text-ink"
            >
              <Scissors
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </Button>
          ) : null}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`更多操作：${work.title}`}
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
              <DropdownMenuItem onSelect={() => onOpenArtwork?.(work)}>
                <ImageIcon
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                更换封面 / 海报
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onOpenRebind?.(work)}>
                <Link2
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                更换外部数据源
              </DropdownMenuItem>
              {isManaged ? (
                <DropdownMenuItem
                  onSelect={() => (onOpenReclassify ?? onOpenEdit)?.(work)}
                >
                  <Tag
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  调整分类与状态
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onOpenEdit?.(work)}>
                  <Edit3
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  编辑元数据
                </DropdownMenuItem>
              )}
              {onOpenClips ? (
                <DropdownMenuItem onSelect={() => onOpenClips(work)}>
                  <Scissors
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  管理切片
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => onRequestDelete?.(work)}
              >
                <Trash2
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                删除作品
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </article>
  );
}
