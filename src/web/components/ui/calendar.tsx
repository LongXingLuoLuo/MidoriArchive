import { useEffect, useRef, type ComponentProps } from "react";
import { DayPicker, type DayButtonProps } from "react-day-picker";
import { zhCN } from "date-fns/locale/zh-CN";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from "lucide-react";
import { cn } from "../../lib/utils";
import { buttonVariants } from "./button";

export type CalendarProps = ComponentProps<typeof DayPicker>;

const DEFAULT_START_MONTH = new Date(2015, 0, 1);

function getDefaultEndMonth(): Date {
  return new Date(new Date().getFullYear() + 2, 11, 31);
}

function CalendarDayButton({
  day: _day,
  modifiers,
  className,
  ...props
}: DayButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (modifiers.focused) {
      ref.current?.focus();
    }
  }, [modifiers.focused]);

  const isRangeStart = Boolean(modifiers.range_start);
  const isRangeEnd = Boolean(modifiers.range_end);
  const isRangeMiddle = Boolean(modifiers.range_middle);
  const isSelected = Boolean(modifiers.selected);
  const isSelectedSingle =
    isSelected && !isRangeStart && !isRangeEnd && !isRangeMiddle;

  return (
    <button
      ref={ref}
      data-unselected={!isSelected ? "true" : undefined}
      data-selected-single={isSelectedSingle ? "true" : undefined}
      data-range-start={isRangeStart ? "true" : undefined}
      data-range-end={isRangeEnd ? "true" : undefined}
      data-range-middle={isRangeMiddle ? "true" : undefined}
      data-today={modifiers.today ? "true" : undefined}
      data-outside={modifiers.outside ? "true" : undefined}
      data-disabled={modifiers.disabled ? "true" : undefined}
      className={className}
      {...props}
    />
  );
}

export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "dropdown",
  locale = zhCN,
  weekStartsOn = 1,
  startMonth,
  endMonth,
  formatters,
  components,
  ...props
}: CalendarProps) {
  const usesDropdown =
    captionLayout === "dropdown" ||
    captionLayout === "dropdown-months" ||
    captionLayout === "dropdown-years";

  return (
    <DayPicker
      data-slot="calendar"
      showOutsideDays={showOutsideDays}
      captionLayout={captionLayout}
      locale={locale}
      weekStartsOn={weekStartsOn}
      startMonth={startMonth ?? (usesDropdown ? DEFAULT_START_MONTH : undefined)}
      endMonth={endMonth ?? (usesDropdown ? getDefaultEndMonth() : undefined)}
      formatters={{
        formatYearDropdown: (date) => `${date.getFullYear()}年`,
        ...formatters,
      }}
      className={cn("p-2.5 text-ink select-none", className)}
      classNames={{
        root: "w-fit",
        months: "relative flex flex-col gap-3 sm:flex-row",
        month: "flex flex-col gap-2.5",
        month_caption:
          "relative flex h-8 items-center justify-center px-9",
        caption_label: cn(
          "inline-flex items-center gap-1 text-xs font-medium text-ink tabular-nums",
          usesDropdown && "h-7 px-2",
        ),
        dropdowns: "flex items-center justify-center gap-1.5",
        dropdown_root: cn(
          "relative inline-flex items-center rounded-control border border-line bg-surface",
          "transition-colors duration-150 hover:border-line-strong hover:bg-surface-muted",
          "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
        ),
        dropdown:
          "absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0",
        months_dropdown: "bg-surface text-ink",
        years_dropdown: "bg-surface text-ink",
        nav: "pointer-events-none absolute inset-x-0 top-0 z-10 flex h-8 items-center justify-between",
        button_previous: cn(
          buttonVariants({ variant: "ghost", size: "icon" }),
          "pointer-events-auto size-8 text-ink-secondary hover:text-ink aria-disabled:pointer-events-none aria-disabled:opacity-35",
        ),
        button_next: cn(
          buttonVariants({ variant: "ghost", size: "icon" }),
          "pointer-events-auto size-8 text-ink-secondary hover:text-ink aria-disabled:pointer-events-none aria-disabled:opacity-35",
        ),
        month_grid: "w-full border-collapse",
        weekdays: "flex",
        weekday:
          "flex size-8 items-center justify-center text-[11px] font-medium text-ink-muted",
        weeks: "mt-1 flex flex-col gap-0.5",
        week: "flex w-full",
        day: "group/day relative p-0 text-center text-xs",
        day_button: cn(
          "inline-flex size-8 items-center justify-center rounded-control text-xs font-normal tabular-nums cursor-pointer",
          "transition-[background-color,color,transform] duration-150 ease-out active:scale-95",
          "focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
          "data-[unselected=true]:text-ink data-[unselected=true]:hover:bg-surface-muted",
          "data-[unselected=true]:data-[today=true]:bg-surface-muted",
          "data-[unselected=true]:data-[outside=true]:text-ink-muted data-[unselected=true]:data-[outside=true]:opacity-50",
          "data-[today=true]:font-semibold",
          "data-[disabled=true]:pointer-events-none data-[disabled=true]:text-ink-muted data-[disabled=true]:opacity-35",
          "data-[selected-single=true]:bg-accent data-[selected-single=true]:text-accent-ink data-[selected-single=true]:font-medium data-[selected-single=true]:hover:bg-accent-hover data-[selected-single=true]:hover:text-accent-ink",
          "data-[range-start=true]:bg-accent data-[range-start=true]:text-accent-ink data-[range-start=true]:font-medium data-[range-start=true]:rounded-control data-[range-start=true]:hover:bg-accent-hover data-[range-start=true]:hover:text-accent-ink",
          "data-[range-end=true]:bg-accent data-[range-end=true]:text-accent-ink data-[range-end=true]:font-medium data-[range-end=true]:rounded-control data-[range-end=true]:hover:bg-accent-hover data-[range-end=true]:hover:text-accent-ink",
          "data-[range-middle=true]:bg-accent-soft data-[range-middle=true]:text-accent data-[range-middle=true]:rounded-none data-[range-middle=true]:hover:bg-accent-soft data-[range-middle=true]:hover:text-accent",
          "group-first/day:data-[range-middle=true]:rounded-l-control group-last/day:data-[range-middle=true]:rounded-r-control",
          "data-[range-middle=true]:data-[outside=true]:opacity-70",
        ),
        today: "",
        selected: "",
        outside: "",
        disabled: "",
        hidden: "invisible",
        range_start: "rounded-l-control last:rounded-r-control bg-accent-soft",
        range_end: "rounded-r-control first:rounded-l-control bg-accent-soft",
        range_middle:
          "bg-accent-soft first:rounded-l-control last:rounded-r-control",
        footer: "mt-2 border-t border-line pt-2",
        ...classNames,
      }}
      components={{
        DayButton: CalendarDayButton,
        Chevron: ({ orientation, className: chevronClassName }) => {
          if (orientation === "left") {
            return (
              <ChevronLeft
                className={cn("size-4", chevronClassName)}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            );
          }
          if (orientation === "right") {
            return (
              <ChevronRight
                className={cn("size-4", chevronClassName)}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            );
          }
          if (orientation === "up") {
            return (
              <ChevronUp
                className={cn("size-3.5 text-ink-muted", chevronClassName)}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            );
          }
          return (
            <ChevronDown
              className={cn("size-3.5 text-ink-muted", chevronClassName)}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          );
        },
        ...components,
      }}
      {...props}
    />
  );
}
