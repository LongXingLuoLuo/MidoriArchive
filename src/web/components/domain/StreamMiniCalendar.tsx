import { useMemo } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { PublicStreamActivityDayDto } from "@/shared/types";
import { formatStreamDuration } from "@/web/api/public";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

export interface StreamMiniCalendarProps {
  /** 当前浏览月份 YYYY-MM */
  viewMonth: string;
  /** 切换浏览月份回调（仅翻阅月历，不强制改写列表范围） */
  onViewMonthChange: (month: string) => void;
  /** 全部可用开播日汇总（用于渲染状态圆点与本月统计） */
  activityDays: readonly PublicStreamActivityDayDto[];
  /** 当前按日筛选的日期 YYYY-MM-DD */
  selectedDate?: string | null;
  /** 点击某有记录日期（再次点击已选中日期传 null 取消） */
  onSelectDate?: (date: string | null) => void;
  /** 当前按月筛选的月份 YYYY-MM */
  activeMonth?: string | null;
  /** 2A：「仅看本月」切换回调 */
  onToggleFilterMonth?: (month: string | null) => void;
  /** 存在按日/按月筛选时的「查看全部」复位回调 */
  onResetRange?: () => void;
  /** 「最新 / 今」快捷跳转目标月份（YYYY-MM） */
  latestActiveMonth?: string | null;
  /** 是否自带外层卡片边框（桌面侧栏默认 true，Popover 内传 false 避免双重套盒） */
  framed?: boolean;
  className?: string;
}

const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"] as const;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

function getCurrentBeijingDate(): string {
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
    // Fallback
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}

interface MiniCalendarCell {
  key: string;
  date: string | null;
  dayNumber: number | null;
}

function buildMiniMonthGrid(month: string): MiniCalendarCell[] {
  const [year, monthNum] = month.split("-").map(Number);
  const firstDow = new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay();
  const leadingBlanks = (firstDow + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const trailingBlanks = (7 - ((leadingBlanks + daysInMonth) % 7)) % 7;

  const cells: MiniCalendarCell[] = [];
  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({ key: `lead-${i}`, date: null, dayNumber: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(monthNum).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ key: date, date, dayNumber: day });
  }
  for (let i = 0; i < trailingBlanks; i++) {
    cells.push({ key: `trail-${i}`, date: null, dayNumber: null });
  }
  return cells;
}

export function StreamMiniCalendar({
  viewMonth,
  onViewMonthChange,
  activityDays,
  selectedDate = null,
  onSelectDate,
  activeMonth = null,
  onToggleFilterMonth,
  onResetRange,
  latestActiveMonth = null,
  framed = true,
  className,
}: StreamMiniCalendarProps) {
  const todayBeijing = useMemo(() => getCurrentBeijingDate(), []);
  const currentMonthBeijing = todayBeijing.slice(0, 7);
  const safeViewMonth = MONTH_REGEX.test(viewMonth)
    ? viewMonth
    : currentMonthBeijing;

  const dayMap = useMemo(() => {
    const map = new Map<string, PublicStreamActivityDayDto>();
    for (const day of activityDays) {
      map.set(day.date, day);
    }
    return map;
  }, [activityDays]);

  const cells = useMemo(
    () => buildMiniMonthGrid(safeViewMonth),
    [safeViewMonth],
  );

  const monthStats = useMemo(() => {
    const prefix = `${safeViewMonth}-`;
    let streamCount = 0;
    let durationSec = 0;
    for (const day of activityDays) {
      if (day.date.startsWith(prefix)) {
        streamCount += day.streamCount;
        if (Number.isFinite(day.totalDurationSec) && day.totalDurationSec > 0) {
          durationSec += day.totalDurationSec;
        }
      }
    }
    return {
      streamCount,
      hoursLabel: durationSec > 0 ? `${(durationSec / 3600).toFixed(1)} 小时` : null,
    };
  }, [activityDays, safeViewMonth]);

  const quickJumpMonth =
    latestActiveMonth && MONTH_REGEX.test(latestActiveMonth)
      ? latestActiveMonth
      : currentMonthBeijing;
  const quickJumpLabel =
    quickJumpMonth === currentMonthBeijing ? "今" : "最新";
  const showQuickJump = safeViewMonth !== quickJumpMonth;

  const isFilteringThisMonth = activeMonth === safeViewMonth && !selectedDate;
  const hasRangeFilter = Boolean(selectedDate || activeMonth);

  return (
    <section
      aria-label="月度直播日历"
      data-slot="stream-mini-calendar"
      className={cn(
        "min-w-0",
        framed && "rounded-card border border-line bg-surface shadow-card p-3.5",
        className,
      )}
    >
      {/* 顶行：翻月导航 + 年月标题 + 快捷回到今/最新 */}
      <div className="flex items-center justify-between gap-1 mb-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="上个月"
          onClick={() => onViewMonthChange(shiftMonth(safeViewMonth, -1))}
          className="size-7 shrink-0 text-ink-secondary hover:text-ink ui-press"
        >
          <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </Button>

        <div className="flex items-center gap-1.5 min-w-0">
          <span
            aria-hidden="true"
            className="inline-flex size-5 items-center justify-center rounded-control bg-accent-soft/80 text-accent-soft-text shrink-0"
          >
            <CalendarDays className="size-3" strokeWidth={2} />
          </span>
          <span className="text-sm font-semibold text-ink tabular-nums whitespace-nowrap">
            {formatMonthLabel(safeViewMonth)}
          </span>
          {showQuickJump && (
            <button
              type="button"
              onClick={() => onViewMonthChange(quickJumpMonth)}
              aria-label={
                quickJumpLabel === "今"
                  ? "跳转到本月"
                  : `跳转到最新有记录月份（${formatMonthLabel(quickJumpMonth)}）`
              }
              className="inline-flex items-center h-5 px-1.5 rounded-control border border-line bg-surface-muted/70 text-[11px] font-medium text-ink-secondary hover:border-line-strong hover:text-ink cursor-pointer transition-colors duration-150 ui-press ui-focus-ring"
            >
              {quickJumpLabel}
            </button>
          )}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="下个月"
          onClick={() => onViewMonthChange(shiftMonth(safeViewMonth, 1))}
          className="size-7 shrink-0 text-ink-secondary hover:text-ink ui-press"
        >
          <ChevronRight
            className="size-4"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </Button>
      </div>

      {/* 星期表头（周一至周日） */}
      <div
        aria-hidden="true"
        className="grid grid-cols-7 gap-0.5 mb-1 text-center text-[11px] font-medium text-ink-muted select-none"
      >
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="h-5 flex items-center justify-center">
            {label}
          </div>
        ))}
      </div>

      {/* 7 列紧凑日历格子 */}
      <div
        role="grid"
        aria-label={`${formatMonthLabel(safeViewMonth)}开播日期`}
        className="grid grid-cols-7 gap-0.5"
      >
        {cells.map((cell) => {
          if (!cell.date || cell.dayNumber === null) {
            return (
              <div
                key={cell.key}
                aria-hidden="true"
                className="h-[34px]"
              />
            );
          }

          const dayInfo = dayMap.get(cell.date);
          const isSelected = selectedDate === cell.date;
          const isToday = cell.date === todayBeijing;

          if (!dayInfo || dayInfo.streamCount <= 0) {
            return (
              <div
                key={cell.key}
                className={cn(
                  "h-[34px] flex flex-col items-center justify-center rounded-control text-xs tabular-nums select-none",
                  isToday
                    ? "ring-1 ring-inset ring-accent/55 text-ink font-medium"
                    : "text-ink-muted/50",
                )}
              >
                <span className="leading-none">{cell.dayNumber}</span>
              </div>
            );
          }

          const durationText = formatStreamDuration(dayInfo.totalDurationSec);
          const tooltipParts = [
            cell.date,
            `${dayInfo.streamCount} 场`,
            durationText,
            dayInfo.topTitle,
          ].filter(Boolean);

          return (
            <button
              key={cell.key}
              type="button"
              aria-pressed={isSelected}
              aria-label={tooltipParts.join(" · ")}
              title={tooltipParts.join(" · ")}
              onClick={() => onSelectDate?.(isSelected ? null : cell.date)}
              className={cn(
                "h-[34px] w-full flex flex-col items-center justify-center gap-1 rounded-control text-xs tabular-nums cursor-pointer transition-colors duration-150 ui-press ui-focus-ring",
                isSelected
                  ? "bg-accent-soft text-accent-soft-text ring-1 ring-inset ring-accent/55 font-semibold"
                  : cn(
                      "text-ink font-medium hover:bg-surface-muted",
                      isToday && "ring-1 ring-inset ring-accent/65 font-semibold",
                    ),
              )}
            >
              <span className="leading-none">{cell.dayNumber}</span>
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full shrink-0",
                  isSelected
                    ? dayInfo.hasActiveVideo
                      ? "bg-accent"
                      : "bg-accent-soft-text/50"
                    : dayInfo.hasActiveVideo
                      ? "bg-status-ok"
                      : "bg-line-strong",
                )}
              />
            </button>
          );
        })}
      </div>

      {/* 底部月度统计与 2A 范围动作 */}
      <div className="mt-3 pt-2.5 border-t border-line space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs tabular-nums min-w-0">
          {monthStats.streamCount > 0 ? (
            <span className="text-ink-secondary truncate">
              本月 {monthStats.streamCount} 场
              {monthStats.hoursLabel ? ` · ${monthStats.hoursLabel}` : ""}
            </span>
          ) : (
            <span className="text-ink-muted">本月暂无记录</span>
          )}
          <span
            aria-hidden="true"
            className="inline-flex items-center gap-2 text-[10px] text-ink-muted shrink-0"
          >
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-status-ok" />
              有录播
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onToggleFilterMonth && (
            <Button
              type="button"
              variant={isFilteringThisMonth ? "default" : "outline"}
              size="sm"
              disabled={monthStats.streamCount === 0 && !isFilteringThisMonth}
              aria-pressed={isFilteringThisMonth}
              onClick={() =>
                onToggleFilterMonth(
                  isFilteringThisMonth ? null : safeViewMonth,
                )
              }
              className="h-7 flex-1 text-xs ui-press"
            >
              {isFilteringThisMonth ? "仅看本月中" : "仅看本月"}
            </Button>
          )}

          {hasRangeFilter && onResetRange && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetRange}
              className="h-7 px-2.5 text-xs text-ink-secondary hover:text-ink shrink-0 ui-press"
            >
              查看全部
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
