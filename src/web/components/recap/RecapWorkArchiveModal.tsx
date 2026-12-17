import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowUpRight,
  CalendarClock,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Gamepad2,
  Radio,
  Scissors,
  X,
} from "lucide-react";
import { Link } from "react-router";
import type { RecapWorkItem } from "@/shared/types";
import { getWorkStatusLabel } from "@/config/site.config";
import { resolveArtworkDisplayUrl } from "@/shared/mediaProxy";
import {
  Badge,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  cleanStreamDisplayTitle,
  formatCompactHours,
  formatPct,
  formatRecapDuration,
  getCategoryLabel,
  RECAP_MONTH_LABELS,
  RECAP_MONTH_SHORT,
  resolveSlotColorVar,
} from "./recapUtils";

export interface RecapWorkArchiveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  year: number;
  work: RecapWorkItem | null;
  /** 当前可翻阅的作品列表（用于上一部/下一部键盘与按钮切换） */
  worksList: RecapWorkItem[];
  onSelectWork: (workId: string) => void;
  onOpenStream: (streamId: string) => void;
}

function formatMonthDay(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const match = /^\d{4}-(\d{2}-\d{2})/.exec(dateStr);
  return match ? match[1] : dateStr;
}

function formatWorkProgressLine(work: RecapWorkItem): string | null {
  if (work.category === "game") {
    return work.progressSummary?.trim() || null;
  }
  if (work.status === "completed") {
    return work.totalEpisodes && work.totalEpisodes > 0
      ? `全 ${work.totalEpisodes} 集`
      : null;
  }
  if (work.currentEpisode > 0 && work.totalEpisodes && work.totalEpisodes > 0) {
    return `已看至 ${work.currentEpisode}/${work.totalEpisodes} 集`;
  }
  if (work.currentEpisode > 0) {
    return `已看至第 ${work.currentEpisode} 集`;
  }
  return null;
}

export function RecapWorkArchiveModal({
  open,
  onOpenChange,
  year,
  work,
  worksList,
  onSelectWork,
  onOpenStream,
}: RecapWorkArchiveModalProps) {
  const [heroImgFailedUrl, setHeroImgFailedUrl] = useState<string | null>(null);
  const [activeMonthIdx, setActiveMonthIdx] = useState<number | null>(null);

  const currentIndex = useMemo(() => {
    if (!work) return -1;
    return worksList.findIndex((item) => item.id === work.id);
  }, [work, worksList]);

  const totalCount = worksList.length;
  const canNavigate = totalCount > 1 && currentIndex >= 0;

  const goPrev = () => {
    if (!canNavigate) return;
    const prevIdx = (currentIndex - 1 + totalCount) % totalCount;
    const target = worksList[prevIdx];
    if (target) onSelectWork(target.id);
  };

  const goNext = () => {
    if (!canNavigate) return;
    const nextIdx = (currentIndex + 1) % totalCount;
    const target = worksList[nextIdx];
    if (target) onSelectWork(target.id);
  };

  // 切换作品时重置选中的月份柱
  useEffect(() => {
    setActiveMonthIdx(null);
  }, [work?.id]);

  // 键盘左右方向键翻阅上一部 / 下一部
  useEffect(() => {
    if (!open || !canNavigate) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        const prevIdx = (currentIndex - 1 + totalCount) % totalCount;
        const nextWork = worksList[prevIdx];
        if (nextWork) onSelectWork(nextWork.id);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        const nextIdx = (currentIndex + 1) % totalCount;
        const nextWork = worksList[nextIdx];
        if (nextWork) onSelectWork(nextWork.id);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, canNavigate, currentIndex, totalCount, worksList, onSelectWork]);

  const monthlyData = useMemo(() => {
    const durations = Array.from(
      { length: 12 },
      (_, idx) => work?.monthlyDurationSec?.[idx] ?? 0,
    );
    const counts = Array.from(
      { length: 12 },
      (_, idx) => work?.monthlyCounts?.[idx] ?? 0,
    );
    const maxDuration = Math.max(0, ...durations);
    let peakIdx = -1;
    let peakVal = 0;
    durations.forEach((sec, idx) => {
      if (sec > peakVal) {
        peakVal = sec;
        peakIdx = idx;
      }
    });
    return { durations, counts, maxDuration, peakIdx };
  }, [work]);

  const rawHeroUrl = (work?.coverUrl ?? "").trim() || (work?.posterUrl ?? "").trim();
  const resolvedHeroUrl = rawHeroUrl
    ? resolveArtworkDisplayUrl(rawHeroUrl) ?? rawHeroUrl
    : "";
  const showHeroImage = Boolean(resolvedHeroUrl) && heroImgFailedUrl !== resolvedHeroUrl;

  const accentVar =
    work && work.colorSlot !== null
      ? resolveSlotColorVar(work.colorSlot)
      : "var(--accent-primary)";

  const statusLabel = work ? getWorkStatusLabel(work.status, work.category) : "";
  const progressLine = work ? formatWorkProgressLine(work) : null;
  const isGame = work?.category === "game";

  const inspectIdx =
    activeMonthIdx !== null
      ? activeMonthIdx
      : monthlyData.peakIdx >= 0
        ? monthlyData.peakIdx
        : null;

  const firstEverDate = work?.allTimeFirstStreamDate ?? work?.firstStreamDate ?? null;
  const firstInYearMd = formatMonthDay(work?.firstStreamDate);
  const showCrossYearNote =
    Boolean(work && !work.isNewInYear && work.allTimeFirstStreamDate && firstInYearMd);

  return (
    <Dialog open={open && Boolean(work)} onOpenChange={onOpenChange}>
      <DialogContent
        size="2xl"
        showCloseButton={false}
        className="max-w-3xl p-0 gap-0 overflow-hidden"
      >
        {work && (
          <div
            className="flex flex-col max-h-[88vh] sm:max-h-[86vh] min-h-0"
            style={{ "--work-accent": accentVar } as CSSProperties}
          >
            {/* 顶部 Hero 氛围区 */}
            <div className="relative shrink-0 overflow-hidden border-b border-line">
              {showHeroImage ? (
                <>
                  <img
                    key={resolvedHeroUrl}
                    src={resolvedHeroUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    loading="eager"
                    decoding="async"
                    onError={() => setHeroImgFailedUrl(resolvedHeroUrl)}
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center scale-[1.03] saturate-110"
                  />
                  <div
                    aria-hidden="true"
                    className="recap-modal-hero-scrim pointer-events-none absolute inset-0"
                  />
                </>
              ) : (
                <div
                  aria-hidden="true"
                  className="recap-modal-hero-fallback pointer-events-none absolute inset-0"
                />
              )}

              {/* 顶栏操作条（右上角翻阅 + 关闭） */}
              <div className="relative z-10 flex items-center justify-between gap-2 px-4 pt-3.5 sm:px-6 sm:pt-4">
                <div
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11px] font-medium",
                    showHeroImage
                      ? "recap-modal-hero-pill"
                      : "border border-line bg-surface/85 text-ink-secondary backdrop-blur-md",
                  )}
                >
                  {isGame ? (
                    <Gamepad2
                      className={cn("size-3.5", !showHeroImage && "text-accent")}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <Film
                      className={cn("size-3.5", !showHeroImage && "text-accent")}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                  <span>{getCategoryLabel(work.category)}</span>
                  <span
                    className={showHeroImage ? "opacity-50" : "text-line-strong"}
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="font-mono tabular-nums">{year} 年度档案</span>
                </div>

                <div
                  className={cn(
                    "inline-flex items-center gap-1 rounded-pill p-0.5",
                    showHeroImage
                      ? "recap-modal-hero-pill"
                      : "border border-line bg-surface/85 backdrop-blur-md",
                  )}
                >
                  {canNavigate && (
                    <>
                      <button
                        type="button"
                        onClick={goPrev}
                        aria-label="上一部作品"
                        title="上一部作品 (←)"
                        className={cn(
                          "inline-flex size-7 items-center justify-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                          showHeroImage
                            ? "opacity-90 hover:opacity-100 hover:bg-[var(--media-badge-bg-hover)]"
                            : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                        )}
                      >
                        <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      <span
                        className={cn(
                          "px-1 font-mono text-[11px] tabular-nums select-none",
                          showHeroImage ? "opacity-85" : "text-ink-muted",
                        )}
                      >
                        {currentIndex + 1}/{totalCount}
                      </span>
                      <button
                        type="button"
                        onClick={goNext}
                        aria-label="下一部作品"
                        title="下一部作品 (→)"
                        className={cn(
                          "inline-flex size-7 items-center justify-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                          showHeroImage
                            ? "opacity-90 hover:opacity-100 hover:bg-[var(--media-badge-bg-hover)]"
                            : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                        )}
                      >
                        <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                      <span
                        className={cn(
                          "mx-0.5 h-3.5 w-px",
                          showHeroImage ? "bg-[var(--media-badge-border)]" : "bg-line",
                        )}
                        aria-hidden="true"
                      />
                    </>
                  )}
                  <DialogClose
                    aria-label="关闭"
                    className={cn(
                      "inline-flex size-7 items-center justify-center rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      showHeroImage
                        ? "opacity-90 hover:opacity-100 hover:bg-[var(--media-badge-bg-hover)]"
                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  </DialogClose>
                </div>
              </div>

              {/* Hero 主标题与状态直达栏 */}
              <div className="relative z-10 px-4 pt-16 pb-4 sm:px-6 sm:pt-20 sm:pb-5 space-y-2.5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="size-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: accentVar }}
                        aria-hidden="true"
                      />
                      <DialogTitle
                        className={cn(
                          "text-xl sm:text-2xl font-bold tracking-tight leading-tight",
                          showHeroImage ? "recap-modal-hero-title" : "text-ink",
                        )}
                      >
                        {work.title}
                      </DialogTitle>
                    </div>
                    <DialogDescription
                      className={cn(
                        "flex flex-wrap items-center gap-2 text-xs",
                        showHeroImage ? "recap-modal-hero-sub" : "text-ink-secondary",
                      )}
                    >
                      {showHeroImage ? (
                        <span className="recap-modal-hero-pill inline-flex items-center rounded-control px-2 py-0.5 text-[11px] font-medium leading-none">
                          {statusLabel}
                        </span>
                      ) : (
                        <Badge
                          variant={work.status === "completed" ? "success" : "default"}
                        >
                          {statusLabel}
                        </Badge>
                      )}
                      {work.isNewInYear &&
                        (showHeroImage ? (
                          <span className="recap-poster-new-badge inline-flex items-center rounded-control px-2 py-0.5 text-[11px] font-medium leading-none">
                            {year} 新坑
                          </span>
                        ) : (
                          <Badge variant="accent">{year} 新坑</Badge>
                        ))}
                      {progressLine && (
                        <span className="truncate max-w-full">
                          {progressLine}
                        </span>
                      )}
                    </DialogDescription>
                  </div>

                  {work.slug && (
                    <Link
                      to={`/works/${encodeURIComponent(work.slug)}`}
                      onClick={() => onOpenChange(false)}
                      className={cn(
                        "inline-flex items-center gap-1 shrink-0 rounded-control px-3 py-1.5 text-xs font-medium transition-colors",
                        showHeroImage
                          ? "recap-modal-hero-pill-btn"
                          : "border border-line bg-surface/90 text-ink hover:border-line-accent hover:text-accent",
                      )}
                    >
                      <span>前往完整补档页</span>
                      <ArrowUpRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
            </div>

            {/* 弹层可滚动主体 */}
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-5">
              {/* 核心指标条 */}
              <div
                className={cn(
                  "grid gap-3 border-b border-line pb-4",
                  work.clipCount > 0
                    ? "grid-cols-2 sm:grid-cols-4"
                    : "grid-cols-3",
                )}
              >
                <div className="space-y-1">
                  <div className="text-[11px] text-ink-muted">全年时长占比</div>
                  <div className="flex items-baseline gap-1.5 font-mono text-lg sm:text-xl font-bold text-ink tabular-nums">
                    <span
                      className="size-2 rounded-full shrink-0 self-center"
                      style={{ backgroundColor: accentVar }}
                      aria-hidden="true"
                    />
                    <span>{formatPct(work.yearSharePct)}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] text-ink-muted">累计出场</div>
                  <div className="flex items-baseline gap-1 font-mono text-lg sm:text-xl font-bold text-ink tabular-nums">
                    <span>{work.streamCount}</span>
                    <span className="text-xs font-sans font-normal text-ink-secondary">场</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] text-ink-muted">累计直播时长</div>
                  <div className="text-base sm:text-lg font-bold text-ink tabular-nums leading-tight pt-0.5">
                    {formatRecapDuration(work.estimatedDurationSec)}
                  </div>
                </div>

                {work.clipCount > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-1 text-[11px] text-ink-muted">
                      <Scissors className="size-3" strokeWidth={1.75} aria-hidden="true" />
                      <span>关联切片</span>
                    </div>
                    <div className="flex items-baseline gap-1 font-mono text-lg sm:text-xl font-bold text-ink tabular-nums">
                      <span>{work.clipCount}</span>
                      <span className="text-xs font-sans font-normal text-ink-secondary">条</span>
                    </div>
                  </div>
                )}
              </div>

              {/* 进坑日期 & 最后直播日期里程碑 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-control bg-surface-muted/55 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CalendarPlus
                    className="size-4 text-accent shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-ink-muted shrink-0">进坑日期</span>
                    {firstEverDate ? (
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {firstEverDate}
                      </span>
                    ) : (
                      <span className="text-ink-muted">—</span>
                    )}
                    {showCrossYearNote && (
                      <span className="text-[11px] text-ink-secondary tabular-nums">
                        · 本年首播 {firstInYearMd}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 min-w-0 sm:border-l sm:border-line sm:pl-3.5">
                  <CalendarClock
                    className="size-4 text-ink-muted shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex items-baseline gap-x-2">
                    <span className="text-ink-muted shrink-0">最后直播日期</span>
                    <span className="font-mono font-medium text-ink tabular-nums">
                      {work.lastStreamDate ?? "—"}
                    </span>
                  </div>
                </div>
              </div>

              {/* 中部 12 个月活跃柱状图 */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-ink tracking-wide">
                    1 – 12 月活跃分布
                  </h4>
                  <div className="text-xs text-ink-secondary tabular-nums">
                    {inspectIdx !== null ? (
                      <span>
                        {activeMonthIdx === null && (
                          <span className="text-ink-muted mr-1">峰值</span>
                        )}
                        <strong className="font-semibold text-ink">
                          {RECAP_MONTH_LABELS[inspectIdx]}
                        </strong>
                        <span className="mx-1.5 text-line-strong">·</span>
                        <span>{formatCompactHours(monthlyData.durations[inspectIdx])}</span>
                        <span className="mx-1.5 text-line-strong">·</span>
                        <span>{monthlyData.counts[inspectIdx]} 场</span>
                      </span>
                    ) : (
                      <span className="text-ink-muted">暂无月度分布数据</span>
                    )}
                  </div>
                </div>

                <div
                  className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end h-28 pt-2 pb-1 px-1"
                  onMouseLeave={() => setActiveMonthIdx(null)}
                >
                  {monthlyData.durations.map((sec, idx) => {
                    const count = monthlyData.counts[idx];
                    const hasActivity = sec > 0 || count > 0;
                    const ratio =
                      monthlyData.maxDuration > 0
                        ? sec / monthlyData.maxDuration
                        : 0;
                    const heightPct = hasActivity
                      ? Math.max(12, Math.round(ratio * 100))
                      : 4;
                    const isFocused = activeMonthIdx === idx;
                    const isDimmed = activeMonthIdx !== null && !isFocused;

                    return (
                      <button
                        key={idx}
                        type="button"
                        onMouseEnter={() => setActiveMonthIdx(idx)}
                        onFocus={() => setActiveMonthIdx(idx)}
                        onClick={() =>
                          setActiveMonthIdx((prev) => (prev === idx ? null : idx))
                        }
                        aria-label={`${RECAP_MONTH_SHORT[idx]}：${formatCompactHours(sec)}，${count} 场`}
                        className="group flex flex-col items-center justify-end h-full gap-1.5 cursor-pointer focus-visible:outline-none"
                      >
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={cn(
                              "w-full rounded-t-[3px] transition-[opacity,transform] duration-150",
                              isFocused && "ring-1 ring-accent ring-offset-1 ring-offset-surface",
                            )}
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: hasActivity
                                ? accentVar
                                : "var(--recap-bar-muted)",
                              opacity: !hasActivity
                                ? 0.32
                                : isDimmed
                                  ? 0.42
                                  : 0.95,
                            }}
                          />
                        </div>
                        <span
                          className={cn(
                            "font-mono text-[10px] tabular-nums transition-colors",
                            isFocused
                              ? "text-ink font-semibold"
                              : hasActivity
                                ? "text-ink-secondary"
                                : "text-ink-muted/70",
                          )}
                        >
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 底部：本年关联直播场次列表 */}
              <div className="space-y-2 border-t border-line pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Radio className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" />
                    <span>本年关联直播场次</span>
                  </h4>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    共 {work.streams.length} 场
                  </span>
                </div>

                {work.streams.length === 0 ? (
                  <p className="py-4 text-center text-xs text-ink-muted">
                    暂无关联的公开场次明细
                  </p>
                ) : (
                  <ul className="divide-y divide-line/70 rounded-control border border-line bg-surface-muted/25">
                    {work.streams.map((stream) => (
                      <li key={stream.id}>
                        <button
                          type="button"
                          onClick={() => onOpenStream(stream.id)}
                          title={stream.title}
                          className="group flex w-full items-center gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-surface-muted/80 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                        >
                          <span className="font-mono text-[11px] text-ink-muted shrink-0 tabular-nums">
                            {stream.streamDate}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium text-ink group-hover:text-accent transition-colors">
                            {cleanStreamDisplayTitle(stream.title)}
                          </span>
                          <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[11px] text-ink-secondary tabular-nums">
                            <Clock className="size-3 text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
                            <span>{formatCompactHours(stream.durationSec)}</span>
                          </span>
                          <ChevronRight
                            className="size-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
