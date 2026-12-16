import { useMemo, useState, type CSSProperties } from "react";
import { ChevronRight, Clock, MoonStar, Sun } from "lucide-react";
import type { RecapScheduleStats } from "@/shared/types";
import { Badge } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  RecapSectionHeader,
  ScrollReveal,
  useInViewOnce,
} from "./RecapMotion";
import {
  formatCompactHours,
  formatHourLabel,
  formatRecapDuration,
  formatShortCnDate,
} from "./recapUtils";

export interface RecapScheduleSectionProps {
  schedule: RecapScheduleStats;
  onOpenStream: (streamId: string) => void;
}

const HOUR_CHART_W = 560;
const HOUR_CHART_H = 196;
const HOUR_PAD_X = 12;
const HOUR_PAD_TOP = 20;
const HOUR_PAD_BOTTOM = 28;
const HOUR_PLOT_W = HOUR_CHART_W - HOUR_PAD_X * 2;
const HOUR_PLOT_H = HOUR_CHART_H - HOUR_PAD_TOP - HOUR_PAD_BOTTOM;

export function RecapScheduleSection({
  schedule,
  onOpenStream,
}: RecapScheduleSectionProps) {
  const { ref: sectionRef, visible } = useInViewOnce<HTMLDivElement>({
    threshold: 0.14,
  });
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);

  const normalizedHours = useMemo(() => {
    const map = new Map(schedule.byHour.map((h) => [h.hour, h.count]));
    return Array.from({ length: 24 }, (_, hour) => ({
      hour,
      count: map.get(hour) ?? 0,
    }));
  }, [schedule.byHour]);

  const maxHourCount = useMemo(
    () => Math.max(1, ...normalizedHours.map((h) => h.count)),
    [normalizedHours],
  );

  const maxWeekdayCount = useMemo(
    () => Math.max(1, ...schedule.byWeekday.map((w) => w.count)),
    [schedule.byWeekday],
  );

  const activeHourInfo = useMemo(() => {
    const target = hoveredHour ?? schedule.peakHour;
    if (target === null) return null;
    const item = normalizedHours[target];
    return item
      ? {
          hour: item.hour,
          count: item.count,
          isPeak: item.hour === schedule.peakHour,
          isHover: hoveredHour !== null,
        }
      : null;
  }, [hoveredHour, schedule.peakHour, normalizedHours]);

  const peakWeekdayItem = useMemo(
    () =>
      schedule.peakWeekday !== null
        ? schedule.byWeekday.find((w) => w.weekday === schedule.peakWeekday) ?? null
        : null,
    [schedule.byWeekday, schedule.peakWeekday],
  );

  const hasData = normalizedHours.some((h) => h.count > 0);
  if (!hasData && schedule.byWeekday.length === 0) return null;

  return (
    <section id="recap-schedule" className="scroll-mt-20 space-y-5">
      <ScrollReveal>
        <RecapSectionHeader
          index="05"
          eyebrow="Rhythm & Routine"
          title="作息与开播时段"
          subtitle="统计全年开播起始时间（北京时间），观察黄金开播窗口与每周出勤节奏。"
        />
      </ScrollReveal>

      <div
        ref={sectionRef}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch"
      >
        {/* 24 小时开播分布图 */}
        <ScrollReveal delayMs={50} className="lg:col-span-7 flex">
          <div className="flex flex-col justify-between w-full rounded-card border border-line bg-surface p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
              <div className="flex items-center gap-2">
                <Clock className="size-4 text-accent" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="text-sm font-semibold text-ink">
                  24 小时开播分布
                </h3>
              </div>

              {activeHourInfo && (
                <div className="inline-flex items-center gap-1.5 text-xs tabular-nums">
                  {activeHourInfo.isPeak && !activeHourInfo.isHover && (
                    <Badge variant="accent">黄金峰值</Badge>
                  )}
                  <span className="font-mono font-medium text-ink">
                    {formatHourLabel(activeHourInfo.hour)} –{" "}
                    {formatHourLabel((activeHourInfo.hour + 1) % 24)}
                  </span>
                  <span className="text-ink-muted">·</span>
                  <span className="font-semibold text-accent">
                    {activeHourInfo.count} 场
                  </span>
                </div>
              )}
            </div>

            <div className="pt-4">
              <svg
                viewBox={`0 0 ${HOUR_CHART_W} ${HOUR_CHART_H}`}
                role="img"
                aria-label="24 小时开播时段柱形分布图"
                className="block w-full h-auto select-none"
                onMouseLeave={() => setHoveredHour(null)}
              >
                {/* 底部基线与中线 */}
                <line
                  x1={HOUR_PAD_X}
                  x2={HOUR_CHART_W - HOUR_PAD_X}
                  y1={HOUR_PAD_TOP + HOUR_PLOT_H}
                  y2={HOUR_PAD_TOP + HOUR_PLOT_H}
                  stroke="var(--recap-grid-line)"
                  strokeWidth={1}
                />
                <line
                  x1={HOUR_PAD_X}
                  x2={HOUR_CHART_W - HOUR_PAD_X}
                  y1={HOUR_PAD_TOP + HOUR_PLOT_H / 2}
                  y2={HOUR_PAD_TOP + HOUR_PLOT_H / 2}
                  stroke="var(--recap-grid-line)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />

                {normalizedHours.map((item, idx) => {
                  const slotW = HOUR_PLOT_W / 24;
                  const barW = Math.max(8, slotW * 0.66);
                  const x = HOUR_PAD_X + idx * slotW + (slotW - barW) / 2;
                  const ratio = item.count / maxHourCount;
                  const barH = item.count > 0 ? Math.max(4, ratio * HOUR_PLOT_H) : 2;
                  const y = HOUR_PAD_TOP + HOUR_PLOT_H - barH;
                  const isPeak = item.hour === schedule.peakHour;
                  const isHovered = hoveredHour === item.hour;
                  const showTick =
                    item.hour === 0 ||
                    item.hour === 6 ||
                    item.hour === 12 ||
                    item.hour === 18 ||
                    item.hour === 23;

                  const barStyle = {
                    "--recap-bar-delay": `${idx * 18}ms`,
                  } as CSSProperties;

                  return (
                    <g
                      key={item.hour}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredHour(item.hour)}
                    >
                      {/* 扩大悬停热区 */}
                      <rect
                        x={HOUR_PAD_X + idx * slotW}
                        y={HOUR_PAD_TOP}
                        width={slotW}
                        height={HOUR_PLOT_H + 10}
                        fill="transparent"
                      />

                      <g
                        className="recap-bar-grow"
                        data-visible={visible ? "true" : "false"}
                        style={barStyle}
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={2.5}
                          ry={2.5}
                          role="button"
                          tabIndex={0}
                          aria-label={`${formatHourLabel(item.hour)} 开播 ${item.count} 场`}
                          onFocus={() => setHoveredHour(item.hour)}
                          onBlur={() => setHoveredHour(null)}
                          fill={
                            item.count === 0
                              ? "var(--recap-bar-muted)"
                              : isPeak || isHovered
                                ? "var(--accent-primary)"
                                : "var(--recap-slot-2)"
                          }
                          opacity={
                            hoveredHour !== null && !isHovered
                              ? 0.45
                              : item.count === 0
                                ? 0.35
                                : isPeak || isHovered
                                  ? 1
                                  : 0.72
                          }
                          className="transition-opacity duration-150"
                        />
                      </g>

                      {showTick && (
                        <text
                          x={x + barW / 2}
                          y={HOUR_CHART_H - 8}
                          textAnchor="middle"
                          fill="var(--text-muted)"
                          fontSize="10.5"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {String(item.hour).padStart(2, "0")}时
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="mt-3 pt-3 border-t border-line flex items-center justify-between text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <Sun className="size-3" aria-hidden="true" />
                悬停任意时段柱条可查看精确开播场次
              </span>
              {schedule.peakHour !== null && (
                <span className="tabular-nums">
                  最常开播：{formatHourLabel(schedule.peakHour)} 档
                </span>
              )}
            </div>
          </div>
        </ScrollReveal>

        {/* 周一至周日活跃分布 */}
        <ScrollReveal delayMs={100} className="lg:col-span-5 flex">
          <div className="flex flex-col justify-between w-full rounded-card border border-line bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
              <h3 className="text-sm font-semibold text-ink">每周活跃节奏</h3>
              {peakWeekdayItem && (
                <span className="text-xs text-accent font-medium">
                  最勤奋：{peakWeekdayItem.label}
                </span>
              )}
            </div>

            <div className="py-3.5 space-y-2.5 flex-1 flex flex-col justify-center">
              {schedule.byWeekday.map((day, idx) => {
                const isPeak = day.weekday === schedule.peakWeekday;
                const widthPct =
                  day.count > 0
                    ? Math.max(5, (day.count / maxWeekdayCount) * 100)
                    : 0;
                const barStyle = {
                  width: `${widthPct}%`,
                  "--recap-bar-delay": `${idx * 45}ms`,
                } as CSSProperties;

                return (
                  <div
                    key={day.weekday}
                    className="grid grid-cols-[40px_1fr_auto] items-center gap-3 text-xs"
                  >
                    <span
                      className={cn(
                        "font-medium",
                        isPeak ? "text-accent" : "text-ink-secondary",
                      )}
                    >
                      {day.label}
                    </span>

                    <div className="h-2.5 overflow-hidden rounded-pill bg-surface-muted">
                      {widthPct > 0 && (
                        <div
                          data-visible={visible ? "true" : "false"}
                          style={barStyle}
                          className={cn(
                            "recap-hbar-fill h-full rounded-pill",
                            isPeak ? "bg-accent" : "bg-ink-secondary/55",
                          )}
                        />
                      )}
                    </div>

                    <div className="flex items-baseline gap-1.5 tabular-nums text-right min-w-[76px] justify-end">
                      <span
                        className={cn(
                          "font-semibold",
                          isPeak ? "text-accent" : "text-ink",
                        )}
                      >
                        {day.count} 场
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {formatCompactHours(day.totalDurationSec)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </ScrollReveal>
      </div>

      {/* 最晚下播高光卡 */}
      {schedule.latestEndStream && (
        <ScrollReveal delayMs={130}>
          <div className="rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent-soft-text">
                <MoonStar className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-ink">
                    年度最晚下播夜猫纪录
                  </span>
                  <Badge variant="accent" className="font-mono tabular-nums">
                    {schedule.latestEndStream.endTimeLabel} 下播
                  </Badge>
                </div>
                <p className="text-sm text-ink-secondary truncate">
                  {schedule.latestEndStream.title}
                </p>
                <div className="text-xs text-ink-muted tabular-nums">
                  {formatShortCnDate(schedule.latestEndStream.streamDate)} · 时长{" "}
                  {formatRecapDuration(schedule.latestEndStream.durationSec)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenStream(schedule.latestEndStream!.id)}
              className="group shrink-0 inline-flex items-center gap-1.5 self-start sm:self-center rounded-control border border-line bg-surface-muted/50 px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-accent hover:text-accent cursor-pointer"
            >
              <span>查看该场详情</span>
              <ChevronRight
                className="size-3.5 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
          </div>
        </ScrollReveal>
      )}
    </section>
  );
}
