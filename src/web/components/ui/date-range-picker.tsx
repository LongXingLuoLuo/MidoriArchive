import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  Dropdown,
  type DateRange,
  type DropdownProps,
  type Modifiers,
} from "react-day-picker";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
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

function getMonthRange(monthDate: Date): DateRangeValue {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  return {
    from: formatIsoDate(new Date(year, month, 1)),
    to: formatIsoDate(new Date(year, month + 1, 0)),
  };
}

function formatYearMonthCode(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatYearMonthLabel(date: Date): string {
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`;
}

function isFullCalendarMonthRange(from: string, to: string): boolean {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end) return false;
  if (
    start.getFullYear() !== end.getFullYear() ||
    start.getMonth() !== end.getMonth()
  ) {
    return false;
  }
  const monthLastDay = new Date(
    start.getFullYear(),
    start.getMonth() + 1,
    0,
  ).getDate();
  return start.getDate() === 1 && end.getDate() === monthLastDay;
}

function resolveInitialDisplayMonth(
  fromDate: Date | undefined,
  toDate: Date | undefined,
  todayDate: Date,
  availableYears: readonly number[] | null,
): Date {
  const selected = toDate ?? fromDate;
  if (selected) {
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  }
  if (!availableYears || availableYears.length === 0) {
    return new Date(todayDate.getFullYear(), todayDate.getMonth(), 1);
  }
  const todayYear = todayDate.getFullYear();
  if (availableYears.includes(todayYear)) {
    return new Date(todayYear, todayDate.getMonth(), 1);
  }
  const maxYear = availableYears[availableYears.length - 1];
  return new Date(maxYear, 11, 1);
}

function resolveStepMonth(
  currentMonth: Date,
  delta: -1 | 1,
  availableYears: readonly number[] | null,
  availableYearSet: ReadonlySet<number> | null,
): Date | null {
  const target = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() + delta,
    1,
  );
  if (!availableYears || !availableYearSet || availableYears.length === 0) {
    return target;
  }
  const targetYear = target.getFullYear();
  if (availableYearSet.has(targetYear)) {
    return target;
  }
  if (delta < 0) {
    for (let i = availableYears.length - 1; i >= 0; i--) {
      if (availableYears[i] < targetYear) {
        return new Date(availableYears[i], 11, 1);
      }
    }
    return null;
  }
  for (let i = 0; i < availableYears.length; i++) {
    if (availableYears[i] > targetYear) {
      return new Date(availableYears[i], 0, 1);
    }
  }
  return null;
}

const AvailableYearsContext = createContext<ReadonlySet<number> | null>(null);

function FilteredYearsDropdown({
  options,
  value: selectedYear,
  ...rest
}: DropdownProps) {
  const availableYearSet = useContext(AvailableYearsContext);

  const filteredOptions = useMemo(() => {
    if (!options || !availableYearSet) return options;
    const kept = options.filter((opt) => availableYearSet.has(opt.value));
    if (
      typeof selectedYear === "number" &&
      !availableYearSet.has(selectedYear)
    ) {
      const currentOpt = options.find((opt) => opt.value === selectedYear);
      const fallbackOpt = currentOpt
        ? { ...currentOpt, disabled: true }
        : {
            value: selectedYear,
            label: `${selectedYear}年`,
            disabled: true,
          };
      return [...kept, fallbackOpt].sort((a, b) => a.value - b.value);
    }
    return kept;
  }, [options, availableYearSet, selectedYear]);

  return (
    <Dropdown {...rest} value={selectedYear} options={filteredOptions} />
  );
}

interface DateRangePreset {
  label: string;
  from: string;
  to: string;
}

function isPresetWithinAvailableYears(
  preset: DateRangePreset,
  availableYearSet: ReadonlySet<number> | null,
): boolean {
  if (!availableYearSet) return true;
  const fromYear = parseIsoDate(preset.from)?.getFullYear();
  const toYear = parseIsoDate(preset.to)?.getFullYear();
  return Boolean(
    (fromYear !== undefined && availableYearSet.has(fromYear)) ||
      (toYear !== undefined && availableYearSet.has(toYear)),
  );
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
  /** 仅展示存在数据的年份（传入有效 4 位年份列表）；未传或为空时保持默认年份范围 */
  availableYears?: readonly number[];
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
  availableYears,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [pendingStart, setPendingStart] = useState<Date | null>(null);
  const [hoveredDate, setHoveredDate] = useState<Date | null>(null);

  const validAvailableYears = useMemo(() => {
    if (!availableYears || availableYears.length === 0) return null;
    const set = new Set<number>();
    for (const year of availableYears) {
      if (Number.isInteger(year) && year >= 1000 && year <= 9999) {
        set.add(year);
      }
    }
    if (set.size === 0) return null;
    return Array.from(set).sort((a, b) => a - b);
  }, [availableYears]);

  const availableYearSet = useMemo<ReadonlySet<number> | null>(
    () => (validAvailableYears ? new Set(validAvailableYears) : null),
    [validAvailableYears],
  );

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
  const isFullMonth =
    hasValue &&
    !isSingleDay &&
    isFullCalendarMonthRange(normalized.from, normalized.to);
  const triggerLabel = formatRangeTriggerLabel(normalized.from, normalized.to);

  const [displayMonth, setDisplayMonth] = useState<Date>(() =>
    resolveInitialDisplayMonth(
      normalized.fromDate,
      normalized.toDate,
      beijingTodayDate,
      validAvailableYears,
    ),
  );

  const availableYearsKey = validAvailableYears
    ? validAvailableYears.join(",")
    : "";
  const prevAvailableYearsKeyRef = useRef(availableYearsKey);
  useEffect(() => {
    if (prevAvailableYearsKeyRef.current === availableYearsKey) return;
    prevAvailableYearsKeyRef.current = availableYearsKey;
    if (!validAvailableYears || hasValue || pendingStart) return;
    setDisplayMonth((prev) =>
      validAvailableYears.includes(prev.getFullYear())
        ? prev
        : resolveInitialDisplayMonth(
            undefined,
            undefined,
            beijingTodayDate,
            validAvailableYears,
          ),
    );
  }, [
    availableYearsKey,
    validAvailableYears,
    hasValue,
    pendingStart,
    beijingTodayDate,
  ]);

  const calendarBounds = useMemo(() => {
    if (!validAvailableYears) return null;
    let minYear = validAvailableYears[0];
    let maxYear = validAvailableYears[validAvailableYears.length - 1];
    const activeYears = [
      normalized.fromDate?.getFullYear(),
      normalized.toDate?.getFullYear(),
      pendingStart?.getFullYear(),
    ];
    for (const year of activeYears) {
      if (year === undefined) continue;
      if (year < minYear) minYear = year;
      if (year > maxYear) maxYear = year;
    }
    return {
      startMonth: new Date(minYear, 0, 1),
      endMonth: new Date(maxYear, 11, 31),
    };
  }, [
    validAvailableYears,
    normalized.fromDate,
    normalized.toDate,
    pendingStart,
  ]);

  const calendarComponents = useMemo(
    () =>
      availableYearSet ? { YearsDropdown: FilteredYearsDropdown } : undefined,
    [availableYearSet],
  );

  const prevTargetMonth = useMemo(
    () =>
      resolveStepMonth(
        displayMonth,
        -1,
        validAvailableYears,
        availableYearSet,
      ),
    [displayMonth, validAvailableYears, availableYearSet],
  );

  const nextTargetMonth = useMemo(
    () =>
      resolveStepMonth(
        displayMonth,
        1,
        validAvailableYears,
        availableYearSet,
      ),
    [displayMonth, validAvailableYears, availableYearSet],
  );

  const currentMonthRange = useMemo(
    () => getMonthRange(displayMonth),
    [displayMonth],
  );

  const isCurrentDisplayMonthSelected =
    !pendingStart &&
    normalized.from === currentMonthRange.from &&
    normalized.to === currentMonthRange.to;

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
        resolveInitialDisplayMonth(
          normalized.fromDate,
          normalized.toDate,
          beijingTodayDate,
          validAvailableYears,
        ),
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
    if (!isPresetWithinAvailableYears(preset, availableYearSet)) return;
    const toMonth = parseIsoDate(preset.to);
    const fromMonth = parseIsoDate(preset.from);
    const targetMonth =
      availableYearSet && toMonth && !availableYearSet.has(toMonth.getFullYear())
        ? fromMonth
        : (toMonth ?? fromMonth);
    if (targetMonth) {
      setDisplayMonth(
        new Date(targetMonth.getFullYear(), targetMonth.getMonth(), 1),
      );
    }
    setPendingStart(null);
    setHoveredDate(null);
    emitChange({ from: preset.from, to: preset.to });
    setOpen(false);
  };

  const handleStepMonth = (targetMonth: Date | null) => {
    if (disabled || !targetMonth) return;
    setDisplayMonth(targetMonth);
    setPendingStart(null);
    setHoveredDate(null);
    emitChange(getMonthRange(targetMonth));
  };

  const handleSelectCurrentMonth = () => {
    if (disabled) return;
    setPendingStart(null);
    setHoveredDate(null);
    emitChange(currentMonthRange);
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
            const presetAllowed = isPresetWithinAvailableYears(
              preset,
              availableYearSet,
            );
            const isPresetActive =
              !pendingStart &&
              normalized.from === preset.from &&
              normalized.to === preset.to;
            return (
              <button
                key={preset.label}
                type="button"
                disabled={disabled || !presetAllowed}
                onClick={() => handleApplyPreset(preset)}
                className={cn(
                  "flex-1 rounded-control px-2 py-1 text-xs whitespace-nowrap cursor-pointer",
                  "transition-[background-color,color] duration-150 ease-out",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  "disabled:pointer-events-none disabled:opacity-35",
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

        <div
          data-slot="date-range-month-stepper"
          className="flex items-center gap-1 border-b border-line bg-surface-muted/35 px-2.5 py-1.5"
        >
          <button
            type="button"
            disabled={disabled || !prevTargetMonth}
            onClick={() => handleStepMonth(prevTargetMonth)}
            aria-label={
              prevTargetMonth
                ? `上一月并选中整月（${formatYearMonthLabel(prevTargetMonth)}）`
                : "已到最早可用月份"
            }
            title={
              prevTargetMonth
                ? `上一月：${formatYearMonthLabel(prevTargetMonth)}`
                : "已到最早可用月份"
            }
            className={cn(
              "inline-flex h-6 shrink-0 items-center gap-0.5 rounded-control px-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer",
              "text-ink-secondary transition-[background-color,color] duration-150 ease-out",
              "hover:bg-surface hover:text-ink",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
              "disabled:pointer-events-none disabled:opacity-35",
            )}
          >
            <ChevronLeft
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>-1月</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={handleSelectCurrentMonth}
            aria-pressed={isCurrentDisplayMonthSelected}
            title={`将 ${formatYearMonthLabel(displayMonth)} 整月设为筛选区间`}
            className={cn(
              "inline-flex h-6 min-w-0 flex-1 items-center justify-center gap-1 rounded-control px-2 text-xs whitespace-nowrap cursor-pointer",
              "transition-[background-color,color] duration-150 ease-out",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
              "disabled:pointer-events-none disabled:opacity-35",
              isCurrentDisplayMonthSelected
                ? "bg-accent-soft font-semibold text-accent"
                : "text-ink hover:bg-surface",
            )}
          >
            <span className="font-mono tabular-nums">
              {formatYearMonthCode(displayMonth)}
            </span>
            <span
              className={cn(
                "text-[11px]",
                isCurrentDisplayMonthSelected
                  ? "text-accent"
                  : "text-ink-muted",
              )}
            >
              整月
            </span>
          </button>

          <button
            type="button"
            disabled={disabled || !nextTargetMonth}
            onClick={() => handleStepMonth(nextTargetMonth)}
            aria-label={
              nextTargetMonth
                ? `下一月并选中整月（${formatYearMonthLabel(nextTargetMonth)}）`
                : "已到最新可用月份"
            }
            title={
              nextTargetMonth
                ? `下一月：${formatYearMonthLabel(nextTargetMonth)}`
                : "已到最新可用月份"
            }
            className={cn(
              "inline-flex h-6 shrink-0 items-center gap-0.5 rounded-control px-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer",
              "text-ink-secondary transition-[background-color,color] duration-150 ease-out",
              "hover:bg-surface hover:text-ink",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
              "disabled:pointer-events-none disabled:opacity-35",
            )}
          >
            <span>+1月</span>
            <ChevronRight
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        </div>

        <div onMouseLeave={handleCalendarMouseLeave}>
          <AvailableYearsContext.Provider value={availableYearSet}>
            <Calendar
              mode="range"
              selected={calendarSelected}
              onSelect={handleCalendarSelect}
              onDayMouseEnter={handleDayMouseEnter}
              month={displayMonth}
              onMonthChange={setDisplayMonth}
              today={beijingTodayDate}
              captionLayout="dropdown"
              startMonth={calendarBounds?.startMonth}
              endMonth={calendarBounds?.endMonth}
              components={calendarComponents}
            />
          </AvailableYearsContext.Provider>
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
              ) : isFullMonth ? (
                <span>
                  <span className="font-mono tabular-nums text-ink">
                    {normalized.from} ~ {normalized.to}
                  </span>
                  <span className="text-ink-muted">（整月）</span>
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
