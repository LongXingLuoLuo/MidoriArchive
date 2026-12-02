import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film, Search, X } from "lucide-react";
import { useSearchParams } from "react-router";
import { getWorkStatusLabel } from "@/config/site.config";
import {
  WATCH_CATEGORY_VALUES,
  WATCH_STATUS_VALUES,
  type PublicWorkSummaryDto,
  type WatchCategory,
  type WatchWorkStatus,
} from "@/shared/types";
import { fetchPublicWorks, isAbortError } from "@/web/api/public";
import { WorkCard, WorkCardSkeleton, WorkDetailDialog } from "@/web/components/domain";
import { StateView } from "@/web/components/domain/StateView";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { usePublicWorkDetail } from "@/web/hooks/usePublicWorkDetail";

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

const EMPTY_COUNTS: Record<CategoryFilter, number> = {
  all: 0,
  anime: 0,
  movie: 0,
  series: 0,
  other: 0,
};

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

  const [searchInput, setSearchInput] = useState(qParam);
  const [items, setItems] = useState<PublicWorkSummaryDto[]>([]);
  const [counts, setCounts] =
    useState<Record<CategoryFilter, number>>(EMPTY_COUNTS);
  const [countsReady, setCountsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const {
    detail: workDetail, loading: workDetailLoading, notFound: workDetailNotFound,
    error: workDetailError, retry: retryWorkDetail,
  } = usePublicWorkDetail(activeWorkSlug);
  const previewWork = activeWorkSlug
    ? items.find((item) => item.slug === activeWorkSlug) ?? null
    : null;
  const returnTo = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.delete("work");
    const query = params.toString();
    return query ? `/?${query}` : "/";
  }, [searchParams]);

  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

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
        { replace: true },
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
    const controller = new AbortController();
    setLoading(true);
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
        setCounts(res.counts);
        setCountsReady(true);
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return;
        setError(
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
  }, [category, status, hasActiveVideo, qParam, reloadTick]);

  const hasFilters =
    category !== "all" ||
    status !== "all" ||
    hasActiveVideo ||
    qParam.trim().length > 0;

  const handleClearFilters = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSearchInput("");
    updateParams({ category: "all", status: "all", hasActiveVideo: false, q: "" });
  };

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

  return (
    <div className="min-w-0">
      <h1 className="sr-only">影音库</h1>

      {/* 吸顶筛选栏：打开首屏直奔筛选与影音网格 */}
      <section
        aria-label="影音筛选"
        className="sticky top-12 z-20 -mx-3 sm:-mx-6 px-3 sm:px-6 py-3 mb-5 bg-canvas/95 backdrop-blur-md border-b border-line space-y-2.5"
      >
        {/* 分类切换胶囊 */}
        <div
          role="group"
          aria-label="影音分类"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => updateParams({ category: tab.key })}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 h-8 px-3 rounded-pill border text-xs font-medium cursor-pointer select-none whitespace-nowrap transition-colors duration-150 ui-focus-ring",
                  active
                    ? "bg-accent border-accent text-accent-ink"
                    : "bg-surface border-line text-ink-secondary hover:border-line-strong hover:text-ink",
                )}
              >
                <span>{tab.label}</span>
                {countsReady && (
                  <span
                    className={cn(
                      "tabular-nums text-[11px]",
                      active ? "opacity-85" : "text-ink-muted",
                    )}
                  >
                    {counts[tab.key] ?? 0}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 状态、可用录播开关与即时搜索 */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Select
              value={status}
              onValueChange={(value) =>
                updateParams({ status: value as StatusFilter })
              }
            >
              <SelectTrigger
                aria-label="按观看状态筛选"
                className="w-[140px] h-9"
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

            <label
              htmlFor="works-has-active-video"
              className="inline-flex items-center gap-2 h-9 px-3 rounded-control border border-line bg-surface text-xs font-medium text-ink-secondary cursor-pointer select-none whitespace-nowrap hover:border-line-strong transition-colors duration-150"
            >
              <Switch
                id="works-has-active-video"
                checked={hasActiveVideo}
                onCheckedChange={(checked) =>
                  updateParams({ hasActiveVideo: checked })
                }
              />
              <span>仅看有可用录播</span>
            </label>
          </div>

          <div className="relative flex-1 min-w-0 sm:max-w-sm sm:ml-auto">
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
              placeholder="搜索影音名称、别称…"
              aria-label="搜索影音"
              className="pl-9 pr-9"
            />
            {searchInput.length > 0 && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="清空搜索"
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer transition-colors duration-150 ui-focus-ring"
              >
                <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 主内容流 */}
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
              <WorkCard key={work.id} work={work} priority={index < 3} onSelect={(selected) => updateParams({ work: selected.slug })} />
            ))}
          </div>
        </section>
      )}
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
      />
    </div>
  );
}
