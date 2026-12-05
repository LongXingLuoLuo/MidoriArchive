import type { ReactNode } from "react";
import { cn } from "@/web/lib/utils";

export type CoverBadgeTone = "default" | "live" | "recurring" | "muted" | "warn";

export interface CoverBadgeProps {
  children: ReactNode;
  tone?: CoverBadgeTone;
  icon?: ReactNode;
  mono?: boolean;
  className?: string;
}

export function CoverBadge({
  children,
  tone = "default",
  icon,
  mono = false,
  className,
}: CoverBadgeProps) {
  return (
    <span
      data-slot="cover-badge"
      data-tone={tone}
      className={cn(
        "ui-cover-badge tabular-nums",
        tone === "live" && "ui-cover-badge-live",
        tone === "recurring" && "ui-cover-badge-recurring",
        tone === "muted" && "ui-cover-badge-muted",
        tone === "warn" && "ui-cover-badge-warn",
        mono && "font-mono",
        className,
      )}
    >
      {tone === "live" && !icon ? (
        <span className="ui-cover-badge-dot" aria-hidden="true" />
      ) : null}
      {icon ?? null}
      {children}
    </span>
  );
}
