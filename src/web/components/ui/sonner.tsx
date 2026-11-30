import { Toaster as SonnerToaster, toast, type ToasterProps } from "sonner";
import { useTheme } from "../../hooks/useTheme";
import { cn } from "../../lib/utils";

export function Toaster({
  className,
  position = "bottom-right",
  duration = 3200,
  ...props
}: ToasterProps) {
  const { theme } = useTheme();
  const resolvedTheme: ToasterProps["theme"] =
    theme === "midnight-tea" ? "dark" : "light";

  return (
    <SonnerToaster
      theme={resolvedTheme}
      position={position}
      duration={duration}
      className={cn("ui-toaster", className)}
      toastOptions={{
        classNames: {
          toast:
            "group border border-line bg-surface text-ink shadow-popover rounded-control text-sm",
          title: "text-sm font-medium text-ink",
          description: "text-xs text-ink-secondary",
          actionButton: "bg-accent text-accent-ink text-xs font-medium",
          cancelButton: "bg-surface-muted text-ink-secondary text-xs font-medium",
          closeButton: "border-line bg-surface text-ink-muted hover:text-ink",
        },
      }}
      {...props}
    />
  );
}

export { toast };
export type { ToasterProps };
