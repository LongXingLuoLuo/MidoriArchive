import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ArrowUp, Check, ChevronLeft, ChevronRight, Share2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

/** 检测用户是否开启系统级“减弱动态效果” */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

/** 元素首次进入视口时变为 true（若启用 reduced-motion 则立即可见） */
export function useInViewOnce<T extends HTMLElement = HTMLDivElement>(
  options?: { rootMargin?: string; threshold?: number; resetKey?: string | number },
) {
  const ref = useRef<T | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [visible, setVisible] = useState<boolean>(() => reducedMotion);

  const rootMargin = options?.rootMargin ?? "0px 0px -48px 0px";
  const threshold = options?.threshold ?? 0.08;
  const resetKey = options?.resetKey;

  useEffect(() => {
    if (reducedMotion) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    // 已经处于视口内的元素直接显现，避免年份切换后闪烁消失
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin, threshold },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion, rootMargin, threshold, resetKey]);

  return { ref, visible };
}

export interface ScrollRevealProps {
  children: ReactNode;
  delayMs?: number;
  className?: string;
  as?: "div" | "section" | "article";
  id?: string;
}

/** 滚动渐入揭示容器 */
export function ScrollReveal({
  children,
  delayMs = 0,
  className,
  as = "div",
  id,
}: ScrollRevealProps) {
  const { ref, visible } = useInViewOnce<HTMLDivElement>();
  const style = delayMs > 0
    ? ({ "--recap-delay": `${delayMs}ms` } as CSSProperties)
    : undefined;

  const Tag = as;

  return (
    <Tag
      ref={ref as never}
      id={id}
      data-visible={visible ? "true" : "false"}
      style={style}
      className={cn("recap-reveal", className)}
    >
      {children}
    </Tag>
  );
}

export interface CountUpProps {
  value: number;
  decimals?: number;
  durationMs?: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}

/** 数字平滑递增动效（进入视口或数值变化时触发，使用 rAF + cubic ease-out） */
export function CountUp({
  value,
  decimals = 0,
  durationMs = 760,
  suffix = "",
  prefix = "",
  className,
}: CountUpProps) {
  const reducedMotion = usePrefersReducedMotion();
  const { ref, visible } = useInViewOnce<HTMLSpanElement>({
    rootMargin: "0px 0px -20px 0px",
    threshold: 0.05,
  });
  const [displayValue, setDisplayValue] = useState<number>(() =>
    reducedMotion ? value : 0,
  );
  const previousRef = useRef<number>(0);

  useEffect(() => {
    if (!Number.isFinite(value)) {
      setDisplayValue(0);
      previousRef.current = 0;
      return;
    }

    if (reducedMotion || !visible) {
      if (reducedMotion) {
        setDisplayValue(value);
        previousRef.current = value;
      }
      return;
    }

    const from = previousRef.current;
    const to = value;
    if (Math.abs(to - from) < 0.0001) {
      setDisplayValue(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      // cubic ease-out
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = from + (to - from) * eased;
      setDisplayValue(current);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        previousRef.current = to;
        setDisplayValue(to);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      previousRef.current = to;
    };
  }, [value, durationMs, reducedMotion, visible]);

  const formatted =
    decimals > 0
      ? displayValue.toLocaleString("zh-CN", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })
      : Math.round(displayValue).toLocaleString("zh-CN");

  return (
    <span ref={ref} className={cn("tabular-nums", className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/** 视口顶部 2px 极细阅读进度条 */
export function ReadingProgressBar() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / scrollable));
      setProgress(ratio);
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(update);
      }
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div className="recap-progress-track" aria-hidden="true">
      <div
        className="recap-progress-bar"
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}

export interface RecapSectionAnchor {
  id: string;
  index: string;
  label: string;
}

export interface RecapSectionNavProps {
  sections: readonly RecapSectionAnchor[];
  year?: number;
  availableYears?: number[];
  switching?: boolean;
  onSelectYear?: (year: number) => void;
  onOpenShare?: () => void;
}

/** 桌面端右侧浮动章节快跳导航（顶部集成单行年份步进下拉 + 自动追踪当前视口所在章节） */
export function RecapSectionNav({
  sections,
  year,
  availableYears,
  switching = false,
  onSelectYear,
  onOpenShare,
}: RecapSectionNavProps) {
  const [activeId, setActiveId] = useState<string>(sections[0]?.id ?? "");

  const yearOptionsDesc = useMemo(() => {
    if (year === undefined) return [];
    const merged = new Set<number>(availableYears ?? []);
    merged.add(year);
    return Array.from(merged).sort((a, b) => b - a);
  }, [availableYears, year]);

  const { prevYear, nextYear } = useMemo(() => {
    if (year === undefined || yearOptionsDesc.length <= 1) {
      return { prevYear: null, nextYear: null };
    }
    const asc = [...yearOptionsDesc].sort((a, b) => a - b);
    const idx = asc.indexOf(year);
    return {
      prevYear: idx > 0 ? asc[idx - 1]! : null,
      nextYear: idx >= 0 && idx < asc.length - 1 ? asc[idx + 1]! : null,
    };
  }, [yearOptionsDesc, year]);

  useEffect(() => {
    if (sections.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const elements = sections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (intersecting[0]?.target.id) {
          setActiveId(intersecting[0].target.id);
        }
      },
      { rootMargin: "-20% 0px -62% 0px", threshold: 0 },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [sections]);

  const scrollTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveId(id);
  };

  const showYearControl =
    year !== undefined && Boolean(onSelectYear) && yearOptionsDesc.length > 0;

  if (!showYearControl && sections.length === 0 && !onOpenShare) return null;

  return (
    <nav
      aria-label="年度报告导航"
      className="hidden min-[1360px]:flex fixed right-5 top-1/2 -translate-y-1/2 z-30 flex-col gap-1 recap-glass-bar rounded-card p-1.5 shadow-card"
    >
      {showYearControl && year !== undefined && onSelectYear && (
        <div
          className={cn(
            "flex items-center justify-between gap-0.5",
            sections.length > 0 && "pb-1.5 mb-0.5 border-b border-line",
          )}
        >
          <button
            type="button"
            disabled={prevYear === null || switching}
            onClick={() => prevYear !== null && onSelectYear(prevYear)}
            aria-label={
              prevYear !== null ? `切换到 ${prevYear} 年` : "没有更早的年份"
            }
            className={cn(
              "inline-flex size-6 items-center justify-center rounded-control text-ink-secondary transition-colors duration-150",
              "hover:bg-surface-muted/70 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              "disabled:opacity-30 disabled:pointer-events-none cursor-pointer",
            )}
          >
            <ChevronLeft className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
          </button>

          {yearOptionsDesc.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={switching}
                  aria-label={`当前 ${year} 年，点击选择其他年份`}
                  className={cn(
                    "inline-flex h-6 min-w-[3.25rem] items-center justify-center rounded-control px-1.5",
                    "font-mono text-xs font-semibold tabular-nums text-ink transition-colors duration-150",
                    "hover:bg-surface-muted/70 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    "data-[state=open]:bg-accent-soft data-[state=open]:text-accent-soft-text cursor-pointer",
                  )}
                >
                  {year}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="left"
                align="start"
                sideOffset={10}
                className="min-w-[6.75rem]"
              >
                {yearOptionsDesc.map((y) => {
                  const active = y === year;
                  return (
                    <DropdownMenuItem
                      key={y}
                      onSelect={() => {
                        if (!active) onSelectYear(y);
                      }}
                      className={cn(
                        "justify-between font-mono text-xs tabular-nums",
                        active && "bg-accent-soft/70 text-accent-soft-text font-medium",
                      )}
                    >
                      <span>{y} 年</span>
                      {active && (
                        <Check
                          className="size-3.5 text-accent"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="inline-flex h-6 min-w-[3.25rem] items-center justify-center px-1.5 font-mono text-xs font-semibold tabular-nums text-ink">
              {year}
            </span>
          )}

          <button
            type="button"
            disabled={nextYear === null || switching}
            onClick={() => nextYear !== null && onSelectYear(nextYear)}
            aria-label={
              nextYear !== null ? `切换到 ${nextYear} 年` : "没有更新的年份"
            }
            className={cn(
              "inline-flex size-6 items-center justify-center rounded-control text-ink-secondary transition-colors duration-150",
              "hover:bg-surface-muted/70 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              "disabled:opacity-30 disabled:pointer-events-none cursor-pointer",
            )}
          >
            <ChevronRight className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      )}

      {sections.map((section) => {
        const isActive = activeId === section.id;
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => scrollTo(section.id)}
            className={cn(
              "group flex items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs transition-colors duration-150 cursor-pointer",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              isActive
                ? "bg-accent-soft text-accent-soft-text font-medium"
                : "text-ink-muted hover:text-ink hover:bg-surface-muted/60",
            )}
          >
            <span
              className={cn(
                "font-mono text-[10px] tabular-nums transition-colors",
                isActive ? "text-accent" : "text-ink-muted/70 group-hover:text-ink-secondary",
              )}
            >
              {section.index}
            </span>
            <span className="whitespace-nowrap">{section.label}</span>
          </button>
        );
      })}

      <div
        className={cn(
          "flex flex-col gap-0.5",
          (showYearControl || sections.length > 0) &&
            "pt-1.5 mt-0.5 border-t border-line",
        )}
      >
        {onOpenShare && (
          <button
            type="button"
            disabled={switching}
            onClick={onOpenShare}
            aria-label="分享年度报告"
            className={cn(
              "flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs transition-colors duration-150 cursor-pointer",
              "text-ink-secondary hover:text-accent hover:bg-accent-soft/60",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              "disabled:opacity-40 disabled:pointer-events-none",
            )}
          >
            <Share2
              className="size-3.5 shrink-0"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span className="whitespace-nowrap">分享</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="回到顶部"
          className={cn(
            "flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-xs transition-colors duration-150 cursor-pointer",
            "text-ink-muted hover:text-ink hover:bg-surface-muted/60",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          )}
        >
          <ArrowUp
            className="size-3.5 shrink-0"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <span className="whitespace-nowrap">回到顶部</span>
        </button>
      </div>
    </nav>
  );
}

export interface RecapSectionHeaderProps {
  index: string;
  eyebrow: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

/** 杂志风统一章节标题头（编号 + 英文/分类眉标 + 主标题 + 可选右侧操作） */
export function RecapSectionHeader({
  index,
  eyebrow,
  title,
  subtitle,
  action,
}: RecapSectionHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-line">
      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-2 text-[11px] font-medium uppercase text-accent recap-eyebrow">
          <span className="font-mono">{index}</span>
          <span className="h-px w-4 bg-line-accent" aria-hidden="true" />
          <span>{eyebrow}</span>
        </div>
        <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
