import { useEffect, useId, useRef, type ReactNode } from "react";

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

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => el.tabIndex >= 0 && isElementVisible(el));
}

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
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // 在 commit 阶段子元素执行 autoFocus 之前，同步捕获打开弹窗前的焦点元素
  if (open && !wasOpenRef.current) {
    wasOpenRef.current = true;
    const active =
      typeof document !== "undefined" ? document.activeElement : null;
    previousFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  } else if (!open && wasOpenRef.current) {
    wasOpenRef.current = false;
  }

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;

    if (panel) {
      const currentActive = document.activeElement;
      const alreadyInside =
        currentActive instanceof HTMLElement && panel.contains(currentActive);
      if (!alreadyInside) {
        const focusables = getFocusableElements(panel);
        if (focusables.length > 0) {
          focusables[0].focus();
        } else {
          panel.focus();
        }
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab") return;

      const currentPanel = panelRef.current;
      if (!currentPanel) return;

      const focusables = getFocusableElements(currentPanel);
      if (focusables.length === 0) {
        event.preventDefault();
        currentPanel.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const activeInside = Boolean(active && currentPanel.contains(active));

      if (event.shiftKey) {
        if (!activeInside || active === first || active === currentPanel) {
          event.preventDefault();
          last.focus();
        }
      } else if (!activeInside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      const target = previousFocusRef.current;
      if (!wasOpenRef.current || !panelRef.current) {
        previousFocusRef.current = null;
      }
      if (target && target.isConnected) {
        try {
          target.focus();
        } catch {
          // 忽略不可聚焦元素的回焦异常
        }
      }
    };
  }, [open]);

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
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`ui-modal-panel ${SIZE_CLASS[size]} focus:outline-none`}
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
