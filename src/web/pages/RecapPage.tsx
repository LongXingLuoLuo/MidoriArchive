import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  CalendarOff,
  RotateCcw,
  Share2,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import type {
  PublicRecapResponse,
  PublicStreamDetailDto,
  RecapWorkItem,
} from "@/shared/types";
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
  RecapSectionNav,
  RecapShareDialog,
  RecapTimelineSection,
  RecapWorksShowcaseSection,
  type RecapSectionAnchor,
} from "@/web/components/recap";
import {
  buildRecapShareUrl,
  type RecapShareContext,
} from "@/web/components/recap/recapShareUtils";
import type {
  RecapDomainFilter,
  RecapTimelineViewMode,
} from "@/web/components/recap/RecapTimelineSection";
import { RecapHeroTitle } from "@/web/components/recap/RecapHeroSection";
import { RecapWorkArchiveModal } from "@/web/components/recap/RecapWorkArchiveModal";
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
      className="max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-9 space-y-10"
    >
      {/* 01 无框开篇与全年点阵骨架 */}
      <div className="pt-2 sm:pt-4 space-y-6">
        <div className="space-y-4">
          <div className="flex items-center gap-3 sm:gap-4">
            <Skeleton className="h-11 w-11 sm:h-13 sm:w-13 rounded-pill shrink-0" />
            <Skeleton className="h-9 sm:h-11 w-64 sm:w-[420px]" />
          </div>
          <Skeleton className="h-5 w-full max-w-2xl" />
        </div>
        <div className="space-y-2.5 pt-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-28 sm:h-32 w-full rounded-control" />
          <div className="flex items-center justify-between">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-32" />
          </div>
        </div>
      </div>

      {/* 纪录速记骨架 */}
      <div className="space-y-4">
        <Skeleton className="h-3.5 w-32" />
        <div className="space-y-3">
          <Skeleton className="h-5 w-4/5 max-w-2xl" />
          <Skeleton className="h-5 w-3/4 max-w-xl" />
          <Skeleton className="h-5 w-2/3 max-w-lg" />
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

  // 年度作品足迹视图与筛选状态（供 03 月度柱图联动与主力游戏快捷跳转）
  const [timelineViewMode, setTimelineViewMode] =
    useState<RecapTimelineViewMode>("timeline");
  const [timelineDomainFilter, setTimelineDomainFilter] =
    useState<RecapDomainFilter>("all");

  // 分享海报弹窗状态
  const [shareDialogOpen, setShareDialogOpen] = useState(false);

  // 月度时间轴高亮定位状态
  const [focusedMonth, setFocusedMonth] = useState<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  // 单作品年度档案浮层状态
  const [activeWorkState, setActiveWorkState] = useState<{
    workId: string;
    list: RecapWorkItem[];
  } | null>(null);
  const suspendedWorkRef = useRef<{
    workId: string;
    list: RecapWorkItem[];
  } | null>(null);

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

  // 切换年份时重置作品浮层与分享弹窗
  useEffect(() => {
    setActiveWorkState(null);
    suspendedWorkRef.current = null;
    setShareDialogOpen(false);
  }, [requestedYear]);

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
    setTimelineViewMode("timeline");
    setFocusedMonth(month);
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }

    // 双帧等待，确保从网格视图切回时间轴后目标月份 DOM 已挂载
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`recap-month-${month}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    });

    focusTimerRef.current = window.setTimeout(() => {
      setFocusedMonth(null);
      focusTimerRef.current = null;
    }, 1800);
  }, []);

  const handleViewAllGames = useCallback(() => {
    setTimelineViewMode("grid");
    setTimelineDomainFilter("game");
    window.requestAnimationFrame(() => {
      const el = document.getElementById("recap-timeline");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }, []);

  const handleOpenWork = useCallback(
    (workId: string, list: RecapWorkItem[]) => {
      suspendedWorkRef.current = null;
      setActiveWorkState({ workId, list });
    },
    [],
  );

  const handleSelectWorkInModal = useCallback((workId: string) => {
    setActiveWorkState((prev) => (prev ? { ...prev, workId } : null));
  }, []);

  const handleOpenStream = useCallback((streamId: string) => {
    suspendedWorkRef.current = null;
    setActiveStreamId(streamId);
  }, []);

  const handleOpenStreamFromWork = useCallback(
    (streamId: string) => {
      if (activeWorkState) {
        suspendedWorkRef.current = activeWorkState;
        setActiveWorkState(null);
      }
      setActiveStreamId(streamId);
    },
    [activeWorkState],
  );

  const activeWork = useMemo(() => {
    if (!activeWorkState) return null;
    return (
      activeWorkState.list.find((w) => w.id === activeWorkState.workId) ?? null
    );
  }, [activeWorkState]);

  const handleOpenShare = useCallback(() => {
    setShareDialogOpen(true);
  }, []);

  const shareContext = useMemo<RecapShareContext | null>(() => {
    if (!data || data.overview.totalStreams === 0) return null;
    const origin =
      typeof window !== "undefined" ? window.location.origin : undefined;
    return {
      data,
      siteName: siteMeta.name,
      streamerName: siteMeta.streamerName,
      shareUrl: buildRecapShareUrl(data.year, origin),
    };
  }, [data, siteMeta.name, siteMeta.streamerName]);

  const gamesSectionIndex = "04";
  const timelineSectionIndex = data && data.topGames.length > 0 ? "05" : "04";

  const sectionAnchors = useMemo<RecapSectionAnchor[]>(() => {
    if (!data || data.overview.totalStreams === 0) return [];
    const list: RecapSectionAnchor[] = [
      { id: "recap-hero", index: "01", label: "年度总览" },
    ];
    if (data.contentMix.length > 0) {
      list.push({ id: "recap-mix", index: "02", label: "内容分布" });
    }
    list.push({ id: "recap-monthly-chart", index: "03", label: "月度柱图" });
    if (data.topGames.length > 0) {
      list.push({ id: "recap-games", index: gamesSectionIndex, label: "主力游戏" });
    }
    list.push({
      id: "recap-timeline",
      index: timelineSectionIndex,
      label: "作品足迹",
    });
    return list;
  }, [data, gamesSectionIndex, timelineSectionIndex]);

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
      <RecapSectionNav
        sections={sectionAnchors}
        year={data.year}
        availableYears={data.availableYears}
        switching={switching}
        onSelectYear={handleSelectYear}
        onOpenShare={shareContext ? handleOpenShare : undefined}
      />

      <div
        className={cn(
          "max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-9 min-w-0",
          switching && "recap-switching",
        )}
      >
        {isEmptyYear ? (
          <div className="pt-2 sm:pt-4 space-y-8">
            <RecapHeroTitle
              year={data.year}
              availableYears={data.availableYears}
              streamerName={siteMeta.streamerName}
              streamerUid={siteMeta.streamerUid}
              streamerAvatarUrl={data.streamerAvatarUrl}
              switching={switching}
              onSelectYear={handleSelectYear}
            />

            {/* 优雅空态 */}
            <div className="rounded-card border border-line bg-surface px-6 py-14 text-center space-y-3 shadow-card">
              <CalendarOff
                className="size-7 mx-auto text-ink-muted"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <h2 className="text-lg font-semibold text-ink">
                {data.year} 年暂无公开直播档案
              </h2>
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
            {/* 01. 无框年度总览开篇 + 全年开播点阵 + 最肝纪录速记 */}
            <RecapHeroSection
              year={data.year}
              availableYears={data.availableYears}
              streamerName={siteMeta.streamerName}
              streamerUid={siteMeta.streamerUid}
              streamerAvatarUrl={data.streamerAvatarUrl}
              overview={data.overview}
              dailyActivity={data.dailyActivity}
              switching={switching}
              onSelectYear={handleSelectYear}
              onOpenStream={handleOpenStream}
              onOpenShare={shareContext ? handleOpenShare : undefined}
            />

            {/* 02. 年度内容与主题分布 */}
            <RecapContentMixSection
              items={data.contentMix}
              totalStreams={data.overview.totalStreams}
              works={[...data.topGames, ...data.watchWorks]}
              monthly={data.monthly}
              onOpenWork={handleOpenWork}
            />

            {/* 03. Steam 同款每月直播时间交互式堆叠柱状图 */}
            <RecapMonthlyChartSection
              year={data.year}
              monthly={data.monthly}
              featuredWorksLegend={data.featuredWorksLegend}
              featuredTagsLegend={data.featuredTagsLegend}
              onJumpToMonth={handleJumpToMonth}
            />

            {/* 04. 年度主力游戏 Top 5 深度榜 */}
            <RecapWorksShowcaseSection
              index={gamesSectionIndex}
              year={data.year}
              topGames={data.topGames}
              onOpenWork={handleOpenWork}
              onViewAllGames={handleViewAllGames}
            />

            {/* 年度作品足迹（有主力游戏时为 05，否则为 04）（压轴：中轴竖版海报时间轴 + 网格海报墙） */}
            <RecapTimelineSection
              index={timelineSectionIndex}
              year={data.year}
              monthly={data.monthly}
              topGames={data.topGames}
              watchWorks={data.watchWorks}
              focusedMonth={focusedMonth}
              viewMode={timelineViewMode}
              onViewModeChange={setTimelineViewMode}
              domainFilter={timelineDomainFilter}
              onDomainFilterChange={setTimelineDomainFilter}
              onOpenStream={handleOpenStream}
              onOpenWork={handleOpenWork}
            />

            {/* 页脚落款（桌面宽屏由右侧浮动栏承载分享与回到顶部，窄屏在页脚提供轻量入口） */}
            <footer className="pt-6 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-ink-muted">
              <div className="space-y-0.5">
                <p>
                  {siteMeta.name} · {data.year} 年度直播档案统计
                </p>
                <p className="text-[11px]">
                  数据基于本站公开收录的已发布直播场次与作品关联统计，部分历史场次时长为估算值。
                </p>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-center min-[1360px]:hidden">
                {shareContext && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleOpenShare}
                    className="gap-1.5"
                  >
                    <Share2 className="size-3.5" aria-hidden="true" />
                    <span>分享</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                  className="gap-1.5"
                >
                  <ArrowUp className="size-3.5" aria-hidden="true" />
                  <span>回到顶部</span>
                </Button>
              </div>
            </footer>
          </div>
        )}
      </div>

      {/* 单作品年度档案浮层 */}
      <RecapWorkArchiveModal
        open={Boolean(activeWork)}
        onOpenChange={(open) => {
          if (!open) {
            setActiveWorkState(null);
          }
        }}
        year={data.year}
        work={activeWork}
        worksList={activeWorkState?.list ?? []}
        onSelectWork={handleSelectWorkInModal}
        onOpenStream={handleOpenStreamFromWork}
      />

      {/* 单场直播详情弹窗（复用站内标准件，关闭后若由作品弹层触发则平滑回到作品弹层） */}
      <StreamDetailDialog
        open={Boolean(activeStreamId)}
        onOpenChange={(open) => {
          if (!open) {
            setActiveStreamId(null);
            if (suspendedWorkRef.current) {
              const restored = suspendedWorkRef.current;
              suspendedWorkRef.current = null;
              setActiveWorkState(restored);
            }
          }
        }}
        detail={isCurrentStreamDetail ? streamDetailState.detail : null}
        loading={
          Boolean(activeStreamId) &&
          (!isCurrentStreamDetail || streamDetailState.loading)
        }
        error={isCurrentStreamDetail ? streamDetailState.error : null}
        onRetry={() => setStreamReloadTick((n) => n + 1)}
      />

      {/* 年度成绩单海报预览与导出弹窗 */}
      <RecapShareDialog
        open={shareDialogOpen && Boolean(shareContext)}
        onOpenChange={setShareDialogOpen}
        shareContext={shareContext}
      />
    </>
  );
}
