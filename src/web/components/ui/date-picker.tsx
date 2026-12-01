import { useMemo, useState } from "react";
import { Calendar as CalendarIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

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

export interface DatePickerProps {
  /** YYYY-MM-DD 或空字符串 */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  "aria-invalid"?: boolean;
  className?: string;
  size?: "default" | "sm";
  modal?: boolean;
}

export function DatePicker({
  value,
  onChange,
  placeholder = "选择日期",
  disabled = false,
  id,
  "aria-invalid": ariaInvalid,
  className,
  size = "default",
  modal = true,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);

  const selectedDate = useMemo(() => parseIsoDate(value), [value]);
  const beijingTodayIso = getBeijingTodayIso();
  const beijingTodayDate = useMemo(
    () => parseIsoDate(beijingTodayIso) ?? new Date(),
    [beijingTodayIso],
  );

  const [displayMonth, setDisplayMonth] = useState<Date>(
    () => selectedDate ?? beijingTodayDate,
  );

  const handleOpenChange = (nextOpen: boolean) => {
    if (disabled) return;
    if (nextOpen) {
      setDisplayMonth(selectedDate ?? beijingTodayDate);
    }
    setOpen(nextOpen);
  };

  const handleSelect = (date: Date | undefined) => {
    if (!date) return;
    onChange(formatIsoDate(date));
    setOpen(false);
  };

  const handleSelectToday = () => {
    const todayIso = getBeijingTodayIso();
    const todayDate = parseIsoDate(todayIso);
    if (todayDate) {
      setDisplayMonth(todayDate);
    }
    onChange(todayIso);
    setOpen(false);
  };

  return (
    <Popover modal={modal} open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          size={size}
          disabled={disabled}
          aria-invalid={ariaInvalid}
          data-slot="date-picker-trigger"
          className={cn(
            "w-full justify-start gap-2 font-normal",
            size === "default" ? "px-3 text-base sm:text-sm" : "px-2.5 text-xs",
            !selectedDate && "text-ink-muted",
            "aria-[invalid=true]:border-status-danger aria-[invalid=true]:focus-visible:outline-status-danger",
            className,
          )}
        >
          <CalendarIcon
            className="size-4 shrink-0 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="truncate tabular-nums">
            {selectedDate ? formatIsoDate(selectedDate) : placeholder}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="pointer-events-auto z-[60] w-auto p-0"
      >
        <Calendar
          mode="single"
          selected={selectedDate}
          onSelect={handleSelect}
          month={displayMonth}
          onMonthChange={setDisplayMonth}
          today={beijingTodayDate}
          captionLayout="dropdown"
        />
        <div className="flex items-center justify-end border-t border-line px-2.5 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSelectToday}
            className="h-7 px-2.5 text-xs text-accent hover:bg-accent-soft hover:text-accent"
          >
            今天
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
