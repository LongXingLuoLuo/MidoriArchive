import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { RotateCcw } from "lucide-react";
import { Button, Switch } from "@/web/components/ui";
import { useSlidingIndicator } from "@/web/hooks/useSlidingIndicator";
import { cn } from "@/web/lib/utils";

const CatalogSegmentedIndicatorContext = createContext(false);

export interface CatalogPageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  className?: string;
}

export function CatalogPageHeader({
  eyebrow,
  title,
  description,
  className,
}: CatalogPageHeaderProps) {
  return (
    <header
      className={cn(
        "max-w-6xl mx-auto px-3 sm:px-6 pt-3.5 sm:pt-5 pb-2.5 sm:pb-3.5 text-center min-w-0",
        className,
      )}
    >
      <div className="max-w-2xl mx-auto space-y-1">
        {eyebrow ? (
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-accent">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
          {title}
        </h1>
        {description ? (
          <p className="text-xs sm:text-[13px] text-ink-secondary">
            {description}
          </p>
        ) : null}
      </div>
    </header>
  );
}

export interface CatalogToolbarProps {
  left?: ReactNode;
  right?: ReactNode;
  ariaLabel: string;
  className?: string;
}

export function CatalogToolbar({
  left,
  right,
  ariaLabel,
  className,
}: CatalogToolbarProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    const updatePinned = () => {
      const el = sectionRef.current;
      if (!el) return;
      setIsPinned(el.getBoundingClientRect().top <= 49);
    };
    updatePinned();
    window.addEventListener("scroll", updatePinned, { passive: true });
    window.addEventListener("resize", updatePinned, { passive: true });
    return () => {
      window.removeEventListener("scroll", updatePinned);
      window.removeEventListener("resize", updatePinned);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label={ariaLabel}
      className={cn(
        "sticky top-12 z-20 w-full border-b transition-[background-color,border-color,backdrop-filter] duration-150",
        isPinned
          ? "border-line bg-canvas/85 backdrop-blur-md"
          : "border-line/70 bg-transparent",
        className,
      )}
    >
      <div className="max-w-6xl mx-auto px-3 sm:px-6 min-h-12 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-2">
        {left ? (
          <div className="flex items-center gap-2 min-w-0 max-w-full lg:flex-1">
            {left}
          </div>
        ) : null}
        {right ? (
          <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full overflow-x-auto sm:overflow-visible ui-scrollbar-none py-0.5 -my-0.5 sm:shrink-0 sm:ml-auto">
            {right}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export interface CatalogSegmentedGroupProps {
  ariaLabel: string;
  children: ReactNode;
  className?: string;
}

export function CatalogSegmentedGroup({
  ariaLabel,
  children,
  className,
}: CatalogSegmentedGroupProps) {
  const { containerRef, indicatorStyle, ready } =
    useSlidingIndicator<HTMLDivElement>({
      activeSelector: '[aria-pressed="true"]',
      deps: [children],
    });

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex items-center gap-0.5 h-8 max-w-full overflow-x-auto overflow-y-hidden ui-scrollbar-none rounded-lg border border-line bg-surface-muted/70 p-0.5",
        className,
      )}
    >
      {indicatorStyle ? (
        <span
          aria-hidden="true"
          data-ready={ready ? "true" : "false"}
          style={indicatorStyle}
          className="ui-sliding-indicator pointer-events-none absolute inset-y-0.5 left-0 z-0 rounded-md border border-line/80 bg-surface shadow-card"
        />
      ) : null}
      <CatalogSegmentedIndicatorContext.Provider value={Boolean(indicatorStyle)}>
        {children}
      </CatalogSegmentedIndicatorContext.Provider>
    </div>
  );
}

export interface CatalogSegmentedItemProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}

export function CatalogSegmentedItem({
  active,
  onClick,
  children,
  className,
}: CatalogSegmentedItemProps) {
  const hasSlidingIndicator = useContext(CatalogSegmentedIndicatorContext);

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "relative z-10 inline-flex shrink-0 items-center justify-center h-[26px] px-2.5 rounded-md border text-xs whitespace-nowrap cursor-pointer select-none transition-[background-color,color,border-color,box-shadow] duration-150 ui-press ui-focus-ring",
        active
          ? hasSlidingIndicator
            ? "border-transparent text-ink font-medium"
            : "bg-surface text-ink font-medium border-line/80 shadow-card"
          : "border-transparent text-ink-secondary hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

export interface CatalogFilterToggleProps {
  id?: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  icon: ReactNode;
  label: string;
  /** 为 true 时在 pressed 态给文字加横线删除线（适用于“屏蔽某类内容”语义） */
  strikethroughWhenPressed?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
}

export function CatalogFilterToggle({
  id,
  pressed,
  onPressedChange,
  icon,
  label,
  strikethroughWhenPressed = false,
  ariaLabel,
  title,
  className,
}: CatalogFilterToggleProps) {
  return (
    <Button
      id={id}
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={pressed}
      aria-label={ariaLabel}
      title={title}
      onClick={() => onPressedChange(!pressed)}
      className={cn(
        "h-8 px-2 sm:px-2.5 gap-1 sm:gap-1.5 text-xs font-medium shrink-0",
        pressed
          ? "border-accent/45 bg-accent-soft/75 text-accent-soft-text hover:bg-accent-soft hover:border-accent/60 hover:text-accent-soft-text"
          : "text-ink-secondary hover:text-ink",
        className,
      )}
    >
      {icon}
      <span
        className={cn(
          pressed && strikethroughWhenPressed && "line-through decoration-[1.5px]",
        )}
      >
        {label}
      </span>
    </Button>
  );
}

export interface CatalogSwitchToggleProps {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  className?: string;
}

export function CatalogSwitchToggle({
  id,
  checked,
  onCheckedChange,
  label,
  className,
}: CatalogSwitchToggleProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "inline-flex items-center gap-2 h-8 px-2 rounded-md text-xs font-medium hover:text-ink hover:bg-surface-muted/60 cursor-pointer select-none whitespace-nowrap transition-colors duration-150 ui-press",
        checked ? "text-ink" : "text-ink-secondary",
        className,
      )}
    >
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
      <span>{label}</span>
    </label>
  );
}

export interface CatalogResetButtonProps {
  visible: boolean;
  onClick: () => void;
  label?: string;
  className?: string;
}

export function CatalogResetButton({
  visible,
  onClick,
  label = "清空筛选",
  className,
}: CatalogResetButtonProps) {
  if (!visible) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={onClick}
      className={cn(
        "order-last sm:order-first h-8 px-2 gap-1 text-xs text-ink-muted hover:text-status-danger hover:bg-surface-muted/60 shrink-0",
        className,
      )}
    >
      <RotateCcw
        className="size-3.5 shrink-0"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span>{label}</span>
    </Button>
  );
}
