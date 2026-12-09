import {
  Check,
  ChevronDown,
  Edit3,
  Link2,
  Loader2,
  Minus,
  MoreHorizontal,
  Pencil,
  Plus,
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

export type AdminWorkCardViewMode = "list" | "grid";

export interface AdminWorkCardProps {
  work: WorkDto;
  /** 视图模式：列表行（默认）或封面网格卡片 */
  viewMode?: AdminWorkCardViewMode;
  /** 首屏高优先级加载封面 */
  priority?: boolean;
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
  viewMode = "list",
  priority = false,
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
  const draftEp =
    episodeDraft ??
    (work.currentEpisode !== null ? String(work.currentEpisode) : "");
  const draftSummary = progressSummaryDraft ?? work.progressSummary ?? "";
  const sourceLabel = getExternalSourceLabel(work.externalRef);
  const clipCount = work.clipCount ?? 0;
  const latestStreamDate = work.latestStreamDate?.trim() || null;
  const isMissingVideo =
    work.streamCount > 0 && work.activeVideoStreamCount === 0;
  const isNoActiveVideo = work.activeVideoStreamCount === 0;
  const isMissingCover = !work.coverUrl?.trim() && !work.posterUrl?.trim();
  const isCompletedEmptyEp =
    !isGame &&
    work.status === "completed" &&
    work.currentEpisode === null &&
    draftEp === "";

  const statusDropdown = (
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
  );

  const episodeStepper = (
    <div
      className={cn(
        "inline-flex items-center h-7 rounded-md border px-0.5 transition-[background-color,border-color,opacity] duration-150",
        isCompletedEmptyEp
          ? "border-transparent bg-transparent opacity-50 hover:opacity-100 hover:border-line/80 hover:bg-surface-muted/40 focus-within:opacity-100 focus-within:border-line-strong focus-within:bg-surface"
          : "border-line/80 bg-surface-muted/40 hover:border-line-strong focus-within:border-line-strong focus-within:bg-surface",
      )}
    >
      <button
        type="button"
        disabled={episodeBusy || (work.currentEpisode ?? 0) <= 0}
        onClick={() => onEpisodeStep?.(work, -1)}
        aria-label={`减少《${work.title}》已看集数`}
        className="inline-flex size-6 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
      >
        <Minus className="size-3" strokeWidth={1.75} aria-hidden="true" />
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
          <Plus className="size-3" strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    </div>
  );

  const renderProgressSummaryInput = (inputClassName?: string) => (
    <div
      className={cn(
        "group/summary relative flex items-center h-7 rounded-md border border-transparent bg-transparent px-2 transition-colors hover:bg-surface-muted/60 hover:border-line/80 focus-within:bg-surface focus-within:border-line-strong min-w-0",
        inputClassName,
      )}
    >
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
          className="size-3 ml-1.5 shrink-0 text-ink-muted/70 opacity-0 group-hover/work-row:opacity-100 group-hover/work-card:opacity-100 group-hover/summary:opacity-100 group-focus-within/summary:opacity-0 transition-opacity duration-150 pointer-events-none"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      )}
    </div>
  );

  const moreMenu = (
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
        <DropdownMenuItem onSelect={() => onOpenRebind?.(work)}>
          <Link2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          更换外部数据源
        </DropdownMenuItem>
        {isManaged ? (
          <DropdownMenuItem
            onSelect={() => (onOpenReclassify ?? onOpenEdit)?.(work)}
          >
            <Tag className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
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

  const primaryActionButtons = (
    <>
      {onOpenArtwork ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`更换《${work.title}》封面或海报`}
          onClick={() => onOpenArtwork(work)}
          className="h-7 px-2 text-xs font-medium text-ink-secondary hover:text-ink"
        >
          封面
        </Button>
      ) : null}

      {onOpenClips ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`管理《${work.title}》切片`}
          onClick={() => onOpenClips(work)}
          className="h-7 px-2 text-xs font-medium text-ink-secondary hover:text-ink"
        >
          切片
        </Button>
      ) : null}
    </>
  );

  if (viewMode === "grid") {
    const attentionLabel =
      isMissingCover && isNoActiveVideo
        ? "缺封面 · 缺录播"
        : isMissingCover
          ? "缺封面"
          : isNoActiveVideo
            ? "缺可用录播"
            : null;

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
        className={cn(
          "group/work-card flex flex-col rounded-card border border-line bg-surface overflow-hidden min-w-0 transition-colors duration-150 hover:border-line-strong",
          className,
        )}
      >
        {/* 顶部 16:9 封面巡查区：克制展示待维护告警与关联场次数 */}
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

        {/* 卡片正文与直达维护区 */}
        <div className="flex flex-1 flex-col gap-2.5 p-3 min-w-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2
                title={work.title}
                className="text-[13.5px] font-semibold text-ink truncate leading-snug min-w-0 flex-1"
              >
                {work.title}
              </h2>
              {!isGame && work.isCommentary ? (
                <Badge variant="accent">解说</Badge>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-ink-muted tabular-nums min-w-0 overflow-hidden">
              {!isGame ? (
                <span className="inline-flex items-center rounded bg-surface-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-ink-secondary shrink-0">
                  {getWorkCategoryLabel(work.category)}
                </span>
              ) : null}
              <span className="truncate">
                <span className="text-ink-muted/85">{sourceLabel}</span>
                {latestStreamDate ? ` · ${latestStreamDate}` : ""}
                {clipCount > 0 ? ` · ${clipCount} 切片` : ""}
              </span>
            </div>
          </div>

          {/* 行内状态切换 + 集数 / 游戏进度快捷维护 */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="-ml-2 shrink-0">{statusDropdown}</div>
            {isGame ? (
              renderProgressSummaryInput("flex-1 min-w-0")
            ) : (
              <div className="shrink-0">{episodeStepper}</div>
            )}
          </div>

          {/* 底部轻量操作栏 */}
          <div className="mt-auto flex items-center justify-between gap-1 border-t border-line/60 pt-2">
            <div className="-ml-1.5 flex items-center gap-0.5">
              {primaryActionButtons}
            </div>
            <div className="-mr-1 shrink-0">{moreMenu}</div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={cn(
        "group/work-row flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 px-3.5 py-2.5 min-w-0 transition-colors duration-150 hover:bg-surface-muted/35",
        className,
      )}
    >
      {/* 左侧主信息：16:9 精致缩略图 + 双行文本 */}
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
            priority={priority}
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
            {!isGame && work.isCommentary && <Badge variant="accent">解说</Badge>}
          </div>

          {/* 第 2 行：场次统计 + 非 0 切片数 + 最近播出日期 + 缺封面提醒 + 纯次级文字数据源 */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-ink-muted tabular-nums min-w-0">
            <span>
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

            {clipCount > 0 ? <span>· {clipCount} 切片</span> : null}

            {latestStreamDate ? (
              <span>· 最近 {latestStreamDate}</span>
            ) : null}

            {isMissingCover ? (
              <span className="text-status-warn">· 缺封面</span>
            ) : null}

            <span className="text-ink-muted/80">· {sourceLabel}</span>
          </div>
        </div>
      </div>

      {/* 右侧列对齐控制区：状态切换 + 集数步进 / 游戏 Ghost 备注 + 轻量文字操作与更多菜单 */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-2 lg:gap-2.5 pt-2 border-t border-line/60 lg:w-auto lg:pt-0 lg:border-t-0 shrink-0 min-w-0">
        {/* 状态下拉槽位 */}
        <div className="lg:w-[92px] flex items-center shrink-0">
          {statusDropdown}
        </div>

        {/* 进度微调槽位：游戏为 Ghost 点击即改输入框，影音为紧凑集数步进器 */}
        {isGame ? (
          renderProgressSummaryInput("flex-1 lg:flex-none lg:w-48 xl:w-52")
        ) : (
          <div className="lg:w-[116px] flex lg:justify-end shrink-0">
            {episodeStepper}
          </div>
        )}

        {/* 高频文字轻按钮 + 更多操作菜单 */}
        <div className="flex items-center gap-0.5 shrink-0">
          {primaryActionButtons}
          {moreMenu}
        </div>
      </div>
    </article>
  );
}
