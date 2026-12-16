import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Clock,
  Film,
  Flame,
  Gamepad2,
  Radio,
  Sparkles,
  Timer,
  Trophy,
} from "lucide-react";
import type { RecapOverview, RecapRecordItem, RecapStreamRef } from "@/shared/types";
import { Badge } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { CountUp, ScrollReveal } from "./RecapMotion";
import {
  cleanStreamDisplayTitle,
  formatDateSpan,
  formatPct,
  formatRecapDuration,
  formatShortCnDate,
} from "./recapUtils";

export interface RecapHeroSectionProps {
  year: number;
  availableYears: number[];
  streamerName: string;
  overview: RecapOverview;
  switching?: boolean;
  onSelectYear: (year: number) => void;
  onOpenStream: (streamId: string) => void;
}

function DeltaPill({
  deltaPct,
  prevYear,
}: {
  deltaPct: number | null;
  prevYear: number;
}) {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return null;
  const isUp = deltaPct > 0;
  const isFlat = Math.abs(deltaPct) < 0.05;
  const Icon = isUp ? ArrowUpRight : ArrowDownRight;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-pill px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        isFlat
          ? "bg-surface-muted text-ink-muted"
          : isUp
            ? "bg-accent-soft text-accent-soft-text"
            : "bg-surface-muted text-ink-secondary",
      )}
      title={`较 ${prevYear} 年变化`}
    >
      {!isFlat && <Icon className="size-3" strokeWidth={2} aria-hidden="true" />}
      <span>
        {isFlat ? "持平" : `${isUp ? "+" : ""}${deltaPct.toFixed(1)}%`}
      </span>
      <span className="text-[10px] opacity-75">vs {prevYear}</span>
    </span>
  );
}

function RecordStreamLinks({
  streams,
  onOpenStream,
}: {
  streams: RecapStreamRef[];
  onOpenStream: (streamId: string) => void;
}) {
  if (streams.length === 0) return null;
  const visible = streams.slice(0, 2);
  const rest = streams.length - visible.length;

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {visible.map((s) => {
        const displayTitle = cleanStreamDisplayTitle(s.title);
        return (
          <button
            key={s.id}
            type="button"
            title={s.title}
            onClick={() => onOpenStream(s.id)}
            className="group inline-flex max-w-full items-center gap-1 rounded-control bg-surface-muted/55 px-2 py-1 text-left text-[11px] text-ink-secondary transition-colors hover:bg-accent-soft/70 hover:text-ink cursor-pointer"
          >
            <span className="font-mono text-[10px] text-ink-muted tabular-nums shrink-0">
              {formatShortCnDate(s.streamDate)}
            </span>
            <span className="truncate max-w-[160px] sm:max-w-[210px] font-medium">
              {displayTitle}
            </span>
            <ChevronRight
              className="size-3 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
              aria-hidden="true"
            />
          </button>
        );
      })}
      {rest > 0 && (
        <span className="text-[11px] text-ink-muted tabular-nums px-1">
          +{rest} 场
        </span>
      )}
    </div>
  );
}

function CompactRecordBlock({
  label,
  sublabel,
  record,
  onOpenStream,
}: {
  label: string;
  sublabel: string;
  record: RecapRecordItem | null;
  onOpenStream: (streamId: string) => void;
}) {
  return (
    <div className="flex flex-col justify-between py-3 sm:py-0 sm:px-5 first:pt-0 first:sm:pl-0 last:pb-0 last:sm:pr-0">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-secondary">{label}</span>
          <span className="text-[11px] text-ink-muted">{sublabel}</span>
        </div>
        {record ? (
          <>
            <div className="mt-1.5 text-lg sm:text-xl font-semibold tracking-tight text-ink tabular-nums">
              {formatRecapDuration(record.durationSec)}
            </div>
            <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
              {record.label}
            </p>
          </>
        ) : (
          <p className="mt-2 text-xs text-ink-muted">暂无记录</p>
        )}
      </div>
      {record && (
        <RecordStreamLinks streams={record.streams} onOpenStream={onOpenStream} />
      )}
    </div>
  );
}

export function RecapHeroSection({
  year,
  availableYears,
  streamerName,
  overview,
  switching = false,
  onSelectYear,
  onOpenStream,
}: RecapHeroSectionProps) {
  const totalHours = overview.totalDurationSec / 3600;
  const daysInYear =
    (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
  const activeDayPct = (overview.activeDays / daysInYear) * 100;

  const yearOptions = availableYears.includes(year)
    ? availableYears
    : [...availableYears, year].sort((a, b) => b - a);

  const { longestStream, longestCalendarDay, longestSliding24h, longestStreak } =
    overview.records;
  const hasAnyRecord = Boolean(
    longestStream || longestCalendarDay || longestSliding24h || longestStreak,
  );
  const isSliding24hSameAsLongestStream = Boolean(
    longestSliding24h &&
      longestStream &&
      longestSliding24h.streams.length === 1 &&
      longestStream.streams.length >= 1 &&
      longestSliding24h.streams[0]!.id === longestStream.streams[0]!.id &&
      longestSliding24h.durationSec === longestStream.durationSec,
  );
  const hasStreak = Boolean(longestStreak && longestStreak.days > 1);
  const longestStreamPrimary = longestStream?.streams[0] ?? null;
  const longestStreamDate = longestStreamPrimary?.streamDate ?? longestStream?.label ?? "";
  const longestStreamDisplayTitle = longestStreamPrimary
    ? cleanStreamDisplayTitle(longestStreamPrimary.title)
    : null;

  return (
    <section id="recap-hero" className="scroll-mt-20 space-y-6">
      {/* 顶部玻璃态年份胶囊切换条 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Sparkles className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-mono uppercase tracking-wider recap-eyebrow">
            Annual Archive
          </span>
          <span aria-hidden="true">·</span>
          <span>{streamerName}</span>
        </div>

        <div
          role="tablist"
          aria-label="选择年度报告年份"
          className="recap-glass-bar inline-flex self-start sm:self-auto w-fit max-w-full items-center gap-1 rounded-pill p-1 overflow-x-auto ui-scrollbar-none"
        >
          {yearOptions.map((y) => {
            const active = y === year;
            return (
              <button
                key={y}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={switching && active}
                onClick={() => onSelectYear(y)}
                className={cn(
                  "relative shrink-0 rounded-pill px-3.5 py-1 text-xs sm:text-sm font-medium tabular-nums transition-all duration-200 cursor-pointer",
                  active
                    ? "bg-accent text-accent-ink shadow-card"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-muted/70",
                )}
              >
                {y}
              </button>
            );
          })}
        </div>
      </div>

      {/* 主杂志风年度头图 + 核心大数字 */}
      <ScrollReveal>
        <div
          className="relative overflow-hidden rounded-card border border-line bg-surface shadow-card"
          style={{
            backgroundImage:
              "linear-gradient(135deg, var(--recap-hero-tint) 0%, var(--bg-surface) 58%)",
          }}
        >
          {/* 顶部编辑部标题区 */}
          <div className="px-5 sm:px-8 pt-6 sm:pt-8 pb-5 sm:pb-6 border-b border-line">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <div className="inline-flex items-center gap-2 text-[11px] font-medium uppercase text-accent recap-eyebrow">
                  <span className="font-mono">EDITION {year}</span>
                  <span className="h-px w-5 bg-line-accent" aria-hidden="true" />
                  <span>年度直播回顾</span>
                </div>
                <h1 className="text-3xl sm:text-4xl md:text-[42px] font-semibold tracking-tight text-ink leading-[1.12]">
                  {year} 年，一起走过的{" "}
                  <span className="text-accent tabular-nums">
                    <CountUp value={overview.totalStreams} />
                  </span>{" "}
                  场直播
                </h1>
                <p className="text-sm text-ink-secondary leading-relaxed max-w-2xl">
                  记录 {streamerName} 在 {year} 年的全部开播足迹、主力作品与高光时刻。
                  平均每场陪伴{" "}
                  <span className="font-medium text-ink tabular-nums">
                    {formatRecapDuration(overview.avgDurationSec)}
                  </span>
                  ，全年共有{" "}
                  <span className="font-medium text-ink tabular-nums">
                    {overview.activeDays}
                  </span>{" "}
                  个有直播的日子。
                </p>
              </div>

              {/* 右侧年份大水印数字（仅桌面端） */}
              <div
                aria-hidden="true"
                className="hidden lg:block select-none font-mono text-6xl font-semibold tracking-tighter text-ink/[0.07] tabular-nums leading-none"
              >
                {year}
              </div>
            </div>
          </div>

          {/* 4 栏核心统计数字 */}
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line">
            {/* 1. 总场次 */}
            <div className="p-5 sm:p-6 space-y-1.5 border-r lg:border-r-0 border-line">
              <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Radio className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" />
                <span>全年开播</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <CountUp
                  value={overview.totalStreams}
                  className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink"
                />
                <span className="text-xs text-ink-secondary">场</span>
              </div>
              <div className="pt-0.5 min-h-[20px]">
                {overview.prevYear ? (
                  <DeltaPill
                    deltaPct={overview.prevYear.streamsDeltaPct}
                    prevYear={overview.prevYear.year}
                  />
                ) : (
                  <span className="text-[11px] text-ink-muted">已收录公开场次</span>
                )}
              </div>
            </div>

            {/* 2. 总时长 */}
            <div className="p-5 sm:p-6 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Clock className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" />
                <span>累计直播时长</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <CountUp
                  value={totalHours}
                  decimals={totalHours >= 100 ? 0 : 1}
                  className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink"
                />
                <span className="text-xs text-ink-secondary">小时</span>
              </div>
              <div className="pt-0.5 min-h-[20px]">
                {overview.prevYear ? (
                  <DeltaPill
                    deltaPct={overview.prevYear.durationDeltaPct}
                    prevYear={overview.prevYear.year}
                  />
                ) : (
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    场均 {formatRecapDuration(overview.avgDurationSec)}
                  </span>
                )}
              </div>
            </div>

            {/* 3. 活跃天数 */}
            <div className="p-5 sm:p-6 space-y-1.5 border-r lg:border-r-0 border-line">
              <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                <CalendarDays className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" />
                <span>活跃开播天数</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <CountUp
                  value={overview.activeDays}
                  className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink"
                />
                <span className="text-xs text-ink-secondary">天</span>
              </div>
              <div className="pt-0.5 text-[11px] text-ink-muted tabular-nums">
                占全年 {formatPct(activeDayPct)}
              </div>
            </div>

            {/* 4. 体验作品 */}
            <div className="p-5 sm:p-6 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                <Gamepad2 className="size-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" />
                <span>作品涉猎</span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <CountUp
                  value={overview.uniqueGamesCount + overview.uniqueWatchCount}
                  className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink"
                />
                <span className="text-xs text-ink-secondary">部</span>
              </div>
              <div className="pt-0.5 flex items-center gap-2.5 text-[11px] text-ink-muted tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Gamepad2 className="size-3" aria-hidden="true" />
                  {overview.uniqueGamesCount} 游戏
                </span>
                <span className="inline-flex items-center gap-1">
                  <Film className="size-3" aria-hidden="true" />
                  {overview.uniqueWatchCount} 影音
                </span>
              </div>
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* 年度最肝纪录复合卡 */}
      {hasAnyRecord && (
        <ScrollReveal delayMs={80}>
          <div className="rounded-card border border-line bg-surface shadow-card overflow-hidden">
            <div className="flex items-center gap-2 px-5 sm:px-6 py-3 border-b border-line bg-surface-muted/40">
              <Trophy className="size-4 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs sm:text-sm font-semibold text-ink">
                年度最肝纪录
              </span>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {/* 主视觉：最长单场直播 */}
              {longestStream && (
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-line">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="accent">最长单场直播</Badge>
                      {longestStreamDate && (
                        <span className="font-mono text-xs text-ink-muted tabular-nums">
                          {longestStreamDate}
                        </span>
                      )}
                      {isSliding24hSameAsLongestStream && (
                        <span className="text-[11px] text-ink-muted">
                          · 亦为任意 24h 峰值
                        </span>
                      )}
                    </div>
                    <div className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink tabular-nums">
                      {formatRecapDuration(longestStream.durationSec)}
                    </div>
                    {longestStreamPrimary && longestStreamDisplayTitle && (
                      <p
                        className="text-sm text-ink-secondary line-clamp-1"
                        title={longestStreamPrimary.title}
                      >
                        {longestStreamDisplayTitle}
                      </p>
                    )}
                  </div>

                  {longestStreamPrimary && (
                    <button
                      type="button"
                      onClick={() => onOpenStream(longestStreamPrimary.id)}
                      className="group shrink-0 inline-flex items-center gap-1.5 self-start lg:self-center rounded-control border border-line-accent bg-accent-soft px-3.5 py-2 text-xs font-medium text-accent-soft-text transition-colors hover:bg-accent hover:text-accent-ink cursor-pointer"
                    >
                      <Timer className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>查看该场详情</span>
                      <ChevronRight
                        className="size-3.5 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>
              )}

              {/* 下方纪录栏：24h 峰值与最长单场同场时自然收合，避免大数字重复占位 */}
              {isSliding24hSameAsLongestStream ? (
                <div
                  className={cn(
                    "grid grid-cols-1 divide-y divide-line",
                    hasStreak && "sm:grid-cols-2 sm:divide-y-0 sm:divide-x",
                  )}
                >
                  <CompactRecordBlock
                    label="自然日最长累计"
                    sublabel="00:00 – 24:00"
                    record={longestCalendarDay}
                    onOpenStream={onOpenStream}
                  />
                  {hasStreak && longestStreak ? (
                    <div className="flex flex-col justify-between py-3 sm:py-0 sm:pl-5 last:pb-0">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
                            <Flame
                              className="size-3.5 text-accent shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>最长连续开播</span>
                          </span>
                          <span className="text-[11px] text-ink-muted">不间断</span>
                        </div>
                        <div className="mt-1.5 text-lg sm:text-xl font-semibold tracking-tight text-ink tabular-nums">
                          {longestStreak.days} 天
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-ink-muted tabular-nums">
                          {formatDateSpan(
                            longestStreak.startDate,
                            longestStreak.endDate,
                          )}
                        </p>
                      </div>
                      <p className="mt-2.5 text-[11px] text-ink-muted">
                        任意 24 小时最长与最长单场同场
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  {/* 自然日最长 vs 任意 24h 滑动窗口最长（不同场时三项独立展示） */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-line">
                    <CompactRecordBlock
                      label="自然日最长累计"
                      sublabel="00:00 – 24:00"
                      record={longestCalendarDay}
                      onOpenStream={onOpenStream}
                    />
                    <CompactRecordBlock
                      label="任意 24 小时最长"
                      sublabel="滑动窗口"
                      record={longestSliding24h}
                      onOpenStream={onOpenStream}
                    />
                  </div>

                  {/* 最长连续开播天数 */}
                  {hasStreak && longestStreak && (
                    <div className="pt-4 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs sm:text-sm text-ink-secondary">
                        <Flame
                          className="size-4 text-accent shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>最长连续开播</span>
                        <span className="font-semibold text-ink tabular-nums">
                          {longestStreak.days} 天不间断
                        </span>
                      </div>
                      <span className="text-xs font-mono text-ink-muted tabular-nums">
                        {formatDateSpan(longestStreak.startDate, longestStreak.endDate)}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </ScrollReveal>
      )}
    </section>
  );
}
