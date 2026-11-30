import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export type InputProps = ComponentProps<"input">;

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        "flex h-9 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3 py-1.5",
        "text-base sm:text-sm text-ink placeholder:text-ink-muted",
        "transition-[border-color,background-color,box-shadow] duration-150 ease-out",
        "focus-visible:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25",
        "aria-[invalid=true]:border-status-danger aria-[invalid=true]:focus-visible:border-status-danger aria-[invalid=true]:focus-visible:ring-status-danger/25",
        "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:opacity-55",
        "file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ink",
        className,
      )}
      {...props}
    />
  );
}
