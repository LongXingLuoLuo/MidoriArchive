import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Check, ChevronDown, Share2 } from "lucide-react";
import type {
  RecapDailyActivityItem,
  RecapOverview,
  RecapStreamRef,
} from "@/shared/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/web/components/ui";
import { UploaderAvatar } from "@/web/components/UploaderAvatar";
import { cn } from "@/web/lib/utils";
import { CountUp, ScrollReveal } from "./RecapMotion";
import {
  cleanStreamDisplayTitle,
  formatPct,
  formatRecapDuration,
} from "./recapUtils";

export interface RecapHeroSectionProps {
  year: number;
  availableYears: number[];
  streamerName: string;
  streamerUid?: string | null;
  streamerAvatarUrl: string | null;
  overview: RecapOverview;
  dailyActivity: RecapDailyActivityItem[];
  switching?: boolean;
  onSelectYear: (year: number) => void;
  onOpenStream: (streamId: string) => void;
  onOpenShare?: () => void;
}

const DAY_SEC = 86400;
const HEATMAP_LEVELS = [0, 1, 2, 3, 4] as const;
const RECORD_HIGHLIGHT_CLASS =
  "whitespace-nowrap tabular-nums font-semibold text-ink text-[17px] sm:text-[20px]";

/** 紧凑无空格月日：2026-11-26 -> 11.26 */
function formatShortDotDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return dateStr;
  return `${match[2]}.${match[3]}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function resolveActivityLevel(
  item: RecapDailyActivityItem | undefined,
): 0 | 1 | 2 | 3 | 4 {
  if (!item || (item.durationSec <= 0 && item.streamCount <= 0)) return 0;
  const hours = item.durationSec / 3600;
  if (hours >= 6) return 4;
  if (hours >= 4) return 3;
  if (hours >= 2) return 2;
  return 1;
}

function formatActivityTooltip(
  dotDate: string,
  item: RecapDailyActivityItem | undefined,
): string {
  if (!item || (item.streamCount <= 0 && item.durationSec <= 0)) {
    return `${dotDate} · 未开播`;
  }
  const parts = [dotDate];
  if (item.streamCount > 0) {
    parts.push(`${item.streamCount} 场`);
  }
  if (item.durationSec > 0) {
    parts.push(formatRecapDuration(item.durationSec));
  }
  return parts.join(" · ");
}

export interface RecapHeroTitleProps {
  year: number;
  availableYears: number[];
  streamerName: string;
  streamerUid?: string | null;
  streamerAvatarUrl?: string | null;
  switching?: boolean;
  onSelectYear: (year: number) => void;
  onOpenShare?: () => void;
}

/** 01 开篇与空年份态共用的居中书封级衬线主标题（极简流光细边名牌 + 优雅斜体衬线大年份） */
export function RecapHeroTitle({
  year,
  availableYears,
  streamerName,
  streamerUid,
  streamerAvatarUrl,
  switching = false,
  onSelectYear,
  onOpenShare,
}: RecapHeroTitleProps) {
  const yearOptions = useMemo(() => {
    const merged = new Set<number>(availableYears);
    merged.add(year);
    return Array.from(merged).sort((a, b) => b - a);
  }, [availableYears, year]);

  const canSwitchYear = yearOptions.length > 1;
  const trimmedUid = streamerUid?.trim() ?? "";
  const spaceHref = trimmedUid
    ? `https://space.bilibili.com/${encodeURIComponent(trimmedUid)}`
    : null;

  const plaqueInner = (
    <>
      <span aria-hidden="true" className="recap-plaque-border-glow" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-pill overflow-hidden"
      >
        <span className="recap-plaque-sheen" />
      </span>
      <UploaderAvatar
        url={streamerAvatarUrl}
        name={streamerName}
        size="md"
        className="recap-plaque-avatar relative z-10 h-11 w-11 sm:h-12 sm:w-12 border border-line-strong/75"
      />
      <span className="recap-hero-serif recap-plaque-name relative z-10 text-xl sm:text-2xl font-medium text-ink tracking-[0.12em] leading-none">
        {streamerName}
      </span>
    </>
  );

  const plaqueClassName =
    "recap-streamer-plaque relative inline-flex items-center gap-3.5 sm:gap-4 rounded-pill pl-2 pr-6 sm:pr-7 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-4 focus-visible:ring-offset-canvas";

  return (
    <div className="flex flex-col items-center text-center gap-4 sm:gap-5 min-w-0">
      {spaceHref ? (
        <a
          href={spaceHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`前往 ${streamerName} 的 B 站个人空间`}
          title={`前往 ${streamerName} 的 B 站个人空间`}
          className={plaqueClassName}
        >
          {plaqueInner}
        </a>
      ) : (
        <div className={plaqueClassName}>{plaqueInner}</div>
      )}

      <h1 className="recap-hero-serif min-w-0">
        <span className="flex flex-wrap items-baseline justify-center gap-x-3 text-3xl sm:text-4xl md:text-[42px] font-semibold text-ink tracking-[-0.01em] leading-[1.12]">
          {canSwitchYear ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={switching}
                  aria-label={`当前查看 ${year} 年直播回顾，点击切换年份`}
                  className={cn(
                    "group inline-flex items-baseline gap-1 -mx-1.5 px-1.5 py-0.5 rounded-control",
                    "recap-hero-year-serif text-4xl sm:text-5xl md:text-[56px] font-semibold text-ink tracking-[0.01em] leading-none transition-colors duration-150 cursor-pointer",
                    "border-b border-dashed border-line-strong/80 min-[1360px]:border-transparent min-[1360px]:hover:border-line-accent",
                    "hover:text-accent hover:bg-accent-soft/55 data-[state=open]:text-accent data-[state=open]:bg-accent-soft/75",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  )}
                >
                  <span className="pr-0.5">{year}</span>
                  <ChevronDown
                    className={cn(
                      "size-4 sm:size-5 self-center text-ink-secondary/80 transition-transform duration-150",
                      "group-hover:text-accent group-data-[state=open]:text-accent group-data-[state=open]:rotate-180",
                      "min-[1360px]:hidden",
                    )}
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="center"
                sideOffset={8}
                className="min-w-[8rem]"
              >
                {yearOptions.map((y) => {
                  const active = y === year;
                  return (
                    <DropdownMenuItem
                      key={y}
                      onSelect={() => {
                        if (!active) onSelectYear(y);
                      }}
                      className={cn(
                        "justify-between text-sm tabular-nums",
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
            <span className="recap-hero-year-serif text-4xl sm:text-5xl md:text-[56px] font-semibold text-ink tracking-[0.01em] leading-none pr-0.5">
              {year}
            </span>
          )}
          <span>直播回顾</span>
        </span>
      </h1>

      {onOpenShare && (
        <button
          type="button"
          disabled={switching}
          onClick={onOpenShare}
          className={cn(
            "min-[1360px]:hidden inline-flex items-center gap-1.5 rounded-pill border border-line bg-surface/85 px-3 py-1 text-xs font-medium text-ink-secondary transition-colors duration-150 cursor-pointer",
            "hover:border-line-accent hover:text-accent hover:bg-accent-soft/50",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            "disabled:opacity-40 disabled:pointer-events-none",
          )}
        >
          <Share2 className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
          <span>分享年度海报</span>
        </button>
      )}
    </div>
  );
}

interface HeatmapCellData {
  key: string;
  date: string;
  dotDate: string;
  level: 0 | 1 | 2 | 3 | 4;
  tooltip: string;
}

interface ActiveTooltipState {
  key: string;
  text: string;
  x: number;
  top: number;
  bottom: number;
  wrapperWidth: number;
  wrapperHeight: number;
}

/** 通栏 365/366 天全年开播微缩点阵 */
function YearlyActivityMatrix({
  year,
  daysInYear,
  activeDays,
  dailyActivity,
}: {
  year: number;
  daysInYear: number;
  activeDays: number;
  dailyActivity: RecapDailyActivityItem[];
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [tooltip, setTooltip] = useState<ActiveTooltipState | null>(null);

  const { totalWeeks, slots, monthTicks } = useMemo(() => {
    const byDate = new Map<string, RecapDailyActivityItem>();
    for (const item of dailyActivity) {
      if (item.date) {
        byDate.set(item.date, item);
      }
    }

    const jan1 = new Date(year, 0, 1);
    const startOffset = (jan1.getDay() + 6) % 7; // 周一 = 0 .. 周日 = 6
    const weeks = Math.ceil((startOffset + daysInYear) / 7);
    const totalSlots = weeks * 7;

    const builtSlots: Array<HeatmapCellData | null> = new Array(totalSlots).fill(
      null,
    );
    const ticks: Array<{ month: number; label: string; colStart: number; span: number }> = [];
    const seenMonths = new Set<number>();

    for (let dayIdx = 0; dayIdx < daysInYear; dayIdx++) {
      const d = new Date(year, 0, 1 + dayIdx);
      const m = d.getMonth();
      const dayOfMonth = d.getDate();
      const slotIdx = startOffset + dayIdx;
      const weekCol = Math.floor(slotIdx / 7);

      if (!seenMonths.has(m)) {
        seenMonths.add(m);
        ticks.push({
          month: m + 1,
          label: `${m + 1}月`,
          colStart: weekCol + 1,
          span: Math.min(3, weeks - weekCol),
        });
      }

      const isoDate = `${year}-${pad2(m + 1)}-${pad2(dayOfMonth)}`;
      const dotDate = `${year}.${pad2(m + 1)}.${pad2(dayOfMonth)}`;
      const activity = byDate.get(isoDate);

      builtSlots[slotIdx] = {
        key: isoDate,
        date: isoDate,
        dotDate,
        level: resolveActivityLevel(activity),
        tooltip: formatActivityTooltip(dotDate, activity),
      };
    }

    return { totalWeeks: weeks, slots: builtSlots, monthTicks: ticks };
  }, [year, daysInYear, dailyActivity]);

  const showTooltipForCell = useCallback(
    (cell: HeatmapCellData, el: HTMLButtonElement) => {
      const wrap = wrapperRef.current;
      if (!wrap) return;
      const wrapRect = wrap.getBoundingClientRect();
      const cellRect = el.getBoundingClientRect();
      setTooltip({
        key: cell.key,
        text: cell.tooltip,
        x: cellRect.left - wrapRect.left + cellRect.width / 2,
        top: cellRect.top - wrapRect.top,
        bottom: cellRect.bottom - wrapRect.top,
        wrapperWidth: wrapRect.width,
        wrapperHeight: wrapRect.height,
      });
    },
    [],
  );

  const clearTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  const tooltipStyle = useMemo<CSSProperties | undefined>(() => {
    if (!tooltip) return undefined;
    const ratio = tooltip.wrapperWidth > 0 ? tooltip.x / tooltip.wrapperWidth : 0.5;
    const placeBelow = tooltip.top < 42;
    const verticalStyle: CSSProperties = placeBelow
      ? { top: `${tooltip.bottom + 8}px` }
      : { bottom: `${tooltip.wrapperHeight - tooltip.top + 8}px` };

    if (ratio < 0.16) {
      return {
        ...verticalStyle,
        left: `${Math.max(4, tooltip.x - 10)}px`,
      };
    }
    if (ratio > 0.84) {
      return {
        ...verticalStyle,
        right: `${Math.max(4, tooltip.wrapperWidth - tooltip.x - 10)}px`,
      };
    }
    return {
      ...verticalStyle,
      left: `${tooltip.x}px`,
      transform: "translateX(-50%)",
    };
  }, [tooltip]);

  const gridTemplateColumns = `repeat(${totalWeeks}, minmax(10px, 1fr))`;

  return (
    <div
      ref={wrapperRef}
      className="relative min-w-0 pt-2 sm:pt-3"
      onMouseLeave={clearTooltip}
    >
      {/* 悬停 / 键盘聚焦轻提示（位于滚动容器外，避免被裁切） */}
      {tooltip && tooltipStyle && (
        <div
          role="tooltip"
          style={tooltipStyle}
          className="recap-heatmap-tooltip pointer-events-none absolute z-30 whitespace-nowrap rounded-control px-2.5 py-1 text-xs font-medium tabular-nums"
        >
          {tooltip.text}
        </div>
      )}

      {/* 移动端 390px 下容器可横向轻滑，绝不引起整页溢出 */}
      <div
        onScroll={clearTooltip}
        className="overflow-x-auto ui-scrollbar-none -mx-1 px-1 py-1"
      >
        <div className="min-w-[660px] space-y-2">
          {/* 1月–12月 极简刻度 */}
          <div
            aria-hidden="true"
            className="grid gap-[3px]"
            style={{ gridTemplateColumns }}
          >
            {monthTicks.map((tick) => (
              <span
                key={tick.month}
                style={{
                  gridColumn: `${tick.colStart} / span ${tick.span}`,
                  gridRow: 1,
                }}
                className="text-[11px] leading-none text-ink-muted tabular-nums select-none whitespace-nowrap"
              >
                {tick.label}
              </span>
            ))}
          </div>

          {/* 53 周 × 7 天微缩网格 */}
          <div
            role="group"
            aria-label={`${year} 年全年每日开播活跃点阵`}
            className="grid gap-[3px]"
            style={{
              gridTemplateColumns,
              gridTemplateRows: "repeat(7, minmax(0, 1fr))",
              gridAutoFlow: "column",
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                clearTooltip();
              }
            }}
          >
            {slots.map((cell, idx) =>
              cell ? (
                <button
                  key={cell.key}
                  type="button"
                  aria-label={cell.tooltip}
                  onMouseEnter={(e) => showTooltipForCell(cell, e.currentTarget)}
                  onFocus={(e) => showTooltipForCell(cell, e.currentTarget)}
                  onClick={(e) => showTooltipForCell(cell, e.currentTarget)}
                  style={{
                    backgroundColor: `var(--heatmap-${cell.level})`,
                  }}
                  className="recap-heatmap-cell relative aspect-square w-full cursor-pointer"
                />
              ) : (
                <span
                  key={`pad-${idx}`}
                  aria-hidden="true"
                  className="aspect-square w-full"
                />
              ),
            )}
          </div>
        </div>
      </div>

      {/* 底部极简色阶图例与注脚 */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-ink-muted tabular-nums">
        <div
          aria-hidden="true"
          className="inline-flex items-center gap-1.5 select-none"
        >
          <span>浅</span>
          <span className="inline-flex items-center gap-[3px]">
            {HEATMAP_LEVELS.map((level) => (
              <span
                key={level}
                style={{ backgroundColor: `var(--heatmap-${level})` }}
                className="size-2.5 rounded-[2px]"
              />
            ))}
          </span>
          <span>深</span>
        </div>
        <div className="ml-auto">
          {activeDays} / {daysInYear} 天
        </div>
      </div>
    </div>
  );
}

/** 行内场次链接：直角引号包裹、连续柔和下划线，无外链小箭头 */
function InlineStreamLink({
  stream,
  tooltipExtra,
  onOpenStream,
}: {
  stream: RecapStreamRef;
  tooltipExtra?: string;
  onOpenStream: (streamId: string) => void;
}) {
  const displayTitle = cleanStreamDisplayTitle(stream.title);
  const datePrefix = formatShortDotDate(stream.streamDate);
  const titleAttr = tooltipExtra
    ? `${stream.title}（${tooltipExtra}）`
    : stream.title;

  return (
    <button
      type="button"
      title={titleAttr}
      onClick={() => onOpenStream(stream.id)}
      className="group inline text-left text-ink/90 underline decoration-line-strong decoration-1 underline-offset-[5px] transition-colors hover:text-accent hover:decoration-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:rounded-sm cursor-pointer break-words"
    >
      <span
        aria-hidden="true"
        className="text-ink-muted group-hover:text-accent/80"
      >
        「
      </span>
      {datePrefix && (
        <>
          <span className="tabular-nums text-ink-secondary group-hover:text-accent/90">
            {datePrefix}
          </span>{" "}
        </>
      )}
      <span>{displayTitle}</span>
      <span
        aria-hidden="true"
        className="text-ink-muted group-hover:text-accent/80"
      >
        」
      </span>
    </button>
  );
}

export function RecapHeroSection({
  year,
  availableYears,
  streamerName,
  streamerUid,
  streamerAvatarUrl,
  overview,
  dailyActivity,
  switching = false,
  onSelectYear,
  onOpenStream,
  onOpenShare,
}: RecapHeroSectionProps) {
  const totalHours = overview.totalDurationSec / 3600;
  const daysInYear =
    (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
  const activeDayPct = (overview.activeDays / daysInYear) * 100;

  const {
    longestStream,
    longestSliding24h,
    longestStreak,
    latestEnd,
    latestStart,
    shortestRest,
  } = overview.records;

  const isSliding24hSameAsLongestStream = Boolean(
    longestSliding24h &&
      longestStream &&
      longestSliding24h.streams.length === 1 &&
      longestStream.streams.length >= 1 &&
      longestSliding24h.streams[0]!.id === longestStream.streams[0]!.id &&
      longestSliding24h.durationSec === longestStream.durationSec,
  );
  const hasSliding24h = Boolean(
    longestSliding24h && !isSliding24hSameAsLongestStream,
  );
  const isLatestSameStream = Boolean(
    latestStart && latestEnd && latestStart.stream.id === latestEnd.stream.id,
  );
  const hasStreak = Boolean(longestStreak && longestStreak.days > 1);
  const hasAnyRecord = Boolean(
    longestStream ||
      hasSliding24h ||
      latestStart ||
      latestEnd ||
      shortestRest ||
      hasStreak,
  );
  const longestStreamPrimary = longestStream?.streams[0] ?? null;

  return (
    <section id="recap-hero" className="scroll-mt-20 space-y-10 sm:space-y-12">
      {/* 01 年度总览开篇：暖纸无框排版 + 叙事陪伴文案 + 全年 365/366 天开播点阵 */}
      <ScrollReveal>
        <div className="pt-2 sm:pt-4 space-y-6 sm:space-y-7">
          <div className="space-y-4 sm:space-y-5">
            <RecapHeroTitle
              year={year}
              availableYears={availableYears}
              streamerName={streamerName}
              streamerUid={streamerUid}
              streamerAvatarUrl={streamerAvatarUrl}
              switching={switching}
              onSelectYear={onSelectYear}
              onOpenShare={onOpenShare}
            />

            <p className="mx-auto text-center text-[15px] sm:text-[17px] leading-[1.8] text-ink-secondary max-w-4xl text-pretty">
              这一年，
              <span className="tabular-nums">{daysInYear}</span> 天里有{" "}
              <CountUp
                value={overview.activeDays}
                className="font-semibold text-ink text-[17px] sm:text-[19px]"
              />{" "}
              天花店开着门，累计陪伴{" "}
              <CountUp
                value={totalHours}
                decimals={totalHours >= 100 ? 0 : 1}
                className="font-semibold text-ink text-[17px] sm:text-[19px]"
              />{" "}
              小时，承包了奶糖花{" "}
              <span className="font-semibold text-ink tabular-nums text-[17px] sm:text-[19px] whitespace-nowrap">
                {formatPct(activeDayPct)}
              </span>{" "}
              的夜晚。
            </p>
          </div>

          <YearlyActivityMatrix
            year={year}
            daysInYear={daysInYear}
            activeDays={overview.activeDays}
            dailyActivity={dailyActivity}
          />
        </div>
      </ScrollReveal>

      {/* 年度最肝纪录 · 开放暖纸年报速记 */}
      {hasAnyRecord && (
        <ScrollReveal delayMs={80}>
          <div className="py-2 sm:py-3">
            {/* 克制杂志眉标 */}
            <div className="flex items-center gap-2.5 text-xs font-medium uppercase text-accent recap-eyebrow mb-4 sm:mb-5">
              <span className="font-mono">RECORDS</span>
              <span className="h-px w-5 bg-line-accent" aria-hidden="true" />
              <span>年度最肝纪录</span>
            </div>

            <ul className="space-y-3.5 sm:space-y-4 text-base sm:text-lg leading-relaxed text-ink-secondary">
              {/* 1. 最长单场 */}
              {longestStream && (
                <li className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                  />
                  <p className="min-w-0">
                    今年最能熬的一场一口气播了{" "}
                    <span className={RECORD_HIGHLIGHT_CLASS}>
                      {formatRecapDuration(longestStream.durationSec)}
                    </span>
                    {longestStreamPrimary && (
                      <>
                        ：
                        <InlineStreamLink
                          stream={longestStreamPrimary}
                          onOpenStream={onOpenStream}
                        />
                      </>
                    )}
                    {isSliding24hSameAsLongestStream && (
                      <span className="text-ink-muted">
                        （也是全年最拼的 24 小时）
                      </span>
                    )}
                  </p>
                </li>
              )}

              {/* 2. 任意 24 小时最长（与最长单场不同场时展示） */}
              {hasSliding24h && longestSliding24h && (
                <li className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                  />
                  <p className="min-w-0">
                    最拼的 24 小时里累计播了{" "}
                    <span className={RECORD_HIGHLIGHT_CLASS}>
                      {formatRecapDuration(longestSliding24h.durationSec)}
                    </span>
                    {longestSliding24h.streams.length > 0 && (
                      <>
                        ：
                        <InlineStreamLink
                          stream={longestSliding24h.streams[0]!}
                          onOpenStream={onOpenStream}
                        />
                        {longestSliding24h.streams.length >= 2 && (
                          <>
                            {" 接力 "}
                            <InlineStreamLink
                              stream={longestSliding24h.streams[1]!}
                              onOpenStream={onOpenStream}
                            />
                          </>
                        )}
                        {longestSliding24h.streams.length > 2 && (
                          <>
                            {" 等 "}
                            <span className="whitespace-nowrap tabular-nums">
                              {longestSliding24h.streams.length}
                            </span>
                            {" 场"}
                          </>
                        )}
                      </>
                    )}
                  </p>
                </li>
              )}

              {/* 3. 最晚开播 & 最晚下播：同场合写，不同场分两句 */}
              {isLatestSameStream && latestStart && latestEnd ? (
                <li className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                  />
                  <p className="min-w-0">
                    最离谱的一次作息，
                    <span className={RECORD_HIGHLIGHT_CLASS}>
                      {latestStart.isNextDay
                        ? `次日 ${latestStart.clock}`
                        : latestStart.clock}
                    </span>
                    {" 才开播，一直播到 "}
                    <span className={RECORD_HIGHLIGHT_CLASS}>
                      {latestEnd.isNextDay || latestEnd.effectiveSec >= DAY_SEC
                        ? `次日 ${latestEnd.clock}`
                        : latestEnd.clock}
                    </span>
                    {" 才肯收工："}
                    <InlineStreamLink
                      stream={latestEnd.stream}
                      onOpenStream={onOpenStream}
                    />
                  </p>
                </li>
              ) : (
                <>
                  {latestStart && (
                    <li className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                      />
                      <p className="min-w-0">
                        {latestStart.isNextDay ? (
                          <>
                            最晚的一次深夜突击，
                            <span className={RECORD_HIGHLIGHT_CLASS}>
                              次日 {latestStart.clock}
                            </span>
                            {" 才刚打开直播间："}
                          </>
                        ) : (
                          <>
                            全年最晚开播的一场，直到{" "}
                            <span className={RECORD_HIGHLIGHT_CLASS}>
                              {latestStart.clock}
                            </span>
                            {" 才点亮直播间："}
                          </>
                        )}
                        <InlineStreamLink
                          stream={latestStart.stream}
                          onOpenStream={onOpenStream}
                        />
                      </p>
                    </li>
                  )}

                  {latestEnd && (
                    <li className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                      />
                      <p className="min-w-0">
                        {latestEnd.effectiveSec >= 32 * 3600 ? (
                          <>
                            熬得最狠的一轮，直接播到了{" "}
                            <span className={RECORD_HIGHLIGHT_CLASS}>
                              次日 {latestEnd.clock}
                            </span>
                            {" 才收工："}
                          </>
                        ) : latestEnd.effectiveSec >= 29 * 3600 ? (
                          <>
                            熬得最深的一晚，几乎到天亮才在{" "}
                            <span className={RECORD_HIGHLIGHT_CLASS}>
                              次日 {latestEnd.clock}
                            </span>
                            {" 说晚安："}
                          </>
                        ) : latestEnd.effectiveSec >= DAY_SEC ||
                          latestEnd.isNextDay ? (
                          <>
                            熬得最深的一晚，直到{" "}
                            <span className={RECORD_HIGHLIGHT_CLASS}>
                              次日 {latestEnd.clock}
                            </span>
                            {" 才肯说晚安："}
                          </>
                        ) : (
                          <>
                            全年收工最晚的一场，播到了{" "}
                            <span className={RECORD_HIGHLIGHT_CLASS}>
                              {latestEnd.clock}
                            </span>
                            ：
                          </>
                        )}
                        <InlineStreamLink
                          stream={latestEnd.stream}
                          onOpenStream={onOpenStream}
                        />
                      </p>
                    </li>
                  )}
                </>
              )}

              {/* 4. 最短休整 */}
              {shortestRest && (
                <li className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                  />
                  <p className="min-w-0">
                    {shortestRest.gapSec < 4 * 3600 ? (
                      <>
                        回血最快的一次，下播几乎没合眼，只隔了{" "}
                        <span className={RECORD_HIGHLIGHT_CLASS}>
                          {formatRecapDuration(shortestRest.gapSec)}
                        </span>
                        {" 就又回来开播："}
                      </>
                    ) : (
                      <>
                        回血最快的一次，下播只缓了{" "}
                        <span className={RECORD_HIGHLIGHT_CLASS}>
                          {formatRecapDuration(shortestRest.gapSec)}
                        </span>
                        {" 就又继续开播："}
                      </>
                    )}
                    <InlineStreamLink
                      stream={shortestRest.previousStream}
                      tooltipExtra={
                        shortestRest.previousEndClock
                          ? `${shortestRest.previousEndClock} 下播`
                          : undefined
                      }
                      onOpenStream={onOpenStream}
                    />
                    <span
                      aria-hidden="true"
                      className="mx-1 text-ink-muted"
                    >
                      →
                    </span>
                    <InlineStreamLink
                      stream={shortestRest.nextStream}
                      tooltipExtra={
                        shortestRest.nextStartClock
                          ? `${shortestRest.nextStartClock} 开播`
                          : undefined
                      }
                      onOpenStream={onOpenStream}
                    />
                  </p>
                </li>
              )}

              {/* 5. 最长连续开播 */}
              {hasStreak && longestStreak && (
                <li className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[11px] sm:mt-[12px] size-1.5 rounded-full bg-accent/70 shrink-0"
                  />
                  <p className="min-w-0">
                    全年最能扛的一段，一口气连续开播了{" "}
                    <span className={RECORD_HIGHLIGHT_CLASS}>
                      {longestStreak.days} 天
                    </span>
                    （
                    <span className="whitespace-nowrap tabular-nums">
                      {formatShortDotDate(longestStreak.startDate)} –{" "}
                      {formatShortDotDate(longestStreak.endDate)}
                    </span>
                    ）
                  </p>
                </li>
              )}
            </ul>
          </div>
        </ScrollReveal>
      )}
    </section>
  );
}
