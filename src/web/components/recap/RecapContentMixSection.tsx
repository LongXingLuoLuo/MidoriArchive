import { useMemo, useState, type CSSProperties } from "react";
import { Layers } from "lucide-react";
import type { RecapContentMixItem } from "@/shared/types";
import { Badge } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  RecapSectionHeader,
  ScrollReveal,
  useInViewOnce,
} from "./RecapMotion";
import { formatPct } from "./recapUtils";

export interface RecapContentMixSectionProps {
  items: RecapContentMixItem[];
  totalStreams: number;
}

type MixFilter = "all" | "category" | "tag";

export function RecapContentMixSection({
  items,
  totalStreams,
}: RecapContentMixSectionProps) {
  const [filter, setFilter] = useState<MixFilter>("all");
  const { ref: listRef, visible } = useInViewOnce<HTMLDivElement>({
    threshold: 0.12,
  });

  const filtered = useMemo(() => {
    const base =
      filter === "all" ? items : items.filter((item) => item.kind === filter);
    return [...base].sort((a, b) => b.streamCount - a.streamCount);
  }, [items, filter]);

  const maxCount = useMemo(
    () => Math.max(1, ...filtered.map((item) => item.streamCount)),
    [filtered],
  );

  if (items.length === 0) return null;

  const hasBothKinds =
    items.some((i) => i.kind === "category") &&
    items.some((i) => i.kind === "tag");

  return (
    <section id="recap-mix" className="scroll-mt-20 space-y-5">
      <ScrollReveal>
        <RecapSectionHeader
          index="02"
          eyebrow="Content & Themes"
          title="年度内容与主题分布"
          subtitle="统计全年直播涵盖的作品形态与常见主题标签，了解这一年的频道重心。"
          action={
            hasBothKinds ? (
              <div
                role="tablist"
                aria-label="筛选内容维度"
                className="inline-flex items-center rounded-control border border-line bg-surface p-0.5 text-xs"
              >
                {(
                  [
                    { key: "all", label: "全部" },
                    { key: "category", label: "作品类型" },
                    { key: "tag", label: "直播主题" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={filter === opt.key}
                    onClick={() => setFilter(opt.key)}
                    className={cn(
                      "rounded-control px-2.5 py-1 transition-colors cursor-pointer",
                      filter === opt.key
                        ? "bg-accent-soft text-accent-soft-text font-medium"
                        : "text-ink-secondary hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />
      </ScrollReveal>

      <ScrollReveal delayMs={60}>
        <div
          ref={listRef}
          className="rounded-card border border-line bg-surface p-5 sm:p-6 shadow-card"
        >
          <div className="space-y-3.5">
            {filtered.map((item, idx) => {
              const widthPct = Math.max(3, (item.streamCount / maxCount) * 100);
              const isCategory = item.kind === "category";
              const barStyle = {
                width: `${widthPct}%`,
                "--recap-bar-delay": `${Math.min(idx * 45, 420)}ms`,
              } as CSSProperties;

              return (
                <div key={`${item.kind}:${item.key}`} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs sm:text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-ink-muted w-5 tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="font-medium text-ink truncate">
                        {item.label}
                      </span>
                      <Badge
                        variant={isCategory ? "accent" : "default"}
                        className="shrink-0"
                      >
                        {isCategory ? "作品类型" : "直播主题"}
                      </Badge>
                    </div>

                    <div className="flex items-baseline gap-2 shrink-0 tabular-nums">
                      <span className="font-semibold text-ink">
                        {item.streamCount} 场
                      </span>
                      <span className="text-xs text-ink-muted w-11 text-right">
                        {formatPct(item.sharePct)}
                      </span>
                    </div>
                  </div>

                  {/* 横向动态进度条 */}
                  <div className="h-2 w-full overflow-hidden rounded-pill bg-surface-muted">
                    <div
                      data-visible={visible ? "true" : "false"}
                      style={barStyle}
                      className={cn(
                        "recap-hbar-fill h-full rounded-pill",
                        isCategory ? "bg-accent" : "bg-ink-secondary/65",
                      )}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 pt-3.5 border-t border-line flex items-start gap-2 text-[11px] text-ink-muted">
            <Layers className="size-3.5 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
            <span>
              注：单场直播同时包含多项作品或主题时分别计入（统计基数共{" "}
              <span className="tabular-nums font-medium text-ink-secondary">
                {totalStreams}
              </span>{" "}
              场），因此各项目占比之和可能超过 100%。
            </span>
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
}
