import type { ReactNode } from "react";
import { cn } from "@/web/lib/utils";

export interface AdminPageHeaderProps {
  title: string;
  count?: number | string | null;
  description?: string;
  actions?: ReactNode;
  filters?: ReactNode;
  className?: string;
}

export function AdminPageHeader({
  title,
  count,
  description,
  actions,
  filters,
  className,
}: AdminPageHeaderProps) {
  const hasCount = count !== undefined && count !== null && count !== "";
  const trimmedDescription = description?.trim() || null;

  return (
    <header className={cn("space-y-3 min-w-0", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-line pb-3 min-w-0">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
            <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight text-ink">
              {title}
            </h1>
            {hasCount ? (
              <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
                {count}
              </span>
            ) : null}
          </div>

          {trimmedDescription ? (
            <p className="text-xs text-ink-secondary leading-relaxed">
              {trimmedDescription}
            </p>
          ) : null}
        </div>

        {actions ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            {actions}
          </div>
        ) : null}
      </div>

      {filters ? <div className="min-w-0">{filters}</div> : null}
    </header>
  );
}
