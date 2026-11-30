import { useEffect, useId, type ReactNode } from "react";

export interface AdminModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg";
  footer?: ReactNode;
  children: ReactNode;
}

const SIZE_CLASS: Record<NonNullable<AdminModalProps["size"]>, string> = {
  sm: "max-w-md",
  md: "max-w-2xl",
  lg: "max-w-4xl",
};

export function AdminModal({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  footer,
  children,
}: AdminModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ui-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`ui-modal-panel ${SIZE_CLASS[size]}`}
      >
        <div className="ui-modal-header">
          <div className="min-w-0 space-y-0.5">
            <h2
              id={titleId}
              className="text-base sm:text-lg font-semibold ui-display-heading leading-snug"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-ink-muted leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="ui-btn-ghost ui-btn-sm shrink-0 -mr-1 -mt-0.5"
          >
            ✕
          </button>
        </div>

        <div className="ui-modal-body">{children}</div>

        {footer && <div className="ui-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
