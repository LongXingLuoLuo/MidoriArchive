import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export type SkeletonProps = ComponentProps<"div">;

export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("ui-skeleton rounded-control", className)}
      {...props}
    />
  );
}
