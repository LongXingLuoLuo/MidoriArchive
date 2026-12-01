import { createContext, useContext, type ReactNode } from "react";
import { cn } from "@/web/lib/utils";

export type ShowcaseDensity = "default" | "compact";

interface ShowcaseAnchorContextValue {
  activeAnchorId: string | null;
  highlightedAnchorId: string | null;
}

const ShowcaseAnchorContext = createContext<ShowcaseAnchorContextValue>({
  activeAnchorId: null,
  highlightedAnchorId: null,
});

export function ShowcaseAnchorProvider({
  activeAnchorId,
  highlightedAnchorId,
  children,
}: ShowcaseAnchorContextValue & { children: ReactNode }) {
  return (
    <ShowcaseAnchorContext.Provider
      value={{ activeAnchorId, highlightedAnchorId }}
    >
      {children}
    </ShowcaseAnchorContext.Provider>
  );
}

export interface ShowcaseSectionHeaderProps {
  icon?: ReactNode;
  title: string;
  components: string;
  description: string;
  className?: string;
}

export function ShowcaseSectionHeader({
  icon,
  title,
  components,
  description,
  className,
}: ShowcaseSectionHeaderProps) {
  return (
    <header className={cn("min-w-0 space-y-2 pb-4 border-b border-line", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {icon ? (
            <span className="text-ink-muted shrink-0" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <h2 className="text-base sm:text-lg font-semibold tracking-tight ui-display-heading truncate">
            {title}
          </h2>
        </div>
        <span className="inline-flex max-w-full items-center rounded-control border border-line bg-surface-muted px-2 py-0.5 font-mono text-[11px] text-ink-muted truncate">
          {components}
        </span>
      </div>
      <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
        {description}
      </p>
    </header>
  );
}

export interface ShowcaseItemBlockProps {
  id: string;
  title: string;
  note?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function ShowcaseItemBlock({
  id,
  title,
  note,
  action,
  children,
  className,
}: ShowcaseItemBlockProps) {
  const { activeAnchorId, highlightedAnchorId } = useContext(
    ShowcaseAnchorContext,
  );
  const isHighlighted = highlightedAnchorId === id;
  const isActive = activeAnchorId === id;

  return (
    <article
      id={id}
      data-showcase-anchor={id}
      data-highlighted={isHighlighted ? "true" : undefined}
      className={cn("scroll-mt-20 min-w-0 space-y-3", className)}
    >
      <div
        className={cn(
          "min-w-0 space-y-1 rounded-control transition-colors duration-200",
          isHighlighted && "bg-accent-soft/80 px-2.5 py-1.5 -mx-2.5",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 min-w-0">
          <h3
            className={cn(
              "text-sm sm:text-[15px] font-semibold tracking-tight text-ink min-w-0 break-words",
              isActive && "text-ink",
            )}
          >
            {title}
          </h3>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
        {note ? (
          <p className="text-xs text-ink-muted leading-relaxed">{note}</p>
        ) : null}
      </div>

      <div className="min-w-0">{children}</div>
    </article>
  );
}
