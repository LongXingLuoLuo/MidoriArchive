import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Film, Gamepad2 } from "lucide-react";
import { Link } from "react-router";
import type { RecapWorkItem, WorkCategory } from "@/shared/types";
import { getWorkStatusLabel } from "@/config/site.config";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Badge, Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { RecapSectionHeader, ScrollReveal } from "./RecapMotion";
import {
  formatCompactHours,
  getCategoryLabel,
  RECAP_MONTH_SHORT,
  resolveSlotColorVar,
} from "./recapUtils";

export interface RecapWorksShowcaseSectionProps {
  year: number;
  topGames: RecapWorkItem[];
  watchWorks: RecapWorkItem[];
}

function MiniMonthlySparkline({
  counts,
  colorVar,
  workTitle,
}: {
  counts: number[];
  colorVar: string;
  workTitle: string;
}) {
  const normalized = Array.from({ length: 12 }, (_, idx) => counts[idx] ?? 0);
  const max = Math.max(1, ...normalized);

  return (
    <div
      className="pt-3 border-t border-line space-y-1.5"
      aria-label={`${workTitle} 1 至 12 月活跃分布`}
    >
      <div className="flex items-center justify-between text-[10px] text-ink-muted">
        <span>全年各月出勤</span>
        <span className="font-mono tabular-nums">1月 – 12月</span>
      </div>
      <div className="grid grid-cols-12 gap-1 items-end h-9 pt-1">
        {normalized.map((count, idx) => {
          const heightPct =
            count > 0 ? Math.max(22, Math.round((count / max) * 100)) : 12;
          return (
            <div
              key={idx}
              title={`${RECAP_MONTH_SHORT[idx]}：${count} 场`}
              className="flex flex-col items-center justify-end h-full"
            >
              <div
                className="w-full rounded-[2px] transition-opacity"
                style={{
                  height: `${heightPct}%`,
                  backgroundColor:
                    count > 0 ? colorVar : "var(--recap-bar-muted)",
                  opacity: count > 0 ? 0.92 : 0.35,
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatWatchProgress(work: RecapWorkItem): string {
  if (work.status === "completed") {
    if (work.totalEpisodes !== null && work.totalEpisodes > 0) {
      return `已看完 · 共 ${work.totalEpisodes} 集`;
    }
    return "已看完";
  }
  if (work.currentEpisode > 0 && work.totalEpisodes !== null && work.totalEpisodes > 0) {
    return `已看至 ${work.currentEpisode}/${work.totalEpisodes} 集`;
  }
  if (work.currentEpisode > 0) {
    return `已看至第 ${work.currentEpisode} 集`;
  }
  return getWorkStatusLabel(work.status, work.category);
}

export function RecapWorksShowcaseSection({
  year,
  topGames,
  watchWorks,
}: RecapWorksShowcaseSectionProps) {
  const [showAllGames, setShowAllGames] = useState(false);
  const [watchCategory, setWatchCategory] = useState<WorkCategory | "all">("all");

  const visibleGames = showAllGames ? topGames : topGames.slice(0, 6);

  const watchCategories = useMemo(() => {
    const set = new Set<WorkCategory>();
    watchWorks.forEach((w) => set.add(w.category));
    return Array.from(set);
  }, [watchWorks]);

  const filteredWatchWorks = useMemo(() => {
    if (watchCategory === "all") return watchWorks;
    return watchWorks.filter((w) => w.category === watchCategory);
  }, [watchWorks, watchCategory]);

  if (topGames.length === 0 && watchWorks.length === 0) return null;

  return (
    <div className="space-y-14">
      {/* 年度 Top 游戏深度卡 */}
      {topGames.length > 0 && (
        <section id="recap-games" className="scroll-mt-20 space-y-5">
          <ScrollReveal>
            <RecapSectionHeader
              index="06"
              eyebrow="Top Games"
              title={`${year} 年度游戏盘点`}
              subtitle={`全年共游玩 ${topGames.length} 款游戏，按出场频次与估算时长呈现主力游戏及 12 个月活跃轨迹。`}
            />
          </ScrollReveal>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleGames.map((game, idx) => {
              const colorVar =
                game.colorSlot !== null
                  ? resolveSlotColorVar(game.colorSlot)
                  : "var(--accent-primary)";
              const statusLabel = getWorkStatusLabel(game.status, "game");

              return (
                <ScrollReveal key={game.id} delayMs={Math.min(idx * 45, 220)}>
                  <Link
                    to={`/works/${encodeURIComponent(game.slug)}`}
                    className="group flex flex-col justify-between h-full rounded-card border border-line bg-surface overflow-hidden shadow-card transition-colors hover:border-line-accent"
                  >
                    <div>
                      <div className="relative">
                        <CoverMedia
                          coverUrl={game.coverUrl}
                          posterUrl={game.posterUrl}
                          title={game.title}
                          framed={false}
                          hoverZoom
                          sizePreset="card"
                        />
                        {/* 左上角克制排名角标 */}
                        <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-control border border-[var(--media-badge-border)] bg-[var(--media-badge-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--media-badge-fg)] tabular-nums backdrop-blur-xs">
                          #{String(idx + 1).padStart(2, "0")}
                        </span>
                      </div>

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {game.colorSlot !== null && (
                              <span
                                className="size-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: colorVar }}
                                title="与上方月度柱状图对应色槽"
                              />
                            )}
                            <h3 className="text-sm sm:text-base font-semibold text-ink truncate group-hover:text-accent transition-colors">
                              {game.title}
                            </h3>
                          </div>
                          <Badge
                            variant={
                              game.status === "completed" ? "success" : "default"
                            }
                            className="shrink-0"
                          >
                            {statusLabel}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-ink-secondary tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Gamepad2
                              className="size-3.5 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <strong className="font-semibold text-ink">
                              {game.streamCount}
                            </strong>{" "}
                            场
                          </span>
                          <span className="text-line-strong" aria-hidden="true">
                            |
                          </span>
                          <span>
                            约{" "}
                            <strong className="font-semibold text-ink">
                              {formatCompactHours(game.estimatedDurationSec)}
                            </strong>
                          </span>
                        </div>

                        {game.progressSummary && (
                          <p className="text-xs text-ink-muted line-clamp-1">
                            {game.progressSummary}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-4 pb-4">
                      <MiniMonthlySparkline
                        counts={game.monthlyCounts}
                        colorVar={colorVar}
                        workTitle={game.title}
                      />
                    </div>
                  </Link>
                </ScrollReveal>
              );
            })}
          </div>

          {topGames.length > 6 && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAllGames((prev) => !prev)}
                className="gap-1.5"
              >
                {showAllGames ? (
                  <>
                    <span>收起部分游戏</span>
                    <ChevronUp className="size-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>展开全部 {topGames.length} 款游戏</span>
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          )}
        </section>
      )}

      {/* Letterboxd 风格年度影音追更海报墙 */}
      {watchWorks.length > 0 && (
        <section id="recap-watch" className="scroll-mt-20 space-y-5">
          <ScrollReveal>
            <RecapSectionHeader
              index={topGames.length > 0 ? "07" : "06"}
              eyebrow="Watch Diary"
              title={`${year} 年度影音海报墙`}
              subtitle={`这一年一起追过的 ${watchWorks.length} 部电影、剧集与番剧，点击海报直达完整补档目录。`}
              action={
                watchCategories.length > 1 ? (
                  <div
                    role="tablist"
                    aria-label="按影音分类筛选"
                    className="inline-flex flex-wrap items-center rounded-control border border-line bg-surface p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={watchCategory === "all"}
                      onClick={() => setWatchCategory("all")}
                      className={cn(
                        "rounded-control px-2.5 py-1 transition-colors cursor-pointer",
                        watchCategory === "all"
                          ? "bg-accent-soft text-accent-soft-text font-medium"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      全部 ({watchWorks.length})
                    </button>
                    {watchCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        role="tab"
                        aria-selected={watchCategory === cat}
                        onClick={() => setWatchCategory(cat)}
                        className={cn(
                          "rounded-control px-2.5 py-1 transition-colors cursor-pointer",
                          watchCategory === cat
                            ? "bg-accent-soft text-accent-soft-text font-medium"
                            : "text-ink-secondary hover:text-ink",
                        )}
                      >
                        {getCategoryLabel(cat)}
                      </button>
                    ))}
                  </div>
                ) : undefined
              }
            />
          </ScrollReveal>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
            {filteredWatchWorks.map((work, idx) => (
              <ScrollReveal
                key={work.id}
                delayMs={Math.min((idx % 10) * 35, 240)}
              >
                <Link
                  to={`/works/${encodeURIComponent(work.slug)}`}
                  className="group flex flex-col h-full rounded-card border border-line bg-surface overflow-hidden shadow-card transition-colors hover:border-line-accent"
                >
                  <CoverMedia
                    coverUrl={work.coverUrl}
                    posterUrl={work.posterUrl}
                    orientation="portrait"
                    title={work.title}
                    fallbackLabel={getCategoryLabel(work.category)}
                    framed={false}
                    hoverZoom
                    sizePreset="card"
                  />

                  <div className="p-3 flex flex-col justify-between flex-1 gap-2">
                    <div className="space-y-1">
                      <h3 className="text-xs sm:text-sm font-semibold text-ink line-clamp-2 leading-snug group-hover:text-accent transition-colors">
                        {work.title}
                      </h3>
                      <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                        <Film className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {getCategoryLabel(work.category)}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-line flex items-center justify-between gap-1 text-[11px] tabular-nums">
                      <span
                        className={cn(
                          "truncate font-medium",
                          work.status === "completed"
                            ? "text-status-ok"
                            : "text-ink-secondary",
                        )}
                      >
                        {formatWatchProgress(work)}
                      </span>
                      <span className="text-ink-muted shrink-0">
                        {work.streamCount} 场
                      </span>
                    </div>
                  </div>
                </Link>
              </ScrollReveal>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
