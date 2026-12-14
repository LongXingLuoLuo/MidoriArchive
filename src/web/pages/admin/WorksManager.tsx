import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  Film,
  Gamepad2,
  LayoutGrid,
  LayoutList,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  WATCH_CATEGORY_VALUES,
  getWorkDomain,
  type WorkCategory,
  type WorkDomain,
  type WorkDto,
  type WorkStatus,
} from "@/shared/types";
import {
  batchCreateWorks,
  createWork,
  deleteWork,
  listWorks,
  type CreateWorkInput,
} from "@/web/api/admin";
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminStateView,
  WorkUnifiedEditModal,
} from "@/web/components/admin";
import {
  AdminWorkCard,
  type AdminWorkCardViewMode,
} from "@/web/components/admin/AdminWorkCard";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { useProgressiveReveal } from "@/web/hooks/useInViewLoad";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkArtworkModal } from "@/web/pages/admin/WorkArtworkModal";
import { WorkClipsModal } from "@/web/pages/admin/WorkClipsModal";
import {
  WorkLookupPicker,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkRebindSourceModal } from "@/web/pages/admin/WorkRebindSourceModal";
import {
  GAME_STATUSES,
  WATCH_STATUSES,
  extractErrorMessage,
  getWorkCategoryLabel,
  getWorkStatusLabel,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

type WorksSortKey = "latest_stream" | "updated_at" | "needs_attention" | "title";

const DOMAIN_TABS: readonly { value: WorkDomain; label: string }[] = [
  { value: "watch", label: "影音库" },
  { value: "game", label: "游戏库" },
];

const SORT_OPTIONS: readonly { value: WorksSortKey; label: string }[] = [
  { value: "latest_stream", label: "最近播出" },
  { value: "updated_at", label: "最近更新" },
  { value: "needs_attention", label: "待维护优先" },
  { value: "title", label: "标题名称" },
];

const WORKS_VIEW_STORAGE_KEY = "midori-admin-works-view";
const ZH_COLLATOR = new Intl.Collator("zh-CN");

function readStoredViewMode(): AdminWorkCardViewMode {
  try {
    if (typeof window === "undefined") return "grid";
    const stored = window.localStorage.getItem(WORKS_VIEW_STORAGE_KEY);
    return stored === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

function compareDescString(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  const av = a?.trim() ?? "";
  const bv = b?.trim() ?? "";
  if (av === bv) return 0;
  if (!av) return 1;
  if (!bv) return -1;
  return bv.localeCompare(av);
}

function compareLatestStream(a: WorkDto, b: WorkDto): number {
  const byDate = compareDescString(a.latestStreamDate, b.latestStreamDate);
  if (byDate !== 0) return byDate;
  return compareDescString(a.updatedAt, b.updatedAt);
}

function isWorkNeedsAttention(work: WorkDto): boolean {
  const missingCover = !work.coverUrl?.trim() && !work.posterUrl?.trim();
  return missingCover || work.activeVideoStreamCount === 0;
}

export function WorksManager() {
  const [activeDomain, setActiveDomain] = useState<WorkDomain>("watch");
  const activeDomainRef = useRef<WorkDomain>(activeDomain);
  activeDomainRef.current = activeDomain;
  const [reloadTick, setReloadTick] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "">("");
  const [statusFilter, setStatusFilter] = useState<WorkStatus | "">("");
  const [onlyActiveVideo, setOnlyActiveVideo] = useState(false);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [sortBy, setSortBy] = useState<WorksSortKey>("latest_stream");
  const [viewMode, setViewMode] = useState<AdminWorkCardViewMode>(() =>
    readStoredViewMode(),
  );
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [works, setWorks] = useState<WorkDto[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 「添加作品」批量建档弹窗
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingWorks, setCreatingWorks] = useState(false);

  // 统一「编辑作品」弹窗
  const [editingWork, setEditingWork] = useState<WorkDto | null>(null);
  // 独立「换图」、「换源」与「管理切片」弹窗
  const [artworkWork, setArtworkWork] = useState<WorkDto | null>(null);
  const [rebindWork, setRebindWork] = useState<WorkDto | null>(null);
  const [clipsModalWork, setClipsModalWork] = useState<WorkDto | null>(null);

  // 删除确认 AlertDialog
  const [deleteTarget, setDeleteTarget] = useState<WorkDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!hasLoaded || !fetching) {
      setShowRefreshing(false);
      return;
    }
    const timer = window.setTimeout(() => setShowRefreshing(true), 150);
    return () => window.clearTimeout(timer);
  }, [hasLoaded, fetching]);

  const loadWorks = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetching(true);
    setLoadError(null);
    try {
      const hasSearchQuery = Boolean(debouncedQuery);
      const items = await listWorks(
        {
          group: hasSearchQuery ? "" : activeDomain,
          category:
            !hasSearchQuery && activeDomain === "watch" ? categoryFilter : "",
          status: statusFilter,
          q: debouncedQuery,
          hasActiveVideo: onlyActiveVideo,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setWorks(items);
      setHasLoaded(true);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setFetching(false);
    }
  }, [
    activeDomain,
    categoryFilter,
    statusFilter,
    debouncedQuery,
    onlyActiveVideo,
  ]);

  useEffect(() => {
    void loadWorks();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadWorks, reloadTick]);

  const handleSwitchDomain = (nextDomain: WorkDomain) => {
    if (nextDomain === activeDomain) return;
    activeDomainRef.current = nextDomain;
    setActiveDomain(nextDomain);
    setCategoryFilter("");
    setStatusFilter("");
  };

  const handleResetPopoverFilters = () => {
    setCategoryFilter("");
    setStatusFilter("");
    setOnlyActiveVideo(false);
  };

  const handleResetAllFilters = () => {
    setCategoryFilter("");
    setStatusFilter("");
    setOnlyActiveVideo(false);
    setSearchInput("");
    setDebouncedQuery("");
  };

  // ==================== 批量建档 / 手动建档 ====================
  const handleBatchCreateSelection = async (
    selection: WorkLookupPickerSelection,
  ) => {
    if (selection.newItems.length === 0) {
      toast.error("当前勾选项均已在作品库中");
      return;
    }
    setCreatingWorks(true);
    try {
      const res = await batchCreateWorks(selection.newItems);
      const parts: string[] = [];
      if (res.created.length > 0) parts.push(`新增 ${res.created.length} 部`);
      if (res.existing.length > 0) {
        parts.push(`跳过 ${res.existing.length} 部已存在`);
      }
      toast.success(
        parts.length > 0 ? `批量入库完成：${parts.join("，")}` : "已同步作品库",
      );
      setCreateModalOpen(false);
      await loadWorks();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setCreatingWorks(false);
    }
  };

  const handleManualCreate = async (input: CreateWorkInput) => {
    setCreatingWorks(true);
    try {
      const created = await createWork(input);
      toast.success(`已手动创建作品《${created.title}》`);
      setCreateModalOpen(false);
      await loadWorks();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setCreatingWorks(false);
    }
  };

  // ==================== 统一编辑保存回写 ====================
  const handleWorkUpdated = (updated: WorkDto) => {
    const updatedDomain = getWorkDomain(updated.category);
    const domainMismatch =
      !debouncedQuery && updatedDomain !== activeDomainRef.current;
    const categoryMismatch =
      !debouncedQuery &&
      activeDomainRef.current === "watch" &&
      Boolean(categoryFilter) &&
      updated.category !== categoryFilter;
    const statusMismatch =
      Boolean(statusFilter) && updated.status !== statusFilter;

    if (domainMismatch || categoryMismatch || statusMismatch) {
      setWorks((prev) => prev.filter((item) => item.id !== updated.id));
      setReloadTick((n) => n + 1);
      return;
    }

    setWorks((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
  };

  // ==================== 删除作品（AlertDialog 确认） ====================
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteWork(target.id);
      setDeleteTarget(null);
      setWorks((prev) => prev.filter((item) => item.id !== target.id));
      toast.success(`已删除作品《${target.title}》`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleSwitchViewMode = (nextMode: AdminWorkCardViewMode) => {
    setViewMode(nextMode);
    try {
      window.localStorage.setItem(WORKS_VIEW_STORAGE_KEY, nextMode);
    } catch {
      // 隐私模式下忽略本地存储异常
    }
  };

  const sortedWorks = useMemo(() => {
    if (works.length <= 1) return works;
    const list = [...works];
    list.sort((a, b) => {
      switch (sortBy) {
        case "latest_stream":
          return compareLatestStream(a, b);
        case "updated_at":
          return compareDescString(a.updatedAt, b.updatedAt);
        case "needs_attention": {
          const aNeeds = isWorkNeedsAttention(a);
          const bNeeds = isWorkNeedsAttention(b);
          if (aNeeds !== bNeeds) return aNeeds ? -1 : 1;
          return compareLatestStream(a, b);
        }
        case "title":
          return ZH_COLLATOR.compare(a.title, b.title);
      }
    });
    return list;
  }, [works, sortBy]);

  const isGameDomain = activeDomain === "game";
  const showInitialSkeleton = !hasLoaded && fetching;
  const statusOptions = isGameDomain ? GAME_STATUSES : WATCH_STATUSES;

  const activeFilterCount =
    (!isGameDomain && categoryFilter ? 1 : 0) +
    (statusFilter ? 1 : 0) +
    (onlyActiveVideo ? 1 : 0);

  const hasAnyFilterOrSearch =
    activeFilterCount > 0 || Boolean(searchInput.trim());

  const pageStep = viewMode === "grid" ? 24 : 30;
  const { visibleCount, hasMore, showMore, sentinelRef } = useProgressiveReveal({
    total: sortedWorks.length,
    initial: pageStep,
    step: pageStep,
    resetKey: JSON.stringify([
      activeDomain,
      categoryFilter,
      statusFilter,
      onlyActiveVideo,
      debouncedQuery,
      sortBy,
    ]),
  });

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部合并页头 + 极简单行工具栏 */}
      <AdminPageHeader
        title="作品库"
        count={hasLoaded && works.length > 0 ? `${works.length} 部` : null}
        titleIndicator={
          showRefreshing && fetching ? (
            <Loader2
              className="size-3 animate-spin text-ink-muted"
              aria-hidden="true"
            />
          ) : null
        }
        actions={
          <Button size="sm" onClick={() => setCreateModalOpen(true)}>
            <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            添加作品
          </Button>
        }
        filters={
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 min-w-0">
              {/* 1. 左侧锚定：影音库 / 游戏库分段切换 */}
              <div
                role="tablist"
                aria-label="切换影音库与游戏库"
                className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 max-w-full overflow-x-auto shrink-0"
              >
                {DOMAIN_TABS.map((tab) => {
                  const active = activeDomain === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSwitchDomain(tab.value)}
                      className={cn(
                        "inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                        active
                          ? "bg-surface text-ink font-semibold shadow-card"
                          : "text-ink-secondary hover:text-ink font-medium",
                      )}
                    >
                      {tab.value === "watch" ? (
                        <Film
                          className="size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Gamepad2
                          className="size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* 2. 搜索框（左锚定，桌面端稳定定宽） */}
              <div className="relative w-full sm:w-56 lg:w-64 shrink-0">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="搜索作品名称、别称或 Slug"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setDebouncedQuery(searchInput.trim());
                    }
                  }}
                  placeholder="搜索作品、别称或 Slug..."
                  className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/75 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus:border-line-strong focus:bg-surface focus:outline-none"
                />
                {searchInput ? (
                  <button
                    type="button"
                    aria-label="清空搜索词"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded-md text-ink-muted hover:text-ink cursor-pointer"
                  >
                    <X
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                ) : null}
              </div>

              {/* 3. 统一「筛选」Popover */}
              <Popover
                open={filterPopoverOpen}
                onOpenChange={setFilterPopoverOpen}
              >
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={
                      activeFilterCount > 0
                        ? `筛选条件（已启用 ${activeFilterCount} 项）`
                        : "打开筛选条件"
                    }
                    className={cn(
                      "h-8 px-2.5 text-xs shadow-none shrink-0 tabular-nums",
                      activeFilterCount > 0
                        ? "border-accent/45 bg-accent-soft text-accent-soft-text hover:border-accent/65 hover:bg-accent-soft"
                        : "border-transparent bg-surface-muted/75 text-ink-secondary hover:border-transparent hover:bg-surface-muted hover:text-ink",
                    )}
                  >
                    <SlidersHorizontal
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      {activeFilterCount > 0
                        ? `筛选 · ${activeFilterCount}`
                        : "筛选"}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 opacity-70 transition-transform duration-150",
                        filterPopoverOpen && "rotate-180",
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 p-4 space-y-4">
                  {/* 影音域分类胶囊单选组 */}
                  {!isGameDomain ? (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-ink-secondary">
                        分类
                      </p>
                      <div
                        role="radiogroup"
                        aria-label="按影音分类筛选"
                        className="flex flex-wrap gap-1.5"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={categoryFilter === ""}
                          onClick={() => setCategoryFilter("")}
                          className={cn(
                            "inline-flex h-7 items-center rounded-md border px-2.5 text-xs transition-colors cursor-pointer",
                            categoryFilter === ""
                              ? "border-accent bg-accent-soft text-accent-soft-text font-medium"
                              : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                          )}
                        >
                          全部
                        </button>
                        {WATCH_CATEGORY_VALUES.map((cat) => {
                          const active = categoryFilter === cat;
                          return (
                            <button
                              key={cat}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setCategoryFilter(cat)}
                              className={cn(
                                "inline-flex h-7 items-center rounded-md border px-2.5 text-xs transition-colors cursor-pointer",
                                active
                                  ? "border-accent bg-accent-soft text-accent-soft-text font-medium"
                                  : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                              )}
                            >
                              {getWorkCategoryLabel(cat)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {/* 状态胶囊单选组 */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-ink-secondary">
                      {isGameDomain ? "游玩状态" : "追更状态"}
                    </p>
                    <div
                      role="radiogroup"
                      aria-label={
                        isGameDomain ? "按游玩状态筛选" : "按追更状态筛选"
                      }
                      className="flex flex-wrap gap-1.5"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={statusFilter === ""}
                        onClick={() => setStatusFilter("")}
                        className={cn(
                          "inline-flex h-7 items-center rounded-md border px-2.5 text-xs transition-colors cursor-pointer",
                          statusFilter === ""
                            ? "border-accent bg-accent-soft text-accent-soft-text font-medium"
                            : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                        )}
                      >
                        全部
                      </button>
                      {statusOptions.map((st) => {
                        const active = statusFilter === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setStatusFilter(st)}
                            className={cn(
                              "inline-flex h-7 items-center rounded-md border px-2.5 text-xs transition-colors cursor-pointer",
                              active
                                ? "border-accent bg-accent-soft text-accent-soft-text font-medium"
                                : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink",
                            )}
                          >
                            {getWorkStatusLabel(st, activeDomain)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 仅有可用录播开关 */}
                  <label className="flex items-center justify-between gap-3 rounded-md border border-line/80 bg-surface-muted/45 px-3 py-2 text-xs text-ink-secondary cursor-pointer select-none">
                    <span>仅有可用录播</span>
                    <Switch
                      checked={onlyActiveVideo}
                      onCheckedChange={setOnlyActiveVideo}
                    />
                  </label>

                  {/* 底栏：即时生效说明 + 重置筛选 */}
                  <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                    <span className="text-[11px] text-ink-muted">
                      筛选条件即时生效
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={activeFilterCount === 0}
                      onClick={handleResetPopoverFilters}
                      className="h-7 px-2 text-xs text-ink-secondary hover:text-status-danger"
                    >
                      <RotateCcw
                        className="size-3"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      重置筛选
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>

              {/* 4. 排序下拉 */}
              <div className="w-28 sm:w-32 shrink-0">
                <Select
                  value={sortBy}
                  onValueChange={(val) => setSortBy(val as WorksSortKey)}
                >
                  <SelectTrigger
                    aria-label="排序方式"
                    className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SORT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* 5. 右侧：网格 / 列表双视图切换 */}
              <div
                role="group"
                aria-label="切换封面网格与列表视图"
                className="ml-auto inline-flex h-8 items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === "grid"}
                  aria-label="封面网格视图"
                  title="封面网格视图"
                  onClick={() => handleSwitchViewMode("grid")}
                  className={cn(
                    "inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                    viewMode === "grid"
                      ? "bg-surface text-ink font-semibold shadow-card"
                      : "text-ink-secondary hover:text-ink font-medium",
                  )}
                >
                  <LayoutGrid
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">网格</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "list"}
                  aria-label="列表视图"
                  title="列表视图"
                  onClick={() => handleSwitchViewMode("list")}
                  className={cn(
                    "inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap cursor-pointer transition-[background-color,color,box-shadow] duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                    viewMode === "list"
                      ? "bg-surface text-ink font-semibold shadow-card"
                      : "text-ink-secondary hover:text-ink font-medium",
                  )}
                >
                  <LayoutList
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">列表</span>
                </button>
              </div>
            </div>

            {/* 已激活筛选条件极简小标签行（无筛选时不占空间） */}
            {activeFilterCount > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {!isGameDomain && categoryFilter ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/70 pl-2 pr-1 py-0.5 text-xs text-ink-secondary">
                    <span>分类：{getWorkCategoryLabel(categoryFilter)}</span>
                    <button
                      type="button"
                      aria-label="清除分类筛选"
                      onClick={() => setCategoryFilter("")}
                      className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
                    >
                      <X
                        className="size-3"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </span>
                ) : null}

                {statusFilter ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/70 pl-2 pr-1 py-0.5 text-xs text-ink-secondary">
                    <span>
                      状态：{getWorkStatusLabel(statusFilter, activeDomain)}
                    </span>
                    <button
                      type="button"
                      aria-label="清除状态筛选"
                      onClick={() => setStatusFilter("")}
                      className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
                    >
                      <X
                        className="size-3"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </span>
                ) : null}

                {onlyActiveVideo ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-muted/70 pl-2 pr-1 py-0.5 text-xs text-ink-secondary">
                    <span>仅有可用录播</span>
                    <button
                      type="button"
                      aria-label="清除仅有可用录播筛选"
                      onClick={() => setOnlyActiveVideo(false)}
                      className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
                    >
                      <X
                        className="size-3"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </span>
                ) : null}

                <button
                  type="button"
                  onClick={handleResetPopoverFilters}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-ink-muted hover:text-status-danger transition-colors cursor-pointer"
                >
                  清除全部
                </button>
              </div>
            ) : null}
          </div>
        }
      />

      {/* 作品列表 / 封面网格 */}
      <section
        className={cn(
          "min-w-0 transition-opacity duration-150",
          showRefreshing && fetching && "opacity-65",
        )}
      >
        {showInitialSkeleton ? (
          viewMode === "grid" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  aria-hidden="true"
                  className="rounded-card border border-line bg-surface overflow-hidden flex flex-col"
                >
                  <Skeleton className="w-full aspect-video rounded-none" />
                  <div className="p-3.5 space-y-2.5">
                    <Skeleton className="h-4 w-3/4" />
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-5 w-14 rounded-md" />
                      <Skeleton className="h-3.5 w-20" />
                    </div>
                    <Skeleton className="h-3 w-1/2" />
                    <div className="flex items-center justify-between border-t border-line/60 pt-2.5">
                      <div className="flex items-center gap-1">
                        <Skeleton className="h-8 w-14 rounded-md" />
                        <Skeleton className="h-8 w-14 rounded-md" />
                      </div>
                      <Skeleton className="size-8 rounded-md" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  aria-hidden="true"
                  className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between lg:gap-5 px-4 py-3.5 sm:px-5 sm:py-4 min-w-0"
                >
                  <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
                    <Skeleton className="w-36 sm:w-44 aspect-video rounded-lg shrink-0" />
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-5 w-48 max-w-[65%]" />
                        <Skeleton className="h-5 w-11 rounded-md" />
                      </div>
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-5 w-16 rounded-md" />
                        <Skeleton className="h-4 w-44 max-w-[75%]" />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pt-3 border-t border-line/60 lg:pt-0 lg:border-t-0 shrink-0">
                    <Skeleton className="h-8 sm:h-9 w-16 rounded-md" />
                    <Skeleton className="h-8 sm:h-9 w-16 rounded-md" />
                    <Skeleton className="size-8 sm:size-9 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="error"
              message={loadError}
              onRetry={() => void loadWorks()}
            />
          </div>
        ) : sortedWorks.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message={
                hasAnyFilterOrSearch
                  ? "没有匹配当前筛选条件的作品。"
                  : isGameDomain
                    ? "游戏库暂无条目，可从外部目录批量建档。"
                    : "影音库暂无条目，可从外部目录批量建档。"
              }
              action={
                hasAnyFilterOrSearch ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleResetAllFilters}
                  >
                    清空筛选
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setCreateModalOpen(true)}>
                    <Plus
                      className="size-3.5"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    添加作品
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            <div
              className={
                viewMode === "grid"
                  ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
                  : "rounded-card border border-line bg-surface overflow-hidden divide-y divide-line"
              }
            >
              {sortedWorks.slice(0, visibleCount).map((work, index) => (
                <AdminWorkCard
                  key={work.id}
                  work={work}
                  viewMode={viewMode}
                  priority={index < (viewMode === "grid" ? 4 : 6)}
                  onOpenEdit={setEditingWork}
                  onOpenArtwork={setArtworkWork}
                  onOpenClips={setClipsModalWork}
                  onOpenRebind={setRebindWork}
                  onRequestDelete={setDeleteTarget}
                />
              ))}
            </div>
            {hasMore ? (
              <div
                ref={sentinelRef}
                className="mt-4 flex flex-col items-center justify-center gap-2 text-center"
              >
                <p className="text-xs text-ink-muted tabular-nums">
                  已显示 {visibleCount} / {sortedWorks.length} 部
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={showMore}
                >
                  加载更多（剩余 {sortedWorks.length - visibleCount} 部）
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* 弹窗 1：批量建档 */}
      <AdminModal
        open={createModalOpen}
        onClose={() => {
          if (!creatingWorks) setCreateModalOpen(false);
        }}
        title="添加作品"
        subtitle="检索 Bangumi / TMDB / Steam 作品目录批量勾选入库，冷门作品支持手动录入。"
        size="lg"
        bodyClassName="flex flex-col"
      >
        <WorkLookupPicker
          mode="works"
          submitting={creatingWorks}
          onConfirmSelection={handleBatchCreateSelection}
          onManualCreate={handleManualCreate}
          onCancel={() => setCreateModalOpen(false)}
        />
      </AdminModal>

      {/* 弹窗 2：统一编辑作品 */}
      <WorkUnifiedEditModal
        work={editingWork}
        onClose={() => setEditingWork(null)}
        onUpdated={handleWorkUpdated}
        onOpenArtwork={setArtworkWork}
        onOpenClips={setClipsModalWork}
        onOpenRebind={setRebindWork}
      />

      {/* 弹窗 3：换图 */}
      <WorkArtworkModal
        work={artworkWork}
        onClose={() => setArtworkWork(null)}
        onUpdated={(updated) => {
          setWorks((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item)),
          );
          setArtworkWork(updated);
        }}
      />

      {/* 弹窗 4：换源 */}
      <WorkRebindSourceModal
        work={rebindWork}
        onClose={() => setRebindWork(null)}
        onUpdated={(updated, previousTitle) => {
          setWorks((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item)),
          );
          setRebindWork(null);
          toast.success(
            previousTitle !== updated.title
              ? `已将《${previousTitle}》换源为《${updated.title}》`
              : `已完成《${updated.title}》数据源换源`,
          );
        }}
      />

      {/* 弹窗 5：管理切片 */}
      <WorkClipsModal
        work={clipsModalWork}
        open={Boolean(clipsModalWork)}
        onOpenChange={(next) => !next && setClipsModalWork(null)}
      />

      {/* 删除作品确认弹窗 */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        title="确认删除作品档案？"
        description={
          <>
            即将永久删除作品《{deleteTarget?.title}
            》，同时移除该作品与所有直播场次的关联记录（直播场次与录播本身不受影响）。此操作不可撤销。
          </>
        }
        confirmLabel="确认删除"
        variant="destructive"
        busy={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
