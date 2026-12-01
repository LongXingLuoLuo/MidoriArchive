import type { ComponentProps } from "react";
import { DayPicker } from "react-day-picker";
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
          "inline-flex size-8 items-center justify-center rounded-control text-xs font-normal tabular-nums text-ink cursor-pointer",
          "transition-[background-color,color] duration-150 ease-out",
          "hover:bg-surface-muted",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
          "group-data-[today=true]/day:bg-surface-muted group-data-[today=true]/day:font-semibold",
          "group-data-[outside=true]/day:text-ink-muted group-data-[outside=true]/day:opacity-50",
          "group-data-[disabled=true]/day:pointer-events-none group-data-[disabled=true]/day:text-ink-muted group-data-[disabled=true]/day:opacity-35",
          "group-data-[selected=true]/day:bg-accent group-data-[selected=true]/day:text-accent-ink group-data-[selected=true]/day:font-medium group-data-[selected=true]/day:opacity-100 group-data-[selected=true]/day:hover:bg-accent-hover group-data-[selected=true]/day:hover:text-accent-ink",
        ),
        today: "",
        selected: "",
        outside: "",
        disabled: "",
        hidden: "invisible",
        range_start:
          "[&>button]:bg-accent [&>button]:text-accent-ink [&>button]:rounded-control",
        range_end:
          "[&>button]:bg-accent [&>button]:text-accent-ink [&>button]:rounded-control",
        range_middle:
          "[&>button]:bg-accent-soft [&>button]:text-accent [&>button]:rounded-none",
        footer: "mt-2 border-t border-line pt-2",
        ...classNames,
      }}
      components={{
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
