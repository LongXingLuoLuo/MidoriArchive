import { cn } from "@/web/lib/utils";

export interface DurationFieldsProps {
  idPrefix: string;
  hours: string;
  minutes: string;
  onHoursChange: (value: string) => void;
  onMinutesChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  size?: "default" | "sm";
}

export function DurationFields({
  idPrefix,
  hours,
  minutes,
  onHoursChange,
  onMinutesChange,
  disabled = false,
  error,
  size = "default",
}: DurationFieldsProps) {
  const isInvalid = Boolean(error);

  return (
    <div className="space-y-1">
      <div
        className={cn(
          "flex w-full items-center rounded-md border bg-surface shadow-card transition-[border-color,box-shadow] duration-150 ease-out",
          "focus-within:border-line-strong focus-within:ring-2 focus-within:ring-accent/15",
          size === "sm" ? "h-7" : "h-8",
          isInvalid
            ? "border-status-danger focus-within:border-status-danger focus-within:ring-status-danger/20"
            : "border-line hover:border-line-strong",
          disabled && "bg-surface-muted opacity-55",
        )}
      >
        <input
          id={`${idPrefix}-hours`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={2}
          disabled={disabled}
          aria-label="直播时长（小时）"
          aria-invalid={isInvalid}
          placeholder="0"
          value={hours}
          onChange={(e) =>
            onHoursChange(e.target.value.replace(/\D/g, "").slice(0, 2))
          }
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent px-2 text-center font-mono tabular-nums text-ink placeholder:text-ink-muted focus:outline-none disabled:cursor-not-allowed",
            size === "sm" ? "text-xs" : "text-base sm:text-[13px]",
          )}
        />
        <span
          aria-hidden="true"
          className="shrink-0 pr-2 text-xs text-ink-muted select-none"
        >
          时
        </span>
        <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-line" />
        <input
          id={`${idPrefix}-minutes`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={2}
          disabled={disabled}
          aria-label="直播时长（分钟）"
          aria-invalid={isInvalid}
          placeholder="00"
          value={minutes}
          onChange={(e) =>
            onMinutesChange(e.target.value.replace(/\D/g, "").slice(0, 2))
          }
          className={cn(
            "h-full w-full min-w-0 flex-1 bg-transparent px-2 text-center font-mono tabular-nums text-ink placeholder:text-ink-muted focus:outline-none disabled:cursor-not-allowed",
            size === "sm" ? "text-xs" : "text-base sm:text-[13px]",
          )}
        />
        <span
          aria-hidden="true"
          className="shrink-0 pr-2 text-xs text-ink-muted select-none"
        >
          分
        </span>
      </div>
      {error ? <p className="text-xs text-status-danger">{error}</p> : null}
    </div>
  );
}

