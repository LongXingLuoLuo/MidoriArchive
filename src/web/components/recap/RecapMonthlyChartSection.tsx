import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { BarChart3, ChevronRight, X } from "lucide-react";
import { Link } from "react-router";
import type {
  PublicRecapResponse,
  RecapMonthlyItem,
  RecapMonthlySegment,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";
import {
  RecapSectionHeader,
  ScrollReveal,
  useInViewOnce,
} from "./RecapMotion";
import {
  formatCompactHours,
  formatPct,
  formatRecapDuration,
  getCategoryLabel,
  isOtherSegment,
  RECAP_MONTH_LABELS,
  RECAP_MONTH_SHORT,
  resolveSlotColorVar,
} from "./recapUtils";

export interface RecapMonthlyChartSectionProps {
  year: number;
  monthly: RecapMonthlyItem[];
  featuredWorksLegend: PublicRecapResponse["featuredWorksLegend"];
  onJumpToMonth: (month: number) => void;
}

interface FocusedSegState {
  month: number;
  segment: RecapMonthlySegment;
  monthTotalSec: number;
  monthStreams: number;
}

const CHART_WIDTH = 840;
const CHART_HEIGHT = 312;
const PAD_LEFT = 48;
const PAD_RIGHT = 18;
const PAD_TOP = 20;
const PAD_BOTTOM = 42;
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

const OTHER_SWATCH_STYLE: CSSProperties = {
  backgroundImage:
    "repeating-linear-gradient(45deg, var(--recap-slot-other-bg) 0px, var(--recap-slot-other-bg) 2px, var(--recap-slot-other-stripe) 2px, var(--recap-slot-other-stripe) 3.5px)",
  border: "1px solid var(--recap-slot-other-stripe)",
};

function computeNiceMaxPct(rawMax: number): { max: number; ticks: number[] } {
  const safe = Math.max(4, rawMax);
  let step = 5;
  if (safe <= 8) step = 2;
  else if (safe <= 16) step = 4;
  else if (safe <= 25) step = 5;
  else if (safe <= 40) step = 10;
  else if (safe <= 60) step = 15;
  else step = 25;

  const max = Math.ceil(safe / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) {
    ticks.push(v);
  }
  return { max, ticks };
}

export function RecapMonthlyChartSection({
  year,
  monthly,
  featuredWorksLegend,
  onJumpToMonth,
}: RecapMonthlyChartSectionProps) {
  const patternUid = useId().replace(/:/g, "");
  const otherPatternId = `recap-other-stripe-${patternUid}`;

  const { ref: chartRef, visible } = useInViewOnce<HTMLDivElement>({
    threshold: 0.14,
    resetKey: year,
  });

  const [hoveredWorkId, setHoveredWorkId] = useState<string | null>(null);
  const [lockedWorkId, setLockedWorkId] = useState<string | null>(null);
  const [hoveredSeg, setHoveredSeg] = useState<FocusedSegState | null>(null);
  const [selectedSeg, setSelectedSeg] = useState<FocusedSegState | null>(null);

  // 切换年份时重置交互焦点
  useEffect(() => {
    setHoveredWorkId(null);
    setLockedWorkId(null);
    setHoveredSeg(null);
    setSelectedSeg(null);
  }, [year]);

  const activeWorkId =
    hoveredWorkId ?? lockedWorkId ?? selectedSeg?.segment.workId ?? null;

  // 补齐 1–12 月数据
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

  const legendMap = useMemo(
    () => new Map(featuredWorksLegend.map((item) => [item.workId, item])),
    [featuredWorksLegend],
  );

  // 预计算每个作品（含 __other__）的活跃月数、累计时长与兜底海报图
  const workAnnualSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        activeMonths: number;
        totalDurationSec: number;
        yearSharePct: number;
        posterUrl: string | null;
      }
    >();
    for (const m of normalizedMonths) {
      for (const seg of m.segments) {
        if (seg.durationSec <= 0 && seg.yearSharePct <= 0) continue;
        const key = isOtherSegment(seg.workId, seg.colorSlot)
          ? "__other__"
          : seg.workId;
        const prev = map.get(key) ?? {
          activeMonths: 0,
          totalDurationSec: 0,
          yearSharePct: 0,
          posterUrl: null,
        };
        prev.activeMonths += 1;
        prev.totalDurationSec += seg.durationSec;
        prev.yearSharePct += seg.yearSharePct;
        if (!prev.posterUrl && seg.posterUrl) {
          prev.posterUrl = seg.posterUrl;
        }
        map.set(key, prev);
      }
    }
    return map;
  }, [normalizedMonths]);

  // 计算纵轴最大值（按全年时长占比 %）
  const { max: yMaxPct, ticks: yTicks } = useMemo(() => {
    const peak = Math.max(
      0,
      ...normalizedMonths.map((m) => {
        const segSum = m.segments.reduce((acc, s) => acc + s.yearSharePct, 0);
        return Math.max(m.yearSharePct, segSum);
      }),
    );
    return computeNiceMaxPct(peak);
  }, [normalizedMonths]);

  // 预先计算每个月的堆叠矩形（底部先画 __other__ 轻斜纹块，上方叠加彩色主力作品块）
  const columnLayout = useMemo(() => {
    const colSpan = PLOT_WIDTH / 12;
    const barWidth = Math.min(40, colSpan * 0.62);

    return normalizedMonths.map((m, idx) => {
      const x = PAD_LEFT + idx * colSpan + (colSpan - barWidth) / 2;
      const centerX = PAD_LEFT + idx * colSpan + colSpan / 2;

      const sortedSegments = [...m.segments].sort((a, b) => {
        const aOther = isOtherSegment(a.workId, a.colorSlot) ? 0 : 1;
        const bOther = isOtherSegment(b.workId, b.colorSlot) ? 0 : 1;
        if (aOther !== bOther) return aOther - bOther;
        return a.colorSlot - b.colorSlot;
      });

      let accPct = 0;
      const rects = sortedSegments
        .filter((seg) => seg.yearSharePct > 0 || seg.durationSec > 0)
        .map((seg, segIdx, arr) => {
          const segPct = Math.max(seg.yearSharePct, 0);
          const yBottom =
            PAD_TOP + PLOT_HEIGHT - (accPct / yMaxPct) * PLOT_HEIGHT;
          accPct += segPct;
          const yTop =
            PAD_TOP +
            PLOT_HEIGHT -
            (Math.min(accPct, yMaxPct) / yMaxPct) * PLOT_HEIGHT;
          const rawHeight = Math.max(0, yBottom - yTop);
          const gap = segIdx > 0 && rawHeight > 3 ? 1.5 : 0;
          const height = Math.max(rawHeight > 0 ? 2 : 0, rawHeight - gap);
          const y = yBottom - height;
          const isTop = segIdx === arr.length - 1;

          return {
            segment: seg,
            x,
            y,
            width: barWidth,
            height,
            isTop,
          };
        });

      const totalTopY =
        rects.length > 0 ? rects[rects.length - 1]!.y : PAD_TOP + PLOT_HEIGHT;

      return {
        monthItem: m,
        x,
        centerX,
        barWidth,
        totalTopY,
        rects,
      };
    });
  }, [normalizedMonths, yMaxPct]);

  const hasOtherSegment = useMemo(
    () =>
      normalizedMonths.some((m) =>
        m.segments.some((s) => isOtherSegment(s.workId, s.colorSlot)),
      ),
    [normalizedMonths],
  );

  const toggleLockWork = (workId: string) => {
    setSelectedSeg(null);
    setLockedWorkId((prev) => (prev === workId ? null : workId));
  };

  const selectSegment = (
    monthItem: RecapMonthlyItem,
    segment: RecapMonthlySegment,
  ) => {
    setLockedWorkId(null);
    setSelectedSeg({
      month: monthItem.month,
      segment,
      monthTotalSec: monthItem.totalDurationSec,
      monthStreams: monthItem.streamCount,
    });
  };

  const selectMonthPrimary = (monthItem: RecapMonthlyItem) => {
    if (monthItem.streamCount === 0 || monthItem.segments.length === 0) return;
    const featured = monthItem.segments
      .filter((s) => !isOtherSegment(s.workId, s.colorSlot))
      .sort((a, b) => b.durationSec - a.durationSec);
    const target = featured[0] ?? monthItem.segments[0];
    if (!target) return;
    selectSegment(monthItem, target);
  };

  // 顶部 Inspection Bar 显示态解析：悬停柱段 > 选中柱段 > 悬停/锁定图例 > 默认态
  const inspectedSeg = hoveredSeg ?? selectedSeg;
  const inspectedWorkId = !inspectedSeg
    ? (hoveredWorkId ?? lockedWorkId)
    : null;
  const inspectedLegendItem =
    inspectedWorkId && inspectedWorkId !== "__other__"
      ? (legendMap.get(inspectedWorkId) ?? null)
      : null;

  const isPinned =
    (!hoveredSeg && selectedSeg !== null) ||
    (!hoveredSeg && !hoveredWorkId && lockedWorkId !== null);

  return (
    <section id="recap-monthly-chart" className="scroll-mt-20 space-y-5">
      <ScrollReveal>
        <RecapSectionHeader
          index="03"
          eyebrow="Monthly Breakdown"
          title="每月直播时间分布"
          subtitle="纵轴为每月各主力作品占全年总时长的百分比。悬停或点击柱段查看当月明细，点击图例锁定全年轨迹。"
        />
      </ScrollReveal>

      <ScrollReveal delayMs={60}>
        <div
          ref={chartRef}
          className="relative rounded-card border border-line bg-surface p-4 sm:p-6 shadow-card"
        >
          {/* 顶部固定预留「实时焦点详情栏」（Inspection Bar），彻底消除浮卡遮挡柱体 */}
          <div
            role="status"
            aria-live="polite"
            className="mb-3 min-h-[68px] sm:min-h-[60px] rounded-control bg-surface-muted/45 px-3.5 py-2.5 flex flex-col justify-center transition-colors"
          >
            {inspectedSeg ? (
              (() => {
                const seg = inspectedSeg.segment;
                const isOther = isOtherSegment(seg.workId, seg.colorSlot);
                const monthLabel = RECAP_MONTH_LABELS[inspectedSeg.month - 1];
                const workSlug =
                  seg.slug ?? legendMap.get(seg.workId)?.slug ?? null;

                return (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                    {/* 左侧：缩略图 / 色点 + 作品名 + 月份 */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      {!isOther ? (
                        <div className="w-12 shrink-0">
                          <CoverMedia
                            coverUrl={seg.coverUrl}
                            posterUrl={seg.posterUrl}
                            title={seg.title}
                            sizePreset="thumb"
                          />
                        </div>
                      ) : (
                        <span
                          className="size-3 rounded-full shrink-0"
                          style={OTHER_SWATCH_STYLE}
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {!isOther && (
                            <span
                              className="size-2 rounded-full shrink-0"
                              style={{
                                backgroundColor: resolveSlotColorVar(
                                  seg.colorSlot,
                                ),
                              }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-xs sm:text-sm font-semibold text-ink truncate">
                            {seg.title}
                          </span>
                          <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                            · {monthLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ink-secondary tabular-nums">
                          <span>
                            当月{" "}
                            <strong className="font-semibold text-ink">
                              {formatCompactHours(seg.durationSec)}
                            </strong>
                          </span>
                          <span>
                            当月占比{" "}
                            <strong className="font-semibold text-ink">
                              {formatPct(seg.monthSharePct)}
                            </strong>
                          </span>
                          <span>
                            全年占比{" "}
                            <strong className="font-semibold text-accent">
                              {formatPct(seg.yearSharePct)}
                            </strong>
                          </span>
                          {!isOther && seg.category && (
                            <span className="hidden md:inline text-ink-muted">
                              {getCategoryLabel(seg.category)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 右侧：明确操作按钮 */}
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {!isOther && workSlug && (
                        <Link
                          to={`/works/${encodeURIComponent(workSlug)}`}
                          className="inline-flex items-center gap-0.5 rounded-control bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:text-accent"
                        >
                          <span>作品详情</span>
                          <ChevronRight className="size-3" aria-hidden="true" />
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => onJumpToMonth(inspectedSeg.month)}
                        className="inline-flex items-center gap-0.5 rounded-control bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent-soft-text transition-colors hover:bg-accent hover:text-accent-ink cursor-pointer"
                      >
                        <span>跳至 {monthLabel}时间轴</span>
                        <ChevronRight className="size-3" aria-hidden="true" />
                      </button>
                      {isPinned && (
                        <button
                          type="button"
                          aria-label="清除当前选中"
                          onClick={() => setSelectedSeg(null)}
                          className="inline-flex items-center justify-center rounded-control p-1 text-ink-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()
            ) : inspectedWorkId ? (
              (() => {
                const isOther = inspectedWorkId === "__other__";
                const annual = workAnnualSummary.get(inspectedWorkId);
                return (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {!isOther && inspectedLegendItem ? (
                        <div className="w-12 shrink-0">
                          <CoverMedia
                            coverUrl={inspectedLegendItem.coverUrl}
                            posterUrl={annual?.posterUrl ?? null}
                            title={inspectedLegendItem.title}
                            sizePreset="thumb"
                          />
                        </div>
                      ) : (
                        <span
                          className="size-3 rounded-full shrink-0"
                          style={OTHER_SWATCH_STYLE}
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {!isOther && inspectedLegendItem && (
                            <span
                              className="size-2 rounded-full shrink-0"
                              style={{
                                backgroundColor: resolveSlotColorVar(
                                  inspectedLegendItem.colorSlot,
                                ),
                              }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-xs sm:text-sm font-semibold text-ink truncate">
                            {isOther
                              ? "其他作品 / 杂谈"
                              : (inspectedLegendItem?.title ?? "主力作品")}
                          </span>
                          <span className="shrink-0 text-[11px] text-ink-muted">
                            · {year} 全年轨迹
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-ink-secondary tabular-nums">
                          {!isOther && inspectedLegendItem && (
                            <span>
                              累计{" "}
                              <strong className="font-semibold text-ink">
                                {inspectedLegendItem.streamCount} 场
                              </strong>
                            </span>
                          )}
                          <span>
                            约{" "}
                            <strong className="font-semibold text-ink">
                              {formatCompactHours(
                                !isOther && inspectedLegendItem
                                  ? inspectedLegendItem.estimatedDurationSec
                                  : (annual?.totalDurationSec ?? 0),
                              )}
                            </strong>
                          </span>
                          {annual && (
                            <>
                              <span>
                                活跃{" "}
                                <strong className="font-semibold text-ink">
                                  {annual.activeMonths} 个月
                                </strong>
                              </span>
                              <span>
                                占全年{" "}
                                <strong className="font-semibold text-accent">
                                  {formatPct(annual.yearSharePct)}
                                </strong>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {!isOther && inspectedLegendItem?.slug && (
                        <Link
                          to={`/works/${encodeURIComponent(inspectedLegendItem.slug)}`}
                          className="inline-flex items-center gap-0.5 rounded-control bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent-soft-text transition-colors hover:bg-accent hover:text-accent-ink"
                        >
                          <span>查看作品详情</span>
                          <ChevronRight className="size-3" aria-hidden="true" />
                        </Link>
                      )}
                      {lockedWorkId && (
                        <button
                          type="button"
                          aria-label="取消锁定轨迹"
                          onClick={() => setLockedWorkId(null)}
                          className="inline-flex items-center justify-center rounded-control p-1 text-ink-muted transition-colors hover:bg-surface hover:text-ink cursor-pointer"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] sm:text-xs text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <BarChart3
                    className="size-3.5 text-accent shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    悬停或点击柱段查看当月作品明细，点击下方图例锁定全年轨迹
                  </span>
                  <span className="sm:hidden">
                    点击任意月份柱子或下方图例查看单月明细
                  </span>
                </span>
                <span className="tabular-nums shrink-0 pl-5 sm:pl-0">
                  <span>单位：占 {year} 年总时长 %</span>
                  <span className="sm:hidden"> · 左右滑动看全年</span>
                </span>
              </div>
            )}
          </div>

          {/* 图表画布区（桌面自适应，390px 移动端顺滑横滚不溢出） */}
          <div className="overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              role="img"
              aria-label={`${year} 年每月直播时间堆叠柱状图`}
              className="block w-full min-w-[540px] h-auto select-none"
              onMouseLeave={() => {
                setHoveredWorkId(null);
                setHoveredSeg(null);
              }}
            >
              <defs>
                {/* 底部「其他作品与日常」轻盈低对比极淡斜纹填充 */}
                <pattern
                  id={otherPatternId}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect
                    width="6"
                    height="6"
                    fill="var(--recap-slot-other-bg)"
                  />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke="var(--recap-slot-other-stripe)"
                    strokeWidth="1.2"
                  />
                </pattern>
              </defs>

              {/* Y 轴网格线与百分比刻度 */}
              {yTicks.map((tick) => {
                const y =
                  PAD_TOP + PLOT_HEIGHT - (tick / yMaxPct) * PLOT_HEIGHT;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD_LEFT}
                      x2={CHART_WIDTH - PAD_RIGHT}
                      y1={y}
                      y2={y}
                      stroke="var(--recap-grid-line)"
                      strokeWidth={tick === 0 ? 1.25 : 1}
                      strokeDasharray={tick === 0 ? undefined : "3 3"}
                    />
                    <text
                      x={PAD_LEFT - 10}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="var(--text-muted)"
                      fontSize="11"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {/* 1–12 月堆叠柱 */}
              {columnLayout.map((col, idx) => {
                const hasData = col.monthItem.streamCount > 0;
                const isMonthSelected =
                  selectedSeg?.month === col.monthItem.month;
                const barDelayStyle = {
                  "--recap-bar-delay": `${idx * 38}ms`,
                } as CSSProperties;

                return (
                  <g key={col.monthItem.month}>
                    {/* 选中月份的极淡垂直底带 */}
                    {isMonthSelected && (
                      <rect
                        x={col.x - 6}
                        y={PAD_TOP}
                        width={col.barWidth + 12}
                        height={PLOT_HEIGHT}
                        rx={4}
                        fill="var(--accent-soft)"
                        opacity={0.45}
                      />
                    )}

                    {/* 整列可点击区域（选中该月在顶部 Inspection Bar 展示明细） */}
                    {hasData && (
                      <rect
                        x={col.x - 6}
                        y={PAD_TOP}
                        width={col.barWidth + 12}
                        height={PLOT_HEIGHT}
                        fill="transparent"
                        className="cursor-pointer"
                        onClick={() => selectMonthPrimary(col.monthItem)}
                      />
                    )}

                    {/* 柱子生长动画组 */}
                    <g
                      className="recap-bar-grow"
                      data-visible={visible ? "true" : "false"}
                      style={barDelayStyle}
                    >
                      {col.rects.map((r) => {
                        const isOther = isOtherSegment(
                          r.segment.workId,
                          r.segment.colorSlot,
                        );
                        const isHighlighted = activeWorkId === r.segment.workId;
                        const isDimmed =
                          activeWorkId !== null && !isHighlighted;
                        const fillValue = isOther
                          ? `url(#${otherPatternId})`
                          : resolveSlotColorVar(r.segment.colorSlot);

                        return (
                          <rect
                            key={`${col.monthItem.month}:${r.segment.workId}`}
                            x={r.x}
                            y={r.y}
                            width={r.width}
                            height={r.height}
                            rx={r.isTop ? 3 : 1}
                            ry={r.isTop ? 3 : 1}
                            fill={fillValue}
                            data-highlighted={isHighlighted ? "true" : "false"}
                            data-dimmed={isDimmed ? "true" : "false"}
                            className="recap-chart-seg cursor-pointer"
                            role="button"
                            tabIndex={0}
                            aria-label={`${RECAP_MONTH_LABELS[idx]} ${r.segment.title}，时长 ${formatRecapDuration(r.segment.durationSec)}，占全年 ${formatPct(r.segment.yearSharePct)}`}
                            onMouseEnter={() => {
                              setHoveredWorkId(r.segment.workId);
                              setHoveredSeg({
                                month: col.monthItem.month,
                                segment: r.segment,
                                monthTotalSec: col.monthItem.totalDurationSec,
                                monthStreams: col.monthItem.streamCount,
                              });
                            }}
                            onFocus={() => {
                              setHoveredWorkId(r.segment.workId);
                              setHoveredSeg({
                                month: col.monthItem.month,
                                segment: r.segment,
                                monthTotalSec: col.monthItem.totalDurationSec,
                                monthStreams: col.monthItem.streamCount,
                              });
                            }}
                            onBlur={() => {
                              setHoveredWorkId(null);
                              setHoveredSeg(null);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectSegment(col.monthItem, r.segment);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                selectSegment(col.monthItem, r.segment);
                              }
                            }}
                            stroke={
                              isHighlighted
                                ? isOther
                                  ? "var(--text-secondary)"
                                  : "var(--bg-surface)"
                                : isOther
                                  ? "var(--recap-slot-other-stripe)"
                                  : "none"
                            }
                            strokeWidth={
                              isHighlighted ? 1.5 : isOther ? 0.6 : 0
                            }
                          />
                        );
                      })}
                    </g>

                    {/* 柱顶总时长轻标签 */}
                    {hasData && (
                      <text
                        x={col.centerX}
                        y={Math.max(13, col.totalTopY - 6)}
                        textAnchor="middle"
                        fill={
                          isMonthSelected
                            ? "var(--accent-primary)"
                            : "var(--text-muted)"
                        }
                        fontSize="10"
                        fontWeight={isMonthSelected ? 600 : 400}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {formatCompactHours(col.monthItem.totalDurationSec)}
                      </text>
                    )}

                    {/* X 轴月份标签（点击选中该月并在顶栏展示明细与跳转按钮） */}
                    <g
                      className={hasData ? "cursor-pointer" : undefined}
                      onClick={() => {
                        if (hasData) selectMonthPrimary(col.monthItem);
                      }}
                    >
                      <text
                        x={col.centerX}
                        y={CHART_HEIGHT - 16}
                        textAnchor="middle"
                        fill={
                          isMonthSelected
                            ? "var(--accent-primary)"
                            : hasData
                              ? "var(--text-secondary)"
                              : "var(--text-muted)"
                        }
                        fontSize="11.5"
                        fontWeight={isMonthSelected ? 600 : hasData ? 500 : 400}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {RECAP_MONTH_SHORT[idx]}
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* 图例区：单层纯胶囊，点击统一锁定/取消锁定该作品全年轨迹 */}
          <div className="mt-4 pt-4 border-t border-line space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
              <span>主力作品图例（点击锁定全年轨迹，可在上方详情栏直达作品页）</span>
            </div>

            <div className="flex flex-wrap gap-2">
              {featuredWorksLegend.map((item) => {
                const isActive = activeWorkId === item.workId;
                const isDimmed = activeWorkId !== null && !isActive;

                return (
                  <button
                    key={item.workId}
                    type="button"
                    onMouseEnter={() => setHoveredWorkId(item.workId)}
                    onMouseLeave={() => setHoveredWorkId(null)}
                    onFocus={() => setHoveredWorkId(item.workId)}
                    onBlur={() => setHoveredWorkId(null)}
                    onClick={() => toggleLockWork(item.workId)}
                    aria-pressed={lockedWorkId === item.workId}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs transition-all duration-150 cursor-pointer",
                      isActive
                        ? "border-line-accent bg-accent-soft text-accent-soft-text"
                        : "border-line bg-surface-muted/45 text-ink-secondary hover:border-line-strong hover:text-ink",
                      isDimmed && "opacity-45",
                    )}
                  >
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: resolveSlotColorVar(item.colorSlot),
                      }}
                    />
                    <span className="max-w-[150px] sm:max-w-[200px] truncate font-medium">
                      {item.title}
                    </span>
                    <span className="text-[11px] opacity-75 tabular-nums">
                      {formatCompactHours(item.estimatedDurationSec)}
                    </span>
                  </button>
                );
              })}

              {hasOtherSegment && (
                <button
                  type="button"
                  onMouseEnter={() => setHoveredWorkId("__other__")}
                  onMouseLeave={() => setHoveredWorkId(null)}
                  onFocus={() => setHoveredWorkId("__other__")}
                  onBlur={() => setHoveredWorkId(null)}
                  onClick={() => toggleLockWork("__other__")}
                  aria-pressed={lockedWorkId === "__other__"}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs transition-all duration-150 cursor-pointer",
                    activeWorkId === "__other__"
                      ? "border-line-strong bg-surface-elevated text-ink font-medium"
                      : "border-line bg-surface-muted/45 text-ink-secondary hover:border-line-strong hover:text-ink",
                    activeWorkId !== null &&
                      activeWorkId !== "__other__" &&
                      "opacity-45",
                  )}
                >
                  <span
                    className="size-2.5 rounded-full shrink-0"
                    style={OTHER_SWATCH_STYLE}
                  />
                  <span>其他作品 / 杂谈</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
}
