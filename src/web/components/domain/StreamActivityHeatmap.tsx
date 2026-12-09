import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, ChevronDown, ChevronUp, X } from "lucide-react";
import type { PublicStreamActivityDayDto } from "@/shared/types";
import { formatStreamDuration } from "@/web/api/public";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

export type HeatmapRangeValue = "rolling" | number;

export interface StreamActivityHeatmapProps {
  /** 按日期汇总的开播记录（升序或任意顺序均可，跨天直播已计入开播日） */
  days: readonly PublicStreamActivityDayDto[];
  /** 当前选中的筛选日期（YYYY-MM-DD） */
  selectedDate?: string | null;
  /** 点击某日方块时触发（再次点击已选中日期传 null 取消） */
  onSelectDate?: (date: string | null) => void;
  /** 受控：当前展示的年份范围（"rolling" 为近一年，数字为指定自然年） */
  selectedYear?: HeatmapRangeValue;
  /** 切换年份范围回调 */
  onSelectYear?: (year: HeatmapRangeValue) => void;
  /** 非受控初始年份范围，默认 "rolling" */
  defaultYear?: HeatmapRangeValue;
  /** 可选自然年列表；未传时自动从 days 与截止日期收集并降序排列 */
  availableYears?: readonly number[];
  /** 热力图截止日期（YYYY-MM-DD），默认取北京时间今天与最新记录日期的较晚值 */
  endDate?: string;
  /** "rolling" 模式下展示总周数，默认 52 周 */
  weeks?: number;
  /** 是否允许折叠展开 */
  collapsible?: boolean;
  /** 初始是否折叠（仅 collapsible 为 true 时生效） */
  defaultCollapsed?: boolean;
  /** 左上角标题 */
  title?: string;
  className?: string;
}

const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const WEEKDAY_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] as const;
const ROW_AXIS_LABELS: ReadonlyArray<{ rowIndex: number; label: string }> = [
  { rowIndex: 0, label: "一" },
  { rowIndex: 2, label: "三" },
  { rowIndex: 4, label: "五" },
];

type IntensityLevel = 0 | 1 | 2 | 3 | 4;

const LEVEL_BG_CLASSES: Record<IntensityLevel, string> = {
  0: "bg-heatmap-0",
  1: "bg-heatmap-1",
  2: "bg-heatmap-2",
  3: "bg-heatmap-3",
  4: "bg-heatmap-4",
};

const LEVEL_TITLES: Record<IntensityLevel, string> = {
  0: "未开播",
  1: "< 3 小时",
  2: "3–5 小时",
  3: "5–7 小时",
  4: "≥ 7 小时",
};

function getTodayBeijingDate(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback to local clock
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function parseUtcDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function addUtcDays(date: Date, delta: number): Date {
  return new Date(date.getTime() + delta * 86_400_000);
}

function getMondayZeroDow(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

function getWeekdayLabel(dateStr: string): string {
  const dow = getMondayZeroDow(parseUtcDate(dateStr));
  return WEEKDAY_NAMES[dow] ?? "";
}

/** 按开播日总时长分 5 阶着色（跨天直播计入开播日） */
function resolveIntensityLevel(
  day: PublicStreamActivityDayDto | undefined,
): IntensityLevel {
  if (!day || day.streamCount <= 0) return 0;
  const sec = day.totalDurationSec;
  if (!Number.isFinite(sec) || sec < 3 * 3600) return 1;
  if (sec < 5 * 3600) return 2;
  if (sec < 7 * 3600) return 3;
  return 4;
}

interface HeatmapCell {
  date: string;
  isOutOfRange: boolean;
  day: PublicStreamActivityDayDto | undefined;
  level: IntensityLevel;
}

interface MonthMarker {
  colIndex: number;
  label: string;
}

export function StreamActivityHeatmap({
  days,
  selectedDate = null,
  onSelectDate,
  selectedYear,
  onSelectYear,
  defaultYear = "rolling",
  availableYears,
  endDate,
  weeks = 52,
  collapsible = false,
  defaultCollapsed = false,
  title = "开播热力",
  className,
}: StreamActivityHeatmapProps) {
  const [collapsed, setCollapsed] = useState(
    collapsible ? defaultCollapsed : false,
  );
  const [internalYear, setInternalYear] =
    useState<HeatmapRangeValue>(defaultYear);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const activeRange: HeatmapRangeValue =
    selectedYear !== undefined ? selectedYear : internalYear;

  const handleRangeChange = (next: HeatmapRangeValue) => {
    if (selectedYear === undefined) {
      setInternalYear(next);
    }
    setHoveredDate(null);
    onSelectYear?.(next);
  };

  const safeWeeks = Math.max(4, Math.min(60, Math.floor(weeks)));

  const dayMap = useMemo(() => {
    const map = new Map<string, PublicStreamActivityDayDto>();
    for (const day of days) {
      if (DATE_REGEX.test(day.date)) {
        map.set(day.date, day);
      }
    }
    return map;
  }, [days]);

  const resolvedEndDate = useMemo(() => {
    if (endDate && DATE_REGEX.test(endDate)) return endDate;
    const today = getTodayBeijingDate();
    let latest = today;
    for (const day of days) {
      if (DATE_REGEX.test(day.date) && day.date > latest) {
        latest = day.date;
      }
    }
    return latest;
  }, [endDate, days]);

  const currentEndYear = Number(resolvedEndDate.slice(0, 4));

  const resolvedYears = useMemo(() => {
    const yearSet = new Set<number>();
    if (availableYears && availableYears.length > 0) {
      for (const y of availableYears) {
        if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
          yearSet.add(y);
        }
      }
    } else {
      yearSet.add(currentEndYear);
      for (const day of days) {
        if (day.streamCount > 0 && DATE_REGEX.test(day.date)) {
          yearSet.add(Number(day.date.slice(0, 4)));
        }
      }
    }
    if (typeof activeRange === "number" && Number.isInteger(activeRange)) {
      yearSet.add(activeRange);
    }
    return [...yearSet].sort((a, b) => b - a);
  }, [availableYears, currentEndYear, days, activeRange]);

  const rangeOptions = useMemo<HeatmapRangeValue[]>(
    () => ["rolling", ...resolvedYears],
    [resolvedYears],
  );

  const { columns, monthMarkers, activeDayCount, totalDurationSec } =
    useMemo(() => {
      let firstWeekMonday: Date;
      let totalCols: number;
      let rangeStartStr: string;
      let rangeEndStr: string;

      if (activeRange === "rolling") {
        const endUtc = parseUtcDate(resolvedEndDate);
        const endDow = getMondayZeroDow(endUtc);
        const lastWeekMonday = addUtcDays(endUtc, -endDow);
        firstWeekMonday = addUtcDays(lastWeekMonday, -(safeWeeks - 1) * 7);
        totalCols = safeWeeks;
        rangeStartStr = formatUtcDate(firstWeekMonday);
        rangeEndStr = resolvedEndDate;
      } else {
        const jan1 = new Date(Date.UTC(activeRange, 0, 1));
        const dec31 = new Date(Date.UTC(activeRange, 11, 31));
        firstWeekMonday = addUtcDays(jan1, -getMondayZeroDow(jan1));
        const lastWeekMonday = addUtcDays(dec31, -getMondayZeroDow(dec31));
        totalCols =
          Math.round(
            (lastWeekMonday.getTime() - firstWeekMonday.getTime()) /
              (7 * 86_400_000),
          ) + 1;
        rangeStartStr = `${activeRange}-01-01`;
        rangeEndStr = `${activeRange}-12-31`;
      }

      const cols: HeatmapCell[][] = [];
      const markers: MonthMarker[] = [];
      let lastMarkerCol = -4;
      let activeCount = 0;
      let durationSum = 0;

      for (let col = 0; col < totalCols; col++) {
        const colCells: HeatmapCell[] = [];
        let firstOfMonthInCol: number | null = null;

        for (let row = 0; row < 7; row++) {
          const cellDateObj = addUtcDays(firstWeekMonday, col * 7 + row);
          const dateStr = formatUtcDate(cellDateObj);
          const isOutOfRange =
            dateStr < rangeStartStr || dateStr > rangeEndStr;
          const day = isOutOfRange ? undefined : dayMap.get(dateStr);
          const level = isOutOfRange ? 0 : resolveIntensityLevel(day);

          if (!isOutOfRange && day && day.streamCount > 0) {
            activeCount += 1;
            if (
              Number.isFinite(day.totalDurationSec) &&
              day.totalDurationSec > 0
            ) {
              durationSum += day.totalDurationSec;
            }
          }

          if (!isOutOfRange && cellDateObj.getUTCDate() === 1) {
            firstOfMonthInCol = cellDateObj.getUTCMonth() + 1;
          }

          colCells.push({
            date: dateStr,
            isOutOfRange,
            day,
            level,
          });
        }

        if (firstOfMonthInCol !== null && col - lastMarkerCol >= 3) {
          markers.push({ colIndex: col, label: `${firstOfMonthInCol}月` });
          lastMarkerCol = col;
        } else if (col === 0 && activeRange === "rolling") {
          const startMonth = firstWeekMonday.getUTCMonth() + 1;
          const col1HasMonthStart = Array.from({ length: 14 }).some(
            (_, offset) =>
              addUtcDays(firstWeekMonday, 7 + offset).getUTCDate() === 1,
          );
          if (!col1HasMonthStart) {
            markers.push({ colIndex: 0, label: `${startMonth}月` });
            lastMarkerCol = 0;
          }
        }

        cols.push(colCells);
      }

      return {
        columns: cols,
        monthMarkers: markers,
        activeDayCount: activeCount,
        totalDurationSec: durationSum,
      };
    }, [activeRange, resolvedEndDate, safeWeeks, dayMap]);

  // 近一年或当前自然年默认右滚对齐最新周；历史自然年默认滚至最左 1 月起点
  useEffect(() => {
    if (collapsed) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    if (activeRange === "rolling" || activeRange === currentEndYear) {
      el.scrollLeft = el.scrollWidth;
    } else {
      el.scrollLeft = 0;
    }
  }, [collapsed, activeRange, currentEndYear, resolvedEndDate, safeWeeks]);

  const monthMarkerByCol = useMemo(() => {
    const map = new Map<number, string>();
    for (const marker of monthMarkers) {
      map.set(marker.colIndex, marker.label);
    }
    return map;
  }, [monthMarkers]);

  const totalHoursLabel = useMemo(() => {
    if (totalDurationSec <= 0) return null;
    const hours = totalDurationSec / 3600;
    return `${hours.toFixed(1)} 小时`;
  }, [totalDurationSec]);

  const rangeLabel =
    activeRange === "rolling"
      ? safeWeeks === 52
        ? "近一年"
        : `近 ${safeWeeks} 周`
      : `${activeRange} 年`;

  const inspectedDate = hoveredDate ?? selectedDate;
  const inspectedDay = inspectedDate ? dayMap.get(inspectedDate) : undefined;
  const inspectedDuration = inspectedDay
    ? formatStreamDuration(inspectedDay.totalDurationSec)
    : null;

  const isCollapsed = collapsible && collapsed;
  const useSelectSwitcher = rangeOptions.length >= 5;

  const renderLegend = (compact = false) => (
    <div
      className={cn(
        "items-center gap-1 text-ink-muted select-none",
        compact ? "inline-flex md:hidden text-[10px]" : "hidden md:inline-flex text-[11px]",
      )}
    >
      <span>短</span>
      {([0, 1, 2, 3, 4] as const).map((level) => (
        <span
          key={level}
          title={LEVEL_TITLES[level]}
          aria-label={LEVEL_TITLES[level]}
          className={cn(
            compact ? "size-2" : "size-2.5",
            "rounded-[3px]",
            LEVEL_BG_CLASSES[level],
            level === 0 && "ring-1 ring-inset ring-line/60",
          )}
        />
      ))}
      <span>长</span>
    </div>
  );

  return (
    <section
      aria-label={title}
      data-slot="stream-activity-heatmap"
      className={cn(
        "rounded-card border border-line bg-surface shadow-card min-w-0",
        isCollapsed ? "px-3.5 py-2 sm:px-4" : "px-3.5 py-3 sm:px-4",
        className,
      )}
    >
      {/* 顶栏：标题 + 轻量统计（左） / 年份切换 + 图例 + 折叠开关（右） */}
      <div
        className={cn(
          "flex items-center justify-between gap-x-3 gap-y-2 min-w-0",
          !isCollapsed && "flex-wrap",
        )}
      >
        <div className="flex items-center gap-x-2.5 gap-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 shrink-0">
            <span
              aria-hidden="true"
              className="inline-flex size-5 items-center justify-center rounded-control bg-accent-soft/80 text-accent-soft-text"
            >
              <Activity className="size-3" strokeWidth={2} />
            </span>
            <h2 className="text-xs font-semibold text-ink tracking-tight shrink-0">
              {title}
            </h2>
          </div>
          <p className="text-xs text-ink-muted tabular-nums truncate">
            <span>{rangeLabel}</span>
            <span aria-hidden="true" className="mx-1.5 text-line-strong">
              ·
            </span>
            <span>{activeDayCount} 天</span>
            {totalHoursLabel ? (
              <>
                <span aria-hidden="true" className="mx-1.5 text-line-strong">
                  ·
                </span>
                <span>{totalHoursLabel}</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 shrink-0 sm:ml-auto max-w-full">
          {/* 年份切换（≤4 项用紧凑分段胶囊，≥5 项自动切轻量 Select） */}
          {!isCollapsed &&
            (useSelectSwitcher ? (
              <Select
                value={
                  activeRange === "rolling" ? "rolling" : String(activeRange)
                }
                onValueChange={(val) =>
                  handleRangeChange(val === "rolling" ? "rolling" : Number(val))
                }
              >
                <SelectTrigger
                  aria-label="切换热力图统计年份"
                  className="h-7 w-auto min-w-[88px] px-2.5 text-xs tabular-nums"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {rangeOptions.map((opt) => (
                    <SelectItem
                      key={String(opt)}
                      value={opt === "rolling" ? "rolling" : String(opt)}
                    >
                      {opt === "rolling" ? "近一年" : `${opt} 年`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div
                role="group"
                aria-label="切换热力图统计年份"
                className="inline-flex items-center rounded-control border border-line bg-surface-muted p-0.5 shrink-0"
              >
                {rangeOptions.map((opt) => {
                  const isActive = activeRange === opt;
                  const label = opt === "rolling" ? "近一年" : String(opt);
                  return (
                    <button
                      key={String(opt)}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleRangeChange(opt)}
                      className={cn(
                        "inline-flex items-center h-5 px-2 rounded-[calc(var(--radius-control)-2px)] text-[11px] font-medium tabular-nums whitespace-nowrap cursor-pointer transition-colors duration-150 ui-press ui-focus-ring",
                        isActive
                          ? "bg-surface text-ink shadow-card"
                          : "text-ink-secondary hover:text-ink",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            ))}

          {/* 5 阶时长图例 */}
          {!isCollapsed && renderLegend(false)}

          {collapsible && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={!isCollapsed}
              onClick={() => setCollapsed((prev) => !prev)}
              className="h-6 px-2 text-xs text-ink-muted hover:text-ink"
            >
              <span>{isCollapsed ? "展开" : "收起"}</span>
              {isCollapsed ? (
                <ChevronDown
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <ChevronUp
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
            </Button>
          )}
        </div>
      </div>

      {/* 热力网格 + 固定单行状态槽 */}
      {!isCollapsed && (
        <div className="mt-2.5 space-y-2 min-w-0">
          <div className="flex items-stretch gap-1.5 min-w-0">
            {/* 左侧周几弱标签列（锚定在滚动容器外，窄屏横向滚动时保持固定可见，高度与 7 行方块严格对齐） */}
            <div
              aria-hidden="true"
              className="flex flex-col shrink-0 pt-[18px] select-none"
            >
              <div className="grid grid-rows-7 gap-[3px] flex-1">
                {Array.from({ length: 7 }).map((_, rowIndex) => {
                  const axis = ROW_AXIS_LABELS.find(
                    (item) => item.rowIndex === rowIndex,
                  );
                  return (
                    <span
                      key={rowIndex}
                      className="w-4 inline-flex items-center justify-end pr-0.5 text-[10px] leading-none text-ink-muted"
                    >
                      {axis?.label ?? ""}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* 右侧自适应矩阵区：桌面端按容器宽度铺满，窄屏保留最小格子尺寸并平滑横滚 */}
            <div
              ref={scrollContainerRef}
              className="min-w-0 flex-1 overflow-x-auto ui-scrollbar-none py-1 -my-1 px-0.5 -mx-0.5"
              onMouseLeave={() => setHoveredDate(null)}
            >
              <div
                className="flex flex-col w-full mx-auto"
                style={{ maxWidth: `${columns.length * 20}px` }}
              >
                {/* 月份切换标尺 */}
                <div
                  className="grid items-end gap-[3px] h-[18px] pb-1 select-none"
                  style={{
                    gridTemplateColumns: `repeat(${columns.length}, minmax(11px, 1fr))`,
                  }}
                >
                  {columns.map((_, colIndex) => {
                    const monthLabel = monthMarkerByCol.get(colIndex);
                    return (
                      <div key={colIndex} className="relative h-3 min-w-0">
                        {monthLabel ? (
                          <span className="absolute left-0 bottom-0 whitespace-nowrap text-[10px] leading-none text-ink-muted tabular-nums">
                            {monthLabel}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {/* 热力方块矩阵 */}
                <div
                  role="grid"
                  aria-label={`${title}按周日期矩阵（${rangeLabel}）`}
                  className="grid gap-[3px]"
                  style={{
                    gridTemplateColumns: `repeat(${columns.length}, minmax(11px, 1fr))`,
                  }}
                >
                  {columns.map((colCells, colIndex) => (
                    <div
                      key={colIndex}
                      role="row"
                      className="grid grid-rows-7 gap-[3px]"
                    >
                      {colCells.map((cell) => {
                        if (cell.isOutOfRange) {
                          return (
                            <span
                              key={cell.date}
                              aria-hidden="true"
                              className="w-full aspect-square"
                            />
                          );
                        }

                        const isSelected = selectedDate === cell.date;
                        const hasStreams = Boolean(
                          cell.day && cell.day.streamCount > 0,
                        );
                        const durationText = cell.day
                          ? formatStreamDuration(cell.day.totalDurationSec)
                          : null;

                        if (!hasStreams) {
                          return (
                            <span
                              key={cell.date}
                              role="gridcell"
                              onMouseEnter={() => setHoveredDate(cell.date)}
                              className={cn(
                                "w-full aspect-square rounded-[3px] transition-colors duration-150",
                                LEVEL_BG_CLASSES[0],
                                "ring-1 ring-inset ring-line/50",
                                isSelected &&
                                  "ring-2 ring-accent ring-offset-1 ring-offset-surface",
                              )}
                            />
                          );
                        }

                        const ariaParts = [
                          `${cell.date} ${getWeekdayLabel(cell.date)}`,
                          `${cell.day!.streamCount} 场`,
                          durationText,
                          cell.day!.topTitle,
                        ].filter(Boolean);

                        return (
                          <button
                            key={cell.date}
                            type="button"
                            role="gridcell"
                            aria-pressed={isSelected}
                            aria-label={ariaParts.join(" · ")}
                            onMouseEnter={() => setHoveredDate(cell.date)}
                            onFocus={() => setHoveredDate(cell.date)}
                            onBlur={() =>
                              setHoveredDate((prev) =>
                                prev === cell.date ? null : prev,
                              )
                            }
                            onClick={() =>
                              onSelectDate?.(isSelected ? null : cell.date)
                            }
                            className={cn(
                              "w-full aspect-square rounded-[3px] cursor-pointer transition-[transform,opacity,box-shadow] duration-120 hover:ring-1 hover:ring-accent/60 active:scale-90 ui-focus-ring",
                              LEVEL_BG_CLASSES[cell.level],
                              isSelected &&
                                "ring-2 ring-accent ring-offset-1 ring-offset-surface",
                            )}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 固定高度单行状态槽：悬停/聚焦/选中日详情，窄屏分行展示防截断 */}
          <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2 min-h-5 text-xs min-w-0">
            <div className="min-w-0 w-full sm:w-auto sm:flex-1 sm:truncate tabular-nums">
              {inspectedDate ? (
                inspectedDay && inspectedDay.streamCount > 0 ? (
                  <span className="text-ink-secondary">
                    <span className="font-medium text-ink">
                      {inspectedDate} {getWeekdayLabel(inspectedDate)}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-line-strong">
                      ·
                    </span>
                    <span>{inspectedDay.streamCount} 场</span>
                    {inspectedDuration ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="mx-1.5 text-line-strong"
                        >
                          ·
                        </span>
                        <span>{inspectedDuration}</span>
                      </>
                    ) : null}
                    {inspectedDay.topTitle ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="mx-1.5 text-line-strong"
                        >
                          ·
                        </span>
                        <span className="text-ink-muted">
                          {inspectedDay.topTitle}
                        </span>
                      </>
                    ) : null}
                  </span>
                ) : (
                  <span className="text-ink-muted">
                    {inspectedDate} {getWeekdayLabel(inspectedDate)} · 无开播记录
                  </span>
                )
              ) : (
                <span className="text-ink-muted">
                  <span className="sm:hidden">
                    按开播日时长着色 · 点击日期筛选
                  </span>
                  <span className="hidden sm:inline">
                    按开播日直播时长着色（跨天计入开播日）· 悬停看详情，点击筛选日期
                  </span>
                </span>
              )}
            </div>

            <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2 shrink-0">
              {/* 窄屏图例 */}
              {renderLegend(true)}

              {selectedDate && onSelectDate && (
                <button
                  type="button"
                  onClick={() => onSelectDate(null)}
                  className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-ink cursor-pointer transition-colors duration-150 rounded-control px-1.5 py-0.5 ui-press ui-focus-ring"
                >
                  <X className="size-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>取消日期</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
