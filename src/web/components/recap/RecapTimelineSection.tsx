import { useMemo, type CSSProperties } from "react";
import {
  CalendarRange,
  ChevronRight,
  Film,
  Gamepad2,
  LayoutGrid,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router";
import type {
  RecapMonthlyItem,
  RecapMonthlyWorkEntry,
  RecapWorkItem,
  WorkCategory,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { extractTitleMonogram } from "@/web/components/TitleCoverArtwork";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { ScrollReveal } from "./RecapMotion";
import {
  cleanStreamDisplayTitle,
  formatCompactHours,
  getCategoryLabel,
  RECAP_MONTH_EN,
  RECAP_MONTH_LABELS,
  resolveSlotColorVar,
} from "./recapUtils";

export type RecapTimelineViewMode = "timeline" | "grid";
export type RecapDomainFilter = "all" | "game" | "watch";

export interface RecapTimelineSectionProps {
  index?: string;
  year: number;
  monthly: RecapMonthlyItem[];
  topGames: RecapWorkItem[];
  watchWorks: RecapWorkItem[];
  focusedMonth: number | null;
  viewMode: RecapTimelineViewMode;
  onViewModeChange: (mode: RecapTimelineViewMode) => void;
  domainFilter: RecapDomainFilter;
  onDomainFilterChange: (filter: RecapDomainFilter) => void;
  onOpenStream: (streamId: string) => void;
  onOpenWork: (workId: string, list: RecapWorkItem[]) => void;
}

function matchesDomainFilter(
  category: WorkCategory,
  filter: RecapDomainFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "game") return category === "game";
  return category !== "game";
}

function resolveWorkAccentVar(colorSlot: number | null | undefined): string {
  if (
    typeof colorSlot === "number" &&
    Number.isInteger(colorSlot) &&
    colorSlot >= 0
  ) {
    return resolveSlotColorVar(colorSlot);
  }
  return "var(--accent-primary)";
}

interface PosterCardProps {
  year: number;
  title: string;
  category: WorkCategory;
  coverUrl: string | null;
  posterUrl: string | null;
  colorSlot: number | null;
  durationSec: number;
  streamCount: number;
  /** 0..100 底部微进度条宽度 */
  progressPct: number;
  /** 左上/顶部角标：新坑（时间轴）或排名（网格） */
  isNewBadge?: boolean;
  rank?: number;
  onClick: () => void;
}

function RecapPosterCard({
  year,
  title,
  category,
  coverUrl,
  posterUrl,
  colorSlot,
  durationSec,
  streamCount,
  progressPct,
  isNewBadge = false,
  rank,
  onClick,
}: PosterCardProps) {
  const hasImage = Boolean((posterUrl ?? "").trim() || (coverUrl ?? "").trim());
  const accentVar = resolveWorkAccentVar(colorSlot);
  const isGame = category === "game";
  const categoryLabel = getCategoryLabel(category);
  const clampedProgress = Math.max(8, Math.min(100, Math.round(progressPct)));
  const monogram = !hasImage ? extractTitleMonogram(title) : "";
  const formattedHours = formatCompactHours(durationSec);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${title}，${formattedHours}，${streamCount} 场，点击查看年度档案`}
      style={{ "--poster-accent": accentVar } as CSSProperties}
      className="recap-poster-card group cursor-pointer"
    >
      {/* 悬停 / 键盘聚焦自定义 Tooltip 气泡（显示完整作品名与轻简副信息，绝不被裁剪） */}
      <span
        role="tooltip"
        aria-hidden="true"
        className="recap-poster-tooltip pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-40 flex flex-col items-center rounded-control px-2.5 py-1.5 text-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-[opacity,transform] duration-150 motion-reduce:transition-none"
      >
        <span className="max-w-[220px] truncate text-xs font-semibold leading-snug text-ink">
          {title}
        </span>
        <span className="whitespace-nowrap font-mono text-[10px] leading-tight text-ink-muted tabular-nums">
          {formattedHours} · {streamCount} 场
        </span>
        <span
          aria-hidden="true"
          className="recap-poster-tooltip-arrow absolute -bottom-1 left-1/2 size-2 -translate-x-1/2 rotate-45"
        />
      </span>

      {/* 顶部骑跨高对比实心「YYYY 新坑」徽标（时间轴视图首次登场新坑） */}
      {isNewBadge && (
        <span className="recap-poster-new-plaque pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-20 inline-flex items-center rounded-pill px-2 py-0.5 text-[10px] font-bold leading-none tracking-wide whitespace-nowrap">
          {year} 新坑
        </span>
      )}

      {/* 内层 2:3 裁切画框：通透呈现海报原图或排版书封 */}
      <div className="recap-poster-frame">
        {hasImage ? (
          <CoverMedia
            coverUrl={coverUrl}
            posterUrl={posterUrl}
            orientation="portrait"
            title={title}
            fallbackLabel={categoryLabel}
            framed={false}
            hoverZoom
            sizePreset="card"
            className="h-full w-full"
          />
        ) : (
          <div className="recap-poster-bookcover relative flex h-full w-full flex-col justify-between p-3 pb-7 select-none">
            {/* 顶部细装饰色条 */}
            <div
              aria-hidden="true"
              className="recap-poster-bookcover-rule absolute inset-x-0 top-0 h-[3px]"
            />

            {/* 右上低透明首字水印 */}
            {monogram && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-5 font-serif text-6xl font-bold leading-none text-ink opacity-[0.055] select-none"
              >
                {monogram}
              </span>
            )}

            {/* 中上部书封排版标题 */}
            <div className="relative z-10 mt-6 space-y-1.5">
              <span className="inline-block font-mono text-[10px] tracking-wider uppercase text-ink-muted">
                {categoryLabel}
              </span>
              <h4 className="text-[13px] sm:text-sm font-semibold leading-snug tracking-tight text-ink line-clamp-4 group-hover:text-accent transition-colors">
                {title}
              </h4>
            </div>
          </div>
        )}

        {/* 左上角高对比实体排名徽章（网格视图） */}
        {!isNewBadge && typeof rank === "number" && (
          <span
            className={cn(
              "pointer-events-none absolute top-2 left-2 z-20 inline-flex items-center rounded-control px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums",
              rank <= 3
                ? "recap-poster-rank-top"
                : "recap-poster-rank-solid",
            )}
          >
            #{String(rank).padStart(2, "0")}
          </span>
        )}

        {/* 右上角轻领域图标 */}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-2 right-2 z-20 inline-flex size-5 items-center justify-center rounded-control",
            hasImage
              ? "recap-poster-session-pill"
              : "recap-poster-bookcover-pill",
          )}
        >
          {isGame ? (
            <Gamepad2 className="size-3" strokeWidth={1.75} />
          ) : (
            <Film className="size-3" strokeWidth={1.75} />
          )}
        </span>

        {/* 画框底边 3px 语义色占比微进度条 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[3px]"
          style={{
            backgroundColor: hasImage
              ? "var(--recap-poster-track-bg)"
              : "var(--recap-bookcover-track-bg)",
          }}
        >
          <div
            className="h-full transition-[width] duration-300 ease-out"
            style={{
              width: `${clampedProgress}%`,
              backgroundColor: accentVar,
            }}
          />
        </div>
      </div>

      {/* 底部骑跨居中高对比双格实体铭牌（左格：醒目时长 ｜ 右格：柔底场次） */}
      <div className="recap-poster-plaque pointer-events-none absolute -bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-stretch overflow-hidden rounded-control whitespace-nowrap">
        <span className="px-2 py-1 font-mono text-xs sm:text-[13px] font-bold leading-none tracking-tight text-ink tabular-nums">
          {formattedHours}
        </span>
        <span className="recap-poster-plaque-session flex items-center px-1.5 py-1 text-[10px] sm:text-[11px] font-semibold leading-none tabular-nums">
          {streamCount}场
        </span>
      </div>
    </button>
  );
}

export function RecapTimelineSection({
  index = "06",
  year,
  monthly,
  topGames,
  watchWorks,
  focusedMonth,
  viewMode,
  onViewModeChange,
  domainFilter,
  onDomainFilterChange,
  onOpenStream,
  onOpenWork,
}: RecapTimelineSectionProps) {
  // 合并全年所有作品（去重，按时长降序）
  const allWorks = useMemo(() => {
    const byId = new Map<string, RecapWorkItem>();
    for (const w of topGames) byId.set(w.id, w);
    for (const w of watchWorks) {
      if (!byId.has(w.id)) byId.set(w.id, w);
    }
    return Array.from(byId.values()).sort(
      (a, b) =>
        b.estimatedDurationSec - a.estimatedDurationSec ||
        b.streamCount - a.streamCount,
    );
  }, [topGames, watchWorks]);

  const worksById = useMemo(
    () => new Map(allWorks.map((w) => [w.id, w])),
    [allWorks],
  );

  const filteredGridWorks = useMemo(
    () => allWorks.filter((w) => matchesDomainFilter(w.category, domainFilter)),
    [allWorks, domainFilter],
  );

  const maxGridDuration = useMemo(
    () => Math.max(1, ...filteredGridWorks.map((w) => w.estimatedDurationSec)),
    [filteredGridWorks],
  );

  const normalizedMonths = useMemo(() => {
    const byMonth = new Map(monthly.map((m) => [m.month, m]));
    return Array.from({ length: 12 }, (_, idx) => {
      const month = idx + 1;
      const item = byMonth.get(month);
      return (
        item ?? {
          month,
          streamCount: 0,
          totalDurationSec: 0,
          yearSharePct: 0,
          segments: [],
          works: [],
          topTags: [],
          highlightStream: null,
        }
      );
    });
  }, [monthly]);

  const activeMonths = useMemo(() => {
    return normalizedMonths.filter((m) => {
      if (m.month === focusedMonth) return true;
      if (m.streamCount <= 0) return false;
      if (domainFilter === "all") return true;
      const monthWorks = m.works ?? [];
      return monthWorks.some((w) =>
        matchesDomainFilter(w.category, domainFilter),
      );
    });
  }, [normalizedMonths, domainFilter, focusedMonth]);

  const hasAnyActiveMonth = normalizedMonths.some((m) => m.streamCount > 0);
  if (!hasAnyActiveMonth && allWorks.length === 0) return null;

  const handleOpenMonthlyWork = (
    entry: RecapMonthlyWorkEntry,
    monthFilteredEntries: RecapMonthlyWorkEntry[],
  ) => {
    const list: RecapWorkItem[] = monthFilteredEntries.map((item) => {
      const existing = worksById.get(item.workId);
      if (existing) return existing;
      return {
        id: item.workId,
        slug: item.slug,
        title: item.title,
        category: item.category,
        status: "in_progress",
        coverUrl: item.coverUrl,
        posterUrl: item.posterUrl,
        currentEpisode: 0,
        totalEpisodes: null,
        progressSummary: null,
        streamCount: item.streamCount,
        estimatedDurationSec: item.durationSec,
        yearSharePct: item.monthSharePct,
        monthlyCounts: Array(12).fill(0),
        monthlyDurationSec: Array(12).fill(0),
        firstStreamDate: null,
        lastStreamDate: null,
        allTimeFirstStreamDate: null,
        isNewInYear: item.isNewInYear,
        clipCount: 0,
        streams: [],
        colorSlot: item.colorSlot,
      };
    });
    onOpenWork(entry.workId, list);
  };

  const domainOptions: Array<{
    key: RecapDomainFilter;
    label: string;
    count: number;
  }> = [
    { key: "all", label: "全部", count: allWorks.length },
    { key: "game", label: "游戏", count: topGames.length },
    { key: "watch", label: "影音", count: watchWorks.length },
  ];

  return (
    <section id="recap-timeline" className="scroll-mt-20">
      {/* 标题行（无底横线） + 右侧轻量领域筛选 */}
      <ScrollReveal>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-accent">
              <span className="font-mono tabular-nums">{index}</span>
              <span className="h-px w-4 bg-line-accent" aria-hidden="true" />
              <span>年度作品足迹</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight leading-snug text-ink">
              {allWorks.length > 0 ? (
                <>
                  全年留下了{" "}
                  <span className="tabular-nums">{allWorks.length}</span>{" "}
                  部游戏与影音足迹，按时间顺着翻一遍。
                </>
              ) : (
                "按时间顺着翻一遍这一年的直播足迹。"
              )}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="按作品领域筛选"
            className="inline-flex items-center gap-1 self-start sm:self-end rounded-pill bg-surface-muted/70 p-0.5 text-xs shrink-0"
          >
            {domainOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={domainFilter === opt.key}
                onClick={() => onDomainFilterChange(opt.key)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-pill px-2.5 py-1 transition-colors cursor-pointer tabular-nums",
                  domainFilter === opt.key
                    ? "bg-surface text-ink font-medium shadow-card"
                    : "text-ink-secondary hover:text-ink",
                )}
              >
                <span>{opt.label}</span>
                <span className="text-[10px] text-ink-muted">{opt.count}</span>
              </button>
            ))}
          </div>
        </div>
      </ScrollReveal>

      {/* Steam 风格居中双 Tab + 唯一极细基准线（正下方与时间轴中轴形成 T 字衔接） */}
      <div
        role="tablist"
        aria-label="切换作品展示视图"
        className="flex items-center justify-center gap-6 sm:gap-10 border-b border-line"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "timeline"}
          onClick={() => onViewModeChange("timeline")}
          className={cn(
            "relative inline-flex items-center gap-1.5 px-2 pb-2.5 pt-1 text-xs sm:text-sm transition-colors cursor-pointer",
            viewMode === "timeline"
              ? "font-semibold text-ink"
              : "font-medium text-ink-muted hover:text-ink-secondary",
          )}
        >
          <CalendarRange className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>时间轴视图</span>
          {viewMode === "timeline" && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-accent"
            />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "grid"}
          onClick={() => onViewModeChange("grid")}
          className={cn(
            "relative inline-flex items-center gap-1.5 px-2 pb-2.5 pt-1 text-xs sm:text-sm transition-colors cursor-pointer",
            viewMode === "grid"
              ? "font-semibold text-ink"
              : "font-medium text-ink-muted hover:text-ink-secondary",
          )}
        >
          <LayoutGrid className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>网格视图</span>
          {viewMode === "grid" && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-accent"
            />
          )}
        </button>
      </div>

      {viewMode === "timeline" ? (
        activeMonths.length === 0 ? (
          <div className="py-12 text-center space-y-2.5">
            <p className="text-sm text-ink-secondary">
              当前筛选下暂无对应月度作品记录。
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onDomainFilterChange("all")}
            >
              查看全部作品
            </Button>
          </div>
        ) : (
          <div className="relative pt-8 pb-4">
            {/* 贯穿全年的纵向中轴线（移动端靠左，桌面端居中与上方基准线 T 字衔接） */}
            <div
              aria-hidden="true"
              className="recap-timeline-spine pointer-events-none absolute top-0 bottom-0 left-[15px] lg:left-1/2 lg:-translate-x-1/2 w-px"
            />

            <ol className="space-y-10 lg:space-y-12">
              {activeMonths.map((item) => {
                const monthKey = `${year}-${String(item.month).padStart(2, "0")}`;
                const isFocused = focusedMonth === item.month;
                // 桌面端奇数月放右侧，偶数月放左侧
                const isOddMonth = item.month % 2 === 1;
                const filteredWorks = (item.works ?? []).filter((w) =>
                  matchesDomainFilter(w.category, domainFilter),
                );
                const maxMonthShare = Math.max(
                  1,
                  ...filteredWorks.map((w) => w.monthSharePct),
                );

                return (
                  <li
                    key={item.month}
                    id={`recap-month-${item.month}`}
                    className="relative scroll-mt-24 pl-10 lg:pl-0 lg:grid lg:grid-cols-2 lg:gap-14"
                  >
                    {/* 中轴节点圆点 */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-0 top-0.5 lg:left-1/2 lg:-translate-x-1/2 z-10 flex items-center justify-center"
                    >
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-full border font-mono text-[11px] font-semibold tabular-nums transition-colors",
                          isFocused
                            ? "border-accent bg-accent text-accent-ink recap-month-node-focused"
                            : "border-line-accent bg-canvas text-accent",
                        )}
                      >
                        {String(item.month).padStart(2, "0")}
                      </span>
                    </div>

                    {/* 月度内容块（无大白卡壳，直接呼吸于画布上） */}
                    <div
                      className={cn(
                        "min-w-0 space-y-3.5",
                        isOddMonth ? "lg:col-start-2" : "lg:col-start-1",
                      )}
                    >
                      {/* 月份大标题 + 精简月度元信息条 */}
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <h3
                            className={cn(
                              "text-lg sm:text-xl font-bold tracking-tight transition-colors",
                              isFocused ? "text-accent" : "text-ink",
                            )}
                          >
                            {RECAP_MONTH_LABELS[item.month - 1]}
                          </h3>
                          <span className="font-mono text-[11px] tracking-widest text-ink-muted">
                            {RECAP_MONTH_EN[item.month - 1]} {year}
                          </span>
                          <span className="text-xs font-medium text-ink-secondary tabular-nums">
                            {item.streamCount} 场 ·{" "}
                            {formatCompactHours(item.totalDurationSec)}
                          </span>
                          <Link
                            to={`/streams?month=${monthKey}`}
                            className="inline-flex items-center gap-0.5 text-xs text-accent hover:underline ml-auto"
                          >
                            <span>当月记录</span>
                            <ChevronRight className="size-3" aria-hidden="true" />
                          </Link>
                        </div>

                        {/* 紧凑标签与轻量高光场次徽标 */}
                        {(item.topTags.length > 0 || item.highlightStream) && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted">
                            {item.topTags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center rounded-control bg-surface-muted/80 px-1.5 py-0.5 text-ink-secondary"
                              >
                                {tag}
                              </span>
                            ))}

                            {item.highlightStream && (
                              <button
                                type="button"
                                title={item.highlightStream.title}
                                onClick={() =>
                                  onOpenStream(item.highlightStream!.id)
                                }
                                className="group inline-flex items-center gap-1 max-w-full rounded-control px-1.5 py-0.5 text-left text-[11px] text-ink-secondary hover:bg-accent-soft/70 hover:text-accent transition-colors cursor-pointer"
                              >
                                <Sparkles
                                  className="size-3 text-accent shrink-0"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span className="truncate max-w-[190px] sm:max-w-[230px]">
                                  {cleanStreamDisplayTitle(
                                    item.highlightStream.title,
                                  )}
                                </span>
                                <ChevronRight
                                  className="size-3 shrink-0 opacity-60 group-hover:translate-x-0.5 group-hover:opacity-100 transition-transform"
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 2:3 竖版海报网格（全量展开） */}
                      {filteredWorks.length > 0 ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-6 pt-1.5 pb-1">
                          {filteredWorks.map((work) => {
                            const relativePct =
                              (work.monthSharePct / maxMonthShare) * 100;
                            return (
                              <RecapPosterCard
                                key={work.workId}
                                year={year}
                                title={work.title}
                                category={work.category}
                                coverUrl={work.coverUrl}
                                posterUrl={work.posterUrl}
                                colorSlot={work.colorSlot}
                                durationSec={work.durationSec}
                                streamCount={work.streamCount}
                                progressPct={relativePct}
                                isNewBadge={
                                  work.isFirstMonthInYear && work.isNewInYear
                                }
                                onClick={() =>
                                  handleOpenMonthlyWork(work, filteredWorks)
                                }
                              />
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-ink-muted py-1">
                          本月以日常与主题直播为主，暂无归档作品条目。
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        )
      ) : /* 网格视图：全年完整 2:3 竖版海报墙 */
      filteredGridWorks.length === 0 ? (
        <div className="py-12 text-center space-y-2.5">
          <p className="text-sm text-ink-secondary">
            当前筛选下暂无归档作品。
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDomainFilterChange("all")}
          >
            查看全部作品
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-3.5 gap-y-6 pt-6 pb-3">
          {filteredGridWorks.map((work, idx) => {
            const relativePct =
              (work.estimatedDurationSec / maxGridDuration) * 100;
            return (
              <RecapPosterCard
                key={work.id}
                year={year}
                title={work.title}
                category={work.category}
                coverUrl={work.coverUrl}
                posterUrl={work.posterUrl}
                colorSlot={work.colorSlot}
                durationSec={work.estimatedDurationSec}
                streamCount={work.streamCount}
                progressPct={relativePct}
                rank={idx + 1}
                onClick={() => onOpenWork(work.id, filteredGridWorks)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
