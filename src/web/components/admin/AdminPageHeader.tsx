import type { ReactNode } from "react";
import { cn } from "@/web/lib/utils";

export interface AdminPageHeaderProps {
  title: string;
  count?: number | string | null;
  titleIndicator?: ReactNode;
  description?: string;
  actions?: ReactNode;
  filters?: ReactNode;
  className?: string;
}

export function AdminPageHeader({
  title,
  count,
  titleIndicator,
  description,
  actions,
  filters,
  className,
}: AdminPageHeaderProps) {
  const hasCount = count !== undefined && count !== null && count !== "";
  const trimmedDescription = description?.trim() || null;

  return (
    <header className={cn("space-y-3 min-w-0", className)}>
      <div className="space-y-1 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 min-w-0">
            <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight text-ink">
              {title}
            </h1>
            {hasCount ? (
              <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
                {count}
              </span>
            ) : null}
            {titleIndicator ? (
              <span className="inline-flex items-center self-center shrink-0">
                {titleIndicator}
              </span>
            ) : null}
          </div>

          {actions ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {actions}
            </div>
          ) : null}
        </div>

        {trimmedDescription ? (
          <p className="text-xs text-ink-secondary leading-relaxed">
            {trimmedDescription}
          </p>
        ) : null}
      </div>

      {filters ? <div className="min-w-0">{filters}</div> : null}
    </header>
  );
}
