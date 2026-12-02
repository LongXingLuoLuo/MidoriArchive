import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Clock, RotateCcw, Search, X } from "lucide-react";
import { useSearchParams } from "react-router";
import type {
  PublicStreamActivityDayDto,
  PublicStreamDetailDto,
  PublicStreamSummaryDto,
} from "@/shared/types";
import {
  fetchPublicStreamDetail,
  fetchPublicStreams,
  isAbortError,
  PublicApiError,
} from "@/web/api/public";
import {
  StateView,
  StreamActivityHeatmap,
  StreamDetailDialog,
  StreamMiniCalendar,
  StreamTimelineCard,
  StreamTimelineCardSkeleton,
} from "@/web/components/domain";
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Switch,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

const LIST_PAGE_SIZE = 30;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function getCurrentBeijingMonth(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    if (year && month) return `${year}-${month}`;
  } catch {
    // Fallback to local clock if Intl timeZone is unavailable
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function parseValidMonth(raw: string | null): string | null {
  if (raw && MONTH_REGEX.test(raw)) return raw;
  return null;
}

function parseValidDate(raw: string | null): string | null {
  if (raw && DATE_REGEX.test(raw)) return raw;
  return null;
}

function parseHasActiveVideo(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

function formatMonthHeading(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  return `${match[1]} 年 ${Number(match[2])} 月`;
}

interface MonthStreamGroup {
  month: string;
  items: PublicStreamSummaryDto[];
}

function groupStreamsByMonth(
  streams: readonly PublicStreamSummaryDto[],
): MonthStreamGroup[] {
  const groups: MonthStreamGroup[] = [];
  const indexByMonth = new Map<string, number>();

  for (const stream of streams) {
    const monthKey = stream.streamDate.slice(0, 7);
    const existingIndex = indexByMonth.get(monthKey);
    if (existingIndex !== undefined) {
      groups[existingIndex].items.push(stream);
    } else {
      indexByMonth.set(monthKey, groups.length);
      groups.push({ month: monthKey, items: [stream] });
    }
  }

  return groups;
}

export function StreamsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const currentMonthBeijing = useMemo(() => getCurrentBeijingMonth(), []);

  const activeDate = parseValidDate(searchParams.get("date"));
  const activeMonth = activeDate
    ? null
    : parseValidMonth(searchParams.get("month"));
  const quickTag = searchParams.get("quickTag") ?? "";
  const hasActiveVideo = parseHasActiveVideo(
    searchParams.get("hasActiveVideo"),
  );
  const qParam = searchParams.get("q") ?? "";
  const activeStreamId = searchParams.get("stream");

  const [viewMonth, setViewMonth] = useState<string>(
    () => activeDate?.slice(0, 7) ?? activeMonth ?? currentMonthBeijing,
  );
  const userNavigatedMonthRef = useRef(false);

  const [mobileCalendarOpen, setMobileCalendarOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(qParam);
  const [items, setItems] = useState<PublicStreamSummaryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loadedRange, setLoadedRange] = useState<{ date: string | null; month: string | null }>({
    date: null,
    month: null,
  });
  const [availableQuickTags, setAvailableQuickTags] = useState<string[]>([]);
  const [activityDays, setActivityDays] = useState<
    PublicStreamActivityDayDto[]
  >([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [detailState, setDetailState] = useState<{
    streamId: string | null;
    detail: PublicStreamDetailDto | null;
    loading: boolean;
    error: string | null;
  }>({
    streamId: null,
    detail: null,
    loading: false,
    error: null,
  });
  const [detailReloadTick, setDetailReloadTick] = useState(0);

  const debounceRef = useRef<number | null>(null);
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const pendingRangeRef = useRef<{ date: string | null; month: string | null } | null>(null);
  const settledRangeRef = useRef(false);

  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

  // URL 中 date 或 month 变化时（如浏览器前进后退），同步左侧月历浏览月份
  useEffect(() => {
    if (activeDate) {
      setViewMonth(activeDate.slice(0, 7));
    } else if (activeMonth) {
      setViewMonth(activeMonth);
    }
  }, [activeDate, activeMonth]);

  const latestActiveMonth = useMemo(() => {
    if (activityDays.length === 0) return null;
    let latestDate = "";
    for (const day of activityDays) {
      if (day.streamCount > 0 && day.date > latestDate) {
        latestDate = day.date;
      }
    }
    return latestDate ? latestDate.slice(0, 7) : null;
  }, [activityDays]);

  const updateParams = useCallback(
    (patch: {
      month?: string | null;
      date?: string | null;
      quickTag?: string;
      hasActiveVideo?: boolean;
      q?: string;
      stream?: string | null;
    }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          // 清理遗留的旧双视图参数
          next.delete("view");

          if (patch.month !== undefined) {
            if (patch.month) next.set("month", patch.month);
            else next.delete("month");
          }

          if (patch.date !== undefined) {
            if (patch.date) next.set("date", patch.date);
            else next.delete("date");
          }

          if (patch.quickTag !== undefined) {
            if (patch.quickTag) next.set("quickTag", patch.quickTag);
            else next.delete("quickTag");
          }

          if (patch.hasActiveVideo !== undefined) {
            if (patch.hasActiveVideo) next.set("hasActiveVideo", "1");
            else next.delete("hasActiveVideo");
          }

          if (patch.q !== undefined) {
            const trimmed = patch.q.trim();
            if (trimmed) next.set("q", trimmed);
            else next.delete("q");
          }

          if (patch.stream !== undefined) {
            if (patch.stream) next.set("stream", patch.stream);
            else next.delete("stream");
          }

          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    if (searchInput.trim() === qParam.trim()) {
      return;
    }

    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      updateParams({ q: searchInput });
    }, 300);

    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [searchInput, qParam, updateParams]);

  useEffect(() => {
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchPublicStreams(
      {
        month: activeMonth,
        date: activeDate,
        hasActiveVideo,
        quickTag: quickTag || null,
        q: qParam,
        limit: LIST_PAGE_SIZE,
        offset: 0,
      },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const pending = pendingRangeRef.current;
        settledRangeRef.current = Boolean(
          pending && pending.date === activeDate && pending.month === activeMonth,
        );
        pendingRangeRef.current = null;
        setItems(res.items);
        setTotal(res.total);
        setLoadedRange({ date: activeDate, month: activeMonth });
        setAvailableQuickTags(res.availableQuickTags);
        setActivityDays(res.activityDays);
        setHasLoadedOnce(true);

        // 首次加载且未指定 URL month/date 且用户尚未手动翻月时，对齐最新有记录的月份
        if (
          !activeDate &&
          !activeMonth &&
          !userNavigatedMonthRef.current &&
          res.activityDays.length > 0
        ) {
          let latestDate = "";
          for (const day of res.activityDays) {
            if (day.streamCount > 0 && day.date > latestDate) {
              latestDate = day.date;
            }
          }
          if (latestDate) {
            setViewMonth(latestDate.slice(0, 7));
          }
        }
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : "直播记录加载失败，请稍后重试。",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [activeMonth, activeDate, hasActiveVideo, quickTag, qParam, reloadTick]);

  useLayoutEffect(() => {
    if (!settledRangeRef.current) return;
    settledRangeRef.current = false;
    const top = timelineRef.current?.getBoundingClientRect().top;
    if (top !== undefined && top < 120) {
      window.scrollTo({ top: window.scrollY + top - 120, behavior: "smooth" });
    }
  }, [items]);

  const handleLoadMore = async () => {
    if (loadingMore || items.length >= total) return;
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    setLoadingMore(true);

    try {
      const res = await fetchPublicStreams(
        {
          month: activeMonth,
          date: activeDate,
          hasActiveVideo,
          quickTag: quickTag || null,
          q: qParam,
          limit: LIST_PAGE_SIZE,
          offset: items.length,
        },
        controller.signal,
      );
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const appended = res.items.filter((x) => !seen.has(x.id));
        return [...prev, ...appended];
      });
      setTotal(res.total);
    } catch (err: unknown) {
      if (isAbortError(err)) return;
    } finally {
      if (!controller.signal.aborted) {
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    if (!activeStreamId) {
      setDetailState({
        streamId: null,
        detail: null,
        loading: false,
        error: null,
      });
      return;
    }

    const controller = new AbortController();
    setDetailState({
      streamId: activeStreamId,
      detail: null,
      loading: true,
      error: null,
    });

    fetchPublicStreamDetail(activeStreamId, controller.signal)
      .then((item) => {
        if (controller.signal.aborted) return;
        setDetailState({
          streamId: activeStreamId,
          detail: item,
          loading: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (err instanceof PublicApiError && err.status === 404) {
          setDetailState({
            streamId: activeStreamId,
            detail: null,
            loading: false,
            error: null,
          });
          return;
        }
        setDetailState({
          streamId: activeStreamId,
          detail: null,
          loading: false,
          error:
            err instanceof Error && err.message
              ? err.message
              : "场次详情加载失败，请稍后重试。",
        });
      });

    return () => {
      controller.abort();
    };
  }, [activeStreamId, detailReloadTick]);

  const openStreamDetail = useCallback(
    (id: string) => {
      updateParams({ stream: id });
    },
    [updateParams],
  );

  const closeStreamDetail = useCallback(() => {
    updateParams({ stream: null });
  }, [updateParams]);

  const handleDetailOpenChange = useCallback(
    (open: boolean) => {
      if (!open) closeStreamDetail();
    },
    [closeStreamDetail],
  );

  const handleDetailRetry = useCallback(() => {
    setDetailReloadTick((n) => n + 1);
  }, []);

  const handleViewMonthChange = useCallback((nextMonth: string) => {
    userNavigatedMonthRef.current = true;
    setViewMonth(nextMonth);
  }, []);

  const handleSelectDate = useCallback(
    (nextDate: string | null) => {
      if (nextDate !== activeDate || activeMonth !== null) {
        pendingRangeRef.current = { date: nextDate, month: null };
      }
      if (nextDate) {
        userNavigatedMonthRef.current = true;
        setViewMonth(nextDate.slice(0, 7));
      }
      updateParams({ date: nextDate, month: null });
      setMobileCalendarOpen(false);
    },
    [activeDate, activeMonth, updateParams],
  );

  const handleToggleFilterMonth = useCallback(
    (nextMonth: string | null) => {
      if (nextMonth !== activeMonth || activeDate !== null) {
        pendingRangeRef.current = { date: null, month: nextMonth };
      }
      if (nextMonth) {
        userNavigatedMonthRef.current = true;
        setViewMonth(nextMonth);
      }
      updateParams({ month: nextMonth, date: null });
      setMobileCalendarOpen(false);
    },
    [activeDate, activeMonth, updateParams],
  );

  const handleResetRange = useCallback(() => {
    updateParams({ month: null, date: null });
    setMobileCalendarOpen(false);
  }, [updateParams]);

  const handleSearchKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      updateParams({ q: searchInput });
    }
  };

  const handleClearSearch = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSearchInput("");
    updateParams({ q: "" });
  };

  const hasRangeFilter = Boolean(activeDate || activeMonth);
  const hasContentFilters = Boolean(
    quickTag || hasActiveVideo || qParam.trim().length > 0,
  );
  const hasAnyFilter = hasRangeFilter || hasContentFilters;

  const handleClearAllFilters = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSearchInput("");
    updateParams({
      month: null,
      date: null,
      quickTag: "",
      hasActiveVideo: false,
      q: "",
    });
  };

  const isCurrentDetailState =
    Boolean(activeStreamId) && detailState.streamId === activeStreamId;
  const activeDetail = isCurrentDetailState ? detailState.detail : null;
  const activeDetailError = isCurrentDetailState ? detailState.error : null;
  const activeDetailLoading =
    Boolean(activeStreamId) &&
    (!isCurrentDetailState || detailState.loading);

  const monthGroups = useMemo(() => groupStreamsByMonth(items), [items]);

  const rangeSummaryLabel = useMemo(() => {
    if (loadedRange.date) {
      return `${loadedRange.date} · 共 ${total} 场`;
    }
    if (loadedRange.month) {
      return `${formatMonthHeading(loadedRange.month)} · 共 ${total} 场`;
    }
    return `共 ${total} 场记录`;
  }, [loadedRange, total]);

  const mobileCalendarLabel = activeDate
    ? activeDate.slice(5)
    : activeMonth
      ? `${Number(activeMonth.slice(5))} 月`
      : "月历";

  return (
    <div className="min-w-0">
      <h1 className="sr-only">直播记录</h1>

      {/* 吸顶筛选栏：快捷标签 + 可用录播开关 + 即时搜索 + 移动端月历浮层 */}
      <section
        aria-label="直播记录筛选"
        className="sticky top-12 z-20 -mx-3 sm:-mx-6 px-3 sm:px-6 py-3 mb-4 bg-canvas/95 backdrop-blur-md border-b border-line"
      >
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 min-w-0">
          {/* 左侧：动态快捷标签胶囊（可横向滚动） */}
          <div
            role="group"
            aria-label="快捷标签筛选"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0 lg:flex-1 min-w-0"
          >
            <button
              type="button"
              aria-pressed={!quickTag}
              onClick={() => updateParams({ quickTag: "" })}
              className={cn(
                "inline-flex shrink-0 items-center h-8 px-2.5 rounded-pill border text-xs font-medium cursor-pointer select-none whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                !quickTag
                  ? "bg-accent border-accent text-accent-ink"
                  : "bg-surface border-line text-ink-secondary hover:border-line-strong hover:text-ink",
              )}
            >
              全部
            </button>
            {availableQuickTags.map((tag) => {
              const active = quickTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    updateParams({ quickTag: active ? "" : tag })
                  }
                  className={cn(
                    "inline-flex shrink-0 items-center h-8 px-2.5 rounded-pill border text-xs font-medium cursor-pointer select-none whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                    active
                      ? "bg-accent border-accent text-accent-ink"
                      : "bg-surface border-line text-ink-secondary hover:border-line-strong hover:text-ink",
                  )}
                >
                  {tag}
                </button>
              );
            })}
          </div>

          {/* 右侧：可用录播开关 + 搜索框 + 移动端月历 Popover */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0 min-w-0">
            <div className="flex items-center justify-between sm:justify-start gap-2 shrink-0">
              <label
                htmlFor="streams-has-active-video"
                className="inline-flex items-center gap-2 h-9 px-3 rounded-control border border-line bg-surface text-xs font-medium text-ink-secondary cursor-pointer select-none whitespace-nowrap hover:border-line-strong transition-colors duration-150"
              >
                <Switch
                  id="streams-has-active-video"
                  checked={hasActiveVideo}
                  onCheckedChange={(checked) =>
                    updateParams({ hasActiveVideo: checked })
                  }
                />
                <span>仅看有可用录播</span>
              </label>

              {/* 移动端（< lg）复用迷你月历的 Popover 入口 */}
              <div className="lg:hidden shrink-0">
                <Popover
                  open={mobileCalendarOpen}
                  onOpenChange={setMobileCalendarOpen}
                >
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="打开月度日历筛选"
                      className={cn(
                        "h-9 px-3 gap-1.5 text-xs tabular-nums",
                        hasRangeFilter &&
                          "border-accent bg-accent-soft text-accent-soft-text hover:bg-accent-soft",
                      )}
                    >
                      <CalendarDays
                        className="size-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{mobileCalendarLabel}</span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-[min(19rem,calc(100vw-1.5rem))] p-3.5"
                  >
                    <StreamMiniCalendar
                      framed={false}
                      viewMonth={viewMonth}
                      onViewMonthChange={handleViewMonthChange}
                      activityDays={activityDays}
                      selectedDate={activeDate}
                      onSelectDate={handleSelectDate}
                      activeMonth={activeMonth}
                      onToggleFilterMonth={handleToggleFilterMonth}
                      onResetRange={handleResetRange}
                      latestActiveMonth={latestActiveMonth}
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            <div className="relative flex-1 min-w-0 sm:w-56 md:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="搜索场次、作品或标签…"
                aria-label="搜索直播记录"
                className="pl-9 pr-9"
              />
              {searchInput.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="清空搜索"
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
                >
                  <X
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 1A：独立热力打卡条（筛选栏下方、双栏上方） */}
      <div className="mb-5 min-w-0">
        {loading && !hasLoadedOnce ? (
          <div
            aria-hidden="true"
            className="rounded-card border border-line bg-surface px-4 py-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="h-[116px] w-full rounded-control" />
            <Skeleton className="h-4 w-48" />
          </div>
        ) : (
          <StreamActivityHeatmap
            days={activityDays}
            selectedDate={activeDate}
            onSelectDate={handleSelectDate}
            collapsible
            defaultCollapsed={false}
          />
        )}
      </div>

      {/* 桌面双栏主体：左侧 272px 粘性迷你月历 + 右侧时间轴主内容 */}
      <div className="grid grid-cols-1 lg:grid-cols-[272px_minmax(0,1fr)] gap-6 items-start min-w-0">
        <aside
          aria-label="月度快捷筛选"
          className="hidden lg:block sticky top-32 min-w-0"
        >
          <StreamMiniCalendar
            viewMonth={viewMonth}
            onViewMonthChange={handleViewMonthChange}
            activityDays={activityDays}
            selectedDate={activeDate}
            onSelectDate={handleSelectDate}
            activeMonth={activeMonth}
            onToggleFilterMonth={handleToggleFilterMonth}
            onResetRange={handleResetRange}
            latestActiveMonth={latestActiveMonth}
          />
        </aside>

        <div ref={timelineRef} className="min-w-0 min-h-[calc(100vh-8rem)] space-y-4" aria-busy={loading}>
          {/* 右栏顶部极简范围状态条 */}
          {!error && (
            <div className="flex flex-wrap items-center justify-between gap-2 min-h-7 min-w-0">
              {loading && !hasLoadedOnce ? (
                <Skeleton className="h-4 w-32" />
              ) : (
                <p className="text-xs font-medium text-ink-secondary tabular-nums">
                  {rangeSummaryLabel}
                </p>
              )}

              {hasAnyFilter && (
                <div className="flex items-center gap-1 shrink-0">
                  {hasRangeFilter && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleResetRange}
                      className="h-7 px-2 text-xs text-ink-secondary hover:text-ink"
                    >
                      查看全部
                    </Button>
                  )}
                  {hasContentFilters && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearAllFilters}
                      className="h-7 px-2 text-xs text-ink-secondary hover:text-ink"
                    >
                      <RotateCcw
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>清空筛选</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 时间轴内容流 */}
          <div className={cn("transition-opacity duration-150", loading && hasLoadedOnce && "opacity-65")}>
          {error ? (
            <StateView
              variant="error"
              message={error}
              onRetry={() => setReloadTick((n) => n + 1)}
              className="py-16"
            />
          ) : loading && !hasLoadedOnce ? (
            <div aria-label="正在加载直播记录" className="space-y-2.5 min-w-0">
              <StreamTimelineCardSkeleton count={6} />
            </div>
          ) : items.length === 0 ? (
            <StateView
              variant="empty"
              icon={
                <Clock
                  className="size-5 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              message={
                hasAnyFilter
                  ? "没有找到符合当前筛选条件的直播记录。"
                  : "暂未收录公开直播记录。"
              }
              action={
                hasAnyFilter ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleClearAllFilters}
                  >
                    清空筛选
                  </Button>
                ) : undefined
              }
              className="py-16"
            />
          ) : (
            <section aria-label="直播记录时间轴" className="space-y-6 min-w-0">
              {monthGroups.map((group, groupIndex) => (
                <div key={group.month} className="space-y-2.5 min-w-0">
                  <header className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                    <h2 className="text-sm font-semibold text-ink tabular-nums">
                      {formatMonthHeading(group.month)}
                    </h2>
                    <span className="text-xs text-ink-muted tabular-nums shrink-0">
                      {group.items.length} 场
                    </span>
                  </header>

                  <div className="space-y-2.5 min-w-0">
                    {group.items.map((stream, itemIndex) => (
                      <StreamTimelineCard
                        key={stream.id}
                        stream={stream}
                        priority={groupIndex === 0 && itemIndex < 3}
                        onOpenDetail={openStreamDetail}
                      />
                    ))}
                  </div>
                </div>
              ))}

              {items.length < total && (
                <div className="flex justify-center pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={loadingMore}
                    onClick={handleLoadMore}
                  >
                    {loadingMore
                      ? "加载中…"
                      : `展开更多（剩余 ${total - items.length} 场）`}
                  </Button>
                </div>
              )}
            </section>
          )}
          </div>
        </div>
      </div>

      {/* 单场直播详情宽幅居中弹窗（同步 URL Query ?stream=<id>） */}
      <StreamDetailDialog
        open={Boolean(activeStreamId)}
        onOpenChange={handleDetailOpenChange}
        detail={activeDetail}
        loading={activeDetailLoading}
        error={activeDetailError}
        onRetry={handleDetailRetry}
        onNavigateWork={closeStreamDetail}
      />
    </div>
  );
}
