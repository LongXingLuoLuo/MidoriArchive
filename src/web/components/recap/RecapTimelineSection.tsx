import { useMemo, useState } from "react";
import { CalendarDays, ChevronRight, Sparkles } from "lucide-react";
import { Link } from "react-router";
import type { RecapMonthlyItem } from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { Badge } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { RecapSectionHeader, ScrollReveal } from "./RecapMotion";
import {
  cleanStreamDisplayTitle,
  formatCompactHours,
  formatPct,
  formatRecapDuration,
  formatShortCnDate,
  isOtherSegment,
  RECAP_MONTH_EN,
  RECAP_MONTH_LABELS,
  resolveSlotColorVar,
} from "./recapUtils";

export interface RecapTimelineSectionProps {
  year: number;
  monthly: RecapMonthlyItem[];
  focusedMonth: number | null;
  onOpenStream: (streamId: string) => void;
}

export function RecapTimelineSection({
  year,
  monthly,
  focusedMonth,
  onOpenStream,
}: RecapTimelineSectionProps) {
  const [onlyActive, setOnlyActive] = useState(true);

  const normalizedMonths = useMemo(() => {
    const byMonth = new Map(monthly.map((m) => [m.month, m]));
    return Array.from({ length: 12 }, (_, idx) => {
      const month = idx + 1;
      return (
        byMonth.get(month) ?? {
          month,
          streamCount: 0,
          totalDurationSec: 0,
          yearSharePct: 0,
          segments: [],
          topTags: [],
          highlightStream: null,
        }
      );
    });
  }, [monthly]);

  const activeCount = useMemo(
    () => normalizedMonths.filter((m) => m.streamCount > 0).length,
    [normalizedMonths],
  );

  const visibleMonths = useMemo(
    () =>
      onlyActive
        ? normalizedMonths.filter(
            (m) => m.streamCount > 0 || m.month === focusedMonth,
          )
        : normalizedMonths,
    [normalizedMonths, onlyActive, focusedMonth],
  );

  if (activeCount === 0) return null;

  return (
    <section id="recap-timeline" className="scroll-mt-20 space-y-5">
      <ScrollReveal>
        <RecapSectionHeader
          index="04"
          eyebrow="Chronicle · Jan – Dec"
          title="年度月度时间轴"
          subtitle="按月回顾主打作品、常见主题与当月高光场次，颜色圆点与上方柱状图一一呼应。"
          action={
            activeCount < 12 ? (
              <div
                role="tablist"
                aria-label="筛选时间轴月份"
                className="inline-flex items-center rounded-control border border-line bg-surface p-0.5 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={onlyActive}
                  onClick={() => setOnlyActive(true)}
                  className={cn(
                    "rounded-control px-2.5 py-1 transition-colors cursor-pointer",
                    onlyActive
                      ? "bg-accent-soft text-accent-soft-text font-medium"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  只看有直播 ({activeCount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!onlyActive}
                  onClick={() => setOnlyActive(false)}
                  className={cn(
                    "rounded-control px-2.5 py-1 transition-colors cursor-pointer",
                    !onlyActive
                      ? "bg-accent-soft text-accent-soft-text font-medium"
                      : "text-ink-secondary hover:text-ink",
                  )}
                >
                  全年 12 月
                </button>
              </div>
            ) : undefined
          }
        />
      </ScrollReveal>

      <div className="relative pl-6 sm:pl-9">
        {/* 左侧纵向连接轴线 */}
        <div
          aria-hidden="true"
          className="absolute left-[11px] sm:left-[15px] top-3 bottom-3 w-px bg-line"
        />

        <ol className="space-y-4">
          {visibleMonths.map((item, idx) => {
            const monthKey = `${year}-${String(item.month).padStart(2, "0")}`;
            const isEmpty = item.streamCount === 0;
            const isFocused = focusedMonth === item.month;
            const featuredWorks = item.segments
              .filter((seg) => !isOtherSegment(seg.workId, seg.colorSlot))
              .sort((a, b) => b.durationSec - a.durationSec);

            return (
              <li
                key={item.month}
                id={`recap-month-${item.month}`}
                className="relative scroll-mt-24"
              >
                {/* 左侧时间轴节点圆点 */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute -left-6 sm:-left-9 top-5 flex size-6 sm:size-8 items-center justify-center rounded-full border text-[10px] sm:text-[11px] font-mono font-semibold tabular-nums transition-colors",
                    isFocused
                      ? "border-accent bg-accent text-accent-ink"
                      : isEmpty
                        ? "border-line bg-canvas text-ink-muted"
                        : "border-line-accent bg-surface text-accent",
                  )}
                >
                  {String(item.month).padStart(2, "0")}
                </span>

                <ScrollReveal delayMs={Math.min(idx * 35, 210)}>
                  <article
                    className={cn(
                      "rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card transition-colors",
                      isEmpty && "opacity-65 bg-surface-muted/30",
                      isFocused && "recap-month-focused",
                    )}
                  >
                    {/* 顶部月份摘要栏 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
                      <div className="flex items-baseline gap-2">
                        <h3 className="text-base sm:text-lg font-semibold text-ink">
                          {RECAP_MONTH_LABELS[item.month - 1]}
                        </h3>
                        <span className="font-mono text-[11px] text-ink-muted tracking-wider">
                          {RECAP_MONTH_EN[item.month - 1]} {year}
                        </span>
                      </div>

                      {isEmpty ? (
                        <span className="text-xs text-ink-muted">
                          本月暂无公开直播记录
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                          <span className="font-medium text-ink">
                            {item.streamCount} 场
                          </span>
                          <span className="text-ink-secondary">
                            {formatRecapDuration(item.totalDurationSec)}
                          </span>
                          <span className="text-ink-muted">
                            占全年 {formatPct(item.yearSharePct)}
                          </span>
                          <Link
                            to={`/streams?month=${monthKey}`}
                            className="inline-flex items-center gap-0.5 text-accent hover:underline"
                          >
                            <span>当月记录</span>
                            <ChevronRight className="size-3" aria-hidden="true" />
                          </Link>
                        </div>
                      )}
                    </div>

                    {!isEmpty && (
                      <div className="mt-3.5 space-y-3.5">
                        {/* 主打作品缩略封面条 */}
                        {featuredWorks.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {featuredWorks.slice(0, 6).map((seg) => {
                              const inner = (
                                <div className="group flex items-center gap-2.5 rounded-control bg-surface-muted/45 p-2 transition-colors hover:bg-surface-muted/85">
                                  <div className="w-16 shrink-0">
                                    <CoverMedia
                                      coverUrl={seg.coverUrl}
                                      posterUrl={seg.posterUrl}
                                      title={seg.title}
                                      sizePreset="thumb"
                                    />
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span
                                        className="size-2 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: resolveSlotColorVar(
                                            seg.colorSlot,
                                          ),
                                        }}
                                      />
                                      <span className="text-xs font-medium text-ink truncate group-hover:text-accent transition-colors">
                                        {seg.title}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-ink-muted tabular-nums">
                                      {seg.streamCount} 场 ·{" "}
                                      {formatCompactHours(seg.durationSec)}
                                    </div>
                                  </div>
                                </div>
                              );

                              return seg.slug ? (
                                <Link
                                  key={seg.workId}
                                  to={`/works/${encodeURIComponent(seg.slug)}`}
                                  className="block min-w-0"
                                >
                                  {inner}
                                </Link>
                              ) : (
                                <div key={seg.workId} className="min-w-0">
                                  {inner}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* 特色标签 + 当月高光场次 */}
                        {(item.topTags.length > 0 || item.highlightStream) && (
                          <div
                            className={cn(
                              "flex flex-col sm:flex-row sm:items-center justify-between gap-2.5",
                              featuredWorks.length > 0 &&
                                "pt-3 border-t border-line/60",
                            )}
                          >
                            {item.topTags.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {item.topTags.slice(0, 5).map((tag) => (
                                  <Badge key={tag} variant="default">
                                    {tag}
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <div />
                            )}

                            {item.highlightStream && (
                              <button
                                type="button"
                                title={item.highlightStream.title}
                                onClick={() =>
                                  onOpenStream(item.highlightStream!.id)
                                }
                                className="group inline-flex items-center gap-2 max-w-full rounded-control bg-surface-muted/45 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-accent-soft/70 cursor-pointer"
                              >
                                <Sparkles
                                  className="size-3.5 text-accent shrink-0"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span className="text-[11px] text-ink-muted shrink-0 tabular-nums">
                                  {formatShortCnDate(
                                    item.highlightStream.streamDate,
                                  )}
                                </span>
                                <span className="truncate font-medium text-ink group-hover:text-accent max-w-[200px] sm:max-w-[260px]">
                                  {cleanStreamDisplayTitle(
                                    item.highlightStream.title,
                                  )}
                                </span>
                                <span className="text-[11px] text-ink-muted shrink-0 tabular-nums">
                                  {formatCompactHours(
                                    item.highlightStream.durationSec,
                                  )}
                                </span>
                                <ChevronRight
                                  className="size-3.5 text-ink-muted shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                </ScrollReveal>
              </li>
            );
          })}
        </ol>

        {onlyActive && activeCount < 12 && (
          <div className="mt-4 flex items-center gap-1.5 text-[11px] text-ink-muted">
            <CalendarDays className="size-3.5" aria-hidden="true" />
            <span>
              已隐藏 {12 - activeCount} 个无公开直播的月份，可在右上角切换查看全年。
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
