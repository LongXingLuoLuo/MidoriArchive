import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export type TextareaProps = ComponentProps<"textarea">;

export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex min-h-22 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3 py-2",
        "text-base sm:text-sm leading-relaxed text-ink placeholder:text-ink-muted resize-y",
        "transition-[border-color,background-color,box-shadow] duration-150 ease-out",
        "focus-visible:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25",
        "aria-[invalid=true]:border-status-danger aria-[invalid=true]:focus-visible:border-status-danger aria-[invalid=true]:focus-visible:ring-status-danger/25",
        "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-55",
        className,
      )}
      {...props}
    />
  );
}
