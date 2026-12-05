import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md",
    "text-[13px] font-medium leading-none select-none cursor-pointer",
    "transition-[background-color,border-color,color,opacity,box-shadow,transform] duration-150 ease-out",
    "active:scale-[0.97] disabled:active:scale-100",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    "disabled:pointer-events-none disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  ].join(" "),
  {
    variants: {
      variant: {
        default:
          "border border-accent bg-accent text-accent-ink shadow-card hover:border-accent-hover hover:bg-accent-hover",
        secondary:
          "border border-transparent bg-surface-muted text-ink hover:border-line hover:bg-surface-elevated",
        outline:
          "border border-line bg-surface text-ink shadow-card hover:border-line-strong hover:bg-surface-muted/70",
        ghost:
          "border border-transparent bg-transparent text-ink-secondary hover:bg-surface-muted hover:text-ink",
        destructive:
          "border border-status-danger bg-status-danger text-status-danger-ink shadow-card hover:border-status-danger-hover hover:bg-status-danger-hover",
        link:
          "h-auto border-0 bg-transparent p-0 text-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3 text-[13px]",
        sm: "h-7 px-2.5 text-xs",
        lg: "h-9 px-4 text-[13px]",
        icon: "h-8 w-8 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { buttonVariants };
