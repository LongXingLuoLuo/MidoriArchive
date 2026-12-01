import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Edit3,
  Image as ImageIcon,
  Link2,
  Loader2,
  Minus,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site.config";
import type { WorkCategory, WorkDto, WorkStatus } from "@/shared/types";
import {
  batchCreateWorks,
  createWork,
  deleteWork,
  listWorks,
  updateWork,
  type CreateWorkInput,
} from "@/web/api/admin";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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
import { CoverMedia } from "@/web/components/CoverMedia";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkArtworkModal } from "@/web/pages/admin/WorkArtworkModal";
import {
  WorkLookupPicker,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import { WorkRebindSourceModal } from "@/web/pages/admin/WorkRebindSourceModal";
import {
  WORK_CATEGORIES,
  WORK_STATUSES,
  computeEpisodePercent,
  extractErrorMessage,
  getWorkCategoryLabel,
  isAbortError,
  parseAliasesInput,
} from "@/web/pages/admin/adminUtils";

interface ManualEditFormState {
  title: string;
  category: WorkCategory;
  aliasesText: string;
  status: WorkStatus;
  currentEpisode: string;
  totalEpisodes: string;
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
    coverUrl: work.coverUrl ?? "",
    posterUrl: work.posterUrl ?? "",
  };
}

function getWorkStatusDotClass(status: WorkStatus): string {
  if (status === "completed") return "bg-status-ok";
  if (status === "paused") return "bg-status-warn";
  return "bg-ink";
}

export function WorksManager() {
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "">("");
  const [statusFilter, setStatusFilter] = useState<WorkStatus | "">("");
  const [onlyActiveVideo, setOnlyActiveVideo] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const [works, setWorks] = useState<WorkDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 卡片内联集数草稿值
  const [episodeDrafts, setEpisodeDrafts] = useState<Record<string, string>>(
    {},
  );
  const [episodeBusyId, setEpisodeBusyId] = useState<string | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const savingEpRef = useRef<Set<string>>(new Set());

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

  // 独立「换图」与「换源」弹窗
  const [artworkWork, setArtworkWork] = useState<WorkDto | null>(null);
  const [rebindWork, setRebindWork] = useState<WorkDto | null>(null);

  // 删除确认 AlertDialog
  const [deleteTarget, setDeleteTarget] = useState<WorkDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadWorks = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const items = await listWorks(
        {
          category: categoryFilter,
          status: statusFilter,
          q: debouncedQuery,
          hasActiveVideo: onlyActiveVideo,
        },
        controller.signal,
      );
      setWorks(items);
      setEpisodeDrafts(
        Object.fromEntries(
          items.map((item) => [
            item.id,
            item.currentEpisode !== null ? String(item.currentEpisode) : "",
          ]),
        ),
      );
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [categoryFilter, statusFilter, debouncedQuery, onlyActiveVideo]);

  useEffect(() => {
    void loadWorks();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadWorks]);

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
    setStatusBusyId(work.id);
    setWorks((prev) =>
      prev.map((item) =>
        item.id === work.id ? { ...item, status: nextStatus } : item,
      ),
    );
    try {
      const updated = await updateWork(work.id, { status: nextStatus });
      setWorks((prev) =>
        prev.map((item) => (item.id === work.id ? updated : item)),
      );
      toast.success(
        `《${work.title}》状态已更新为「${siteConfig.workStatuses[nextStatus].label}」`,
      );
      if (statusFilter && statusFilter !== nextStatus) {
        await loadWorks();
      }
    } catch (err) {
      setWorks((prev) =>
        prev.map((item) =>
          item.id === work.id ? { ...item, status: prevStatus } : item,
        ),
      );
      toast.error(extractErrorMessage(err));
    } finally {
      setStatusBusyId(null);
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
    savingEpRef.current.add(work.id);
    setEpisodeBusyId(work.id);
    try {
      const updated = await updateWork(work.id, { currentEpisode: nextValue });
      setWorks((prev) =>
        prev.map((item) => (item.id === work.id ? updated : item)),
      );
      setEpisodeDrafts((prev) => ({
        ...prev,
        [work.id]:
          updated.currentEpisode !== null ? String(updated.currentEpisode) : "",
      }));
      toast.success(
        nextValue === null
          ? `已清空《${work.title}》已看集数`
          : `《${work.title}》已更新至第 ${nextValue} 集`,
      );
    } catch (err) {
      setEpisodeDrafts((prev) => ({
        ...prev,
        [work.id]:
          work.currentEpisode !== null ? String(work.currentEpisode) : "",
      }));
      toast.error(extractErrorMessage(err));
    } finally {
      savingEpRef.current.delete(work.id);
      setEpisodeBusyId(null);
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
    setReclassifyStatus(work.status);
  };

  const handleReclassifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reclassifyingWork) return;
    setSavingReclassify(true);
    try {
      const updated = await updateWork(reclassifyingWork.id, {
        category: reclassifyCategory,
        status: reclassifyStatus,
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

    const trimmedTitle = manualEditForm.title.trim();
    if (!trimmedTitle) errors.title = "请填写作品名称";

    let currentEpisodeNum: number | null = null;
    const trimmedCur = manualEditForm.currentEpisode.trim();
    if (trimmedCur) {
      const parsed = Number(trimmedCur);
      if (!Number.isSafeInteger(parsed) || parsed < 0) {
        errors.currentEpisode = "已看集数需为非负整数";
      } else {
        currentEpisodeNum = parsed;
      }
    }

    let totalEpisodesNum: number | null = null;
    const trimmedEp = manualEditForm.totalEpisodes.trim();
    if (trimmedEp) {
      const parsed = Number(trimmedEp);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        errors.totalEpisodes = "总集数需为正整数";
      } else {
        totalEpisodesNum = parsed;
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
        currentEpisode: currentEpisodeNum,
        totalEpisodes: totalEpisodesNum,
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

  const hasFilters = Boolean(
    categoryFilter || statusFilter || onlyActiveVideo || searchInput.trim(),
  );

  return (
    <div className="space-y-4 min-w-0">
      {/* 顶部页头行：标题 + 分类下划线切换 + 主按钮 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-line pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-6 min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-ink shrink-0">
            作品微调
          </h1>

          <div
            role="tablist"
            aria-label="按分类筛选作品"
            className="flex items-center gap-4 overflow-x-auto -mb-3 sm:-mb-[13px]"
          >
            {(
              [
                { value: "", label: "全部" },
                ...WORK_CATEGORIES.map((cat) => ({
                  value: cat,
                  label: getWorkCategoryLabel(cat),
                })),
              ] as const
            ).map((tab) => {
              const active = categoryFilter === tab.value;
              return (
                <button
                  key={tab.value || "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategoryFilter(tab.value)}
                  className={cn(
                    "relative pb-3 text-[13px] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    active
                      ? "text-ink font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-accent"
                      : "text-ink-muted hover:text-ink font-normal",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <Button
          onClick={() => setCreateModalOpen(true)}
          className="shrink-0 self-start sm:self-auto"
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
          添加作品
        </Button>
      </div>

      {/* 第二行极简工具条：浅底无硬边框搜索 + 状态与可用录播筛选 */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md min-w-0">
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
            placeholder="搜索作品名称、别称或 Slug..."
            className="flex h-8 w-full rounded-md border border-transparent bg-surface-muted/70 pl-8 pr-7 text-base sm:text-[13px] text-ink placeholder:text-ink-muted transition-[background-color,border-color] duration-150 hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface focus-visible:outline-none"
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
              <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="w-28">
            <Select
              value={statusFilter || "all"}
              onValueChange={(val) =>
                setStatusFilter(val === "all" ? "" : (val as WorkStatus))
              }
            >
              <SelectTrigger
                aria-label="按进度状态筛选"
                className="border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                {WORK_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {siteConfig.workStatuses[st].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
            <Switch
              checked={onlyActiveVideo}
              onCheckedChange={setOnlyActiveVideo}
            />
            <span>仅有可用录播</span>
          </label>

          {hasFilters ? (
            <Button variant="ghost" size="sm" onClick={handleResetFilters}>
              清空筛选
            </Button>
          ) : null}

          <span className="text-xs font-mono tabular-nums text-ink-muted">
            {loading ? "..." : `${works.length} 部`}
          </span>
        </div>
      </div>

      {/* 作品 16:9 纯净图文网格 */}
      <section className="pt-1">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-line bg-surface overflow-hidden"
              >
                <Skeleton className="w-full aspect-video rounded-none" />
                <div className="p-3.5 space-y-2.5">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-7 w-full mt-2" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="border-t border-line py-12 text-center space-y-3">
            <AlertCircle
              className="mx-auto size-5 text-status-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-[13px] text-ink-secondary">{loadError}</p>
            <Button variant="outline" size="sm" onClick={() => void loadWorks()}>
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              重试
            </Button>
          </div>
        ) : works.length === 0 ? (
          <div className="border-t border-line py-14 text-center space-y-3">
            <p className="text-[13px] text-ink-secondary">
              {hasFilters
                ? "没有匹配当前筛选条件的作品。"
                : "作品库暂无条目，可从外部目录批量建档。"}
            </p>
            <div>
              {hasFilters ? (
                <Button variant="outline" size="sm" onClick={handleResetFilters}>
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
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {works.map((work) => {
              const isStatusBusy = statusBusyId === work.id;
              const isEpisodeBusy = episodeBusyId === work.id;
              const isManaged = work.externalRef !== null;
              const percent = computeEpisodePercent(
                work.currentEpisode,
                work.totalEpisodes,
              );
              const draftEp =
                episodeDrafts[work.id] ??
                (work.currentEpisode !== null
                  ? String(work.currentEpisode)
                  : "");

              return (
                <article
                  key={work.id}
                  className="group rounded-lg border border-line bg-surface overflow-hidden flex flex-col justify-between min-w-0 transition-colors duration-150 hover:border-line-strong"
                >
                  {/* 纯净 16:9 封面 */}
                  <div className="border-b border-line">
                    <CoverMedia
                      coverUrl={work.coverUrl}
                      posterUrl={work.posterUrl}
                      title={work.title}
                      fallbackLabel={getWorkCategoryLabel(work.category)}
                      framed={false}
                    />
                  </div>

                  {/* 精简主体：标题 + 灰标 + 进度条 + 轻底内联控制行 */}
                  <div className="p-3.5 flex-1 flex flex-col gap-2.5 min-w-0">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <h2
                          title={work.title}
                          className="text-[13px] font-semibold text-ink line-clamp-2 leading-snug min-w-0 flex-1"
                        >
                          {work.title}
                        </h2>
                        <Badge className="shrink-0 mt-0.5">
                          {getWorkCategoryLabel(work.category)}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted tabular-nums">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "size-1.5 rounded-full shrink-0",
                              work.activeVideoStreamCount > 0
                                ? "bg-status-ok"
                                : "bg-ink-muted/50",
                            )}
                          />
                          <span>
                            关联 {work.streamCount} 场 · 可用{" "}
                            {work.activeVideoStreamCount} 场
                          </span>
                        </span>
                        {percent !== null ? (
                          <span className="font-mono shrink-0">{percent}%</span>
                        ) : null}
                      </div>

                      {percent !== null ? (
                        <div
                          className="ui-progress-track h-1"
                          role="progressbar"
                          aria-valuenow={percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="ui-progress-bar"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      ) : null}
                    </div>

                    {/* 单行清爽底部控制：轻量状态切换 + 静默轻底集数微调 + 次级收纳菜单 */}
                    <div className="mt-auto pt-2.5 border-t border-line/70 flex items-center justify-between gap-2 min-w-0">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            disabled={isStatusBusy}
                            aria-label={`切换《${work.title}》追更状态`}
                            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "size-1.5 rounded-full shrink-0",
                                getWorkStatusDotClass(work.status),
                              )}
                            />
                            <span>{siteConfig.workStatuses[work.status].label}</span>
                            <ChevronDown
                              className="size-3 text-ink-muted"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-32">
                          {WORK_STATUSES.map((st) => (
                            <DropdownMenuItem
                              key={st}
                              onSelect={() =>
                                void handleInlineStatusChange(work, st)
                              }
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "size-1.5 rounded-full shrink-0",
                                  getWorkStatusDotClass(st),
                                )}
                              />
                              <span className="flex-1">
                                {siteConfig.workStatuses[st].label}
                              </span>
                              {work.status === st ? (
                                <Check
                                  className="size-3.5 text-ink"
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                              ) : null}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>

                      <div className="flex items-center gap-1 shrink-0">
                        {/* 静默轻底集数微调 */}
                        <div className="inline-flex items-center h-7 rounded-md bg-surface-muted/70 px-0.5 border border-transparent hover:border-line focus-within:border-line-strong focus-within:bg-surface transition-colors">
                          <button
                            type="button"
                            disabled={
                              isEpisodeBusy || (work.currentEpisode ?? 0) <= 0
                            }
                            onClick={() => void handleStepEpisode(work, -1)}
                            aria-label={`减少《${work.title}》已看集数`}
                            className="inline-flex size-6 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                          >
                            <Minus
                              className="size-3"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </button>
                          <input
                            id={`work-ep-inline-${work.id}`}
                            type="text"
                            inputMode="numeric"
                            aria-label={`《${work.title}》已看集数`}
                            placeholder="—"
                            value={draftEp}
                            disabled={isEpisodeBusy}
                            onChange={(e) =>
                              setEpisodeDrafts((prev) => ({
                                ...prev,
                                [work.id]: e.target.value.replace(/\D/g, ""),
                              }))
                            }
                            onBlur={() => void handleSaveInlineEpisode(work)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.currentTarget.blur();
                              }
                            }}
                            className="h-full w-9 bg-transparent text-center font-mono tabular-nums text-xs text-ink placeholder:text-ink-muted/70 focus:outline-none"
                          />
                          {work.totalEpisodes !== null ? (
                            <span className="pr-1 font-mono tabular-nums text-[11px] text-ink-muted select-none">
                              /{work.totalEpisodes}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            disabled={isEpisodeBusy}
                            onClick={() => void handleStepEpisode(work, 1)}
                            aria-label={`增加《${work.title}》已看集数`}
                            className="inline-flex size-6 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                          >
                            {isEpisodeBusy ? (
                              <Loader2
                                className="size-3 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Plus
                                className="size-3"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </div>

                        {/* 次级操作收纳菜单（换图 / 换源 / 分类或元数据 / 删除） */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`更多操作：${work.title}`}
                              className="size-7 text-ink-muted hover:text-ink"
                            >
                              <MoreHorizontal
                                className="size-4"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onSelect={() => setArtworkWork(work)}
                            >
                              <ImageIcon
                                className="size-3.5"
                                strokeWidth={1.75}
                              />
                              更换封面 / 海报
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() => setRebindWork(work)}
                            >
                              <Link2 className="size-3.5" strokeWidth={1.75} />
                              更换外部数据源
                            </DropdownMenuItem>
                            {isManaged ? (
                              <DropdownMenuItem
                                onSelect={() => openReclassifyModal(work)}
                              >
                                <Tag className="size-3.5" strokeWidth={1.75} />
                                调整分类与状态
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onSelect={() => openManualEditModal(work)}
                              >
                                <Edit3
                                  className="size-3.5"
                                  strokeWidth={1.75}
                                />
                                编辑元数据
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => setDeleteTarget(work)}
                            >
                              <Trash2
                                className="size-3.5"
                                strokeWidth={1.75}
                              />
                              删除作品
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 弹窗 1：批量建档 */}
      <AdminModal
        open={createModalOpen}
        onClose={() => {
          if (!creatingWorks) setCreateModalOpen(false);
        }}
        title="从外部目录批量建档"
        subtitle="检索 Bangumi / TMDB / Steam 目录批量勾选入库，冷门作品支持手动录入。"
        size="lg"
      >
        <WorkLookupPicker
          mode="works"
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
        subtitle="外部托管作品可按需调整分类与追更状态。"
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
                    setReclassifyCategory(val as WorkCategory)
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
                  追更状态
                </label>
                <Select
                  value={reclassifyStatus}
                  onValueChange={(val) =>
                    setReclassifyStatus(val as WorkStatus)
                  }
                >
                  <SelectTrigger aria-label="选择追更状态">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORK_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {siteConfig.workStatuses[st].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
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
        subtitle="可修改冷门手动作品的基础元数据、集数进度与双图链接。"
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
                  onValueChange={(val) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, category: val as WorkCategory } : prev,
                    )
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

              <div className="sm:col-span-3 space-y-1">
                <label className="block text-xs font-medium text-ink-secondary">
                  追更状态
                </label>
                <Select
                  value={manualEditForm.status}
                  onValueChange={(val) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, status: val as WorkStatus } : prev,
                    )
                  }
                >
                  <SelectTrigger aria-label="选择追更状态">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORK_STATUSES.map((st) => (
                      <SelectItem key={st} value={st}>
                        {siteConfig.workStatuses[st].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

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
                      prev ? { ...prev, currentEpisode: e.target.value } : prev,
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
                      prev ? { ...prev, totalEpisodes: e.target.value } : prev,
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

      {/* 删除作品确认 AlertDialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除作品档案？</AlertDialogTitle>
            <AlertDialogDescription>
              即将永久删除作品《{deleteTarget?.title}
              》，同时移除该作品与所有直播场次的关联记录（直播场次与录播本身不受影响）。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deleting ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
