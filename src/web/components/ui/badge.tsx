import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  [
    "inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5",
    "text-[11px] font-medium leading-4 transition-[background-color,border-color,color] duration-150 ease-out",
    "[&_svg]:pointer-events-none [&_svg]:size-3",
  ].join(" "),
  {
    variants: {
      variant: {
        default: "border-transparent bg-surface-muted text-ink-secondary",
        accent: "border-line bg-accent-soft text-accent-soft-text",
        outline: "border-line bg-transparent text-ink-secondary",
        success: "border-status-ok-border bg-status-ok-soft text-status-ok",
        warn: "border-status-warn-border bg-status-warn-soft text-status-warn",
        destructive:
          "border-status-danger-border bg-status-danger-soft text-status-danger",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends ComponentProps<"span">,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { badgeVariants };
