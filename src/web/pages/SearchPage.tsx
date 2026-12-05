import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  CalendarDays,
  Film,
  Gamepad2,
  Pencil,
  Search,
  X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import type {
  PublicStreamDetailDto,
  PublicStreamSummaryDto,
  PublicWorkSummaryDto,
  WorkDto,
  WorkStatus,
} from "@/shared/types";
import {
  fetchPublicStreamDetail,
  fetchPublicStreams,
  fetchPublicWorks,
  isAbortError,
  PublicApiError,
} from "@/web/api/public";
import {
  WorkEditMenu,
  WorkQuickControls,
  useFrontendWorkEditors,
} from "@/web/components/admin/FrontendWorkEditTools";
import {
  CatalogSegmentedGroup,
  CatalogSegmentedItem,
  StateView,
  StreamDetailDialog,
  StreamTimelineCard,
  StreamTimelineCardSkeleton,
  WorkCard,
  WorkDetailDialog,
  WorkGridSkeleton,
} from "@/web/components/domain";
import { Button, Skeleton, toast } from "@/web/components/ui";
import { useAdminEditMode } from "@/web/contexts/AdminHeaderContext";
import { useFavoriteWorks } from "@/web/hooks/useFavoriteWorks";
import { useProgressiveReveal } from "@/web/hooks/useInViewLoad";
import { usePublicWorkDetail } from "@/web/hooks/usePublicWorkDetail";
import { cn } from "@/web/lib/utils";

type SearchScope = "all" | "watch" | "game" | "streams";

const SCOPE_OPTIONS: ReadonlyArray<{ key: SearchScope; label: string }> = [
  { key: "all", label: "全部" },
  { key: "watch", label: "影音" },
  { key: "game", label: "游戏" },
  { key: "streams", label: "直播记录" },
];

function parseScope(raw: string | null): SearchScope {
  if (raw === "watch" || raw === "game" || raw === "streams") {
    return raw;
  }
  return "all";
}

function activeStatusRank(status: WorkStatus): number {
  return status === "in_progress" || status === "recurring" ? 0 : 1;
}

function pickRecentWorks(
  works: readonly PublicWorkSummaryDto[],
  domain: "watch" | "game",
  limit = 4,
): PublicWorkSummaryDto[] {
  const filtered = works.filter((w) =>
    domain === "game" ? w.category === "game" : w.category !== "game",
  );
  return [...filtered]
    .sort((a, b) => {
      const rankDiff = activeStatusRank(a.status) - activeStatusRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      const aDate = a.latestStreamDate ?? a.firstStreamDate ?? a.updatedAt.slice(0, 10);
      const bDate = b.latestStreamDate ?? b.firstStreamDate ?? b.updatedAt.slice(0, 10);
      const dateDiff = bDate.localeCompare(aDate);
      if (dateDiff !== 0) return dateDiff;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, limit);
}

function OverviewWorksSkeleton({
  showSecondSection,
}: {
  showSecondSection: boolean;
}) {
  return (
    <div aria-label="正在加载概览内容" className="space-y-8">
      <section className="space-y-3">
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-12 w-full rounded-card" />
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-line">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-16" />
        </div>
        <WorkGridSkeleton ariaLabel="正在加载推荐作品" count={4} />
      </section>
      {showSecondSection ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-line">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-4 w-16" />
          </div>
          <WorkGridSkeleton ariaLabel="正在加载推荐作品" count={4} />
        </section>
      ) : null}
    </div>
  );
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { canEdit, editMode } = useAdminEditMode();
  const { favoriteIds, clearFavorites } = useFavoriteWorks();

  const scope = parseScope(searchParams.get("scope"));
  const qParam = searchParams.get("q") ?? "";
  const trimmedQ = qParam.trim();
  const hasQuery = trimmedQ.length > 0;
  const activeWorkSlug = searchParams.get("work")?.trim() || null;
  const activeStreamId = searchParams.get("stream")?.trim() || null;

  const [searchInput, setSearchInput] = useState(qParam);
  const [confirmClearFavorites, setConfirmClearFavorites] = useState(false);
  const debounceRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // 概览数据（无关键词时）
  const [overviewWorks, setOverviewWorks] = useState<PublicWorkSummaryDto[]>([]);
  const [overviewStreams, setOverviewStreams] = useState<PublicStreamSummaryDto[]>([]);
  const [overviewWorksLoaded, setOverviewWorksLoaded] = useState(false);
  const [overviewStreamsLoaded, setOverviewStreamsLoaded] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const overviewRequestKeyRef = useRef<string | null>(null);

  // 检索结果数据（有关键词时）
  const [searchWorks, setSearchWorks] = useState<PublicWorkSummaryDto[]>([]);
  const [searchStreams, setSearchStreams] = useState<PublicStreamSummaryDto[]>([]);
  const [searchStreamsTotal, setSearchStreamsTotal] = useState(0);
  const [searchWorksLoaded, setSearchWorksLoaded] = useState(false);
  const [searchStreamsLoaded, setSearchStreamsLoaded] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRequestKeyRef = useRef<string | null>(null);

  const [reloadTick, setReloadTick] = useState(0);
  const [silentReloadTick, setSilentReloadTick] = useState(0);

  // 场次详情弹窗状态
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
  const [streamDetailReloadTick, setStreamDetailReloadTick] = useState(0);

  // 作品详情弹窗状态
  const {
    detail: workDetail,
    loading: workDetailLoading,
    notFound: workDetailNotFound,
    error: workDetailError,
    retry: retryWorkDetail,
    patchWork: patchWorkDetail,
  } = usePublicWorkDetail(activeWorkSlug);

  const clearPendingDebounce = useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPendingDebounce();
    setSearchInput(qParam);
  }, [qParam, clearPendingDebounce]);

  const focusSearchInput = useCallback(() => {
    const input = searchInputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const length = input.value.length;
    if (length > 0 && typeof input.setSelectionRange === "function") {
      try {
        input.setSelectionRange(length, length);
      } catch {
        // 忽略不支持 selectionRange 的输入类型边界
      }
    }
  }, []);

  useEffect(() => {
    const handleFocusSearch = () => {
      focusSearchInput();
    };
    window.addEventListener("midori:focus-search", handleFocusSearch);

    if (!activeWorkSlug && !activeStreamId) {
      focusSearchInput();
    }

    return () => {
      window.removeEventListener("midori:focus-search", handleFocusSearch);
    };
    // 仅在首次挂载时按当前弹窗状态决定是否自动聚焦，并绑定导航重点击聚焦事件
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSearchInput]);

  useEffect(() => {
    return () => {
      clearPendingDebounce();
    };
  }, [clearPendingDebounce]);

  useEffect(() => {
    if (favoriteIds.length === 0) {
      setConfirmClearFavorites(false);
    }
  }, [favoriteIds.length]);

  const updateParams = useCallback(
    (patch: {
      q?: string;
      scope?: SearchScope;
      work?: string | null;
      stream?: string | null;
    }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          if (patch.q !== undefined) {
            const trimmed = patch.q.trim();
            if (trimmed) next.set("q", trimmed);
            else next.delete("q");
          }

          if (patch.scope !== undefined) {
            if (patch.scope === "all") next.delete("scope");
            else next.set("scope", patch.scope);
          }

          if (patch.work !== undefined) {
            if (patch.work) next.set("work", patch.work);
            else next.delete("work");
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

  const commitQuery = useCallback(
    (value: string) => {
      clearPendingDebounce();
      updateParams({ q: value });
    },
    [clearPendingDebounce, updateParams],
  );

  const handleSearchInputChange = (nextValue: string) => {
    setSearchInput(nextValue);
    clearPendingDebounce();
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      commitQuery(nextValue);
    }, 300);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitQuery(searchInput);
    }
  };

  const handleClearSearch = () => {
    setSearchInput("");
    commitQuery("");
    searchInputRef.current?.focus();
  };

  // 拉取默认概览数据（无关键词时）
  useEffect(() => {
    if (hasQuery) return;

    const controller = new AbortController();
    const needsStreams = scope === "streams";
    const requestKey = JSON.stringify([needsStreams, reloadTick]);
    const silent = overviewRequestKeyRef.current === requestKey;
    overviewRequestKeyRef.current = requestKey;
    if (!silent) setOverviewLoading(true);
    setOverviewError(null);

    const tasks: [
      Promise<Awaited<ReturnType<typeof fetchPublicWorks>>>,
      Promise<Awaited<ReturnType<typeof fetchPublicStreams>> | null>,
    ] = [
      fetchPublicWorks({ group: "all" }, controller.signal),
      needsStreams
        ? fetchPublicStreams({ limit: 12 }, controller.signal)
        : Promise.resolve(null),
    ];

    Promise.all(tasks)
      .then(([worksRes, streamsRes]) => {
        if (controller.signal.aborted) return;
        setOverviewWorks(worksRes.items);
        setOverviewWorksLoaded(true);
        if (streamsRes) {
          setOverviewStreams(streamsRes.items);
          setOverviewStreamsLoaded(true);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (!silent) {
          setOverviewError(
            err instanceof Error && err.message
              ? err.message
              : "内容加载失败，请稍后重试。",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setOverviewLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [hasQuery, scope, reloadTick, silentReloadTick]);

  // 拉取跨库检索结果（有关键词时）
  useEffect(() => {
    if (!hasQuery) return;

    const controller = new AbortController();
    const wantsWorks = scope !== "streams";
    const wantsStreams = scope === "all" || scope === "streams";
    const requestKey = JSON.stringify([trimmedQ, scope, reloadTick]);
    const silent = searchRequestKeyRef.current === requestKey;
    searchRequestKeyRef.current = requestKey;
    if (!silent) setSearchLoading(true);
    setSearchError(null);

    const worksPromise = wantsWorks
      ? fetchPublicWorks(
          { group: scope === "all" ? "all" : scope, q: trimmedQ },
          controller.signal,
        )
      : Promise.resolve(null);

    const streamsPromise = wantsStreams
      ? fetchPublicStreams({ q: trimmedQ, limit: 20 }, controller.signal)
      : Promise.resolve(null);

    Promise.all([worksPromise, streamsPromise])
      .then(([worksRes, streamsRes]) => {
        if (controller.signal.aborted) return;
        if (worksRes) {
          setSearchWorks(worksRes.items);
          setSearchWorksLoaded(true);
        }
        if (streamsRes) {
          setSearchStreams(streamsRes.items);
          setSearchStreamsTotal(streamsRes.total);
          setSearchStreamsLoaded(true);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (!silent) {
          setSearchError(
            err instanceof Error && err.message
              ? err.message
              : "搜索失败，请稍后重试。",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [hasQuery, trimmedQ, scope, reloadTick, silentReloadTick]);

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
      .then((item) => {
        if (controller.signal.aborted) return;
        setStreamDetailState({
          streamId: activeStreamId,
          detail: item,
          loading: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (err instanceof PublicApiError && err.status === 404) {
          setStreamDetailState({
            streamId: activeStreamId,
            detail: null,
            loading: false,
            error: null,
          });
          return;
        }
        setStreamDetailState({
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
  }, [activeStreamId, streamDetailReloadTick]);

  const handleWorkUpdated = useCallback(
    (updated: WorkDto) => {
      const mergeList = (list: PublicWorkSummaryDto[]) =>
        list.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        );
      setOverviewWorks(mergeList);
      setSearchWorks(mergeList);
      patchWorkDetail(updated);
    },
    [patchWorkDetail],
  );

  const handleStructuralChange = useCallback(() => {
    setSilentReloadTick((n) => n + 1);
    setStreamDetailReloadTick((n) => n + 1);
    retryWorkDetail();
  }, [retryWorkDetail]);

  const editors = useFrontendWorkEditors({
    onWorkUpdated: handleWorkUpdated,
    onStructuralChange: handleStructuralChange,
  });

  const previewWork = useMemo(() => {
    if (!activeWorkSlug) return null;
    return (
      searchWorks.find((item) => item.slug === activeWorkSlug) ??
      overviewWorks.find((item) => item.slug === activeWorkSlug) ??
      null
    );
  }, [activeWorkSlug, searchWorks, overviewWorks]);

  const returnTo = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.delete("work");
    params.delete("stream");
    const query = params.toString();
    return query ? `/search?${query}` : "/search";
  }, [searchParams]);

  // 收藏列表按收藏顺序与当前域过滤
  const favoriteWorks = useMemo(() => {
    if (favoriteIds.length === 0 || overviewWorks.length === 0) return [];
    const byId = new Map(overviewWorks.map((w) => [w.id, w]));
    const resolved: PublicWorkSummaryDto[] = [];
    for (const id of favoriteIds) {
      const found = byId.get(id);
      if (!found) continue;
      if (scope === "watch" && found.category === "game") continue;
      if (scope === "game" && found.category !== "game") continue;
      resolved.push(found);
    }
    return resolved;
  }, [favoriteIds, overviewWorks, scope]);

  const recentWatchWorks = useMemo(
    () => pickRecentWorks(overviewWorks, "watch", 4),
    [overviewWorks],
  );

  const recentGameWorks = useMemo(
    () => pickRecentWorks(overviewWorks, "game", 4),
    [overviewWorks],
  );

  const handleConfirmClearFavorites = () => {
    clearFavorites();
    setConfirmClearFavorites(false);
    toast.success("已清空本地收藏", { id: "clear-favorites" });
  };

  const openStreamDetail = useCallback(
    (id: string) => {
      updateParams({ stream: id });
    },
    [updateParams],
  );

  const closeStreamDetail = useCallback(() => {
    updateParams({ stream: null });
  }, [updateParams]);

  const isCurrentStreamDetail =
    Boolean(activeStreamId) && streamDetailState.streamId === activeStreamId;
  const activeStreamDetail = isCurrentStreamDetail
    ? streamDetailState.detail
    : null;
  const activeStreamError = isCurrentStreamDetail
    ? streamDetailState.error
    : null;
  const activeStreamLoading =
    Boolean(activeStreamId) &&
    (!isCurrentStreamDetail || streamDetailState.loading);

  const wantsSearchWorks = scope !== "streams";
  const wantsSearchStreams = scope === "all" || scope === "streams";
  const isSearchInitialLoading =
    searchLoading &&
    ((wantsSearchWorks && !searchWorksLoaded) ||
      (wantsSearchStreams && !searchStreamsLoaded));

  const visibleSearchWorks = wantsSearchWorks ? searchWorks : [];
  const visibleSearchStreams = wantsSearchStreams ? searchStreams : [];
  const hasSearchResults =
    visibleSearchWorks.length > 0 || visibleSearchStreams.length > 0;

  const {
    visibleCount: visibleSearchWorkCount,
    hasMore: hasMoreSearchWorks,
    showMore: showMoreSearchWorks,
    sentinelRef: searchWorksSentinelRef,
  } = useProgressiveReveal({
    total: visibleSearchWorks.length,
    initial: 24,
    step: 24,
    resetKey: JSON.stringify([trimmedQ, scope]),
  });

  const isOverviewInitialLoading =
    overviewLoading &&
    (scope === "streams" ? !overviewStreamsLoaded : !overviewWorksLoaded);

  const searchSummaryText = useMemo(() => {
    if (!hasQuery) return "";
    const parts: string[] = [];
    if (wantsSearchWorks) {
      parts.push(`${visibleSearchWorks.length} 部作品`);
    }
    if (wantsSearchStreams) {
      parts.push(`${searchStreamsTotal} 场直播`);
    }
    return parts.join(" · ");
  }, [
    hasQuery,
    wantsSearchWorks,
    wantsSearchStreams,
    visibleSearchWorks.length,
    searchStreamsTotal,
  ]);

  const renderWorkCard = (work: PublicWorkSummaryDto, index: number) => (
    <WorkCard
      key={work.id}
      work={work}
      priority={index < 4}
      onSelect={(selected) => updateParams({ work: selected.slug })}
      adminActions={
        canEdit && editMode ? (
          <WorkQuickControls
            work={work}
            onWorkUpdated={handleWorkUpdated}
            onOpen={editors.openWork}
          />
        ) : undefined
      }
    />
  );

  const renderStreamCard = (stream: PublicStreamSummaryDto, index: number) => (
    <StreamTimelineCard
      key={stream.id}
      stream={stream}
      priority={index < 3}
      onOpenDetail={openStreamDetail}
      headerAction={
        canEdit && editMode ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`编辑场次：${stream.title}`}
            onClick={() => editors.openStream(stream.id)}
            className="h-7 px-2 sm:px-2.5 -my-1 text-xs text-ink-secondary hover:text-ink"
          >
            <Pencil
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">编辑</span>
          </Button>
        ) : undefined
      }
    />
  );

  return (
    <div className="min-w-0">
      <h1 className="sr-only">全站搜索</h1>

      {/* 吸顶搜索与范围切换区 */}
      <section
        aria-label="全站搜索与范围筛选"
        className="sticky top-12 z-20 w-full border-b border-line bg-canvas/95 backdrop-blur-md"
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div role="search" className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchInput}
              onChange={(event) => handleSearchInputChange(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="搜索作品名称、别名、场次标题或标签…"
              aria-label="搜索全站作品与直播记录"
              className="h-9 sm:h-8 w-full rounded-control border border-line bg-surface shadow-card pl-9 pr-9 text-base sm:text-[13px] text-ink placeholder:text-ink-muted hover:border-line-strong focus:border-accent focus:ring-2 focus:ring-accent/20 focus:outline-none transition-[border-color,box-shadow] duration-150 [&::-webkit-search-cancel-button]:appearance-none"
            />
            {searchInput.length > 0 ? (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="清空搜索词"
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex size-7 sm:size-6 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
              >
                <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <CatalogSegmentedGroup ariaLabel="搜索范围" className="self-start sm:self-auto shrink-0">
            {SCOPE_OPTIONS.map((item) => (
              <CatalogSegmentedItem
                key={item.key}
                active={scope === item.key}
                onClick={() => updateParams({ scope: item.key })}
              >
                {item.label}
              </CatalogSegmentedItem>
            ))}
          </CatalogSegmentedGroup>
        </div>
      </section>

      {/* 主内容区 */}
      <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-5 pb-10 min-w-0 min-h-[calc(100vh-10rem)]">
        {hasQuery ? (
          isSearchInitialLoading ? (
            <div aria-label="正在搜索" className="space-y-6">
              {wantsSearchWorks ? (
                <WorkGridSkeleton ariaLabel="正在搜索作品" count={4} />
              ) : null}
              {wantsSearchStreams ? (
                <div className="space-y-2.5">
                  <StreamTimelineCardSkeleton count={4} />
                </div>
              ) : null}
            </div>
          ) : searchError ? (
            <StateView
              variant="error"
              message={searchError}
              onRetry={() => setReloadTick((n) => n + 1)}
              className="py-16"
            />
          ) : !hasSearchResults ? (
            <StateView
              variant="empty"
              icon={
                <Search
                  className="size-5 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              message={`未找到与「${trimmedQ}」相关的${
                scope === "watch"
                  ? "影音作品"
                  : scope === "game"
                    ? "游戏"
                    : scope === "streams"
                      ? "直播记录"
                      : "内容"
              }。`}
              action={
                <Button variant="outline" size="sm" onClick={handleClearSearch}>
                  清空搜索词
                </Button>
              }
              className="py-16"
            />
          ) : (
            <div
              className={cn(
                "space-y-7 transition-opacity duration-150 motion-reduce:duration-0",
                searchLoading && "opacity-65 delay-150",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-h-7">
                <p className="text-xs font-medium text-ink-secondary tabular-nums">
                  {searchSummaryText}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearSearch}
                  className="h-7 px-2 text-xs text-ink-muted hover:text-ink"
                >
                  清空搜索词
                </Button>
              </div>

              {wantsSearchWorks && visibleSearchWorks.length > 0 ? (
                <section aria-label="匹配的作品" className="space-y-3 min-w-0">
                  <header className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h2 className="text-sm font-semibold text-ink">作品</h2>
                      <span className="text-xs text-ink-muted tabular-nums">
                        {visibleSearchWorks.length}
                      </span>
                    </div>
                  </header>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-5">
                    {visibleSearchWorks
                      .slice(0, visibleSearchWorkCount)
                      .map((work, index) => renderWorkCard(work, index))}
                  </div>
                  {hasMoreSearchWorks ? (
                    <div
                      ref={searchWorksSentinelRef}
                      className="pt-2 flex flex-col items-center justify-center gap-2 text-center"
                    >
                      <p className="text-xs text-ink-muted tabular-nums">
                        已显示 {visibleSearchWorkCount} / {visibleSearchWorks.length} 部
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={showMoreSearchWorks}
                      >
                        加载更多（剩余 {visibleSearchWorks.length - visibleSearchWorkCount} 部）
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {wantsSearchStreams && visibleSearchStreams.length > 0 ? (
                <section aria-label="匹配的直播记录" className="space-y-3 min-w-0">
                  <header className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h2 className="text-sm font-semibold text-ink">
                        直播记录
                      </h2>
                      <span className="text-xs text-ink-muted tabular-nums">
                        {searchStreamsTotal}
                      </span>
                    </div>
                    {searchStreamsTotal > visibleSearchStreams.length ? (
                      <Link
                        to={`/streams?q=${encodeURIComponent(trimmedQ)}`}
                        className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring shrink-0"
                      >
                        <span>在直播记录中查看全部</span>
                        <ArrowRight
                          className="size-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </Link>
                    ) : null}
                  </header>
                  <div className="space-y-2.5 min-w-0">
                    {visibleSearchStreams.map((stream, index) =>
                      renderStreamCard(stream, index),
                    )}
                  </div>
                </section>
              ) : null}
            </div>
          )
        ) : isOverviewInitialLoading ? (
          scope === "streams" ? (
            <div aria-label="正在加载近期直播记录" className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-line">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-24" />
              </div>
              <div className="space-y-2.5">
                <StreamTimelineCardSkeleton count={6} />
              </div>
            </div>
          ) : (
            <OverviewWorksSkeleton showSecondSection={scope === "all"} />
          )
        ) : overviewError ? (
          <StateView
            variant="error"
            message={overviewError}
            onRetry={() => setReloadTick((n) => n + 1)}
            className="py-16"
          />
        ) : (
          <div
            className={cn(
              "space-y-8 transition-opacity duration-150 motion-reduce:duration-0",
              overviewLoading && "opacity-65 delay-150",
            )}
          >
            {scope !== "streams" ? (
              <section aria-label="我的收藏" className="space-y-3 min-w-0">
                <header className="flex items-center justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bookmark
                      className="size-4 text-ink-muted shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-semibold text-ink">我的收藏</h2>
                    {favoriteWorks.length > 0 ? (
                      <span className="text-xs text-ink-muted tabular-nums">
                        {favoriteWorks.length}
                      </span>
                    ) : null}
                  </div>

                  {favoriteWorks.length > 0 && scope === "all" ? (
                    confirmClearFavorites ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={handleConfirmClearFavorites}
                          className="h-7 px-2 text-xs text-status-danger hover:text-status-danger hover:bg-status-danger-soft"
                        >
                          确认清空
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmClearFavorites(false)}
                          className="h-7 px-2 text-xs text-ink-secondary hover:text-ink"
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmClearFavorites(true)}
                        className="h-7 px-2 text-xs text-ink-muted hover:text-ink shrink-0"
                      >
                        清空收藏
                      </Button>
                    )
                  ) : null}
                </header>

                {favoriteWorks.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-5">
                    {favoriteWorks.map((work, index) =>
                      renderWorkCard(work, index),
                    )}
                  </div>
                ) : (
                  <div className="rounded-card border border-dashed border-line-strong/70 bg-surface/65 px-4 py-3.5 flex items-center gap-2.5 text-xs sm:text-[13px] text-ink-secondary">
                    <Bookmark
                      className="size-4 text-ink-muted shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <p className="leading-relaxed">
                      {scope === "watch"
                        ? "暂未收藏影音作品，点击作品封面左上角或详情页书签按钮即可加入本地收藏。"
                        : scope === "game"
                          ? "暂未收藏游戏作品，点击游戏封面左上角或详情页书签按钮即可加入本地收藏。"
                          : "暂无收藏作品，点击任意作品封面左上角或详情页书签按钮即可加入本地收藏。"}
                    </p>
                  </div>
                )}
              </section>
            ) : null}

            {scope === "all" || scope === "watch" ? (
              <section aria-label="最近在看" className="space-y-3 min-w-0">
                <header className="flex items-center justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Film
                      className="size-4 text-ink-muted shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-semibold text-ink">最近在看</h2>
                  </div>
                  <Link
                    to="/"
                    className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring shrink-0"
                  >
                    <span>查看全部</span>
                    <ArrowRight
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Link>
                </header>

                {recentWatchWorks.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-5">
                    {recentWatchWorks.map((work, index) =>
                      renderWorkCard(work, index),
                    )}
                  </div>
                ) : (
                  <p className="text-xs sm:text-[13px] text-ink-muted py-2">
                    影音库暂未收录公开作品。
                  </p>
                )}
              </section>
            ) : null}

            {scope === "all" || scope === "game" ? (
              <section aria-label="最近在玩" className="space-y-3 min-w-0">
                <header className="flex items-center justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Gamepad2
                      className="size-4 text-ink-muted shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-semibold text-ink">最近在玩</h2>
                  </div>
                  <Link
                    to="/games"
                    className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring shrink-0"
                  >
                    <span>查看全部</span>
                    <ArrowRight
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Link>
                </header>

                {recentGameWorks.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-5">
                    {recentGameWorks.map((work, index) =>
                      renderWorkCard(work, index),
                    )}
                  </div>
                ) : (
                  <p className="text-xs sm:text-[13px] text-ink-muted py-2">
                    游戏库暂未收录公开游戏。
                  </p>
                )}
              </section>
            ) : null}

            {scope === "streams" ? (
              <section aria-label="近期直播记录" className="space-y-3 min-w-0">
                <header className="flex items-center justify-between gap-2 pb-1.5 border-b border-line min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <CalendarDays
                      className="size-4 text-ink-muted shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h2 className="text-sm font-semibold text-ink">
                      近期直播记录
                    </h2>
                  </div>
                  <Link
                    to="/streams"
                    className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink transition-colors duration-150 rounded-control ui-focus-ring shrink-0"
                  >
                    <span>前往直播记录</span>
                    <ArrowRight
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Link>
                </header>

                {overviewStreams.length > 0 ? (
                  <div className="space-y-2.5 min-w-0">
                    {overviewStreams.map((stream, index) =>
                      renderStreamCard(stream, index),
                    )}
                  </div>
                ) : (
                  <StateView
                    variant="empty"
                    message="暂未收录公开直播记录。"
                    className="py-12"
                  />
                )}
              </section>
            ) : null}
          </div>
        )}
      </div>

      {/* 作品详情弹窗 */}
      <WorkDetailDialog
        open={Boolean(activeWorkSlug)}
        onOpenChange={(open) => {
          if (!open) updateParams({ work: null });
        }}
        detail={workDetail}
        previewWork={previewWork}
        loading={workDetailLoading}
        notFound={workDetailNotFound}
        error={workDetailError}
        onRetry={retryWorkDetail}
        returnTo={returnTo}
        headerActions={
          canEdit && workDetail ? (
            <WorkEditMenu work={workDetail.work} onOpen={editors.openWork} />
          ) : undefined
        }
        headerSummaryActions={
          canEdit && editMode && workDetail ? (
            <WorkQuickControls
              work={workDetail.work}
              onWorkUpdated={handleWorkUpdated}
              onOpen={editors.openWork}
              detail
            />
          ) : undefined
        }
        onEditStream={canEdit && editMode ? editors.openStream : undefined}
      />

      {/* 直播场次详情弹窗 */}
      <StreamDetailDialog
        open={Boolean(activeStreamId)}
        onOpenChange={(open) => {
          if (!open) closeStreamDetail();
        }}
        detail={activeStreamDetail}
        loading={activeStreamLoading}
        error={activeStreamError}
        onRetry={() => setStreamDetailReloadTick((n) => n + 1)}
        onNavigateWork={closeStreamDetail}
        headerActions={
          canEdit && activeStreamDetail ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => editors.openStream(activeStreamDetail.id)}
              className="h-7 px-2.5 text-xs"
            >
              <Pencil
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>编辑场次</span>
            </Button>
          ) : undefined
        }
      />

      {editors.hosts}
    </div>
  );
}
