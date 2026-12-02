import { useMemo, useState, type MouseEvent } from "react";
import type { DateRange, Modifiers } from "react-day-picker";
import { Calendar as CalendarIcon, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./button";
import { Calendar } from "./calendar";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "./popover";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDate(value: string): Date | undefined {
  const match = DATE_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined;
  }
  return date;
}

function formatIsoDate(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getBeijingTodayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function shiftDays(base: Date, deltaDays: number): Date {
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + deltaDays,
  );
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatRangeTriggerLabel(from: string, to: string): string {
  if (!from && !to) return "";
  const start = from || to;
  const end = to || from;
  if (start === end) return start;
  if (start.slice(0, 4) === end.slice(0, 4)) {
    return `${start} ~ ${end.slice(5)}`;
  }
  return `${start} ~ ${end}`;
}

interface DateRangePreset {
  label: string;
  from: string;
  to: string;
}

function buildPresets(today: Date): DateRangePreset[] {
  const todayIso = formatIsoDate(today);
  const year = today.getFullYear();
  const month = today.getMonth();

  const thisMonthStart = new Date(year, month, 1);
  const thisMonthEnd = new Date(year, month + 1, 0);
  const prevMonthStart = new Date(year, month - 1, 1);
  const prevMonthEnd = new Date(year, month, 0);

  return [
    {
      label: "近 7 天",
      from: formatIsoDate(shiftDays(today, -6)),
      to: todayIso,
    },
    {
      label: "近 30 天",
      from: formatIsoDate(shiftDays(today, -29)),
      to: todayIso,
    },
    {
      label: "本月",
      from: formatIsoDate(thisMonthStart),
      to: formatIsoDate(thisMonthEnd),
    },
    {
      label: "上月",
      from: formatIsoDate(prevMonthStart),
      to: formatIsoDate(prevMonthEnd),
    },
  ];
}

export interface DateRangeValue {
  /** YYYY-MM-DD 或空字符串 */
  from: string;
  /** YYYY-MM-DD 或空字符串 */
  to: string;
}

export interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  size?: "default" | "sm";
  modal?: boolean;
  align?: "start" | "center" | "end";
}

export function DateRangePicker({
  value,
  onChange,
  placeholder = "筛选日期",
  disabled = false,
  id,
  className,
  size = "default",
  modal = true,
  align = "start",
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [pendingStart, setPendingStart] = useState<Date | null>(null);
  const [hoveredDate, setHoveredDate] = useState<Date | null>(null);

  const beijingTodayIso = getBeijingTodayIso();
  const beijingTodayDate = useMemo(
    () => parseIsoDate(beijingTodayIso) ?? new Date(),
    [beijingTodayIso],
  );
  const presets = useMemo(
    () => buildPresets(beijingTodayDate),
    [beijingTodayDate],
  );

  const normalized = useMemo(() => {
    const rawFrom = parseIsoDate(value.from);
    const rawTo = parseIsoDate(value.to);
    if (!rawFrom && !rawTo) {
      return {
        from: "",
        to: "",
        fromDate: undefined as Date | undefined,
        toDate: undefined as Date | undefined,
      };
    }
    const first = rawFrom ?? rawTo!;
    const second = rawTo ?? rawFrom!;
    const [startDate, endDate] =
      first.getTime() <= second.getTime() ? [first, second] : [second, first];
    return {
      from: formatIsoDate(startDate),
      to: formatIsoDate(endDate),
      fromDate: startDate,
      toDate: endDate,
    };
  }, [value.from, value.to]);

  const hasValue = Boolean(normalized.from && normalized.to);
  const isSingleDay = hasValue && normalized.from === normalized.to;
  const triggerLabel = formatRangeTriggerLabel(normalized.from, normalized.to);

  const [displayMonth, setDisplayMonth] = useState<Date>(
    () => normalized.toDate ?? normalized.fromDate ?? beijingTodayDate,
  );

  const emitChange = (next: DateRangeValue) => {
    if (next.from === value.from && next.to === value.to) return;
    onChange(next);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (disabled) return;
    setPendingStart(null);
    setHoveredDate(null);
    if (nextOpen) {
      setDisplayMonth(
        normalized.toDate ?? normalized.fromDate ?? beijingTodayDate,
      );
    }
    setOpen(nextOpen);
  };

  const handleCalendarSelect = (
    _range: DateRange | undefined,
    triggerDate: Date,
  ) => {
    if (!triggerDate) return;

    if (!pendingStart) {
      const iso = formatIsoDate(triggerDate);
      setPendingStart(triggerDate);
      setHoveredDate(null);
      emitChange({ from: iso, to: iso });
      return;
    }

    const startIso = formatIsoDate(pendingStart);
    const endIso = formatIsoDate(triggerDate);
    const next: DateRangeValue =
      startIso <= endIso
        ? { from: startIso, to: endIso }
        : { from: endIso, to: startIso };

    setPendingStart(null);
    setHoveredDate(null);
    emitChange(next);
    setOpen(false);
  };

  const handleDayMouseEnter = (date: Date, modifiers: Modifiers) => {
    if (!pendingStart || modifiers.disabled) return;
    setHoveredDate(date);
  };

  const handleCalendarMouseLeave = () => {
    if (hoveredDate) {
      setHoveredDate(null);
    }
  };

  const handleApplyPreset = (preset: DateRangePreset) => {
    const targetMonth = parseIsoDate(preset.to) ?? parseIsoDate(preset.from);
    if (targetMonth) {
      setDisplayMonth(targetMonth);
    }
    setPendingStart(null);
    setHoveredDate(null);
    emitChange({ from: preset.from, to: preset.to });
    setOpen(false);
  };

  const handleTriggerClear = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (disabled) return;
    setPendingStart(null);
    setHoveredDate(null);
    emitChange({ from: "", to: "" });
    setOpen(false);
  };

  const handleFooterClear = () => {
    setPendingStart(null);
    setHoveredDate(null);
    emitChange({ from: "", to: "" });
    setOpen(false);
  };

  const calendarSelected: DateRange | undefined = useMemo(() => {
    if (pendingStart) {
      if (hoveredDate && !isSameCalendarDay(hoveredDate, pendingStart)) {
        return hoveredDate.getTime() < pendingStart.getTime()
          ? { from: hoveredDate, to: pendingStart }
          : { from: pendingStart, to: hoveredDate };
      }
      return { from: pendingStart, to: undefined };
    }
    if (normalized.fromDate && normalized.toDate) {
      return { from: normalized.fromDate, to: normalized.toDate };
    }
    return undefined;
  }, [pendingStart, hoveredDate, normalized.fromDate, normalized.toDate]);

  return (
    <Popover modal={modal} open={open} onOpenChange={handleOpenChange}>
      <PopoverAnchor asChild>
        <div
          data-slot="date-range-picker"
          data-active={hasValue ? "true" : undefined}
          className={cn(
            "inline-flex max-w-full items-center rounded-md border shadow-card",
            "transition-[background-color,border-color,box-shadow] duration-150 ease-out",
            size === "sm" ? "h-7" : "h-8",
            hasValue
              ? "border-line-strong bg-accent-soft/65 hover:bg-accent-soft"
              : "border-line bg-surface hover:border-line-strong hover:bg-surface-muted/70",
            disabled && "pointer-events-none opacity-50",
            className,
          )}
        >
          <PopoverTrigger asChild>
            <button
              id={id}
              type="button"
              disabled={disabled}
              data-slot="date-range-picker-trigger"
              aria-label={
                hasValue ? `${placeholder}：${triggerLabel}` : placeholder
              }
              className={cn(
                "inline-flex h-full min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap cursor-pointer select-none",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                size === "sm" ? "px-2.5 text-xs" : "px-3 text-base sm:text-[13px]",
                hasValue
                  ? "rounded-l-md pr-2 text-ink"
                  : "rounded-md text-ink-muted",
              )}
            >
              <CalendarIcon
                className={cn(
                  "shrink-0",
                  size === "sm" ? "size-3.5" : "size-4",
                  hasValue ? "text-ink" : "text-ink-muted",
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span
                className={cn(
                  "truncate",
                  hasValue && "font-mono text-xs font-medium tabular-nums",
                )}
              >
                {hasValue ? triggerLabel : placeholder}
              </span>
            </button>
          </PopoverTrigger>

          {hasValue ? (
            <>
              <span
                aria-hidden="true"
                className="h-3.5 w-px shrink-0 bg-line-strong/75"
              />
              <button
                type="button"
                disabled={disabled}
                aria-label="清除日期筛选"
                data-slot="date-range-picker-clear"
                onClick={handleTriggerClear}
                className={cn(
                  "inline-flex h-full shrink-0 items-center justify-center rounded-r-md text-ink-muted cursor-pointer",
                  "transition-colors duration-150 hover:bg-surface-muted/80 hover:text-ink",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  size === "sm" ? "w-6" : "w-7",
                )}
              >
                <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>
      </PopoverAnchor>

      <PopoverContent
        align={align}
        className="pointer-events-auto z-[60] w-auto p-0"
      >
        <div className="flex items-center gap-1 border-b border-line px-2.5 py-2">
          {presets.map((preset) => {
            const isPresetActive =
              !pendingStart &&
              normalized.from === preset.from &&
              normalized.to === preset.to;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className={cn(
                  "flex-1 rounded-control px-2 py-1 text-xs whitespace-nowrap cursor-pointer",
                  "transition-[background-color,color] duration-150 ease-out",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  isPresetActive
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div onMouseLeave={handleCalendarMouseLeave}>
          <Calendar
            mode="range"
            selected={calendarSelected}
            onSelect={handleCalendarSelect}
            onDayMouseEnter={handleDayMouseEnter}
            month={displayMonth}
            onMonthChange={setDisplayMonth}
            today={beijingTodayDate}
            captionLayout="dropdown"
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-2.5 py-2">
          <div className="min-w-0 truncate text-[11px] leading-tight text-ink-secondary">
            {pendingStart ? (
              <span>
                <span className="font-mono tabular-nums text-ink">
                  {formatIsoDate(pendingStart)}
                </span>
                <span className="text-ink-muted"> · 再选结束日</span>
              </span>
            ) : hasValue ? (
              isSingleDay ? (
                <span>
                  <span className="font-mono tabular-nums text-ink">
                    {normalized.from}
                  </span>
                  <span className="text-ink-muted">（单日）</span>
                </span>
              ) : (
                <span className="font-mono tabular-nums text-ink">
                  {normalized.from} ~ {normalized.to}
                </span>
              )
            ) : (
              <span className="text-ink-muted">点击选择单日或起止区间</span>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!hasValue && !pendingStart}
            onClick={handleFooterClear}
            className="h-6 shrink-0 px-2 text-xs text-ink-secondary hover:text-ink"
          >
            清空
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
