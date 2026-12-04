import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film } from "lucide-react";
import { useSearchParams } from "react-router";
import { getWorkStatusLabel } from "@/config/site.config";
import {
  WATCH_CATEGORY_VALUES,
  WATCH_STATUS_VALUES,
  type PublicWorkSummaryDto,
  type WorkDto,
  type WatchCategory,
  type WatchWorkStatus,
} from "@/shared/types";
import { fetchPublicWorks, isAbortError } from "@/web/api/public";
import {
  CatalogResetButton,
  CatalogSegmentedGroup,
  CatalogSegmentedItem,
  CatalogSwitchToggle,
  CatalogToolbar,
  WorkCard,
  WorkCardSkeleton,
  WorkDetailDialog,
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
import { useAdminEditMode } from "@/web/contexts/AdminHeaderContext";
import { useFrontendWorkEditors, WorkEditMenu, WorkQuickControls } from "@/web/components/admin/FrontendWorkEditTools";

type CategoryFilter = WatchCategory | "all";
type StatusFilter = WatchWorkStatus | "all";

const CATEGORY_TABS: ReadonlyArray<{ key: CategoryFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "anime", label: "番剧" },
  { key: "movie", label: "电影" },
  { key: "series", label: "剧集" },
  { key: "other", label: "其他" },
];

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  ...WATCH_STATUS_VALUES.map((status) => ({
    value: status,
    label: getWorkStatusLabel(status, "watch"),
  })),
];

function parseCategory(raw: string | null): CategoryFilter {
  if (raw && (WATCH_CATEGORY_VALUES as readonly string[]).includes(raw)) {
    return raw as WatchCategory;
  }
  return "all";
}

function parseStatus(raw: string | null): StatusFilter {
  if (raw && (WATCH_STATUS_VALUES as readonly string[]).includes(raw)) {
    return raw as WatchWorkStatus;
  }
  return "all";
}

function parseHasActiveVideo(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

function WorkGridSkeleton() {
  return (
    <div
      aria-label="正在加载影音列表"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6"
    >
      {Array.from({ length: 6 }).map((_, idx) => (
        <WorkCardSkeleton key={idx} />
      ))}
    </div>
  );
}

export function WorksPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const category = parseCategory(searchParams.get("category"));
  const status = parseStatus(searchParams.get("status"));
  const hasActiveVideo = parseHasActiveVideo(searchParams.get("hasActiveVideo"));
  const qParam = searchParams.get("q") ?? "";
  const activeWorkSlug = searchParams.get("work")?.trim() || null;

  const [items, setItems] = useState<PublicWorkSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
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
      : updated.category === "game" || (category !== "all" && updated.category !== category) ? []
      : [{ ...item, ...updated }]));
    patchWorkDetail(updated);
  }, [category, patchWorkDetail]);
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
    return query ? `/?${query}` : "/";
  }, [searchParams]);

  const updateParams = useCallback(
    (patch: {
      category?: CategoryFilter;
      status?: StatusFilter;
      hasActiveVideo?: boolean;
      q?: string;
      work?: string | null;
    }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          if (patch.category !== undefined) {
            if (patch.category === "all") next.delete("category");
            else next.set("category", patch.category);
          }

          if (patch.status !== undefined) {
            if (patch.status === "all") next.delete("status");
            else next.set("status", patch.status);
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
    const requestKey = JSON.stringify([category, status, hasActiveVideo, qParam, reloadTick]);
    const silent = requestKeyRef.current === requestKey;
    requestKeyRef.current = requestKey;
    if (!silent) setLoading(true);
    setError(null);

    fetchPublicWorks(
      {
        group: "watch",
        category,
        status,
        hasActiveVideo,
        q: qParam,
      },
      controller.signal,
    )
      .then((res) => {
        setItems(res.items);
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        if (!silent) setError(
          err instanceof Error && err.message
            ? err.message
            : "影音列表加载失败，请稍后重试。",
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
  }, [category, status, hasActiveVideo, qParam, reloadTick, silentReloadTick]);

  const hasFilters =
    category !== "all" ||
    status !== "all" ||
    hasActiveVideo ||
    qParam.trim().length > 0;

  const handleClearFilters = () => {
    updateParams({ category: "all", status: "all", hasActiveVideo: false, q: "" });
  };

  return (
    <div className="min-w-0">
      <h1 className="sr-only">影音库</h1>

      <CatalogToolbar
        ariaLabel="影音筛选"
        left={
          <CatalogSegmentedGroup ariaLabel="影音分类">
            {CATEGORY_TABS.map((tab) => (
              <CatalogSegmentedItem
                key={tab.key}
                active={category === tab.key}
                onClick={() => updateParams({ category: tab.key })}
              >
                {tab.label}
              </CatalogSegmentedItem>
            ))}
          </CatalogSegmentedGroup>
        }
        right={
          <>
            <Select
              value={status}
              onValueChange={(value) =>
                updateParams({ status: value as StatusFilter })
              }
            >
              <SelectTrigger
                aria-label="按观看状态筛选"
                className="w-[132px] h-8 border-transparent bg-surface-muted/75 shadow-none hover:border-transparent hover:bg-surface-muted text-xs sm:text-xs"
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

            <CatalogSwitchToggle
              id="works-has-active-video"
              checked={hasActiveVideo}
              onCheckedChange={(checked) =>
                updateParams({ hasActiveVideo: checked })
              }
              label="仅看有可用录播"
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
        {loading ? (
          <WorkGridSkeleton />
        ) : error ? (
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
              <Film
                className="size-5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            }
            message={
              hasFilters
                ? "没有找到符合当前筛选条件的影音作品。"
                : "影音库暂未收录公开作品。"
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
          <section aria-label="影音列表">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6">
              {items.map((work, index) => (
                <WorkCard
                  key={work.id}
                  work={work}
                  priority={index < 3}
                  onSelect={(selected) => updateParams({ work: selected.slug })}
                  adminActions={canEdit && editMode ? <WorkQuickControls work={work} onWorkUpdated={handleWorkUpdated} onOpen={editors.openWork} /> : undefined}
                />
              ))}
            </div>
          </section>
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
