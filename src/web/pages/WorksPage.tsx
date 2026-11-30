import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Film, RotateCcw, Search, X } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import {
  WORK_CATEGORY_VALUES,
  type PublicWorkSummaryDto,
  type WorkCategory,
  type WorkStatus,
} from "@/shared/types";
import {
  fetchPublicWorks,
  formatWorkProgressSummary,
  isAbortError,
} from "@/web/api/public";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";

type CategoryFilter = WorkCategory | "all";
type StatusFilter = WorkStatus | "all";

const CATEGORY_TABS: ReadonlyArray<{ key: CategoryFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "game", label: "游戏" },
  { key: "movie", label: "电影" },
  { key: "series", label: "剧集" },
  { key: "anime", label: "番剧" },
  { key: "other", label: "其他" },
];

const CATEGORY_SHORT_LABEL: Record<WorkCategory, string> = {
  game: "游戏",
  movie: "电影",
  series: "剧集",
  anime: "番剧",
  other: "其他",
};

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部状态" },
  { value: "in_progress", label: "正在看" },
  { value: "completed", label: "已看完" },
  { value: "paused", label: "暂停" },
];

const EMPTY_COUNTS: Record<CategoryFilter, number> = {
  all: 0,
  game: 0,
  movie: 0,
  series: 0,
  anime: 0,
  other: 0,
};

function parseCategory(raw: string | null): CategoryFilter {
  if (raw && (WORK_CATEGORY_VALUES as readonly string[]).includes(raw)) {
    return raw as WorkCategory;
  }
  return "all";
}

function parseStatus(raw: string | null): StatusFilter {
  if (raw === "in_progress" || raw === "completed" || raw === "paused") {
    return raw;
  }
  return "all";
}

function parseHasActiveVideo(raw: string | null): boolean {
  return raw === "1" || raw === "true";
}

function WorkGridSkeleton() {
  return (
    <div
      aria-label="正在加载作品列表"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6"
    >
      {Array.from({ length: 6 }).map((_, idx) => (
        <div key={idx} className="space-y-2.5">
          <Skeleton className="w-full aspect-video rounded-control" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        </div>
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

  const [searchInput, setSearchInput] = useState(qParam);
  const [items, setItems] = useState<PublicWorkSummaryDto[]>([]);
  const [counts, setCounts] =
    useState<Record<CategoryFilter, number>>(EMPTY_COUNTS);
  const [countsReady, setCountsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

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
            : "作品列表加载失败，请稍后重试。",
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
    setSearchParams(new URLSearchParams(), { replace: true });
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
      <h1 className="sr-only">作品库</h1>

      {/* 吸顶筛选栏：打开首屏直奔筛选与作品网格 */}
      <section
        aria-label="作品筛选"
        className="sticky top-14 z-20 -mx-3 sm:-mx-6 px-3 sm:px-6 py-3 mb-5 bg-canvas/95 backdrop-blur-md border-b border-line space-y-2.5"
      >
        {/* 分类切换胶囊 */}
        <div
          role="group"
          aria-label="作品分类"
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
                    {counts[tab.key]}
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
                aria-label="按观看进度筛选"
                className="w-[126px] h-9"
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
              placeholder="搜索作品名或别称..."
              aria-label="搜索作品"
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
        <div
          role="alert"
          className="py-16 px-4 text-center flex flex-col items-center gap-3"
        >
          <AlertCircle
            className="size-5 text-status-danger"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="text-sm text-ink-secondary">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>重试</span>
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 px-4 text-center flex flex-col items-center gap-3">
          <Film
            className="size-5 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="text-sm text-ink-secondary">
            {hasFilters
              ? "没有找到符合当前筛选条件的作品。"
              : "作品库暂未收录公开作品。"}
          </p>
          {hasFilters && (
            <Button variant="outline" size="sm" onClick={handleClearFilters}>
              清空筛选
            </Button>
          )}
        </div>
      ) : (
        <section aria-label="作品列表">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-6">
            {items.map((work, index) => {
              const progressText = formatWorkProgressSummary(work);
              const metaParts = [
                CATEGORY_SHORT_LABEL[work.category],
                progressText,
                work.streamCount > 0 ? `${work.streamCount} 场` : null,
              ].filter(Boolean);

              return (
                <Link
                  key={work.id}
                  to={`/works/${encodeURIComponent(work.slug)}`}
                  className="group block min-w-0 rounded-control ui-focus-ring"
                >
                  <CoverMedia
                    coverUrl={work.coverUrl}
                    posterUrl={work.posterUrl}
                    title={work.title}
                    fallbackLabel={CATEGORY_SHORT_LABEL[work.category]}
                    priority={index < 3}
                    className="transition-[border-color] duration-150 group-hover:border-line-strong"
                  />
                  <div className="pt-2.5 space-y-1 min-w-0">
                    <h2 className="text-sm sm:text-[15px] font-semibold leading-snug text-ink line-clamp-2 transition-colors duration-150 group-hover:text-accent">
                      {work.title}
                    </h2>
                    <p className="flex items-center gap-1.5 text-xs text-ink-secondary min-w-0 tabular-nums">
                      <span className="truncate">{metaParts.join(" · ")}</span>
                      {work.activeVideoStreamCount === 0 && (
                        <span className="shrink-0 text-ink-muted">
                          · 暂缺录播
                        </span>
                      )}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
