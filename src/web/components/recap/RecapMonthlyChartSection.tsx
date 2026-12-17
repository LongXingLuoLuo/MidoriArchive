import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Flower2,
  MessageCircle,
  Mic,
  Radio,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import { Link } from "react-router";
import type {
  PublicRecapResponse,
  RecapMonthlyItem,
  RecapMonthlySegment,
  RecapMonthlyWorkEntry,
} from "@/shared/types";
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";
import {
  ScrollReveal,
  useInViewOnce,
} from "./RecapMotion";
import {
  formatCompactHours,
  formatPct,
  formatRecapDuration,
  getCategoryLabel,
  isOtherSegment,
  isTagSegment,
  isWorkSegment,
  RECAP_MONTH_LABELS,
  RECAP_MONTH_SHORT,
  resolveSlotColorVar,
  resolveTagSlotIndex,
  resolveTagSwatchStyle,
} from "./recapUtils";

export interface RecapMonthlyChartSectionProps {
  year: number;
  monthly: RecapMonthlyItem[];
  featuredWorksLegend: PublicRecapResponse["featuredWorksLegend"];
  featuredTagsLegend?: PublicRecapResponse["featuredTagsLegend"];
  onJumpToMonth: (month: number) => void;
}

interface HoveredSegState {
  month: number;
  workId: string;
  centerY: number;
}

interface MobileSelectedMonthState {
  month: number;
  focusedWorkId: string;
}

const CHART_WIDTH = 860;
const CHART_HEIGHT = 328;
const PAD_LEFT = 46;
const PAD_RIGHT = 16;
const PAD_TOP = 36;
const PAD_BOTTOM = 38;
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

const TAG_SLOTS = [0, 1, 2, 3] as const;

function computeNiceMaxPct(rawMax: number): { max: number; ticks: number[] } {
  const safe = Math.max(4, rawMax);
  let step = 5;
  if (safe <= 8) step = 2;
  else if (safe <= 16) step = 4;
  else if (safe <= 25) step = 5;
  else if (safe <= 40) step = 10;
  else if (safe <= 60) step = 15;
  else step = 25;

  const max = Math.ceil(safe / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) {
    ticks.push(v);
  }
  return { max, ticks };
}

/** 构造仅顶部两角带圆角、底部直角的 SVG path（用于整根柱子最顶部段） */
function buildTopRoundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): string {
  const r = Math.min(radius, width / 2, height);
  if (r <= 0.5) {
    return `M${x} ${y}h${width}v${height}h${-width}Z`;
  }
  return [
    `M${x} ${y + r}`,
    `Q${x} ${y} ${x + r} ${y}`,
    `H${x + width - r}`,
    `Q${x + width} ${y} ${x + width} ${y + r}`,
    `V${y + height}`,
    `H${x}`,
    "Z",
  ].join(" ");
}

/** 按日常形态名称匹配 lucide-react 矢量图标 */
function TagVisualIcon({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  if (title.includes("歌回") || title.includes("唱")) {
    return <Mic className={className} strokeWidth={1.8} aria-hidden="true" />;
  }
  if (title.includes("杂谈") || title.includes("闲聊")) {
    return (
      <MessageCircle
        className={className}
        strokeWidth={1.8}
        aria-hidden="true"
      />
    );
  }
  if (title.includes("电台") || title.includes("音声")) {
    return <Radio className={className} strokeWidth={1.8} aria-hidden="true" />;
  }
  if (title.includes("梦境之花") || title.includes("梦境")) {
    return (
      <Flower2 className={className} strokeWidth={1.8} aria-hidden="true" />
    );
  }
  if (
    title.includes("特殊回") ||
    title.includes("纪念") ||
    title.includes("生日")
  ) {
    return (
      <Sparkles className={className} strokeWidth={1.8} aria-hidden="true" />
    );
  }
  return <Tag className={className} strokeWidth={1.8} aria-hidden="true" />;
}

/** 排序单月构成清单：彩色段（work/tag）按月占比降序，other 固定排末尾 */
function sortSegmentsForBreakdown(
  segments: RecapMonthlySegment[],
): RecapMonthlySegment[] {
  return [...segments]
    .filter((s) => s.streamCount > 0 || s.monthSharePct > 0)
    .sort((a, b) => {
      const aOther = isOtherSegment(a) ? 1 : 0;
      const bOther = isOtherSegment(b) ? 1 : 0;
      if (aOther !== bOther) return aOther - bOther;
      return b.monthSharePct - a.monthSharePct || b.streamCount - a.streamCount;
    });
}

/** 挑选单月默认聚焦段：优先占比最高的主力作品，其次日常形态，最后其他 */
function pickPrimarySegment(
  segments: RecapMonthlySegment[],
): RecapMonthlySegment | null {
  const valid = segments.filter(
    (s) => s.streamCount > 0 || s.monthSharePct > 0 || s.yearSharePct > 0,
  );
  if (valid.length === 0) return null;
  const works = valid
    .filter((s) => isWorkSegment(s))
    .sort(
      (a, b) =>
        b.monthSharePct - a.monthSharePct || b.streamCount - a.streamCount,
    );
  if (works[0]) return works[0];
  const tags = valid
    .filter((s) => isTagSegment(s))
    .sort(
      (a, b) =>
        b.monthSharePct - a.monthSharePct || b.streamCount - a.streamCount,
    );
  if (tags[0]) return tags[0];
  return valid[0] ?? null;
}

/** 统一小色标渲染（纯色主力作品 / 45°细斜纹日常形态 / 纯净中性灰其他） */
function SegmentSwatch({
  kind,
  colorSlot,
  size = "sm",
}: {
  kind: RecapMonthlySegment["kind"];
  colorSlot: number;
  size?: "xs" | "sm" | "md";
}) {
  const sizeClass =
    size === "xs"
      ? "size-2.5"
      : size === "md"
        ? "size-3"
        : "size-2.5";

  if (kind === "other" || colorSlot < 0) {
    return (
      <span
        className={cn(sizeClass, "rounded-[3px] shrink-0")}
        style={{ backgroundColor: "var(--recap-slot-other)" }}
        aria-hidden="true"
      />
    );
  }

  if (kind === "tag") {
    const tagStyle = resolveTagSwatchStyle(colorSlot);
    return (
      <span
        className={cn(sizeClass, "rounded-[3px] shrink-0 border")}
        style={{
          backgroundImage: tagStyle.backgroundImage,
          borderColor: tagStyle.borderColor,
        }}
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className={cn(sizeClass, "rounded-[3px] shrink-0")}
      style={{
        backgroundColor: resolveSlotColorVar(colorSlot, "work"),
      }}
      aria-hidden="true"
    />
  );
}

/** 「其他」L 形左列通高竖向错落小封面（Steam 风格，无文字遮罩，贯穿顶栏下方至卡片底部） */
function OtherWorksVerticalStrip({
  posterWorks,
}: {
  posterWorks: RecapMonthlyWorkEntry[];
}) {
  const items = posterWorks.slice(0, 6);
  if (items.length === 0) return null;

  if (items.length === 1) {
    const onlyWork = items[0]!;
    return (
      <div className="flex w-[84px] shrink-0 flex-col items-center px-2 py-2.5">
        <div className="recap-other-stack-card h-[68px] w-[50px] overflow-hidden rounded-[4px] bg-surface">
          <CoverMedia
            coverUrl={onlyWork.coverUrl}
            posterUrl={onlyWork.posterUrl}
            orientation="portrait"
            title={onlyWork.title}
            sizePreset="thumb"
            framed={false}
            priority
            className="h-full w-full"
          />
        </div>
      </div>
    );
  }

  const overlapClass =
    items.length === 2
      ? "-mt-4"
      : items.length === 3
        ? "-mt-6"
        : items.length === 4
          ? "-mt-7"
          : items.length === 5
            ? "-mt-8"
            : "-mt-9";

  return (
    <div className="flex w-[84px] shrink-0 flex-col px-2 py-2.5">
      {items.map((work, idx) => {
        const alignRight = idx % 2 === 1;
        return (
          <div
            key={work.workId}
            className={cn(
              "recap-other-stack-card relative h-[64px] w-[48px] overflow-hidden rounded-[4px] bg-surface",
              idx > 0 && overlapClass,
              alignRight
                ? "ml-auto mr-0.5 rotate-[2deg]"
                : "ml-0.5 -rotate-[2deg]",
            )}
            style={{ zIndex: items.length - idx }}
          >
            <CoverMedia
              coverUrl={work.coverUrl}
              posterUrl={work.posterUrl}
              orientation="portrait"
              title={work.title}
              sizePreset="thumb"
              framed={false}
              priority
              className="h-full w-full"
            />
          </div>
        );
      })}
    </div>
  );
}

/** Steam 式上下通栏两段海报明细卡内容（桌面随动 Popover 与移动端下方展板共用） */
function MonthlyDetailCardContent({
  monthItem,
  focusedSegment,
  legendMap,
  interactiveList = false,
  onSelectSegment,
  onJumpToMonth,
  onClose,
}: {
  monthItem: RecapMonthlyItem;
  focusedSegment: RecapMonthlySegment;
  legendMap: Map<string, PublicRecapResponse["featuredWorksLegend"][number]>;
  interactiveList?: boolean;
  onSelectSegment?: (seg: RecapMonthlySegment) => void;
  onJumpToMonth?: (month: number) => void;
  onClose?: () => void;
}) {
  const breakdown = useMemo(
    () => sortSegmentsForBreakdown(monthItem.segments),
    [monthItem.segments],
  );
  const primarySegments = useMemo(
    () => breakdown.filter((s) => !isOtherSegment(s)),
    [breakdown],
  );
  const otherSegment = useMemo(
    () => breakdown.find((s) => isOtherSegment(s)) ?? null,
    [breakdown],
  );
  const otherWorks = useMemo(() => {
    const shownWorkIds = new Set(
      monthItem.segments.filter(isWorkSegment).map((s) => s.workId),
    );
    return monthItem.works.filter((w) => !shownWorkIds.has(w.workId));
  }, [monthItem.segments, monthItem.works]);
  const otherWorksSharePct = useMemo(
    () => otherWorks.reduce((sum, w) => sum + w.monthSharePct, 0),
    [otherWorks],
  );
  const otherPosterWorks = useMemo(
    () =>
      otherWorks
        .filter((w) =>
          Boolean((w.posterUrl ?? "").trim() || (w.coverUrl ?? "").trim()),
        )
        .slice(0, 6),
    [otherWorks],
  );
  const monthLabel = RECAP_MONTH_LABELS[monthItem.month - 1] ?? `${monthItem.month} 月`;

  const isOtherFocused = isOtherSegment(focusedSegment);
  const isTagFocused = isTagSegment(focusedSegment);
  const isWorkFocused = !isOtherFocused && !isTagFocused;
  const workSlug = isWorkFocused
    ? (focusedSegment.slug ?? legendMap.get(focusedSegment.workId)?.slug ?? null)
    : null;

  const focusedWorkColorVar = resolveSlotColorVar(
    focusedSegment.colorSlot,
    "work",
  );
  const focusedTagColorVar = resolveSlotColorVar(
    focusedSegment.colorSlot,
    "tag",
  );
  const focusedTagSlotIdx = resolveTagSlotIndex(focusedSegment.colorSlot);
  const focusedHasPosterMedia =
    isWorkFocused &&
    Boolean(
      (focusedSegment.posterUrl ?? "").trim() ||
        (focusedSegment.coverUrl ?? "").trim(),
    );

  const maxVisibleOtherWorks = interactiveList ? 6 : 5;
  const visibleOtherWorks = otherWorks.slice(0, maxVisibleOtherWorks);
  const hiddenOtherWorksCount = Math.max(
    0,
    otherWorks.length - visibleOtherWorks.length,
  );
  const hasNonWorkOtherRemainder = Boolean(
    otherSegment && otherSegment.monthSharePct - otherWorksSharePct >= 0.5,
  );

  const renderSegmentRow = (seg: RecapMonthlySegment) => {
    const isFocused = seg.workId === focusedSegment.workId;
    const segIsOther = isOtherSegment(seg);
    const segIsTag = isTagSegment(seg);
    const rowAccent = segIsOther
      ? "var(--recap-slot-other-hover)"
      : segIsTag
        ? resolveSlotColorVar(seg.colorSlot, "tag")
        : resolveSlotColorVar(seg.colorSlot, "work");

    const rowStyle: CSSProperties | undefined = isFocused
      ? {
          backgroundColor: `color-mix(in srgb, ${rowAccent} 16%, transparent)`,
          boxShadow: `inset 3px 0 0 0 ${rowAccent}`,
        }
      : undefined;

    const RowTag = interactiveList ? "button" : "div";

    return (
      <RowTag
        key={seg.workId}
        type={interactiveList ? "button" : undefined}
        onClick={
          interactiveList && onSelectSegment
            ? () => onSelectSegment(seg)
            : undefined
        }
        style={rowStyle}
        className={cn(
          "flex w-full items-center gap-1.5 rounded-[4px] pl-2 pr-1.5 py-[3px] text-left text-[11px] leading-snug transition-colors",
          isFocused ? "text-ink font-medium" : "text-ink-secondary",
          interactiveList &&
            !isFocused &&
            "hover:bg-surface-muted hover:text-ink cursor-pointer",
        )}
      >
        <SegmentSwatch
          kind={seg.kind}
          colorSlot={seg.colorSlot}
          size="xs"
        />
        <span className="w-9 shrink-0 text-right tabular-nums font-semibold text-ink">
          {formatPct(seg.monthSharePct)}
        </span>
        <span className="truncate flex-1">{seg.title}</span>
      </RowTag>
    );
  };

  const OtherHeadingTag = interactiveList && otherSegment ? "button" : "div";

  return (
    <div className="flex flex-col">
      {/* 顶栏：月份全年占比 + 场次与辅助时长 */}
      <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-2 border-b border-line/80">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-ink tabular-nums">
            {monthLabel}占全年{" "}
            <span className="text-accent">
              {formatPct(monthItem.yearSharePct)}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-ink-muted tabular-nums">
            {monthItem.streamCount} 场 ·{" "}
            {formatCompactHours(monthItem.totalDurationSec)}
          </span>
          {onClose && (
            <button
              type="button"
              aria-label="关闭当月明细"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-control p-1 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {!isOtherFocused ? (
        /* 分支 A：悬停/选中主力作品或日常形态 → 保持原本紧凑单段卡片（不展开「其他」子清单） */
        <div className="flex items-stretch gap-3 px-3 py-2.5">
          {/* 左侧 74×102 竖版视觉卡 */}
          <div className="relative w-[74px] h-[102px] shrink-0 self-start rounded-control overflow-hidden border border-line/80 bg-surface-muted">
            {isWorkFocused ? (
              focusedHasPosterMedia ? (
                <>
                  <CoverMedia
                    coverUrl={focusedSegment.coverUrl}
                    posterUrl={focusedSegment.posterUrl}
                    orientation="portrait"
                    title={focusedSegment.title}
                    sizePreset="thumb"
                    framed={false}
                    priority
                    className="h-full w-full"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[3px]"
                    style={{ backgroundColor: focusedWorkColorVar }}
                  />
                </>
              ) : (
                <div
                  className="relative flex h-full w-full flex-col justify-between p-2"
                  style={{
                    background: `linear-gradient(155deg, color-mix(in srgb, ${focusedWorkColorVar} 26%, var(--bg-surface)) 0%, color-mix(in srgb, ${focusedWorkColorVar} 10%, var(--bg-surface-muted)) 100%)`,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="h-[3px] w-6 rounded-full"
                    style={{ backgroundColor: focusedWorkColorVar }}
                  />
                  <div className="min-w-0">
                    <div
                      className="text-xl font-bold leading-none tracking-tight"
                      style={{ color: focusedWorkColorVar }}
                    >
                      {focusedSegment.title.slice(0, 1)}
                    </div>
                    <div className="mt-1.5 text-[10px] font-medium text-ink-secondary line-clamp-2 leading-tight">
                      {focusedSegment.category
                        ? getCategoryLabel(focusedSegment.category)
                        : focusedSegment.title}
                    </div>
                  </div>
                </div>
              )
            ) : (
              <div className="relative flex h-full w-full flex-col bg-surface">
                {/* 上半区：低透明细腻 45° 斜纹装饰带 + 图标徽章 */}
                <div
                  className="flex h-[46px] shrink-0 items-start p-2 border-b border-line/60"
                  style={{
                    backgroundColor: `color-mix(in srgb, var(--recap-tag-bg-${focusedTagSlotIdx}) 55%, var(--bg-surface))`,
                    backgroundImage: `repeating-linear-gradient(-45deg, transparent 0px, transparent 4px, color-mix(in srgb, var(--recap-tag-stripe-${focusedTagSlotIdx}) 16%, transparent) 4px, color-mix(in srgb, var(--recap-tag-stripe-${focusedTagSlotIdx}) 16%, transparent) 5.5px)`,
                  }}
                >
                  <div
                    className="inline-flex size-7 items-center justify-center rounded-control"
                    style={{
                      backgroundColor: focusedTagColorVar,
                      color: "var(--recap-slot-on-color)",
                    }}
                  >
                    <TagVisualIcon
                      title={focusedSegment.title}
                      className="size-3.5"
                    />
                  </div>
                </div>
                {/* 下半区：干净底色承托标题与分类，避免斜纹压字 */}
                <div className="flex flex-1 flex-col justify-end p-2 min-w-0">
                  <div className="text-[11px] font-semibold text-ink leading-tight line-clamp-2">
                    {focusedSegment.title}
                  </div>
                  <div className="mt-0.5 text-[10px] text-ink-muted leading-none">
                    日常形态
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 右侧：完整当月构成清单（含末尾紧凑一行「其他作品与日常」） */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="mb-1 text-[10px] font-medium tracking-wide text-ink-muted">
              在这段时间中：
            </div>
            <div className="space-y-0.5">
              {breakdown.map(renderSegmentRow)}
            </div>
          </div>
        </div>
      ) : (
        /* 分支 B：悬停/选中「其他」灰段 → Steam Replay 同款 L 形无缝焦点结构 */
        <div className="recap-other-l-canvas flex items-stretch">
          {/* 左列：通高竖向错落小封面（仅当 otherWorks 有封面时渲染） */}
          {otherPosterWorks.length > 0 && (
            <OtherWorksVerticalStrip posterWorks={otherPosterWorks} />
          )}

          {/* 右列：右上原底色主力清单（干净嵌入 L 形缺口）+ 右下透明承接 L 形同色「其他」明细 */}
          <div className="flex-1 min-w-0 flex flex-col">
            {primarySegments.length > 0 && (
              <div className="bg-surface-elevated px-3 py-2">
                <div className="mb-1 text-[10px] font-medium tracking-wide text-ink-muted">
                  在这段时间中：
                </div>
                <div className="space-y-0.5">
                  {primarySegments.map(renderSegmentRow)}
                </div>
              </div>
            )}

            {otherSegment && (
              <div className="flex-1 px-3 py-2.5 flex flex-col">
                <OtherHeadingTag
                  type={interactiveList ? "button" : undefined}
                  onClick={
                    interactiveList && onSelectSegment
                      ? () => onSelectSegment(otherSegment)
                      : undefined
                  }
                  className={cn(
                    "flex w-full items-center gap-1.5 text-left text-[11.5px] leading-snug",
                    interactiveList && "cursor-pointer",
                  )}
                >
                  <SegmentSwatch
                    kind={otherSegment.kind}
                    colorSlot={otherSegment.colorSlot}
                    size="xs"
                  />
                  <span className="shrink-0 tabular-nums font-semibold text-ink">
                    {formatPct(otherSegment.monthSharePct)}
                  </span>
                  <span className="truncate flex-1 font-medium text-ink">
                    {otherSegment.title}
                  </span>
                </OtherHeadingTag>

                {visibleOtherWorks.length > 0 ? (
                  <div className="mt-1.5 space-y-[2.5px]">
                    {visibleOtherWorks.map((w) =>
                      interactiveList ? (
                        <Link
                          key={w.workId}
                          to={`/works/${encodeURIComponent(w.slug)}`}
                          className="group flex items-center justify-between gap-2 rounded-[3px] px-1 py-[1.5px] -mx-1 text-[11px] leading-snug text-ink-secondary transition-colors hover:bg-surface/70 hover:text-accent"
                        >
                          <span className="truncate flex-1">{w.title}</span>
                          <span className="shrink-0 text-[10.5px] text-ink-secondary/90 tabular-nums group-hover:text-accent">
                            {w.streamCount} 场
                          </span>
                        </Link>
                      ) : (
                        <div
                          key={w.workId}
                          className="flex items-center justify-between gap-2 py-[1px] text-[11px] leading-snug text-ink-secondary"
                        >
                          <span className="truncate flex-1">{w.title}</span>
                          <span className="shrink-0 text-[10.5px] text-ink-secondary/90 tabular-nums">
                            {w.streamCount} 场
                          </span>
                        </div>
                      ),
                    )}
                    {hiddenOtherWorksCount > 0 && (
                      <div className="pt-0.5 text-[10px] text-ink-secondary/80 tabular-nums">
                        以及其他 {hiddenOtherWorksCount} 部作品…
                      </div>
                    )}
                    {hasNonWorkOtherRemainder && (
                      <div className="pt-0.5 text-[10px] text-ink-secondary/80">
                        另含其他日常/未归类直播
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 text-[10.5px] text-ink-secondary/85">
                    均为其余日常或未归类直播
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 移动端底部操作栏（作品直达 + 跳至该月时间轴） */}
      {interactiveList && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-line/70 bg-surface-elevated">
          <div className="text-[11px] text-ink-muted tabular-nums truncate">
            {focusedSegment.title} · {focusedSegment.streamCount} 场
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isWorkFocused && workSlug && (
              <Link
                to={`/works/${encodeURIComponent(workSlug)}`}
                className="inline-flex items-center gap-0.5 rounded-control border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-accent"
              >
                <span>作品页</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            )}
            {onJumpToMonth && (
              <button
                type="button"
                onClick={() => onJumpToMonth(monthItem.month)}
                className="inline-flex items-center gap-0.5 rounded-control bg-accent-soft px-2 py-1 text-[11px] font-medium text-accent-soft-text transition-colors hover:bg-accent hover:text-accent-ink cursor-pointer"
              >
                <span>{monthLabel}时间轴</span>
                <ChevronRight className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function RecapMonthlyChartSection({
  year,
  monthly,
  featuredWorksLegend,
  featuredTagsLegend = [],
  onJumpToMonth,
}: RecapMonthlyChartSectionProps) {
  const uid = useId().replace(/:/g, "");
  const plotBgId = `recap-plot-bg-${uid}`;

  const { ref: chartRef, visible } = useInViewOnce<HTMLDivElement>({
    threshold: 0.14,
    resetKey: year,
  });

  // 轨迹高亮状态：仅悬停底部索引项或点击锁定后激活；默认未锁定时所有柱子 100% 饱满清晰
  const [hoveredLegendId, setHoveredLegendId] = useState<string | null>(null);
  const [lockedWorkId, setLockedWorkId] = useState<string | null>(null);

  // 桌面端随动悬浮明细卡状态
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);
  const [hoveredSeg, setHoveredSeg] = useState<HoveredSegState | null>(null);

  // 移动端点击月份下方展板状态
  const [mobileMonth, setMobileMonth] =
    useState<MobileSelectedMonthState | null>(null);

  useEffect(() => {
    setHoveredLegendId(null);
    setLockedWorkId(null);
    setHoveredMonth(null);
    setHoveredSeg(null);
    setMobileMonth(null);
  }, [year]);

  const trajectoryWorkId = hoveredLegendId ?? lockedWorkId;

  // 补齐 1–12 月数据
  const normalizedMonths = useMemo(() => {
    const byMonth = new Map(monthly.map((m) => [m.month, m]));
    return Array.from({ length: 12 }, (_, idx) => {
      const month = idx + 1;
      return (
        byMonth.get(month) ?? {
          month,
          streamCount: 0,
          totalDurationSec: 0,
          yearSharePct: 0,
          segments: [],
          works: [],
          topTags: [],
          highlightStream: null,
        }
      );
    });
  }, [monthly]);

  const totalYearStreams = useMemo(
    () => normalizedMonths.reduce((sum, m) => sum + m.streamCount, 0),
    [normalizedMonths],
  );

  const peakDurationMonth = useMemo(() => {
    let best: RecapMonthlyItem | null = null;
    for (const m of normalizedMonths) {
      if (m.totalDurationSec <= 0) continue;
      if (
        !best ||
        m.totalDurationSec > best.totalDurationSec ||
        (m.totalDurationSec === best.totalDurationSec &&
          m.streamCount > best.streamCount)
      ) {
        best = m;
      }
    }
    return best;
  }, [normalizedMonths]);

  const peakDurationLabel = useMemo(() => {
    if (!peakDurationMonth || peakDurationMonth.totalDurationSec <= 0) {
      return null;
    }
    if (peakDurationMonth.totalDurationSec >= 3600) {
      return `${Math.round(peakDurationMonth.totalDurationSec / 3600)} 小时`;
    }
    return formatRecapDuration(peakDurationMonth.totalDurationSec);
  }, [peakDurationMonth]);

  const legendMap = useMemo(
    () => new Map(featuredWorksLegend.map((item) => [item.workId, item])),
    [featuredWorksLegend],
  );

  const tagLegendMap = useMemo(
    () => new Map(featuredTagsLegend.map((item) => [item.tagId, item])),
    [featuredTagsLegend],
  );

  // 预计算每个作品 / 日常形态（含 __other__）的全年活跃月数、累计场数与海报地址
  const workAnnualSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        activeMonths: number;
        streamCount: number;
        yearSharePct: number;
        posterUrl: string | null;
        coverUrl: string | null;
      }
    >();
    for (const m of normalizedMonths) {
      for (const seg of m.segments) {
        if (seg.streamCount <= 0 && seg.yearSharePct <= 0) continue;
        const key = isOtherSegment(seg) ? "__other__" : seg.workId;
        const prev = map.get(key) ?? {
          activeMonths: 0,
          streamCount: 0,
          yearSharePct: 0,
          posterUrl: null,
          coverUrl: null,
        };
        prev.activeMonths += 1;
        prev.streamCount += seg.streamCount;
        prev.yearSharePct += seg.yearSharePct;
        if (!prev.posterUrl && seg.posterUrl) {
          prev.posterUrl = seg.posterUrl;
        }
        if (!prev.coverUrl && seg.coverUrl) {
          prev.coverUrl = seg.coverUrl;
        }
        map.set(key, prev);
      }
    }
    return map;
  }, [normalizedMonths]);

  // 纵轴刻度（按占全年场数 %）
  const { max: yMaxPct, ticks: yTicks } = useMemo(() => {
    const peak = Math.max(
      0,
      ...normalizedMonths.map((m) => {
        const segSum = m.segments.reduce((acc, s) => acc + s.yearSharePct, 0);
        return Math.max(m.yearSharePct, segSum);
      }),
    );
    return computeNiceMaxPct(peak);
  }, [normalizedMonths]);

  // 计算 12 列挺拔堆叠几何（从下到上：other 纯灰基底 → tag 细斜纹日常形态 → work 饱满纯色主力作品）
  const columnLayout = useMemo(() => {
    const colSpan = PLOT_WIDTH / 12;
    const barWidth = Math.min(44, colSpan * 0.66);

    const getStackRank = (seg: RecapMonthlySegment): number => {
      if (isOtherSegment(seg)) return 0;
      if (isTagSegment(seg)) return 1;
      return 2;
    };

    return normalizedMonths.map((m, idx) => {
      const colLeft = PAD_LEFT + idx * colSpan;
      const x = colLeft + (colSpan - barWidth) / 2;
      const centerX = colLeft + colSpan / 2;

      const sortedSegments = [...m.segments].sort((a, b) => {
        const rankDiff = getStackRank(a) - getStackRank(b);
        if (rankDiff !== 0) return rankDiff;
        return a.colorSlot - b.colorSlot;
      });

      let accPct = 0;
      const rects = sortedSegments
        .filter((seg) => seg.yearSharePct > 0 || seg.streamCount > 0)
        .map((seg, segIdx, arr) => {
          const segPct = Math.max(seg.yearSharePct, 0);
          const yBottom =
            PAD_TOP + PLOT_HEIGHT - (accPct / yMaxPct) * PLOT_HEIGHT;
          accPct += segPct;
          const yTop =
            PAD_TOP +
            PLOT_HEIGHT -
            (Math.min(accPct, yMaxPct) / yMaxPct) * PLOT_HEIGHT;
          const rawHeight = Math.max(0, yBottom - yTop);
          // 极细 1px 分隔，彻底取消宽缝与段间圆角
          const gap = segIdx > 0 && rawHeight > 2.5 ? 1 : 0;
          const height = Math.max(rawHeight > 0 ? 1.5 : 0, rawHeight - gap);
          const y = yBottom - height;
          const isTop = segIdx === arr.length - 1;

          return {
            segment: seg,
            x,
            y,
            width: barWidth,
            height,
            centerY: y + height / 2,
            isTop,
          };
        });

      const totalTopY =
        rects.length > 0 ? rects[rects.length - 1]!.y : PAD_TOP + PLOT_HEIGHT;

      return {
        monthItem: m,
        colLeft,
        colSpan,
        x,
        centerX,
        barWidth,
        totalTopY,
        rects,
      };
    });
  }, [normalizedMonths, yMaxPct]);

  const isMobileViewport = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(max-width: 767px)").matches;

  const clearLock = () => {
    setLockedWorkId(null);
    setMobileMonth(null);
  };

  const toggleLockWork = (workId: string) => {
    setLockedWorkId((prev) => {
      if (prev === workId) {
        setMobileMonth(null);
        return null;
      }
      return workId;
    });
  };

  // 解析当前桌面端随动 Popover 数据与位置
  const popoverState = useMemo(() => {
    if (hoveredMonth === null) return null;
    const col = columnLayout[hoveredMonth - 1];
    if (!col || col.monthItem.streamCount === 0 || col.rects.length === 0) {
      return null;
    }

    const matchedRect =
      hoveredSeg && hoveredSeg.month === hoveredMonth
        ? col.rects.find((r) => r.segment.workId === hoveredSeg.workId)
        : undefined;
    const fallbackSeg = pickPrimarySegment(col.monthItem.segments);
    const focusedSegment = matchedRect?.segment ?? fallbackSeg;
    if (!focusedSegment) return null;

    const anchorY =
      matchedRect?.centerY ??
      (col.totalTopY + PAD_TOP + PLOT_HEIGHT) / 2;
    const yPct = (anchorY / CHART_HEIGHT) * 100;
    const isOtherFocused = isOtherSegment(focusedSegment);
    // 垂直边界钳位：仅悬停「其他」段展开大区块时收紧钳位区间，其余紧凑段恢复正常钳位
    const clampedTopPct = isOtherFocused
      ? Math.min(Math.max(yPct, 32), 58)
      : Math.min(Math.max(yPct, 24), 70);

    const alignRight = hoveredMonth <= 6;
    const leftEdgePct = ((col.x + col.barWidth) / CHART_WIDTH) * 100;
    const rightEdgePct = ((CHART_WIDTH - col.x) / CHART_WIDTH) * 100;

    return {
      monthItem: col.monthItem,
      focusedSegment,
      alignRight,
      leftEdgePct,
      rightEdgePct,
      clampedTopPct,
    };
  }, [columnLayout, hoveredMonth, hoveredSeg]);

  // 解析移动端下方明细展板数据
  const mobileDetailState = useMemo(() => {
    if (!mobileMonth) return null;
    const monthItem = normalizedMonths[mobileMonth.month - 1];
    if (!monthItem || monthItem.streamCount === 0) return null;
    const focusedSegment =
      monthItem.segments.find((s) => s.workId === mobileMonth.focusedWorkId) ??
      pickPrimarySegment(monthItem.segments);
    if (!focusedSegment) return null;
    return { monthItem, focusedSegment };
  }, [mobileMonth, normalizedMonths]);

  // 解析右上角当前锁定条数据（按场数口径与全年占比汇总）
  const lockedMeta = useMemo(() => {
    if (!lockedWorkId) return null;
    const annual = workAnnualSummary.get(lockedWorkId);
    if (lockedWorkId === "__other__") {
      return {
        kind: "other" as const,
        colorSlot: -1,
        title: "其他作品与日常",
        slug: null,
        activeMonths: annual?.activeMonths ?? 0,
        streamCount: annual?.streamCount ?? 0,
        yearSharePct: annual?.yearSharePct ?? 0,
      };
    }
    const workItem = legendMap.get(lockedWorkId);
    if (workItem) {
      return {
        kind: "work" as const,
        colorSlot: workItem.colorSlot,
        title: workItem.title,
        slug: workItem.slug,
        activeMonths: annual?.activeMonths ?? 0,
        streamCount: workItem.streamCount,
        yearSharePct:
          annual && annual.yearSharePct > 0
            ? annual.yearSharePct
            : totalYearStreams > 0
              ? (workItem.streamCount / totalYearStreams) * 100
              : 0,
      };
    }
    const tagItem = tagLegendMap.get(lockedWorkId);
    if (tagItem) {
      return {
        kind: "tag" as const,
        colorSlot: tagItem.colorSlot,
        title: tagItem.label,
        slug: null,
        activeMonths: annual?.activeMonths ?? 0,
        streamCount: tagItem.streamCount,
        yearSharePct:
          annual && annual.yearSharePct > 0
            ? annual.yearSharePct
            : totalYearStreams > 0
              ? (tagItem.streamCount / totalYearStreams) * 100
              : 0,
      };
    }
    return null;
  }, [
    legendMap,
    lockedWorkId,
    tagLegendMap,
    totalYearStreams,
    workAnnualSummary,
  ]);

  const handleMonthHover = (col: (typeof columnLayout)[number]) => {
    if (col.monthItem.streamCount === 0) {
      setHoveredMonth(null);
      setHoveredSeg(null);
      return;
    }
    setHoveredMonth(col.monthItem.month);
    setHoveredSeg((prev) => {
      if (prev && prev.month === col.monthItem.month) return prev;
      const primary = pickPrimarySegment(col.monthItem.segments);
      if (!primary) return null;
      const matched = col.rects.find((r) => r.segment.workId === primary.workId);
      return {
        month: col.monthItem.month,
        workId: primary.workId,
        centerY: matched?.centerY ?? (col.totalTopY + PAD_TOP + PLOT_HEIGHT) / 2,
      };
    });
  };

  return (
    <section id="recap-monthly-chart" className="scroll-mt-20 space-y-5">
      <ScrollReveal>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-accent">
            <span className="font-mono tabular-nums">03</span>
            <span className="h-px w-4 bg-line-accent" aria-hidden="true" />
            <span>每月直播时长</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight leading-snug text-ink">
            {peakDurationMonth && peakDurationLabel ? (
              <>
                <span className="tabular-nums">
                  {RECAP_MONTH_LABELS[peakDurationMonth.month - 1]}
                </span>
                一口气播了{" "}
                <span className="tabular-nums">{peakDurationLabel}</span>
                ，是今年最忙的一个月。
              </>
            ) : (
              "按月回看这一年的开播节奏与分布。"
            )}
          </h2>
        </div>
      </ScrollReveal>

      <ScrollReveal delayMs={60}>
        <div
          ref={chartRef}
          className="relative"
        >
          {/* 固定高度顶栏（零位移布局：锁定/解锁时柱图 Y 坐标 0px 位移） */}
          <div className="mb-1.5 flex h-8 items-center justify-end">
            {lockedMeta && (
              <div
                role="status"
                aria-live="polite"
                className="inline-flex h-8 max-w-full items-center gap-x-2 rounded-control border border-line-strong bg-surface-elevated px-2.5 text-xs shadow-card"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <SegmentSwatch
                    kind={lockedMeta.kind}
                    colorSlot={lockedMeta.colorSlot}
                    size="sm"
                  />
                  <span className="font-semibold text-ink truncate max-w-[120px] sm:max-w-[220px]">
                    {lockedMeta.title}
                  </span>
                </div>
                <span className="shrink-0 whitespace-nowrap text-[11px] text-ink-secondary tabular-nums">
                  {lockedMeta.activeMonths > 0
                    ? `活跃 ${lockedMeta.activeMonths} 月 · `
                    : ""}
                  {lockedMeta.streamCount} 场
                  {lockedMeta.yearSharePct > 0
                    ? ` · 占全年 ${formatPct(lockedMeta.yearSharePct)}`
                    : ""}
                </span>
                {lockedMeta.kind === "work" && lockedMeta.slug && (
                  <Link
                    to={`/works/${encodeURIComponent(lockedMeta.slug)}`}
                    className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-medium text-accent transition-colors hover:underline"
                  >
                    <span>作品页</span>
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                  </Link>
                )}
                <button
                  type="button"
                  aria-label="取消锁定轨迹"
                  onClick={clearLock}
                  className="inline-flex shrink-0 items-center justify-center rounded-control p-0.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {/* 图表画布区 + 桌面端 Steam 式随动悬浮海报卡 */}
          <div
            className="relative"
            onMouseLeave={() => {
              setHoveredMonth(null);
              setHoveredSeg(null);
            }}
          >
            <div className="overflow-x-auto pb-1">
              <svg
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                role="img"
                aria-label={`${year} 年每月直播场次堆叠柱状图`}
                className="block w-full min-w-[540px] h-auto select-none"
              >
                <defs>
                  {/* 绘图区极淡顶部微光氛围 */}
                  <linearGradient id={plotBgId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--recap-plot-ambient-top)" />
                    <stop offset="100%" stopColor="transparent" />
                  </linearGradient>

                  {/* 4 个日常形态 45° 同色系细腻斜纹 Pattern（与纯色主力作品清晰区分材质） */}
                  {TAG_SLOTS.map((slot) => (
                    <pattern
                      key={slot}
                      id={`recap-tag-pat-${slot}-${uid}`}
                      width="6"
                      height="6"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <rect
                        width="6"
                        height="6"
                        fill={`var(--recap-tag-bg-${slot})`}
                      />
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="6"
                        stroke={`var(--recap-tag-stripe-${slot})`}
                        strokeWidth="1.45"
                      />
                    </pattern>
                  ))}
                </defs>

                {/* 极克制的绘图区底色氛围 */}
                <rect
                  x={PAD_LEFT}
                  y={PAD_TOP}
                  width={PLOT_WIDTH}
                  height={PLOT_HEIGHT}
                  fill={`url(#${plotBgId})`}
                  rx={4}
                />

                {/* 季度极淡垂直参考线（Q2 / Q3 / Q4 边界） */}
                {[3, 6, 9].map((qIdx) => {
                  const qx = PAD_LEFT + (PLOT_WIDTH / 12) * qIdx;
                  return (
                    <line
                      key={qIdx}
                      x1={qx}
                      x2={qx}
                      y1={PAD_TOP}
                      y2={PAD_TOP + PLOT_HEIGHT}
                      stroke="var(--recap-quarter-line)"
                      strokeWidth={1}
                      strokeDasharray="2 4"
                    />
                  );
                })}

                {/* Y 轴网格线与百分比刻度 */}
                {yTicks.map((tick) => {
                  const y =
                    PAD_TOP + PLOT_HEIGHT - (tick / yMaxPct) * PLOT_HEIGHT;
                  return (
                    <g key={tick}>
                      <line
                        x1={PAD_LEFT}
                        x2={CHART_WIDTH - PAD_RIGHT}
                        y1={y}
                        y2={y}
                        stroke="var(--recap-grid-line)"
                        strokeWidth={tick === 0 ? 1.2 : 1}
                        strokeDasharray={tick === 0 ? undefined : "3 4"}
                      />
                      <text
                        x={PAD_LEFT - 10}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="var(--text-muted)"
                        fontSize="11"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {/* 1–12 月整列热区与堆叠柱 */}
                {columnLayout.map((col, idx) => {
                  const hasData = col.monthItem.streamCount > 0;
                  const isColHovered =
                    hasData &&
                    (hoveredMonth === col.monthItem.month ||
                      mobileMonth?.month === col.monthItem.month);
                  const barDelayStyle = {
                    "--recap-bar-delay": `${idx * 34}ms`,
                  } as CSSProperties;

                  return (
                    <g
                      key={col.monthItem.month}
                      onMouseEnter={() => handleMonthHover(col)}
                    >
                      {/* 整列高亮光柱（Steam 悬停整列亮起效果） */}
                      <rect
                        x={col.colLeft + 3}
                        y={PAD_TOP}
                        width={col.colSpan - 6}
                        height={PLOT_HEIGHT}
                        rx={4}
                        fill="var(--recap-col-highlight)"
                        opacity={isColHovered ? 1 : 0}
                        className="recap-col-beam pointer-events-none"
                      />

                      {/* 全高月份交互热区（移入空白列区即激活光柱与悬浮明细卡，移动端点击展开下方展板） */}
                      {hasData && (
                        <rect
                          x={col.colLeft + 2}
                          y={PAD_TOP}
                          width={col.colSpan - 4}
                          height={PLOT_HEIGHT}
                          fill="transparent"
                          className="cursor-pointer"
                          onClick={() => {
                            if (!isMobileViewport()) return;
                            const primary = pickPrimarySegment(
                              col.monthItem.segments,
                            );
                            if (primary) {
                              setMobileMonth({
                                month: col.monthItem.month,
                                focusedWorkId: primary.workId,
                              });
                            }
                          }}
                        />
                      )}

                      {/* 挺拔直边柱体（自底向上生长动画） */}
                      <g
                        className="recap-bar-grow"
                        data-visible={visible ? "true" : "false"}
                        style={barDelayStyle}
                      >
                        {col.rects.map((r) => {
                          const isOther = isOtherSegment(r.segment);
                          const isTag = isTagSegment(r.segment);
                          const tagSlot = resolveTagSlotIndex(
                            r.segment.colorSlot,
                          );
                          const fillValue = isOther
                            ? "var(--recap-slot-other)"
                            : isTag
                              ? `url(#recap-tag-pat-${tagSlot}-${uid})`
                              : resolveSlotColorVar(
                                  r.segment.colorSlot,
                                  "work",
                                );

                          const isTrajectoryMatch =
                            trajectoryWorkId !== null &&
                            trajectoryWorkId === r.segment.workId;
                          const isDimmed =
                            trajectoryWorkId !== null && !isTrajectoryMatch;
                          const isDirectHovered =
                            hoveredSeg?.month === col.monthItem.month &&
                            hoveredSeg.workId === r.segment.workId;

                          const commonProps = {
                            fill: fillValue,
                            "data-highlighted":
                              isTrajectoryMatch || isDirectHovered
                                ? "true"
                                : "false",
                            "data-dimmed": isDimmed ? "true" : "false",
                            className:
                              "recap-chart-seg cursor-pointer focus:outline-none",
                            role: "button" as const,
                            tabIndex: 0,
                            "aria-label": `${RECAP_MONTH_LABELS[idx]} ${isTag ? "日常形态 " : ""}${r.segment.title}，场次 ${r.segment.streamCount} 场，占全年 ${formatPct(r.segment.yearSharePct)}`,
                            onMouseEnter: () => {
                              setHoveredMonth(col.monthItem.month);
                              setHoveredSeg({
                                month: col.monthItem.month,
                                workId: r.segment.workId,
                                centerY: r.centerY,
                              });
                            },
                            onFocus: () => {
                              setHoveredMonth(col.monthItem.month);
                              setHoveredSeg({
                                month: col.monthItem.month,
                                workId: r.segment.workId,
                                centerY: r.centerY,
                              });
                            },
                            onBlur: () => {
                              setHoveredMonth(null);
                              setHoveredSeg(null);
                            },
                            onClick: (e: React.MouseEvent) => {
                              e.stopPropagation();
                              const willUnlock =
                                lockedWorkId === r.segment.workId;
                              toggleLockWork(r.segment.workId);
                              if (isMobileViewport() && !willUnlock) {
                                setMobileMonth({
                                  month: col.monthItem.month,
                                  focusedWorkId: r.segment.workId,
                                });
                              }
                            },
                            onKeyDown: (e: React.KeyboardEvent) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                const willUnlock =
                                  lockedWorkId === r.segment.workId;
                                toggleLockWork(r.segment.workId);
                                if (isMobileViewport() && !willUnlock) {
                                  setMobileMonth({
                                    month: col.monthItem.month,
                                    focusedWorkId: r.segment.workId,
                                  });
                                }
                              }
                            },
                            stroke: isDirectHovered
                              ? "var(--recap-seg-focus-stroke)"
                              : "none",
                            strokeWidth: isDirectHovered ? 1 : 0,
                          };

                          if (r.isTop && r.height >= 3) {
                            return (
                              <path
                                key={`${col.monthItem.month}:${r.segment.workId}`}
                                d={buildTopRoundedRectPath(
                                  r.x,
                                  r.y,
                                  r.width,
                                  r.height,
                                  3,
                                )}
                                {...commonProps}
                              />
                            );
                          }

                          return (
                            <rect
                              key={`${col.monthItem.month}:${r.segment.workId}`}
                              x={r.x}
                              y={r.y}
                              width={r.width}
                              height={r.height}
                              {...commonProps}
                            />
                          );
                        })}
                      </g>

                      {/* 柱顶双行标签：主行场次 + 副行直播时长（缺时长时仅显示场次） */}
                      {hasData && (() => {
                        const hasDuration = col.monthItem.totalDurationSec > 0;
                        const isPeakDurationMonth =
                          hasDuration &&
                          peakDurationMonth?.month === col.monthItem.month;
                        const durationY = Math.max(26, col.totalTopY - 6);
                        const countY = hasDuration
                          ? durationY - 12
                          : Math.max(14, col.totalTopY - 7);

                        return (
                          <g className="pointer-events-none">
                            <text
                              x={col.centerX}
                              y={countY}
                              textAnchor="middle"
                              fill={
                                isColHovered
                                  ? "var(--text-primary)"
                                  : "var(--text-secondary)"
                              }
                              fontSize="10.5"
                              fontWeight={isColHovered ? 600 : 500}
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
                              {col.monthItem.streamCount}场
                            </text>
                            {hasDuration && (
                              <text
                                x={col.centerX}
                                y={durationY}
                                textAnchor="middle"
                                fill={
                                  isPeakDurationMonth
                                    ? "var(--accent-primary)"
                                    : isColHovered
                                      ? "var(--text-secondary)"
                                      : "var(--text-muted)"
                                }
                                fontSize="9.5"
                                fontWeight={
                                  isPeakDurationMonth || isColHovered ? 600 : 400
                                }
                                style={{ fontVariantNumeric: "tabular-nums" }}
                              >
                                {formatCompactHours(
                                  col.monthItem.totalDurationSec,
                                )}
                              </text>
                            )}
                          </g>
                        );
                      })()}

                      {/* X 轴月份标签（点击直达时间轴，移动端同时展开明细） */}
                      <g
                        className={hasData ? "cursor-pointer" : undefined}
                        onClick={() => {
                          if (!hasData) return;
                          onJumpToMonth(col.monthItem.month);
                        }}
                      >
                        <text
                          x={col.centerX}
                          y={CHART_HEIGHT - 13}
                          textAnchor="middle"
                          fill={
                            isColHovered
                              ? "var(--accent-primary)"
                              : hasData
                                ? "var(--text-secondary)"
                                : "var(--text-muted)"
                          }
                          fontSize="11.5"
                          fontWeight={isColHovered ? 600 : hasData ? 500 : 400}
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {RECAP_MONTH_SHORT[idx]}
                        </text>
                      </g>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* 桌面端 Steam 式随动悬浮海报明细卡（1–6 月靠右、7–12 月自动翻左，垂直钳位防溢出） */}
            {popoverState && (
              <div
                aria-hidden="true"
                className="recap-monthly-popover pointer-events-none absolute z-30 hidden md:block w-[336px] overflow-hidden rounded-card"
                style={{
                  top: `${popoverState.clampedTopPct}%`,
                  transform: "translateY(-50%)",
                  ...(popoverState.alignRight
                    ? { left: `calc(${popoverState.leftEdgePct}% + 12px)` }
                    : { right: `calc(${popoverState.rightEdgePct}% + 12px)` }),
                }}
              >
                <MonthlyDetailCardContent
                  monthItem={popoverState.monthItem}
                  focusedSegment={popoverState.focusedSegment}
                  legendMap={legendMap}
                />
              </div>
            )}
          </div>

          {/* 移动端（< md）点击月份柱后在图表正下方平滑展示同款海报明细卡 */}
          {mobileDetailState && (
            <div className="mt-3 md:hidden overflow-hidden rounded-card border border-line-strong bg-surface-elevated shadow-card">
              <MonthlyDetailCardContent
                monthItem={mobileDetailState.monthItem}
                focusedSegment={mobileDetailState.focusedSegment}
                legendMap={legendMap}
                interactiveList
                onSelectSegment={(seg) =>
                  setMobileMonth({
                    month: mobileDetailState.monthItem.month,
                    focusedWorkId: seg.workId,
                  })
                }
                onJumpToMonth={onJumpToMonth}
                onClose={() => setMobileMonth(null)}
              />
            </div>
          )}

          {/* 底部索引区：单排纯海报封面廊（主力作品）+ 居中轻量日常形态色标条 */}
          {(featuredWorksLegend.length > 0 ||
            featuredTagsLegend.length > 0) && (
            <div className="mt-5">
              {/* 主力作品单排纯海报封面廊（适配最多 10 张封面：桌面单排居中不溢出，小屏优雅折行） */}
              {featuredWorksLegend.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 lg:gap-3 pt-1">
                  {featuredWorksLegend.map((item) => {
                    const annual = workAnnualSummary.get(item.workId);
                    const workColorVar = resolveSlotColorVar(
                      item.colorSlot,
                      "work",
                    );
                    const isLocked = lockedWorkId === item.workId;
                    const isActive = trajectoryWorkId === item.workId;
                    const isDimmed = trajectoryWorkId !== null && !isActive;
                    const posterUrl = annual?.posterUrl ?? null;
                    const coverUrl = item.coverUrl ?? annual?.coverUrl ?? null;
                    const hasThumbMedia = Boolean(
                      (posterUrl ?? "").trim() || (coverUrl ?? "").trim(),
                    );
                    const slotStyle = {
                      "--gallery-slot-color": workColorVar,
                    } as CSSProperties;

                    return (
                      <button
                        key={item.workId}
                        type="button"
                        style={slotStyle}
                        data-locked={isLocked ? "true" : "false"}
                        data-dimmed={isDimmed ? "true" : "false"}
                        onMouseEnter={() => setHoveredLegendId(item.workId)}
                        onMouseLeave={() => setHoveredLegendId(null)}
                        onFocus={() => setHoveredLegendId(item.workId)}
                        onBlur={() => setHoveredLegendId(null)}
                        onClick={() => toggleLockWork(item.workId)}
                        aria-pressed={isLocked}
                        aria-label={`${item.title}（${isLocked ? "点击取消锁定" : "点击锁定"}全年轨迹）`}
                        title={item.title}
                        className="recap-gallery-item group shrink-0 cursor-pointer rounded-md p-0"
                      >
                        {/* 悬停 / 聚焦浮现的紧凑高对比作品名提示签 */}
                        <span
                          aria-hidden="true"
                          className="recap-gallery-tooltip pointer-events-none absolute bottom-[calc(100%+9px)] left-1/2 z-30 flex -translate-x-1/2 translate-y-1 items-center gap-1.5 rounded-control px-2.5 py-1 text-[11px] font-medium leading-none whitespace-nowrap opacity-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
                        >
                          <span
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: workColorVar }}
                          />
                          <span className="max-w-[180px] truncate">
                            {item.title}
                          </span>
                          <span
                            aria-hidden="true"
                            className="recap-gallery-tooltip-arrow absolute -bottom-[4.5px] left-1/2 size-2 -translate-x-1/2 rotate-45"
                          />
                        </span>

                        {/* 纯竖版海报卡片（50×68 / sm: 54×74）+ 底部 3.5px 主题色标识条 */}
                        <span className="recap-gallery-poster relative block h-[68px] w-[50px] sm:h-[74px] sm:w-[54px] overflow-hidden rounded-md border border-line/80 bg-surface-muted">
                          {hasThumbMedia ? (
                            <CoverMedia
                              coverUrl={coverUrl}
                              posterUrl={posterUrl}
                              orientation="portrait"
                              title={item.title}
                              sizePreset="thumb"
                              framed={false}
                              className="h-full w-full"
                            />
                          ) : (
                            <span
                              className="flex h-full w-full flex-col justify-between p-1.5 text-left"
                              style={{
                                background: `linear-gradient(155deg, color-mix(in srgb, ${workColorVar} 24%, var(--bg-surface)) 0%, color-mix(in srgb, ${workColorVar} 8%, var(--bg-surface-muted)) 100%)`,
                              }}
                            >
                              <span
                                aria-hidden="true"
                                className="h-[2.5px] w-4 rounded-full"
                                style={{ backgroundColor: workColorVar }}
                              />
                              <span
                                className="pb-1 text-lg font-bold leading-none tracking-tight"
                                style={{ color: workColorVar }}
                              >
                                {item.title.slice(0, 1)}
                              </span>
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 bottom-0 h-[3.5px]"
                            style={{ backgroundColor: workColorVar }}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 日常形态极简居中色标条（无多余分割线、无「其他作品与日常」项） */}
              {featuredTagsLegend.length > 0 && (
                <div
                  className={cn(
                    "flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5",
                    featuredWorksLegend.length > 0 && "mt-3.5",
                  )}
                >
                  {featuredTagsLegend.map((item) => {
                    const isLocked = lockedWorkId === item.tagId;
                    const isActive = trajectoryWorkId === item.tagId;
                    const isDimmed = trajectoryWorkId !== null && !isActive;

                    return (
                      <button
                        key={item.tagId}
                        type="button"
                        onMouseEnter={() => setHoveredLegendId(item.tagId)}
                        onMouseLeave={() => setHoveredLegendId(null)}
                        onFocus={() => setHoveredLegendId(item.tagId)}
                        onBlur={() => setHoveredLegendId(null)}
                        onClick={() => toggleLockWork(item.tagId)}
                        aria-pressed={isLocked}
                        className={cn(
                          "recap-mini-index-btn inline-flex items-center gap-1.5 rounded-control px-1.5 py-0.5 text-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                          isLocked
                            ? "bg-surface-muted/85 text-ink font-semibold"
                            : "text-ink-secondary hover:text-ink",
                          isDimmed && "opacity-35",
                        )}
                      >
                        <SegmentSwatch
                          kind="tag"
                          colorSlot={item.colorSlot}
                          size="md"
                        />
                        <span className="max-w-[120px] truncate">
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </ScrollReveal>
    </section>
  );
}
