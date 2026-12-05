import type { ReactNode } from "react";
import type { PublicWorkSummaryDto } from "@/shared/types";
import { cn } from "@/web/lib/utils";
import { WorkCardSkeleton } from "./WorkCard";

export type WorkSortOrder = "desc" | "asc";

export interface WorkYearGroup {
  key: string;
  label: string;
  items: PublicWorkSummaryDto[];
}

export function groupWorksByFirstYear(items: readonly PublicWorkSummaryDto[]): WorkYearGroup[] {
  const byYear = new Map<string, WorkYearGroup>();
  const unlinked: WorkYearGroup = { key: "unlinked", label: "未关联场次", items: [] };

  for (const work of items) {
    const year = work.firstStreamDate?.match(/^(\d{4})-\d{2}-\d{2}$/)?.[1];
    if (!year) {
      unlinked.items.push(work);
      continue;
    }

    let group = byYear.get(year);
    if (!group) {
      group = { key: year, label: `${year} 年`, items: [] };
      byYear.set(year, group);
    }
    group.items.push(work);
  }

  const groups = [...byYear.values()];
  if (unlinked.items.length > 0) groups.push(unlinked);
  return groups;
}

const GRID_CLASS_NAME = "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-5";

export interface WorkYearGridProps {
  items: readonly PublicWorkSummaryDto[];
  renderCard: (work: PublicWorkSummaryDto, index: number) => ReactNode;
  ariaLabel: string;
  className?: string;
}

export function WorkYearGrid({ items, renderCard, ariaLabel, className }: WorkYearGridProps) {
  const groups = groupWorksByFirstYear(items);
  let cardIndex = 0;

  return (
    <section aria-label={ariaLabel} className={cn("space-y-8 min-w-0", className)}>
      {groups.map((group) => (
        <div key={group.key} className="space-y-3.5 min-w-0">
          <header className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div
                aria-hidden="true"
                className="h-4 w-1 shrink-0 rounded-full bg-accent"
              />
              <h2 className="text-[15px] font-semibold tracking-tight text-ink tabular-nums">
                {group.label}
              </h2>
            </div>
            <div aria-hidden="true" className="h-px flex-1 bg-line" />
          </header>
          <div className={GRID_CLASS_NAME}>
            {group.items.map((work) => renderCard(work, cardIndex++))}
          </div>
        </div>
      ))}
    </section>
  );
}

export interface WorkGridSkeletonProps {
  ariaLabel: string;
  count?: number;
}

export function WorkGridSkeleton({ ariaLabel, count = 8 }: WorkGridSkeletonProps) {
  return (
    <div aria-label={ariaLabel} className={GRID_CLASS_NAME}>
      {Array.from({ length: count }, (_, index) => (
        <WorkCardSkeleton key={index} />
      ))}
    </div>
  );
}
