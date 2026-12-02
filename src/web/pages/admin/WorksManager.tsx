import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Film,
  Gamepad2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  WATCH_CATEGORY_VALUES,
  getAllowedWorkStatuses,
  getWorkDomain,
  isGameCategory,
  isWorkStatusAllowed,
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
  updateWork,
  type CreateWorkInput,
} from "@/web/api/admin";
import {
  AdminConfirmDialog,
  AdminStateView,
} from "@/web/components/admin";
import { AdminWorkCard } from "@/web/components/admin/AdminWorkCard";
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
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkArtworkModal } from "@/web/pages/admin/WorkArtworkModal";
import { WorkClipsModal } from "@/web/pages/admin/WorkClipsModal";
import {
  WorkLookupPicker,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import { WorkRebindSourceModal } from "@/web/pages/admin/WorkRebindSourceModal";
import {
  GAME_STATUSES,
  WATCH_STATUSES,
  WORK_CATEGORIES,
  extractErrorMessage,
  getWorkCategoryLabel,
  getWorkStatusLabel,
  isAbortError,
  parseAliasesInput,
} from "@/web/pages/admin/adminUtils";

const DOMAIN_TABS: readonly { value: WorkDomain; label: string }[] = [
  { value: "watch", label: "影音库" },
  { value: "game", label: "游戏库" },
];

interface ManualEditFormState {
  title: string;
  category: WorkCategory;
  aliasesText: string;
  status: WorkStatus;
  currentEpisode: string;
  totalEpisodes: string;
  progressSummary: string;
  coverUrl: string;
  posterUrl: string;
}

interface ManualEditErrors {
  title?: string;
  currentEpisode?: string;
  totalEpisodes?: string;
  coverUrl?: string;
  posterUrl?: string;
}

function workToManualEditForm(work: WorkDto): ManualEditFormState {
  return {
    title: work.title,
    category: work.category,
    aliasesText: work.aliases.join("，"),
    status: work.status,
    currentEpisode:
      work.currentEpisode !== null ? String(work.currentEpisode) : "",
    totalEpisodes:
      work.totalEpisodes !== null ? String(work.totalEpisodes) : "",
    progressSummary: work.progressSummary ?? "",
    coverUrl: work.coverUrl ?? "",
    posterUrl: work.posterUrl ?? "",
  };
}

export function WorksManager() {
  const [activeDomain, setActiveDomain] = useState<WorkDomain>("watch");
  const activeDomainRef = useRef<WorkDomain>(activeDomain);
  activeDomainRef.current = activeDomain;
  const [reloadTick, setReloadTick] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "">("");
  const [statusFilter, setStatusFilter] = useState<WorkStatus | "">("");
  const [onlyActiveVideo, setOnlyActiveVideo] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [works, setWorks] = useState<WorkDto[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [showRefreshing, setShowRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 卡片内联集数与游戏进度摘要草稿值
  const [episodeDrafts, setEpisodeDrafts] = useState<Record<string, string>>(
    {},
  );
  const [progressSummaryDrafts, setProgressSummaryDrafts] = useState<
    Record<string, string>
  >({});
  const [episodeBusyId, setEpisodeBusyId] = useState<string | null>(null);
  const [progressSummaryBusyId, setProgressSummaryBusyId] = useState<
    string | null
  >(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const savingEpRef = useRef<Set<string>>(new Set());
  const savingSummaryRef = useRef<Set<string>>(new Set());

  // 「添加作品」批量建档弹窗
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingWorks, setCreatingWorks] = useState(false);

  // 外部托管作品：「改分类」弹窗
  const [reclassifyingWork, setReclassifyingWork] = useState<WorkDto | null>(
    null,
  );
  const [reclassifyCategory, setReclassifyCategory] =
    useState<WorkCategory>("anime");
  const [reclassifyStatus, setReclassifyStatus] =
    useState<WorkStatus>("in_progress");
  const [reclassifyProgressSummary, setReclassifyProgressSummary] =
    useState("");
  const [savingReclassify, setSavingReclassify] = useState(false);

  // 手动录入冷门作品：完整「编辑」弹窗
  const [editingManualWork, setEditingManualWork] = useState<WorkDto | null>(
    null,
  );
  const [manualEditForm, setManualEditForm] =
    useState<ManualEditFormState | null>(null);
  const [manualEditErrors, setManualEditErrors] = useState<ManualEditErrors>(
    {},
  );
  const [savingManualEdit, setSavingManualEdit] = useState(false);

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
      const items = await listWorks(
        {
          group: activeDomain,
          category: activeDomain === "watch" ? categoryFilter : "",
          status: statusFilter,
          q: debouncedQuery,
          hasActiveVideo: onlyActiveVideo,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setWorks(items);
      setHasLoaded(true);
      setEpisodeDrafts(
        Object.fromEntries(
          items.map((item) => [
            item.id,
            item.currentEpisode !== null ? String(item.currentEpisode) : "",
          ]),
        ),
      );
      setProgressSummaryDrafts(
        Object.fromEntries(
          items.map((item) => [item.id, item.progressSummary ?? ""]),
        ),
      );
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

  const handleResetFilters = () => {
    setCategoryFilter("");
    setStatusFilter("");
    setOnlyActiveVideo(false);
    setSearchInput("");
    setDebouncedQuery("");
  };

  // ==================== 卡片内直接切换进度状态 ====================
  const handleInlineStatusChange = async (
    work: WorkDto,
    nextStatus: WorkStatus,
  ) => {
    if (work.status === nextStatus) return;
    const prevStatus = work.status;
    const workDomain = getWorkDomain(work.category);
    setStatusBusyId(work.id);
    setWorks((prev) =>
      prev.map((item) =>
        item.id === work.id ? { ...item, status: nextStatus } : item,
      ),
    );
    try {
      const updated = await updateWork(work.id, { status: nextStatus });
      toast.success(
        `《${work.title}》状态已更新为「${getWorkStatusLabel(nextStatus, work.category)}」`,
      );
      if (activeDomainRef.current !== workDomain) {
        return;
      }
      setWorks((prev) =>
        prev.map((item) => (item.id === work.id ? updated : item)),
      );
      if (statusFilter && statusFilter !== nextStatus) {
        setReloadTick((n) => n + 1);
      }
    } catch (err) {
      if (activeDomainRef.current === workDomain) {
        setWorks((prev) =>
          prev.map((item) =>
            item.id === work.id ? { ...item, status: prevStatus } : item,
          ),
        );
      }
      toast.error(extractErrorMessage(err));
    } finally {
      setStatusBusyId((prev) => (prev === work.id ? null : prev));
    }
  };

  // ==================== 卡片内静默微调当前集数 ====================
  const commitCurrentEpisode = async (
    work: WorkDto,
    nextValue: number | null,
  ) => {
    if (work.currentEpisode === nextValue || savingEpRef.current.has(work.id)) {
      return;
    }
    const workDomain = getWorkDomain(work.category);
    savingEpRef.current.add(work.id);
    setEpisodeBusyId(work.id);
    try {
      const updated = await updateWork(work.id, { currentEpisode: nextValue });
      if (activeDomainRef.current === workDomain) {
        setWorks((prev) =>
          prev.map((item) => (item.id === work.id ? updated : item)),
        );
        setEpisodeDrafts((prev) => ({
          ...prev,
          [work.id]:
            updated.currentEpisode !== null ? String(updated.currentEpisode) : "",
        }));
      }
      toast.success(
        nextValue === null
          ? `已清空《${work.title}》已看集数`
          : `《${work.title}》已更新至第 ${nextValue} 集`,
      );
    } catch (err) {
      if (activeDomainRef.current === workDomain) {
        setEpisodeDrafts((prev) => ({
          ...prev,
          [work.id]:
            work.currentEpisode !== null ? String(work.currentEpisode) : "",
        }));
      }
      toast.error(extractErrorMessage(err));
    } finally {
      savingEpRef.current.delete(work.id);
      setEpisodeBusyId((prev) => (prev === work.id ? null : prev));
    }
  };

  const handleSaveInlineEpisode = async (work: WorkDto) => {
    const raw = (episodeDrafts[work.id] ?? "").trim();
    if (!raw) {
      await commitCurrentEpisode(work, null);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      toast.error("当前已看集数需为非负整数，或留空");
      setEpisodeDrafts((prev) => ({
        ...prev,
        [work.id]:
          work.currentEpisode !== null ? String(work.currentEpisode) : "",
      }));
      return;
    }
    await commitCurrentEpisode(work, parsed);
  };

  const handleStepEpisode = async (work: WorkDto, delta: number) => {
    const base = work.currentEpisode ?? 0;
    const next = Math.max(0, base + delta);
    setEpisodeDrafts((prev) => ({ ...prev, [work.id]: String(next) }));
    await commitCurrentEpisode(work, next);
  };

  // ==================== 游戏卡片内静默保存进度摘要 ====================
  const handleSaveInlineProgressSummary = async (work: WorkDto) => {
    if (savingSummaryRef.current.has(work.id)) return;
    const raw = (progressSummaryDrafts[work.id] ?? "").trim();
    const nextValue = raw || null;
    const prevValue = work.progressSummary?.trim() || null;

    if (nextValue === prevValue) {
      if ((progressSummaryDrafts[work.id] ?? "") !== (prevValue ?? "")) {
        setProgressSummaryDrafts((prev) => ({
          ...prev,
          [work.id]: prevValue ?? "",
        }));
      }
      return;
    }

    const workDomain = getWorkDomain(work.category);
    savingSummaryRef.current.add(work.id);
    setProgressSummaryBusyId(work.id);
    try {
      const updated = await updateWork(work.id, { progressSummary: nextValue });
      if (activeDomainRef.current === workDomain) {
        setWorks((prev) =>
          prev.map((item) => (item.id === work.id ? updated : item)),
        );
        setProgressSummaryDrafts((prev) => ({
          ...prev,
          [work.id]: updated.progressSummary ?? "",
        }));
      }
      toast.success(
        nextValue === null
          ? `已清空《${work.title}》进度摘要`
          : `已更新《${work.title}》进度摘要`,
      );
    } catch (err) {
      if (activeDomainRef.current === workDomain) {
        setProgressSummaryDrafts((prev) => ({
          ...prev,
          [work.id]: work.progressSummary ?? "",
        }));
      }
      toast.error(extractErrorMessage(err));
    } finally {
      savingSummaryRef.current.delete(work.id);
      setProgressSummaryBusyId((prev) => (prev === work.id ? null : prev));
    }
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

  // ==================== 托管作品：轻量「改分类」 ====================
  const openReclassifyModal = (work: WorkDto) => {
    setReclassifyingWork(work);
    setReclassifyCategory(work.category);
    setReclassifyStatus(
      isWorkStatusAllowed(work.category, work.status)
        ? work.status
        : "in_progress",
    );
    setReclassifyProgressSummary(work.progressSummary ?? "");
  };

  const handleReclassifyCategoryChange = (nextCategory: WorkCategory) => {
    setReclassifyCategory(nextCategory);
    if (!isWorkStatusAllowed(nextCategory, reclassifyStatus)) {
      setReclassifyStatus("in_progress");
    }
  };

  const handleReclassifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reclassifyingWork) return;
    setSavingReclassify(true);
    try {
      const isGameTarget = isGameCategory(reclassifyCategory);
      const updated = await updateWork(reclassifyingWork.id, {
        category: reclassifyCategory,
        status: reclassifyStatus,
        ...(isGameTarget
          ? { progressSummary: reclassifyProgressSummary.trim() || null }
          : {}),
      });
      toast.success(
        `已将《${updated.title}》调整为「${getWorkCategoryLabel(updated.category)}」`,
      );
      setReclassifyingWork(null);
      await loadWorks();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingReclassify(false);
    }
  };

  // ==================== 手动作品：完整「编辑」 ====================
  const openManualEditModal = (work: WorkDto) => {
    setEditingManualWork(work);
    setManualEditForm(workToManualEditForm(work));
    setManualEditErrors({});
  };

  const handleManualEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingManualWork || !manualEditForm) return;
    const errors: ManualEditErrors = {};
    const isGameTarget = isGameCategory(manualEditForm.category);

    const trimmedTitle = manualEditForm.title.trim();
    if (!trimmedTitle) errors.title = "请填写作品名称";

    let currentEpisodeNum: number | null = null;
    let totalEpisodesNum: number | null = null;
    if (!isGameTarget) {
      const trimmedCur = manualEditForm.currentEpisode.trim();
      if (trimmedCur) {
        const parsed = Number(trimmedCur);
        if (!Number.isSafeInteger(parsed) || parsed < 0) {
          errors.currentEpisode = "已看集数需为非负整数";
        } else {
          currentEpisodeNum = parsed;
        }
      }

      const trimmedEp = manualEditForm.totalEpisodes.trim();
      if (trimmedEp) {
        const parsed = Number(trimmedEp);
        if (!Number.isSafeInteger(parsed) || parsed < 1) {
          errors.totalEpisodes = "总集数需为正整数";
        } else {
          totalEpisodesNum = parsed;
        }
      }
    }

    const trimmedCover = manualEditForm.coverUrl.trim();
    if (
      trimmedCover &&
      !/^https?:\/\//i.test(trimmedCover) &&
      !trimmedCover.startsWith("/")
    ) {
      errors.coverUrl = "横图 URL 需为 http(s) 链接或站内相对路径";
    }

    const trimmedPoster = manualEditForm.posterUrl.trim();
    if (
      trimmedPoster &&
      !/^https?:\/\//i.test(trimmedPoster) &&
      !trimmedPoster.startsWith("/")
    ) {
      errors.posterUrl = "竖图 URL 需为 http(s) 链接或站内相对路径";
    }

    if (Object.keys(errors).length > 0) {
      setManualEditErrors(errors);
      return;
    }

    setManualEditErrors({});
    setSavingManualEdit(true);
    try {
      const updated = await updateWork(editingManualWork.id, {
        title: trimmedTitle,
        category: manualEditForm.category,
        aliases: parseAliasesInput(manualEditForm.aliasesText),
        status: manualEditForm.status,
        currentEpisode: isGameTarget ? null : currentEpisodeNum,
        totalEpisodes: isGameTarget ? null : totalEpisodesNum,
        progressSummary: isGameTarget
          ? manualEditForm.progressSummary.trim() || null
          : null,
        coverUrl: trimmedCover || null,
        posterUrl: trimmedPoster || null,
      });
      toast.success(`已保存《${updated.title}》的修改`);
      setEditingManualWork(null);
      setManualEditForm(null);
      await loadWorks();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingManualEdit(false);
    }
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

  const isGameDomain = activeDomain === "game";
  const showInitialSkeleton = !hasLoaded && fetching;
  const statusOptions = isGameDomain ? GAME_STATUSES : WATCH_STATUSES;
  const hasFilters = Boolean(
    (!isGameDomain && categoryFilter) ||
      statusFilter ||
      onlyActiveVideo ||
      searchInput.trim(),
  );

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部合并页头 + 左锚定一体化控制栏（确保切换域与筛选时搜索框 0px 漂移） */}
      <div className="space-y-3 min-w-0">
        <header className="flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight text-ink">
              作品微调
            </h1>
            <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
              {showInitialSkeleton ? "..." : `${works.length} 部`}
            </span>
            {showRefreshing && fetching ? (
              <Loader2
                className="size-3 animate-spin text-ink-muted"
                aria-hidden="true"
              />
            ) : null}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="text-ink-secondary hover:text-ink"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                清空筛选
              </Button>
            ) : null}
            <Button size="sm" onClick={() => setCreateModalOpen(true)}>
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
              添加作品
            </Button>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* 左侧锚定：Segmented Control 分段胶囊切换影音库 / 游戏库 */}
          <div
            role="tablist"
            aria-label="切换影音库与游戏库"
            className="inline-flex items-center rounded-lg border border-line bg-surface-muted/70 p-0.5 max-w-full overflow-x-auto shrink-0"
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
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-[background-color,color,box-shadow] duration-150",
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

          {/* 紧邻 Tab 右侧：位置与宽度相对固定的搜索框 */}
          <div className="relative w-full sm:w-56 xl:w-64 shrink-0">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={
                isGameDomain
                  ? "搜索游戏名称、别称或 Slug"
                  : "搜索影音名称、别称或 Slug"
              }
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setDebouncedQuery(searchInput.trim());
                }
              }}
              placeholder={
                isGameDomain
                  ? "搜索游戏、别称或 Slug..."
                  : "搜索名称、别称或 Slug..."
              }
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

          {!isGameDomain ? (
            <div className="w-28 sm:w-32 shrink-0">
              <Select
                value={categoryFilter || "all"}
                onValueChange={(val) =>
                  setCategoryFilter(
                    val === "all" ? "" : (val as WorkCategory),
                  )
                }
              >
                <SelectTrigger
                  aria-label="按影音分类筛选"
                  className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部分类</SelectItem>
                  {WATCH_CATEGORY_VALUES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {getWorkCategoryLabel(cat)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="w-28 sm:w-32 shrink-0">
            <Select
              value={statusFilter || "all"}
              onValueChange={(val) =>
                setStatusFilter(val === "all" ? "" : (val as WorkStatus))
              }
            >
              <SelectTrigger
                aria-label={
                  isGameDomain ? "按游玩状态筛选" : "按追更状态筛选"
                }
                className="h-8 border-transparent bg-surface-muted/75 shadow-none hover:bg-surface-muted"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                {statusOptions.map((st) => (
                  <SelectItem key={st} value={st}>
                    {getWorkStatusLabel(st, activeDomain)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <label className="inline-flex h-8 items-center gap-2 rounded-md bg-surface-muted/55 px-2.5 text-xs text-ink-secondary hover:bg-surface-muted/85 transition-colors cursor-pointer select-none shrink-0">
            <Switch
              checked={onlyActiveVideo}
              onCheckedChange={setOnlyActiveVideo}
            />
            <span>仅有可用录播</span>
          </label>
        </div>
      </div>

      {/* 高密度紧凑作品列表 */}
      <section
        className={cn(
          "min-w-0 transition-opacity duration-150",
          showRefreshing && fetching && "opacity-65",
        )}
      >
        {showInitialSkeleton ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                aria-hidden="true"
                className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 px-3.5 py-2.5 min-w-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Skeleton className="w-24 sm:w-[104px] aspect-video rounded-md shrink-0" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <Skeleton className="h-4 w-44 max-w-[65%]" />
                      <Skeleton className="h-4 w-10 rounded" />
                    </div>
                    <Skeleton className="h-3 w-48 max-w-[80%]" />
                  </div>
                </div>
                <div className="flex items-center justify-between lg:justify-end gap-2 lg:gap-2.5 pt-2 border-t border-line/60 lg:w-auto lg:pt-0 lg:border-t-0 shrink-0">
                  <Skeleton className="h-7 w-20 lg:w-[92px] rounded-md" />
                  <Skeleton className="h-7 w-28 rounded-md" />
                  <div className="flex items-center gap-0.5">
                    <Skeleton className="size-7 rounded-md" />
                    <Skeleton className="size-7 rounded-md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="error"
              message={loadError}
              onRetry={() => void loadWorks()}
            />
          </div>
        ) : works.length === 0 ? (
          <div className="rounded-card border border-line bg-surface overflow-hidden">
            <AdminStateView
              variant="empty"
              message={
                hasFilters
                  ? "没有匹配当前筛选条件的作品。"
                  : isGameDomain
                    ? "游戏库暂无条目，可从外部目录批量建档。"
                    : "影音库暂无条目，可从外部目录批量建档。"
              }
              action={
                hasFilters ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleResetFilters}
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
          <div className="rounded-card border border-line bg-surface overflow-hidden divide-y divide-line">
            {works.map((work) => (
              <AdminWorkCard
                key={work.id}
                work={work}
                episodeDraft={episodeDrafts[work.id]}
                progressSummaryDraft={progressSummaryDrafts[work.id]}
                statusBusy={statusBusyId === work.id}
                episodeBusy={episodeBusyId === work.id}
                progressSummaryBusy={progressSummaryBusyId === work.id}
                onStatusChange={(target, nextStatus) =>
                  void handleInlineStatusChange(target, nextStatus)
                }
                onEpisodeChange={(target, value) =>
                  setEpisodeDrafts((prev) => ({ ...prev, [target.id]: value }))
                }
                onEpisodeCommit={(target) => void handleSaveInlineEpisode(target)}
                onEpisodeStep={(target, delta) =>
                  void handleStepEpisode(target, delta)
                }
                onProgressSummaryChange={(target, value) =>
                  setProgressSummaryDrafts((prev) => ({
                    ...prev,
                    [target.id]: value,
                  }))
                }
                onProgressSummaryCommit={(target) =>
                  void handleSaveInlineProgressSummary(target)
                }
                onOpenArtwork={setArtworkWork}
                onOpenRebind={setRebindWork}
                onOpenClips={setClipsModalWork}
                onOpenReclassify={openReclassifyModal}
                onOpenEdit={openManualEditModal}
                onRequestDelete={setDeleteTarget}
              />
            ))}
          </div>
        )}
      </section>

      {/* 弹窗 1：批量建档 */}
      <AdminModal
        open={createModalOpen}
        onClose={() => {
          if (!creatingWorks) setCreateModalOpen(false);
        }}
        title={isGameDomain ? "添加游戏作品" : "添加影音作品"}
        subtitle={
          isGameDomain
            ? "检索 Steam / Bangumi 游戏目录批量勾选入库，冷门游戏支持手动录入。"
            : "检索 Bangumi / TMDB 影音目录批量勾选入库，冷门作品支持手动录入。"
        }
        size="lg"
      >
        <WorkLookupPicker
          mode="works"
          lockedDomain={activeDomain}
          submitting={creatingWorks}
          onConfirmSelection={handleBatchCreateSelection}
          onManualCreate={handleManualCreate}
          onCancel={() => setCreateModalOpen(false)}
        />
      </AdminModal>

      {/* 弹窗 2：托管作品「改分类」 */}
      <AdminModal
        open={Boolean(reclassifyingWork)}
        onClose={() => {
          if (!savingReclassify) setReclassifyingWork(null);
        }}
        title="调整作品分类与状态"
        subtitle="外部托管作品可按需调整分类、状态与游戏进度摘要。"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={savingReclassify}
              onClick={() => setReclassifyingWork(null)}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              form="reclassify-work-form"
              disabled={savingReclassify}
            >
              {savingReclassify ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              保存调整
            </Button>
          </>
        }
      >
        {reclassifyingWork ? (
          <form
            id="reclassify-work-form"
            onSubmit={handleReclassifySubmit}
            className="space-y-4"
          >
            <div className="flex items-center gap-3 pb-3 border-b border-line min-w-0">
              <WorkPosterThumb
                coverUrl={reclassifyingWork.coverUrl}
                posterUrl={reclassifyingWork.posterUrl}
                title={reclassifyingWork.title}
                categoryLabel={getWorkCategoryLabel(reclassifyingWork.category)}
                size="sm"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[13px] font-medium text-ink truncate">
                  {reclassifyingWork.title}
                </p>
                {reclassifyingWork.externalRef ? (
                  <p className="text-xs font-mono text-ink-muted truncate">
                    {reclassifyingWork.externalRef}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  作品分类
                </label>
                <Select
                  value={reclassifyCategory}
                  onValueChange={(val) =>
                    handleReclassifyCategoryChange(val as WorkCategory)
                  }
                >
                  <SelectTrigger aria-label="选择作品分类">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORK_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {getWorkCategoryLabel(cat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  {isGameCategory(reclassifyCategory) ? "游玩状态" : "追更状态"}
                </label>
                <Select
                  value={reclassifyStatus}
                  onValueChange={(val) =>
                    setReclassifyStatus(val as WorkStatus)
                  }
                >
                  <SelectTrigger
                    aria-label={
                      isGameCategory(reclassifyCategory)
                        ? "选择游玩状态"
                        : "选择追更状态"
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {getAllowedWorkStatuses(reclassifyCategory).map((st) => (
                      <SelectItem key={st} value={st}>
                        {getWorkStatusLabel(st, reclassifyCategory)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {isGameCategory(reclassifyCategory) ? (
              <div className="space-y-1">
                <label
                  htmlFor="reclassify-progress-summary"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  进度摘要（选填）
                </label>
                <Input
                  id="reclassify-progress-summary"
                  placeholder="一句进度摘要，如：一周目通关 · DLC 进行中"
                  value={reclassifyProgressSummary}
                  onChange={(e) => setReclassifyProgressSummary(e.target.value)}
                />
              </div>
            ) : null}
          </form>
        ) : null}
      </AdminModal>

      {/* 弹窗 3：手动作品完整编辑 */}
      <AdminModal
        open={Boolean(editingManualWork && manualEditForm)}
        onClose={() => {
          if (!savingManualEdit) {
            setEditingManualWork(null);
            setManualEditForm(null);
          }
        }}
        title="编辑手动录入作品"
        subtitle="可修改冷门手动作品的基础元数据、进度信息与双图链接。"
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={savingManualEdit}
              onClick={() => {
                setEditingManualWork(null);
                setManualEditForm(null);
              }}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              form="manual-edit-work-form"
              disabled={savingManualEdit}
            >
              {savingManualEdit ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              保存修改
            </Button>
          </>
        }
      >
        {manualEditForm ? (
          <form
            id="manual-edit-work-form"
            onSubmit={handleManualEditSubmit}
            className="space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-6 space-y-1">
                <label
                  htmlFor="edit-manual-title"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  作品名称 *
                </label>
                <Input
                  id="edit-manual-title"
                  aria-invalid={Boolean(manualEditErrors.title)}
                  value={manualEditForm.title}
                  onChange={(e) => {
                    setManualEditForm((prev) =>
                      prev ? { ...prev, title: e.target.value } : prev,
                    );
                    if (manualEditErrors.title) {
                      setManualEditErrors((prev) => ({
                        ...prev,
                        title: undefined,
                      }));
                    }
                  }}
                />
                {manualEditErrors.title ? (
                  <p className="text-xs text-status-danger">
                    {manualEditErrors.title}
                  </p>
                ) : null}
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  作品分类 *
                </label>
                <Select
                  value={manualEditForm.category}
                  onValueChange={(val) => {
                    const nextCat = val as WorkCategory;
                    setManualEditForm((prev) => {
                      if (!prev) return prev;
                      const nextStatus = isWorkStatusAllowed(
                        nextCat,
                        prev.status,
                      )
                        ? prev.status
                        : "in_progress";
                      return { ...prev, category: nextCat, status: nextStatus };
                    });
                    if (isGameCategory(nextCat)) {
                      setManualEditErrors((prev) => ({
                        ...prev,
                        currentEpisode: undefined,
                        totalEpisodes: undefined,
                      }));
                    }
                  }}
                >
                  <SelectTrigger aria-label="选择作品分类">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORK_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {getWorkCategoryLabel(cat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  {isGameCategory(manualEditForm.category)
                    ? "游玩状态"
                    : "追更状态"}
                </label>
                <Select
                  value={manualEditForm.status}
                  onValueChange={(val) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, status: val as WorkStatus } : prev,
                    )
                  }
                >
                  <SelectTrigger
                    aria-label={
                      isGameCategory(manualEditForm.category)
                        ? "选择游玩状态"
                        : "选择追更状态"
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {getAllowedWorkStatuses(manualEditForm.category).map(
                      (st) => (
                        <SelectItem key={st} value={st}>
                          {getWorkStatusLabel(st, manualEditForm.category)}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>

              {isGameCategory(manualEditForm.category) ? (
                <div className="sm:col-span-6 space-y-1">
                  <label
                    htmlFor="edit-manual-summary"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    进度摘要（选填）
                  </label>
                  <Input
                    id="edit-manual-summary"
                    placeholder="一句进度摘要，如：一周目通关 · DLC 进行中"
                    value={manualEditForm.progressSummary}
                    onChange={(e) =>
                      setManualEditForm((prev) =>
                        prev
                          ? { ...prev, progressSummary: e.target.value }
                          : prev,
                      )
                    }
                  />
                </div>
              ) : (
                <>
                  <div className="sm:col-span-3 space-y-1">
                    <label
                      htmlFor="edit-manual-cur"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      已看集数
                    </label>
                    <Input
                      id="edit-manual-cur"
                      type="number"
                      min={0}
                      step={1}
                      aria-invalid={Boolean(manualEditErrors.currentEpisode)}
                      value={manualEditForm.currentEpisode}
                      onChange={(e) => {
                        setManualEditForm((prev) =>
                          prev
                            ? { ...prev, currentEpisode: e.target.value }
                            : prev,
                        );
                        if (manualEditErrors.currentEpisode) {
                          setManualEditErrors((prev) => ({
                            ...prev,
                            currentEpisode: undefined,
                          }));
                        }
                      }}
                      className="font-mono tabular-nums"
                    />
                    {manualEditErrors.currentEpisode ? (
                      <p className="text-xs text-status-danger">
                        {manualEditErrors.currentEpisode}
                      </p>
                    ) : null}
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <label
                      htmlFor="edit-manual-ep"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      总集数（选填）
                    </label>
                    <Input
                      id="edit-manual-ep"
                      type="number"
                      min={1}
                      step={1}
                      aria-invalid={Boolean(manualEditErrors.totalEpisodes)}
                      value={manualEditForm.totalEpisodes}
                      onChange={(e) => {
                        setManualEditForm((prev) =>
                          prev
                            ? { ...prev, totalEpisodes: e.target.value }
                            : prev,
                        );
                        if (manualEditErrors.totalEpisodes) {
                          setManualEditErrors((prev) => ({
                            ...prev,
                            totalEpisodes: undefined,
                          }));
                        }
                      }}
                      className="font-mono tabular-nums"
                    />
                    {manualEditErrors.totalEpisodes ? (
                      <p className="text-xs text-status-danger">
                        {manualEditErrors.totalEpisodes}
                      </p>
                    ) : null}
                  </div>
                </>
              )}

              <div className="sm:col-span-6 space-y-1">
                <label
                  htmlFor="edit-manual-aliases"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  别称 / 原名（逗号分隔）
                </label>
                <Input
                  id="edit-manual-aliases"
                  value={manualEditForm.aliasesText}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, aliasesText: e.target.value } : prev,
                    )
                  }
                />
              </div>
            </div>

            <div className="border-t border-line pt-4 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <WorkPosterThumb
                  orientation="landscape"
                  coverUrl={manualEditForm.coverUrl}
                  posterUrl={null}
                  title={manualEditForm.title}
                  categoryLabel="16:9 横图"
                  size="md"
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <label
                    htmlFor="edit-manual-cover"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    横版封面 URL（16:9，选填）
                  </label>
                  <Input
                    id="edit-manual-cover"
                    type="url"
                    placeholder="https://..."
                    aria-invalid={Boolean(manualEditErrors.coverUrl)}
                    value={manualEditForm.coverUrl}
                    onChange={(e) => {
                      setManualEditForm((prev) =>
                        prev ? { ...prev, coverUrl: e.target.value } : prev,
                      );
                      if (manualEditErrors.coverUrl) {
                        setManualEditErrors((prev) => ({
                          ...prev,
                          coverUrl: undefined,
                        }));
                      }
                    }}
                    className="font-mono text-xs"
                  />
                  {manualEditErrors.coverUrl ? (
                    <p className="text-xs text-status-danger">
                      {manualEditErrors.coverUrl}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center pt-3 border-t border-line">
                <WorkPosterThumb
                  orientation="portrait"
                  posterUrl={manualEditForm.posterUrl}
                  coverUrl={null}
                  title={manualEditForm.title}
                  categoryLabel="2:3 竖图"
                  size="sm"
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <label
                    htmlFor="edit-manual-poster"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    竖版海报 URL（2:3，选填）
                  </label>
                  <Input
                    id="edit-manual-poster"
                    type="url"
                    placeholder="https://..."
                    aria-invalid={Boolean(manualEditErrors.posterUrl)}
                    value={manualEditForm.posterUrl}
                    onChange={(e) => {
                      setManualEditForm((prev) =>
                        prev ? { ...prev, posterUrl: e.target.value } : prev,
                      );
                      if (manualEditErrors.posterUrl) {
                        setManualEditErrors((prev) => ({
                          ...prev,
                          posterUrl: undefined,
                        }));
                      }
                    }}
                    className="font-mono text-xs"
                  />
                  {manualEditErrors.posterUrl ? (
                    <p className="text-xs text-status-danger">
                      {manualEditErrors.posterUrl}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </form>
        ) : null}
      </AdminModal>

      {/* 弹窗 4：换图 */}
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

      {/* 弹窗 5：换源 */}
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

      {/* 弹窗 6：管理切片 */}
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
