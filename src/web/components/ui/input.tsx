import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export type InputProps = ComponentProps<"input">;

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        "flex h-8 w-full min-w-0 rounded-md border border-line bg-surface px-2.5 py-1 shadow-card",
        "text-base sm:text-[13px] text-ink placeholder:text-ink-muted",
        "transition-[border-color,background-color,box-shadow] duration-150 ease-out",
        "hover:border-line-strong",
        "focus-visible:outline-none focus-visible:border-line-strong focus-visible:ring-2 focus-visible:ring-accent/15",
        "aria-[invalid=true]:border-status-danger aria-[invalid=true]:focus-visible:border-status-danger aria-[invalid=true]:focus-visible:ring-status-danger/20",
        "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-55",
        "file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-ink",
        className,
      )}
      {...props}
    />
  );
}
