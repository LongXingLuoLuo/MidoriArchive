import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import type {
  RecapContentMixItem,
  RecapMonthlyItem,
  RecapWorkItem,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";
import {
  ScrollReveal,
  useInViewOnce,
} from "./RecapMotion";
import { formatPct } from "./recapUtils";

export interface RecapContentMixSectionProps {
  items: RecapContentMixItem[];
  totalStreams: number;
  works?: RecapWorkItem[];
  monthly?: RecapMonthlyItem[];
  onOpenWork?: (workId: string, list: RecapWorkItem[]) => void;
}

const MAX_PRIMARY_SLICES = 5;
const MAX_POSTER_WORKS = 8;
const MAX_OTHER_PREVIEW = 6;
const SVG_SIZE = 220;
const CX = SVG_SIZE / 2;
const CY = SVG_SIZE / 2;
const OUTER_R = 96;
const INNER_R = 64;
const PAD_ANGLE = 0.032;
const CORNER_R = 4;
const PULL_OFFSET = 4.5;
const START_ANGLE = -Math.PI / 2;

function resolveMixColorVar(index: number): string {
  if (index < 0) return "var(--recap-mix-other)";
  return `var(--recap-mix-${index % MAX_PRIMARY_SLICES})`;
}

interface PieSliceDatum {
  id: string;
  label: string;
  streamCount: number;
  piePct: number;
  colorVar: string;
  rank: number;
  isOther: boolean;
  sourceItem: RecapContentMixItem | null;
  otherItems: RecapContentMixItem[];
  startAngle: number;
  endAngle: number;
  tx: number;
  ty: number;
  pathD: string | null;
}

function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angle: number,
): [number, number] {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

function describeRoundedDonutSlice(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  rawStartAngle: number,
  rawEndAngle: number,
  padAngle: number,
  cornerR: number,
): string {
  const rawSpan = rawEndAngle - rawStartAngle;
  const halfPad = Math.min(padAngle / 2, rawSpan * 0.25);
  const a0 = rawStartAngle + halfPad;
  const a1 = rawEndAngle - halfPad;
  const span = a1 - a0;
  const thickness = outerR - innerR;

  const rOut = Math.min(cornerR, thickness / 2, span * outerR * 0.45);
  const rIn = Math.min(cornerR, thickness / 2, span * innerR * 0.45);
  const dOuter = rOut / outerR;
  const dInner = rIn / innerR;

  const [p1x, p1y] = polarToCartesian(cx, cy, outerR, a0 + dOuter);
  const [p2x, p2y] = polarToCartesian(cx, cy, outerR, a1 - dOuter);
  const [cOut1x, cOut1y] = polarToCartesian(cx, cy, outerR, a1);
  const [p3x, p3y] = polarToCartesian(cx, cy, outerR - rOut, a1);
  const [p4x, p4y] = polarToCartesian(cx, cy, innerR + rIn, a1);
  const [cIn1x, cIn1y] = polarToCartesian(cx, cy, innerR, a1);
  const [p5x, p5y] = polarToCartesian(cx, cy, innerR, a1 - dInner);
  const [p6x, p6y] = polarToCartesian(cx, cy, innerR, a0 + dInner);
  const [cIn0x, cIn0y] = polarToCartesian(cx, cy, innerR, a0);
  const [p7x, p7y] = polarToCartesian(cx, cy, innerR + rIn, a0);
  const [p8x, p8y] = polarToCartesian(cx, cy, outerR - rOut, a0);
  const [cOut0x, cOut0y] = polarToCartesian(cx, cy, outerR, a0);

  const largeArcOuter = span - 2 * dOuter > Math.PI ? 1 : 0;
  const largeArcInner = span - 2 * dInner > Math.PI ? 1 : 0;

  return [
    `M ${p1x.toFixed(3)} ${p1y.toFixed(3)}`,
    `A ${outerR} ${outerR} 0 ${largeArcOuter} 1 ${p2x.toFixed(3)} ${p2y.toFixed(3)}`,
    `Q ${cOut1x.toFixed(3)} ${cOut1y.toFixed(3)} ${p3x.toFixed(3)} ${p3y.toFixed(3)}`,
    `L ${p4x.toFixed(3)} ${p4y.toFixed(3)}`,
    `Q ${cIn1x.toFixed(3)} ${cIn1y.toFixed(3)} ${p5x.toFixed(3)} ${p5y.toFixed(3)}`,
    `A ${innerR} ${innerR} 0 ${largeArcInner} 0 ${p6x.toFixed(3)} ${p6y.toFixed(3)}`,
    `Q ${cIn0x.toFixed(3)} ${cIn0y.toFixed(3)} ${p7x.toFixed(3)} ${p7y.toFixed(3)}`,
    `L ${p8x.toFixed(3)} ${p8y.toFixed(3)}`,
    `Q ${cOut0x.toFixed(3)} ${cOut0y.toFixed(3)} ${p1x.toFixed(3)} ${p1y.toFixed(3)}`,
    "Z",
  ].join(" ");
}

export function RecapContentMixSection({
  items,
  totalStreams,
  works = [],
  monthly = [],
  onOpenWork,
}: RecapContentMixSectionProps) {
  const { ref: cardRef, visible } = useInViewOnce<HTMLDivElement>({
    threshold: 0.12,
  });

  // 卡片内留驻的悬停浮动焦点：null 表示默认总结态；悬停扇区/胶囊切换并留驻，离开整张卡片时复原
  const [activeSliceId, setActiveSliceId] = useState<string | null>(null);
  const [hoveredWorkId, setHoveredWorkId] = useState<string | null>(null);

  // 年份或数据切换时恢复默认总结态
  useEffect(() => {
    setActiveSliceId(null);
    setHoveredWorkId(null);
  }, [items]);

  // 切换焦点扇区时清理海报悬停态，避免残留偏移
  useEffect(() => {
    setHoveredWorkId(null);
  }, [activeSliceId]);

  const { slices, totalMentions } = useMemo(() => {
    const validSorted = items
      .filter(
        (item) =>
          typeof item.streamCount === "number" &&
          Number.isFinite(item.streamCount) &&
          item.streamCount > 0,
      )
      .sort((a, b) => b.streamCount - a.streamCount);

    if (validSorted.length === 0) {
      return { slices: [] as PieSliceDatum[], totalMentions: 0 };
    }

    const primaryItems = validSorted.slice(0, MAX_PRIMARY_SLICES);
    const tailItems = validSorted.slice(MAX_PRIMARY_SLICES);

    const rawSlices: Array<{
      id: string;
      label: string;
      streamCount: number;
      colorVar: string;
      rank: number;
      isOther: boolean;
      sourceItem: RecapContentMixItem | null;
      otherItems: RecapContentMixItem[];
    }> = primaryItems.map((item, idx) => ({
      id: `${item.kind}:${item.key}`,
      label: item.label,
      streamCount: item.streamCount,
      colorVar: resolveMixColorVar(idx),
      rank: idx,
      isOther: false,
      sourceItem: item,
      otherItems: [],
    }));

    if (tailItems.length > 0) {
      const tailSum = tailItems.reduce((sum, item) => sum + item.streamCount, 0);
      if (tailSum > 0) {
        rawSlices.push({
          id: "__other__",
          label: "其他",
          streamCount: tailSum,
          colorVar: resolveMixColorVar(-1),
          rank: rawSlices.length,
          isOther: true,
          sourceItem: null,
          otherItems: tailItems,
        });
      }
    }

    const sumMentions = rawSlices.reduce((sum, s) => sum + s.streamCount, 0);
    if (sumMentions <= 0) {
      return { slices: [] as PieSliceDatum[], totalMentions: 0 };
    }

    const isSingle = rawSlices.length === 1;
    let cursor = START_ANGLE;

    const computed: PieSliceDatum[] = rawSlices.map((raw, idx) => {
      const fraction = raw.streamCount / sumMentions;
      const startAngle = cursor;
      const endAngle =
        idx === rawSlices.length - 1
          ? START_ANGLE + Math.PI * 2
          : cursor + fraction * Math.PI * 2;
      cursor = endAngle;

      const midAngle = (startAngle + endAngle) / 2;
      const tx = isSingle
        ? 0
        : Number((Math.cos(midAngle) * PULL_OFFSET).toFixed(2));
      const ty = isSingle
        ? 0
        : Number((Math.sin(midAngle) * PULL_OFFSET).toFixed(2));

      return {
        ...raw,
        piePct: fraction * 100,
        startAngle,
        endAngle,
        tx,
        ty,
        pathD: isSingle
          ? null
          : describeRoundedDonutSlice(
              CX,
              CY,
              INNER_R,
              OUTER_R,
              startAngle,
              endAngle,
              PAD_ANGLE,
              CORNER_R,
            ),
      };
    });

    return { slices: computed, totalMentions: sumMentions };
  }, [items]);

  if (slices.length === 0 || totalMentions <= 0) return null;

  const activeSlice =
    activeSliceId !== null
      ? slices.find((slice) => slice.id === activeSliceId) ?? null
      : null;

  const primarySlices = slices.filter((slice) => !slice.isOther);

  const toggleSlice = (id: string) => {
    setActiveSliceId((prev) => (prev === id ? null : id));
  };

  const handleSliceKeyDown = (
    event: KeyboardEvent<SVGElement>,
    id: string,
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleSlice(id);
    } else if (event.key === "Escape") {
      setActiveSliceId(null);
    }
  };

  const renderColorDot = (slice: PieSliceDatum, extraClass?: string) => (
    <span
      aria-hidden="true"
      className={cn(
        "rounded-full shrink-0",
        slice.isOther && "ring-1 ring-inset ring-ink-muted/45",
        extraClass,
      )}
      style={{ backgroundColor: slice.colorVar }}
    />
  );

  const renderOverviewSummary = () => {
    const otherSlice = slices.find((slice) => slice.isOther);
    const extraSpecialItems = (otherSlice?.otherItems ?? []).filter(
      (item) =>
        item.streamCount > 0 &&
        (item.label.includes("歌回") || item.label.includes("梦境之花")),
    );

    const summaryEntries: Array<{
      id: string;
      label: string;
      streamCount: number;
      sourceItem: RecapContentMixItem | null;
    }> = [
      ...primarySlices.slice(0, 5).map((slice) => ({
        id: slice.id,
        label: slice.label,
        streamCount: slice.streamCount,
        sourceItem: slice.sourceItem,
      })),
      ...extraSpecialItems.map((item) => ({
        id: `extra:${item.kind}:${item.key}`,
        label: item.label,
        streamCount: item.streamCount,
        sourceItem: item,
      })),
    ];

    if (summaryEntries.length === 0) return null;

    const phrases = summaryEntries.map((entry) => {
      const source = entry.sourceItem;
      const categoryKey =
        source?.kind === "category"
          ? source.key.replace(/^category:/, "")
          : null;
      const categoryCount = categoryKey
        ? works.filter((w) => w.category === categoryKey).length
        : 0;

      if (categoryKey && categoryCount > 0) {
        const meta: Record<string, { verb: string; unit: string }> = {
          game: { verb: "玩了", unit: "款" },
          series: { verb: "追了", unit: "部" },
          anime: { verb: "看了", unit: "部" },
          movie: { verb: "看了", unit: "部" },
          video_series: { verb: "刷了", unit: "个" },
          other: { verb: "体验了", unit: "部" },
        };
        const { verb, unit } = meta[categoryKey] ?? {
          verb: "看了",
          unit: "部",
        };
        return {
          id: entry.id,
          verb,
          count: categoryCount,
          unit,
          label: entry.label,
        };
      }

      if (entry.label.includes("梦境之花")) {
        return {
          id: entry.id,
          verb: "看过",
          count: entry.streamCount,
          unit: "场",
          label: `${entry.label}投稿`,
        };
      }

      if (entry.label.includes("歌回") || entry.label.includes("歌")) {
        return {
          id: entry.id,
          verb: "举办过",
          count: entry.streamCount,
          unit: "场",
          label: entry.label,
        };
      }

      const verb = entry.label.includes("杂谈") ? "聊了" : "有";
      return {
        id: entry.id,
        verb,
        count: entry.streamCount,
        unit: "场",
        label: entry.label,
      };
    });

    return (
      <>
        这一年，
        {phrases.map((item, idx) => {
          const isLast = idx === phrases.length - 1;
          let prefix = "";
          if (idx > 0) {
            if (isLast) {
              prefix = "，还";
            } else if (idx === 1) {
              prefix = "，";
            } else {
              prefix = "、";
            }
          }

          return (
            <span key={item.id}>
              {prefix}
              {item.verb}
              <span className="mx-0.5 font-semibold text-ink tabular-nums">
                {item.count}
              </span>
              <span className="font-semibold text-ink">{item.unit}</span>
              {item.label}
            </span>
          );
        })}
        。
      </>
    );
  };

  const renderFocusDetails = (slice: PieSliceDatum) => {
    // 情况 3：「其他」合并扇区 — 单列粗横向条（复用原每周节奏风格）
    if (slice.isOther) {
      const visibleItems = slice.otherItems.slice(0, MAX_OTHER_PREVIEW);
      const restItems = slice.otherItems.slice(MAX_OTHER_PREVIEW);
      const maxOtherCount = Math.max(
        1,
        ...visibleItems.map((item) => item.streamCount),
      );
      const restNames = restItems
        .slice(0, 6)
        .map((item) => item.label)
        .join("、");

      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>其余内容分布</span>
            <span className="tabular-nums">
              共 {slice.otherItems.length} 项
            </span>
          </div>

          <div className="space-y-2.5">
            {visibleItems.map((item, idx) => {
              const isLead = idx === 0;
              const widthPct = Math.max(
                6,
                Math.round((item.streamCount / maxOtherCount) * 100),
              );

              return (
                <div
                  key={`${item.kind}:${item.key}`}
                  className="grid grid-cols-[72px_1fr_44px] items-center gap-3 text-xs"
                >
                  <span
                    className={cn(
                      "font-medium truncate",
                      isLead ? "text-ink" : "text-ink-secondary",
                    )}
                    title={item.label}
                  >
                    {item.label}
                  </span>

                  <div className="h-2.5 overflow-hidden rounded-pill bg-surface-muted">
                    <div
                      className="h-full rounded-pill transition-[width] duration-300"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: isLead
                          ? "var(--recap-mix-0)"
                          : "var(--recap-mix-other)",
                      }}
                    />
                  </div>

                  <span className="text-right text-ink-secondary tabular-nums">
                    {item.streamCount} 场
                  </span>
                </div>
              );
            })}
          </div>

          {restItems.length > 0 && (
            <p className="text-[11px] text-ink-muted leading-relaxed">
              另有 {restNames}
              {restItems.length > 6 ? ` 等 ${restItems.length} 项` : ""}
            </p>
          )}
        </div>
      );
    }

    const source = slice.sourceItem;

    // 情况 1：匹配到对应分类的代表作品（最多 8 部纯海报层叠抽卡 + 点击唤起年度作品档案弹窗）
    if (source?.kind === "category" && works.length > 0) {
      const categoryKey = source.key.replace(/^category:/, "");
      const categoryWorks = works
        .filter((work) => work.category === categoryKey)
        .sort((a, b) => {
          if (b.estimatedDurationSec !== a.estimatedDurationSec) {
            return b.estimatedDurationSec - a.estimatedDurationSec;
          }
          return b.streamCount - a.streamCount;
        });

      if (categoryWorks.length > 0) {
        const featured = categoryWorks.slice(0, MAX_POSTER_WORKS);
        const isStacked = featured.length >= 3;
        const overlapMarginClass =
          featured.length >= 6 ? "sm:-ml-8" : "sm:-ml-7";
        const hoveredIdx =
          hoveredWorkId !== null
            ? featured.findIndex((work) => work.id === hoveredWorkId)
            : -1;

        return (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
              <span>代表作品</span>
              <span className="tabular-nums">共 {categoryWorks.length} 部</span>
            </div>

            <div
              className={cn(
                "flex items-end pt-3.5 pb-1.5 px-1 overflow-x-auto ui-scrollbar-none sm:overflow-visible",
                isStacked ? "gap-2.5 sm:gap-0" : "gap-2.5",
              )}
            >
              {featured.map((work, idx) => {
                const isHovered = hoveredIdx === idx;
                const restRot = isStacked ? (idx % 2 === 0 ? -1 : 1) : 0;

                let tx = 0;
                let ty = 0;
                let rot = restRot;
                let scale = 1;

                if (isHovered) {
                  ty = isStacked ? -10 : -5;
                  rot = 0;
                  scale = isStacked ? 1.06 : 1.03;
                } else if (isStacked && hoveredIdx !== -1) {
                  tx = idx < hoveredIdx ? -6 : 16;
                }

                const cardStyle = {
                  "--poster-tx": `${tx}px`,
                  "--poster-ty": `${ty}px`,
                  "--poster-rot": `${rot}deg`,
                  "--poster-scale": String(scale),
                  zIndex: isHovered ? 30 : idx + 1,
                } as CSSProperties;

                return (
                  <button
                    key={work.id}
                    type="button"
                    aria-label={`查看《${work.title}》年度作品档案，共 ${work.streamCount} 场`}
                    onMouseEnter={() => setHoveredWorkId(work.id)}
                    onMouseLeave={() =>
                      setHoveredWorkId((prev) =>
                        prev === work.id ? null : prev,
                      )
                    }
                    onFocus={() => setHoveredWorkId(work.id)}
                    onBlur={() =>
                      setHoveredWorkId((prev) =>
                        prev === work.id ? null : prev,
                      )
                    }
                    onClick={() => onOpenWork?.(work.id, categoryWorks)}
                    style={cardStyle}
                    className={cn(
                      "recap-mix-poster relative shrink-0 w-[84px] sm:w-[96px] aspect-[3/4] rounded-control overflow-hidden bg-surface-muted ring-2 ring-surface cursor-pointer text-left",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      isStacked && idx > 0 && overlapMarginClass,
                      isHovered ? "shadow-xl" : "shadow-md",
                    )}
                  >
                    <CoverMedia
                      coverUrl={work.coverUrl}
                      posterUrl={work.posterUrl}
                      orientation="portrait"
                      title={work.title}
                      sizePreset="thumb"
                      framed={false}
                      className="w-full h-full"
                    />

                    {/* 仅悬停/聚焦时显露作品名与场次的柔和渐变遮罩 */}
                    <div
                      className={cn(
                        "pointer-events-none absolute inset-x-0 bottom-0 px-2 pb-1.5 pt-6 bg-gradient-to-t from-black/80 via-black/35 to-transparent transition-opacity duration-200",
                        isHovered ? "opacity-100" : "opacity-0",
                      )}
                    >
                      <div className="text-[11px] font-medium text-white line-clamp-2 leading-tight">
                        {work.title}
                      </div>
                      <div className="mt-0.5 text-[10px] text-white/80 tabular-nums">
                        {work.streamCount} 场
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      }
    }

    // 情况 2：无作品项（主题标签及兜底分类）— 1～12 月迷你竖向柱状图
    const hasExactMonthly =
      Array.isArray(source?.monthlyCounts) &&
      source.monthlyCounts.length === 12;

    const monthlyCounts = hasExactMonthly
      ? source.monthlyCounts!.map((n) =>
          typeof n === "number" && Number.isFinite(n) && n > 0
            ? Math.round(n)
            : 0,
        )
      : Array.from({ length: 12 }, (_, idx) => {
          const monthItem = monthly.find((m) => m.month === idx + 1);
          return monthItem?.topTags.includes(slice.label) ? 1 : 0;
        });

    const maxMonthCount = Math.max(...monthlyCounts, 0);
    const peakMonthIdx =
      hasExactMonthly && maxMonthCount > 0
        ? monthlyCounts.findIndex((count) => count === maxMonthCount)
        : -1;

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
          <span>全年各月分布</span>
          {peakMonthIdx !== -1 && (
            <span className="tabular-nums">
              最高 {peakMonthIdx + 1} 月 · {maxMonthCount} 场
            </span>
          )}
        </div>

        <div
          role="img"
          aria-label={`${slice.label}全年 1 至 12 月场次分布`}
          className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end"
        >
          {monthlyCounts.map((count, idx) => {
            const month = idx + 1;
            const hasValue = count > 0 && maxMonthCount > 0;
            const barHeightPx = hasValue
              ? Math.max(8, Math.round((count / maxMonthCount) * 100))
              : 0;

            return (
              <div
                key={month}
                className="flex flex-col items-center min-w-0"
                title={
                  hasExactMonthly
                    ? `${month} 月：${count} 场`
                    : `${month} 月`
                }
              >
                <div className="h-[124px] w-full flex flex-col items-center justify-end gap-1">
                  {hasExactMonthly && count > 0 && (
                    <span className="text-[10px] leading-none tabular-nums text-ink-secondary">
                      {count}
                    </span>
                  )}
                  {hasValue ? (
                    <div
                      className="w-full max-w-[26px] rounded-t-sm transition-[height] duration-300"
                      style={{
                        height: `${barHeightPx}px`,
                        backgroundColor: slice.colorVar,
                      }}
                    />
                  ) : (
                    <div className="w-full max-w-[26px] h-[2px] rounded-full bg-line/70" />
                  )}
                </div>

                <span
                  className={cn(
                    "mt-1.5 text-[10px] leading-none tabular-nums whitespace-nowrap",
                    hasValue ? "text-ink-secondary" : "text-ink-muted/60",
                  )}
                >
                  {month}月
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section id="recap-mix" className="scroll-mt-20 space-y-4">
      <ScrollReveal>
        <h2 className="flex items-center gap-2 text-xs font-medium tracking-wide text-accent">
          <span className="font-mono tabular-nums">02</span>
          <span className="h-px w-4 bg-line-accent" aria-hidden="true" />
          <span>年度内容分布</span>
        </h2>
      </ScrollReveal>

      <ScrollReveal delayMs={60}>
        <div
          ref={cardRef}
          onMouseLeave={() => {
            setActiveSliceId(null);
            setHoveredWorkId(null);
          }}
          className="pt-1 sm:pt-2"
        >
          {/* 上半主视觉区：左图右内容焦点 */}
          <div className="grid grid-cols-1 md:grid-cols-[232px_1fr] gap-6 md:gap-9 items-center">
            {/* 左侧：轻圆角分段圆环图 + 中心焦点数字 */}
            <div className="flex items-center justify-center shrink-0">
              <div className="relative w-[204px] h-[204px] sm:w-[216px] sm:h-[216px]">
                <svg
                  viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
                  role="img"
                  aria-label="年度内容与主题分布圆环图"
                  data-visible={visible ? "true" : "false"}
                  className="recap-pie-svg w-full h-full overflow-visible select-none"
                >
                  {slices.map((slice) => {
                    const isActive = activeSliceId === slice.id;
                    const isDimmed = activeSliceId !== null && !isActive;
                    const sliceStyle = {
                      "--pie-tx": `${slice.tx}px`,
                      "--pie-ty": `${slice.ty}px`,
                    } as CSSProperties;

                    const commonProps = {
                      role: "button" as const,
                      tabIndex: 0,
                      "aria-label": `${slice.label}，${slice.streamCount} 场，占比 ${formatPct(slice.piePct)}`,
                      "aria-pressed": isActive,
                      "data-highlighted": isActive ? "true" : "false",
                      "data-dimmed": isDimmed ? "true" : "false",
                      style: sliceStyle,
                      className: "recap-pie-slice cursor-pointer",
                      onMouseEnter: () => setActiveSliceId(slice.id),
                      onFocus: () => setActiveSliceId(slice.id),
                      onClick: () => toggleSlice(slice.id),
                      onKeyDown: (e: KeyboardEvent<SVGElement>) =>
                        handleSliceKeyDown(e, slice.id),
                    };

                    if (slice.pathD === null) {
                      return (
                        <circle
                          key={slice.id}
                          cx={CX}
                          cy={CY}
                          r={(OUTER_R + INNER_R) / 2}
                          fill="none"
                          stroke={slice.colorVar}
                          strokeWidth={OUTER_R - INNER_R}
                          {...commonProps}
                        />
                      );
                    }

                    return (
                      <path
                        key={slice.id}
                        d={slice.pathD}
                        fill={slice.colorVar}
                        {...commonProps}
                      />
                    );
                  })}
                </svg>

                {/* 圆环中心焦点数字 */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-5">
                  {activeSlice ? (
                    <div
                      key={activeSlice.id}
                      className="recap-center-fade flex flex-col items-center justify-center"
                    >
                      <span className="text-xl sm:text-2xl font-semibold tracking-tight text-ink tabular-nums leading-none">
                        {formatPct(activeSlice.piePct)}
                      </span>
                      <span className="text-xs text-ink-secondary mt-1 max-w-[104px] truncate">
                        {activeSlice.label}
                      </span>
                      <span className="text-[11px] text-ink-muted tabular-nums mt-0.5 leading-none">
                        {activeSlice.streamCount} 场
                      </span>
                    </div>
                  ) : (
                    <div
                      key="total"
                      className="recap-center-fade flex flex-col items-center justify-center"
                    >
                      <span className="text-2xl sm:text-[28px] font-semibold tracking-tight text-ink tabular-nums leading-none">
                        {totalStreams}
                      </span>
                      <span className="text-[11px] text-ink-muted mt-1">
                        场直播
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 右侧：固定最小高度防跳动，垂直居中展示默认总结或卡片内留驻的焦点内容 */}
            <div className="min-w-0 md:min-h-[244px] flex flex-col justify-center">
              {activeSlice ? (
                <div key={activeSlice.id} className="recap-story-fade">
                  {renderFocusDetails(activeSlice)}
                </div>
              ) : (
                <div key="overview" className="recap-story-fade">
                  <p className="text-xl sm:text-2xl leading-relaxed font-medium text-ink">
                    {renderOverviewSummary()}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 底部通栏色标图例条（默认无框融入画布，悬停/激活轻高亮） */}
          <div className="mt-5 sm:mt-6">
            <div
              role="list"
              aria-label="内容与主题分布色标"
              className="flex flex-wrap items-center justify-center md:justify-start gap-1.5 sm:gap-2"
            >
              {slices.map((slice) => {
                const isActive = activeSliceId === slice.id;

                return (
                  <button
                    key={slice.id}
                    type="button"
                    role="listitem"
                    aria-pressed={isActive}
                    onMouseEnter={() => setActiveSliceId(slice.id)}
                    onFocus={() => setActiveSliceId(slice.id)}
                    onClick={() => toggleSlice(slice.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-medium transition-colors duration-150 cursor-pointer",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                      isActive
                        ? "border-accent/45 bg-accent-soft/75 text-ink"
                        : "border-transparent bg-transparent text-ink hover:border-line/70 hover:bg-surface/70",
                    )}
                  >
                    {renderColorDot(
                      slice,
                      cn(
                        "size-2 transition-transform duration-150",
                        isActive && "scale-125",
                      ),
                    )}
                    <span>{slice.label}</span>
                    <span className="text-ink-secondary tabular-nums">
                      {formatPct(slice.piePct)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
}
