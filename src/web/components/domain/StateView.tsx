import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

export interface StateViewProps {
  variant: "error" | "empty";
  title?: string;
  message: string;
  icon?: ReactNode;
  action?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function StateView({
  variant,
  title,
  message,
  icon,
  action,
  onRetry,
  retryLabel = "重试",
  className,
}: StateViewProps) {
  const isError = variant === "error";
  const trimmedTitle = title?.trim() || null;

  const resolvedIcon =
    icon !== undefined ? (
      icon
    ) : isError ? (
      <AlertCircle
        className="size-5 shrink-0 text-status-danger"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    ) : null;

  const resolvedAction =
    action !== undefined ? (
      action
    ) : isError && onRetry ? (
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw
          className="size-3.5"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>{retryLabel}</span>
      </Button>
    ) : null;

  return (
    <div
      role={isError ? "alert" : undefined}
      className={cn(
        "flex flex-col items-center justify-center text-center px-4 min-w-0",
        isError ? "py-12 gap-3" : "py-14 gap-3",
        className,
      )}
    >
      {resolvedIcon ? (
        <div className="flex items-center justify-center shrink-0">
          {resolvedIcon}
        </div>
      ) : null}

      <div className="space-y-1 max-w-md min-w-0">
        {trimmedTitle ? (
          <p className="text-sm font-medium text-ink">{trimmedTitle}</p>
        ) : null}
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          {message}
        </p>
      </div>

      {resolvedAction ? <div className="pt-0.5">{resolvedAction}</div> : null}
    </div>
  );
}
