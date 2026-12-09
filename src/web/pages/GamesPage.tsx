import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Gamepad2, Video, VideoOff } from "lucide-react";
import { useSearchParams } from "react-router";
import { getWorkStatusLabel } from "@/config/site.config";
import {
  GAME_STATUS_VALUES,
  type GameWorkStatus,
  type PublicWorkSummaryDto,
  type WorkDto,
  type WorkStatus,
} from "@/shared/types";
import { fetchPublicWorks, isAbortError } from "@/web/api/public";
import {
  CatalogFilterToggle,
  CatalogPageHeader,
  CatalogResetButton,
  CatalogToolbar,
  WorkCard,
  WorkDetailDialog,
  WorkGridSkeleton,
  WorkYearGrid,
  type WorkSortOrder,
} from "@/web/components/domain";
import { StateView } from "@/web/components/domain/StateView";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/web/components/ui";
import { usePublicWorkDetail } from "@/web/hooks/usePublicWorkDetail";
import { useProgressiveReveal } from "@/web/hooks/useInViewLoad";
import { useFilterPreferences } from "@/web/hooks/useFilterPreferences";
import { useAdminEditMode } from "@/web/contexts/AdminHeaderContext";
import { useFrontendWorkEditors, WorkEditMenu, WorkQuickControls } from "@/web/components/admin/FrontendWorkEditTools";
import { cn } from "@/web/lib/utils";

type StatusFilter = GameWorkStatus | "all";

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  ...GAME_STATUS_VALUES.map((status) => ({
    value: status,
    label: getWorkStatusLabel(status, "game"),
  })),
];

function parseStatus(raw: string | null): StatusFilter {
  if (raw && (GAME_STATUS_VALUES as readonly string[]).includes(raw)) {
    return raw as GameWorkStatus;
  }
  return "all";
}

function parseHasActiveVideo(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

function activeStatusRank(status: WorkStatus): number {
  return status === "in_progress" || status === "recurring" ? 0 : 1;
}

function pickRecentGameWorks(
  works: readonly PublicWorkSummaryDto[],
  limit = 4,
): PublicWorkSummaryDto[] {
  return [...works]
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

export function GamesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hideNoActiveVideo, setHideNoActiveVideo } = useFilterPreferences();

  const status = parseStatus(searchParams.get("status"));
  const hasActiveVideoParam = searchParams.get("hasActiveVideo");
  const hasActiveVideo =
    hasActiveVideoParam === null
      ? hideNoActiveVideo
      : parseHasActiveVideo(hasActiveVideoParam);
  const sort: WorkSortOrder = searchParams.get("sort") === "asc" ? "asc" : "desc";
  const qParam = searchParams.get("q") ?? "";
  const activeWorkSlug = searchParams.get("work")?.trim() || null;

  const [items, setItems] = useState<PublicWorkSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [silentReloadTick, setSilentReloadTick] = useState(0);
  const requestKeyRef = useRef<string | null>(null);
  const {
    detail: workDetail, loading: workDetailLoading, notFound: workDetailNotFound,
    error: workDetailError, retry: retryWorkDetail, patchWork: patchWorkDetail,
  } = usePublicWorkDetail(activeWorkSlug);
  const { canEdit, editMode } = useAdminEditMode();
  const handleWorkUpdated = useCallback((updated: WorkDto) => {
    setItems((prev) => prev.flatMap((item) => item.id !== updated.id ? [item]
      : updated.category !== "game" ? [] : [{ ...item, ...updated }]));
    patchWorkDetail(updated);
  }, [patchWorkDetail]);
  const handleStructuralChange = useCallback(() => {
    setSilentReloadTick((n) => n + 1);
    retryWorkDetail();
  }, [retryWorkDetail]);
  const editors = useFrontendWorkEditors({ onWorkUpdated: handleWorkUpdated, onStructuralChange: handleStructuralChange });
  const previewWork = activeWorkSlug
    ? items.find((item) => item.slug === activeWorkSlug) ?? null
    : null;
  const returnTo = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.delete("work");
    const query = params.toString();
    return query ? `/games?${query}` : "/games";
  }, [searchParams]);

  const updateParams = useCallback(
    (patch: {
      status?: StatusFilter;
      hasActiveVideo?: boolean;
      sort?: WorkSortOrder;
      q?: string;
      work?: string | null;
    }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          if (patch.status !== undefined) {
            if (patch.status === "all") next.delete("status");
            else next.set("status", patch.status);
          }

          if (patch.hasActiveVideo !== undefined) {
            if (patch.hasActiveVideo) next.set("hasActiveVideo", "1");
            else next.delete("hasActiveVideo");
          }

          if (patch.sort === "asc") next.set("sort", "asc");
          else if (patch.sort === "desc") next.delete("sort");

          if (patch.q !== undefined) {
            const trimmed = patch.q.trim();
            if (trimmed) next.set("q", trimmed);
            else next.delete("q");
          }

          if (patch.work !== undefined) {
            if (patch.work) next.set("work", patch.work);
            else next.delete("work");
          }

          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    const controller = new AbortController();
    const requestKey = JSON.stringify([status, hasActiveVideo, sort, qParam, reloadTick]);
    const silent = requestKeyRef.current === requestKey;
    requestKeyRef.current = requestKey;
    if (!silent) setLoading(true);
    setError(null);

    fetchPublicWorks(
      {
        group: "game",
        status,
        hasActiveVideo,
        sort,
        q: qParam,
      },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(res.items);
        setHasLoadedOnce(true);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (!silent) setError(
          err instanceof Error && err.message
            ? err.message
            : "游戏列表加载失败，请稍后重试。",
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
  }, [status, hasActiveVideo, sort, qParam, reloadTick, silentReloadTick]);

  const trimmedQ = qParam.trim();
  const hasFilters = status !== "all" || trimmedQ.length > 0;
  const isDefaultView = !hasFilters && sort === "desc";

  const recentGameWorks = useMemo(
    () => (isDefaultView ? pickRecentGameWorks(items, 4) : []),
    [isDefaultView, items],
  );

  const yearGridItems = useMemo(() => {
    if (recentGameWorks.length === 0) return items;
    const recentIds = new Set(recentGameWorks.map((work) => work.id));
    return items.filter((work) => !recentIds.has(work.id));
  }, [items, recentGameWorks]);

  const { visibleCount, hasMore, showMore, sentinelRef } = useProgressiveReveal({
    total: yearGridItems.length,
    initial: 24,
    step: 24,
    resetKey: JSON.stringify([status, hasActiveVideo, sort, qParam]),
  });

  const shownCount = recentGameWorks.length + Math.min(visibleCount, yearGridItems.length);
  const remainingCount = Math.max(0, yearGridItems.length - visibleCount);

  const handleToggleNoActiveVideo = (excluded: boolean) => {
    setHideNoActiveVideo(excluded);
    if (searchParams.has("hasActiveVideo")) {
      updateParams({ hasActiveVideo: false });
    }
  };

  const handleClearFilters = () => {
    updateParams({ status: "all", q: "" });
  };

  return (
    <div className="min-w-0">
      <CatalogPageHeader
        eyebrow="Game Archive"
        title="游戏库"
        description="历次直播游玩过的游戏、进度与录播索引"
      />

      <CatalogToolbar
        ariaLabel="游戏筛选"
        left={
          <Select
            value={status}
            onValueChange={(value) =>
              updateParams({ status: value as StatusFilter })
            }
          >
            <SelectTrigger
              aria-label="按游玩状态筛选"
              className="w-[108px] sm:w-[124px] h-8 shrink-0 border-transparent bg-surface-muted/75 shadow-none hover:border-transparent hover:bg-surface-muted text-xs sm:text-xs"
            >
              <SelectValue placeholder="全部状态" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        right={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => updateParams({ sort: sort === "asc" ? "desc" : "asc" })}
              aria-label={sort === "asc"
                ? "按首次开播时间排序，当前最早优先，点击切换为最新优先"
                : "按首次开播时间排序，当前最新优先，点击切换为最早优先"}
              className="h-8 px-2 sm:px-2.5 gap-1 sm:gap-1.5 shrink-0 bg-surface-muted/75 hover:bg-surface-muted text-xs font-medium text-ink-secondary hover:text-ink"
            >
              <ArrowUpDown className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{sort === "asc" ? "最早开播" : "最新开播"}</span>
            </Button>

            <CatalogFilterToggle
              id="games-has-active-video"
              pressed={hasActiveVideo}
              onPressedChange={handleToggleNoActiveVideo}
              strikethroughWhenPressed
              icon={
                hasActiveVideo ? (
                  <VideoOff
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Video
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )
              }
              label="无录播"
              ariaLabel={
                hasActiveVideo
                  ? "已屏蔽无可用录播，点击恢复包含无录播"
                  : "当前包含无可用录播，点击屏蔽无录播"
              }
              title={
                hasActiveVideo
                  ? "已屏蔽无可用录播，点击取消屏蔽"
                  : "当前包含无可用录播，点击屏蔽无录播"
              }
            />

            <CatalogResetButton
              visible={hasFilters}
              onClick={handleClearFilters}
            />
          </>
        }
      />

      {/* 主内容流 */}
      <div className="max-w-6xl mx-auto px-3 sm:px-6 pt-5 pb-8 min-w-0">
        {loading && !hasLoadedOnce ? (
          <WorkGridSkeleton ariaLabel="正在加载游戏列表" />
        ) : (
          <div className={cn(
            "transition-opacity duration-150 motion-reduce:duration-0",
            loading && hasLoadedOnce && "opacity-65 delay-150",
          )}>
            {error ? (
              <StateView
                variant="error"
                message={error}
                onRetry={() => setReloadTick((n) => n + 1)}
                className="py-16"
              />
            ) : items.length === 0 ? (
              <StateView
                variant="empty"
                icon={
                  <Gamepad2
                    className="size-5 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                }
                message={
                  hasFilters
                    ? "没有找到符合当前筛选条件的游戏。"
                    : "游戏库暂未收录公开游戏。"
                }
                action={
                  hasFilters ? (
                    <Button variant="outline" size="sm" onClick={handleClearFilters}>
                      清空筛选
                    </Button>
                  ) : undefined
                }
                className="py-16"
              />
            ) : (
              <div className="space-y-8 min-w-0">
                {isDefaultView && recentGameWorks.length > 0 ? (
                  <section aria-label="最近在玩" className="space-y-3.5 min-w-0">
                    <header className="flex items-center gap-3 min-w-0">
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          aria-hidden="true"
                          className="h-4 w-1 shrink-0 rounded-full bg-accent"
                        />
                        <span
                          aria-hidden="true"
                          className="inline-flex size-5 items-center justify-center rounded-control bg-accent-soft/80 text-accent-soft-text shrink-0"
                        >
                          <Gamepad2 className="size-3" strokeWidth={2} />
                        </span>
                        <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                          最近在玩
                        </h2>
                      </div>
                      <span aria-hidden="true" className="h-px flex-1 bg-line" />
                      <span className="text-xs text-ink-muted shrink-0">
                        近期优先
                      </span>
                    </header>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-5">
                      {recentGameWorks.map((work, index) => (
                        <WorkCard
                          key={work.id}
                          work={work}
                          priority={index < 4}
                          onSelect={(selected) => updateParams({ work: selected.slug })}
                          adminActions={canEdit && editMode ? <WorkQuickControls work={work} onWorkUpdated={handleWorkUpdated} onOpen={editors.openWork} /> : undefined}
                        />
                      ))}
                    </div>
                  </section>
                ) : null}

                {yearGridItems.length > 0 ? (
                  <WorkYearGrid
                    items={yearGridItems.slice(0, visibleCount)}
                    ariaLabel="游戏列表"
                    renderCard={(work, index) => (
                      <WorkCard
                        key={work.id}
                        work={work}
                        priority={!isDefaultView && index < 4}
                        onSelect={(selected) => updateParams({ work: selected.slug })}
                        adminActions={canEdit && editMode ? <WorkQuickControls work={work} onWorkUpdated={handleWorkUpdated} onOpen={editors.openWork} /> : undefined}
                      />
                    )}
                  />
                ) : null}
                {hasMore ? (
                  <div
                    ref={sentinelRef}
                    className="mt-7 flex flex-col items-center justify-center gap-2 text-center"
                  >
                    <p className="text-xs text-ink-muted tabular-nums">
                      已显示 {shownCount} / {items.length} 部
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={showMore}
                    >
                      加载更多（剩余 {remainingCount} 部）
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>
      <WorkDetailDialog
        open={Boolean(activeWorkSlug)}
        onOpenChange={(open) => { if (!open) updateParams({ work: null }); }}
        detail={workDetail}
        previewWork={previewWork}
        loading={workDetailLoading}
        notFound={workDetailNotFound}
        error={workDetailError}
        onRetry={retryWorkDetail}
        returnTo={returnTo}
        headerActions={canEdit && workDetail ? <WorkEditMenu work={workDetail.work} onOpen={editors.openWork} /> : undefined}
        headerSummaryActions={canEdit && editMode && workDetail ? <WorkQuickControls work={workDetail.work} onWorkUpdated={handleWorkUpdated} onOpen={editors.openWork} detail /> : undefined}
        onEditStream={canEdit && editMode ? editors.openStream : undefined}
      />
      {editors.hosts}
    </div>
  );
}
