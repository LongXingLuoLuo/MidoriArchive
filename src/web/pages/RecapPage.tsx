import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  CalendarOff,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import type { PublicRecapResponse, PublicStreamDetailDto } from "@/shared/types";
import {
  fetchPublicStreamDetail,
  isAbortError,
  PublicApiError,
} from "@/web/api/public";
import { fetchPublicRecap } from "@/web/api/recap";
import { StreamDetailDialog } from "@/web/components/domain";
import {
  ReadingProgressBar,
  RecapContentMixSection,
  RecapHeroSection,
  RecapMonthlyChartSection,
  RecapScheduleSection,
  RecapSectionNav,
  RecapTimelineSection,
  RecapWorksShowcaseSection,
  type RecapSectionAnchor,
} from "@/web/components/recap";
import "@/web/components/recap/recap.css";
import { Button, Skeleton } from "@/web/components/ui";
import { useSiteMeta } from "@/web/hooks/useSiteMeta";
import { cn } from "@/web/lib/utils";

function parseYearParam(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  if (!/^\d{4}$/.test(raw)) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 2000 || parsed > 2100) {
    return undefined;
  }
  return parsed;
}

function RecapPageSkeleton() {
  return (
    <div
      aria-label="正在加载年度报告"
      className="max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-9 space-y-8"
    >
      {/* 顶部年份条骨架 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9 w-64 rounded-pill" />
      </div>

      {/* Hero 大卡片骨架 */}
      <div className="rounded-card border border-line bg-surface overflow-hidden shadow-card">
        <div className="p-6 sm:p-8 border-b border-line space-y-3">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-10 w-3/4 max-w-md" />
          <Skeleton className="h-4 w-2/3 max-w-lg" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-5 sm:p-6 space-y-2.5">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-3.5 w-28" />
            </div>
          ))}
        </div>
      </div>

      {/* 纪录卡骨架 */}
      <div className="rounded-card border border-line bg-surface p-5 sm:p-6 space-y-4">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-44" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </div>

      {/* 月度堆叠图骨架 */}
      <div className="rounded-card border border-line bg-surface p-5 sm:p-6 space-y-4">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-64 w-full" />
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-7 w-28 rounded-pill" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function RecapPage() {
  const { year: rawYearParam } = useParams<{ year?: string }>();
  const navigate = useNavigate();
  const siteMeta = useSiteMeta();

  const requestedYear = parseYearParam(rawYearParam);

  const [data, setData] = useState<PublicRecapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFoundYear, setNotFoundYear] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // 月度时间轴高亮定位状态
  const [focusedMonth, setFocusedMonth] = useState<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  // 单场直播详情弹窗状态（复用 StreamDetailDialog）
  const [activeStreamId, setActiveStreamId] = useState<string | null>(null);
  const [streamDetailState, setStreamDetailState] = useState<{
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
  const [streamReloadTick, setStreamReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const isInitial = data === null;
    if (isInitial) {
      setLoading(true);
    } else {
      setSwitching(true);
    }
    setError(null);
    setNotFoundYear(null);

    fetchPublicRecap(requestedYear, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        setLoading(false);
        setSwitching(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (
          err instanceof PublicApiError &&
          err.status === 404 &&
          requestedYear !== undefined
        ) {
          setNotFoundYear(requestedYear);
          setLoading(false);
          setSwitching(false);
          return;
        }
        const message =
          err instanceof PublicApiError
            ? err.message
            : "加载年度报告失败，请稍后重试。";
        setError(message);
        setLoading(false);
        setSwitching(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedYear, reloadTick]);

  // 同步文档标题
  useEffect(() => {
    if (!data) return;
    const prevTitle = document.title;
    document.title = `${data.year} 年度报告 · ${siteMeta.name}`;
    return () => {
      document.title = prevTitle;
    };
  }, [data, siteMeta.name]);

  // 拉取单场直播详情
  useEffect(() => {
    if (!activeStreamId) {
      setStreamDetailState({
        streamId: null,
        detail: null,
        loading: false,
        error: null,
      });
      return;
    }

    const controller = new AbortController();
    setStreamDetailState((prev) =>
      prev.streamId === activeStreamId && prev.detail
        ? { ...prev, loading: false, error: null }
        : {
            streamId: activeStreamId,
            detail: null,
            loading: true,
            error: null,
          },
    );

    fetchPublicStreamDetail(activeStreamId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        setStreamDetailState({
          streamId: activeStreamId,
          detail,
          loading: false,
          error: null,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setStreamDetailState({
          streamId: activeStreamId,
          detail: null,
          loading: false,
          error:
            err instanceof PublicApiError
              ? err.message
              : "加载场次详情失败，请稍后重试。",
        });
      });

    return () => controller.abort();
  }, [activeStreamId, streamReloadTick]);

  // 清理月份高亮定时器
  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
      }
    };
  }, []);

  const handleSelectYear = useCallback(
    (targetYear: number) => {
      if (data?.year === targetYear && requestedYear === targetYear) return;
      navigate(`/recap/${targetYear}`);
    },
    [data?.year, requestedYear, navigate],
  );

  const handleJumpToMonth = useCallback((month: number) => {
    setFocusedMonth(month);
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }

    window.requestAnimationFrame(() => {
      const el = document.getElementById(`recap-month-${month}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });

    focusTimerRef.current = window.setTimeout(() => {
      setFocusedMonth(null);
      focusTimerRef.current = null;
    }, 1800);
  }, []);

  const handleOpenStream = useCallback((streamId: string) => {
    setActiveStreamId(streamId);
  }, []);

  const sectionAnchors = useMemo<RecapSectionAnchor[]>(() => {
    if (!data || data.overview.totalStreams === 0) return [];
    const list: RecapSectionAnchor[] = [
      { id: "recap-hero", index: "01", label: "年度总览" },
    ];
    if (data.contentMix.length > 0) {
      list.push({ id: "recap-mix", index: "02", label: "内容分布" });
    }
    list.push({ id: "recap-monthly-chart", index: "03", label: "月度柱图" });
    list.push({ id: "recap-timeline", index: "04", label: "月度时间轴" });
    if (data.schedule.byHour.some((h) => h.count > 0)) {
      list.push({ id: "recap-schedule", index: "05", label: "作息时段" });
    }
    if (data.topGames.length > 0) {
      list.push({ id: "recap-games", index: "06", label: "年度游戏" });
    }
    if (data.watchWorks.length > 0) {
      list.push({
        id: "recap-watch",
        index: data.topGames.length > 0 ? "07" : "06",
        label: "年度影音",
      });
    }
    return list;
  }, [data]);

  const isCurrentStreamDetail =
    Boolean(activeStreamId) && streamDetailState.streamId === activeStreamId;

  // 首屏骨架屏
  if (loading && !data && notFoundYear === null) {
    return <RecapPageSkeleton />;
  }

  // 请求的指定年份无数据 (404) 时展示优雅空态并可一键回最近有数据年份
  if (notFoundYear !== null) {
    const jumpYear = data?.availableYears[0] ?? null;
    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-10 sm:py-16">
        <div className="rounded-card border border-line bg-surface px-6 py-14 text-center space-y-3 shadow-card">
          <CalendarOff
            className="size-7 mx-auto text-ink-muted"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <h1 className="text-lg font-semibold text-ink">
            {notFoundYear} 年暂无公开直播档案
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary max-w-md mx-auto leading-relaxed">
            该年份尚未收录已发布的直播记录，你可以前往最近有归档数据的年度报告查看完整回顾。
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                navigate(jumpYear ? `/recap/${jumpYear}` : "/recap")
              }
            >
              {jumpYear ? `查看 ${jumpYear} 年度报告` : "查看最新年度报告"}
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/streams">浏览直播记录</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // 首屏错误态
  if (error && !data) {
    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-16">
        <div className="max-w-md mx-auto rounded-card border border-line bg-surface p-6 text-center space-y-3 shadow-card">
          <AlertCircle
            className="size-6 mx-auto text-status-danger"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h1 className="text-base font-semibold text-ink">
            暂时无法载入年度报告
          </h1>
          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
            {error}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setReloadTick((n) => n + 1)}
              className="gap-1.5"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>重新加载</span>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/">返回首页</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isEmptyYear = data.overview.totalStreams === 0;
  const fallbackYear = data.availableYears.find((y) => y !== data.year) ?? null;

  return (
    <>
      <ReadingProgressBar />
      <RecapSectionNav sections={sectionAnchors} />

      <div
        className={cn(
          "max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-9 min-w-0",
          switching && "recap-switching",
        )}
      >
        {isEmptyYear ? (
          <div className="space-y-6">
            {/* 保留顶部年份切换条 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Sparkles
                  className="size-3.5 text-accent"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="font-mono uppercase tracking-wider recap-eyebrow">
                  Annual Archive
                </span>
                <span aria-hidden="true">·</span>
                <span>{siteMeta.streamerName}</span>
              </div>

              {data.availableYears.length > 0 && (
                <div
                  role="tablist"
                  aria-label="选择年度报告年份"
                  className="recap-glass-bar inline-flex self-start sm:self-auto w-fit max-w-full items-center gap-1 rounded-pill p-1 overflow-x-auto ui-scrollbar-none"
                >
                  {[...new Set([...data.availableYears, data.year])]
                    .sort((a, b) => b - a)
                    .map((y) => (
                      <button
                        key={y}
                        type="button"
                        role="tab"
                        aria-selected={y === data.year}
                        onClick={() => handleSelectYear(y)}
                        className={cn(
                          "shrink-0 rounded-pill px-3.5 py-1 text-xs sm:text-sm font-medium tabular-nums transition-colors cursor-pointer",
                          y === data.year
                            ? "bg-accent text-accent-ink shadow-card"
                            : "text-ink-secondary hover:text-ink hover:bg-surface-muted/70",
                        )}
                      >
                        {y}
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* 优雅空态 */}
            <div className="rounded-card border border-line bg-surface px-6 py-14 text-center space-y-3 shadow-card">
              <CalendarOff
                className="size-7 mx-auto text-ink-muted"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h1 className="text-lg font-semibold text-ink">
                {data.year} 年暂无公开直播档案
              </h1>
              <p className="text-xs sm:text-sm text-ink-secondary max-w-md mx-auto leading-relaxed">
                当前年度尚未收录已发布的直播记录，你可以切换到其他有归档数据的年份查看完整回顾。
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                {fallbackYear !== null && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleSelectYear(fallbackYear)}
                  >
                    查看 {fallbackYear} 年度报告
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link to="/streams">浏览直播记录</Link>
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-12 sm:space-y-16">
            {/* 01. Hero + 年份切换 + 核心统计 + 最肝纪录复合卡 */}
            <RecapHeroSection
              year={data.year}
              availableYears={data.availableYears}
              streamerName={siteMeta.streamerName}
              overview={data.overview}
              switching={switching}
              onSelectYear={handleSelectYear}
              onOpenStream={handleOpenStream}
            />

            {/* 02. 年度内容与主题分布 */}
            <RecapContentMixSection
              items={data.contentMix}
              totalStreams={data.overview.totalStreams}
            />

            {/* 03. Steam 同款每月直播时间交互式堆叠柱状图 */}
            <RecapMonthlyChartSection
              year={data.year}
              monthly={data.monthly}
              featuredWorksLegend={data.featuredWorksLegend}
              onJumpToMonth={handleJumpToMonth}
            />

            {/* 04. 年度月度时间轴 */}
            <RecapTimelineSection
              year={data.year}
              monthly={data.monthly}
              focusedMonth={focusedMonth}
              onOpenStream={handleOpenStream}
            />

            {/* 05. 作息与开播时段分布 */}
            <RecapScheduleSection
              schedule={data.schedule}
              onOpenStream={handleOpenStream}
            />

            {/* 06 & 07. 年度游戏盘点 + 年度影音海报墙 */}
            <RecapWorksShowcaseSection
              year={data.year}
              topGames={data.topGames}
              watchWorks={data.watchWorks}
            />

            {/* 页脚落款与快速返回顶部 */}
            <footer className="pt-6 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-ink-muted">
              <div className="space-y-0.5">
                <p>
                  {siteMeta.name} · {data.year} 年度直播档案统计
                </p>
                <p className="text-[11px]">
                  数据基于本站公开收录的已发布直播场次与作品关联统计，部分历史场次时长为估算值。
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                className="self-start sm:self-center gap-1.5"
              >
                <ArrowUp className="size-3.5" aria-hidden="true" />
                <span>回到顶部</span>
              </Button>
            </footer>
          </div>
        )}
      </div>

      {/* 单场直播详情弹窗（复用站内标准件） */}
      <StreamDetailDialog
        open={Boolean(activeStreamId)}
        onOpenChange={(open) => {
          if (!open) setActiveStreamId(null);
        }}
        detail={isCurrentStreamDetail ? streamDetailState.detail : null}
        loading={
          Boolean(activeStreamId) &&
          (!isCurrentStreamDetail || streamDetailState.loading)
        }
        error={isCurrentStreamDetail ? streamDetailState.error : null}
        onRetry={() => setStreamReloadTick((n) => n + 1)}
      />
    </>
  );
}
