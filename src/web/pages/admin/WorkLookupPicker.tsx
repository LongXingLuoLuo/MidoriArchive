import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, Loader2, Search } from "lucide-react";
import {
  GAME_STATUS_VALUES,
  WATCH_CATEGORY_VALUES,
  WATCH_STATUS_VALUES,
  getAllowedWorkStatuses,
  isGameCategory,
  isWorkStatusAllowed,
  type WorkCategory,
  type WorkDomain,
  type WorkLookupCandidate,
  type WorkLookupProvider,
  type WorkStatus,
} from "@/shared/types";
import {
  lookupExternalWorks,
  type CreateWorkInput,
} from "@/web/api/admin";
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  extractErrorMessage,
  filterLookupCandidatesByCategory,
  getWorkCategoryLabel,
  getWorkStatusLabel,
  inferEpisodeEndFromRange,
  isAbortError,
  parseAliasesInput,
  resolveLookupCandidateInitialCategory,
} from "@/web/pages/admin/adminUtils";

const PROVIDER_ORDER: readonly WorkLookupProvider[] = [
  "igdb",
  "steam",
  "bangumi",
  "vndb",
  "tmdb",
];

export interface SingleStreamProgressInput {
  episodeEnd: number | null;
  progressNote: string | null;
}

export interface WorkLookupPickerSelection {
  newItems: CreateWorkInput[];
  existingWorkIds: string[];
  singleStreamProgress?: SingleStreamProgressInput;
}

interface WorkLookupPickerProps {
  mode: "works" | "stream";
  /** 锁定目标域（从影音库/游戏库打开时传入；审核收件箱调用不传，保持全分类可搜） */
  lockedDomain?: WorkDomain;
  initialQuery?: string;
  linkedWorkIds?: ReadonlySet<string>;
  submitting?: boolean;
  onConfirmSelection: (selection: WorkLookupPickerSelection) => Promise<void>;
  onManualCreate: (
    input: CreateWorkInput,
    streamProgress?: SingleStreamProgressInput,
  ) => Promise<void>;
  onCancel?: () => void;
}

interface SelectedCandidateEntry {
  candidate: WorkLookupCandidate;
  category: WorkCategory;
  isCommentary: boolean;
}

interface ManualFormState {
  title: string;
  category: WorkCategory;
  isCommentary: boolean;
  status: WorkStatus;
  totalEpisodes: string;
  progressSummary: string;
  aliasesText: string;
  coverUrl: string;
  posterUrl: string;
  streamProgressNote: string;
}

interface ManualFormErrors {
  title?: string;
  totalEpisodes?: string;
  coverUrl?: string;
  posterUrl?: string;
}

function createEmptyManualForm(lockedDomain?: WorkDomain): ManualFormState {
  return {
    title: "",
    category: lockedDomain === "game" ? "game" : lockedDomain === "watch" ? "anime" : "game",
    isCommentary: false,
    status: "in_progress",
    totalEpisodes: "",
    progressSummary: "",
    aliasesText: "",
    coverUrl: "",
    posterUrl: "",
    streamProgressNote: "",
  };
}

function getArtworkStatusLabel(
  coverUrl: string | null,
  posterUrl: string | null,
): string {
  const hasCover = Boolean(coverUrl?.trim());
  const hasPoster = Boolean(posterUrl?.trim());
  if (hasCover && hasPoster) return "含双图";
  if (hasCover) return "仅横图";
  if (hasPoster) return "仅竖图";
  return "无默认图";
}

function buildAliasesFromCandidate(candidate: WorkLookupCandidate): string[] {
  const seen = new Set<string>();
  const mainTitle = candidate.title.trim();
  if (candidate.originalTitle) {
    const orig = candidate.originalTitle.trim();
    if (orig && orig !== mainTitle) seen.add(orig);
  }
  for (const alias of candidate.aliases) {
    const cleaned = alias.trim();
    if (cleaned && cleaned !== mainTitle) seen.add(cleaned);
  }
  return Array.from(seen);
}

function parsePositiveEpisode(
  raw: string,
  fieldLabel: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { ok: false, error: `${fieldLabel}需为正整数，或留空` };
  }
  return { ok: true, value: parsed };
}

export function WorkLookupPicker({
  mode,
  lockedDomain,
  initialQuery = "",
  linkedWorkIds,
  submitting = false,
  onConfirmSelection,
  onManualCreate,
  onCancel,
}: WorkLookupPickerProps) {
  const isLockedGame = lockedDomain === "game";
  const isLockedWatch = lockedDomain === "watch";
  const selectableCategories: readonly WorkCategory[] = isLockedGame
    ? ["game"]
    : isLockedWatch
      ? WATCH_CATEGORY_VALUES
      : WORK_CATEGORIES;

  const [view, setView] = useState<"catalog" | "manual">("catalog");

  // 目录检索状态与三维本地筛选状态
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "all">(
    isLockedGame ? "game" : "all",
  );
  const [lastFetchedCategory, setLastFetchedCategory] = useState<
    WorkCategory | "all" | null
  >(null);
  const [providerFilter, setProviderFilter] = useState<
    WorkLookupProvider | "all"
  >("all");
  const [onlyWithEpisodes, setOnlyWithEpisodes] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<WorkLookupCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [tmdbConfigured, setTmdbConfigured] = useState(true);
  const [hasSearched, setHasSearched] = useState(false);

  const searchAbortRef = useRef<AbortController | null>(null);
  const autoSearchedQueryRef = useRef<string | null>(null);

  // 多选购物篮状态（跨多次搜索与本地筛选保留已选条目）
  const [selectedMap, setSelectedMap] = useState<
    Map<string, SelectedCandidateEntry>
  >(() => new Map());
  const [batchStatus, setBatchStatus] = useState<WorkStatus>("in_progress");
  const [singleProgressNote, setSingleProgressNote] = useState("");

  // 冷门手动兜底表单状态
  const [manualForm, setManualForm] = useState<ManualFormState>(() =>
    createEmptyManualForm(lockedDomain),
  );
  const [manualErrors, setManualErrors] = useState<ManualFormErrors>({});

  const executeLookup = async (
    rawQuery: string,
    requestedCategory: WorkCategory | "all",
  ) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setQueryError("请输入作品名称或关键词");
      return;
    }
    const effectiveRequestedCategory: WorkCategory | "all" = isLockedGame
      ? "game"
      : requestedCategory;
    setQueryError(null);
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearching(true);
    try {
      const res = await lookupExternalWorks(
        { q: trimmed, category: effectiveRequestedCategory },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResults(res.items);
      setWarnings(res.warnings);
      setTmdbConfigured(res.tmdbConfigured);
      setLastFetchedCategory(effectiveRequestedCategory);
      setProviderFilter("all");
      setHasSearched(true);
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) return;
      toast.error(extractErrorMessage(err));
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setSearching(false);
      }
    }
  };

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    if (autoSearchedQueryRef.current === trimmed) return;
    autoSearchedQueryRef.current = trimmed;
    void executeLookup(trimmed, isLockedGame ? "game" : "all");
    return () => {
      const active = searchAbortRef.current;
      if (active) {
        autoSearchedQueryRef.current = null;
        searchAbortRef.current = null;
        active.abort();
      }
      setSearching(false);
    };
  }, [initialQuery, isLockedGame]);

  useEffect(() => {
    return () => {
      const active = searchAbortRef.current;
      searchAbortRef.current = null;
      active?.abort();
      setSearching(false);
    };
  }, []);

  const selectedCount = selectedMap.size;
  const selectedEntries = useMemo(
    () => Array.from(selectedMap.values()),
    [selectedMap],
  );
  const singleSelectedEntry =
    selectedEntries.length === 1 ? selectedEntries[0] : null;
  const isSingleSelectedGame = singleSelectedEntry
    ? isGameCategory(singleSelectedEntry.category)
    : false;

  // 底部批量新作品状态域：锁定域直接对应；未锁定时若全部已选均为游戏则用游戏状态，否则用影音通用状态
  const batchStatusDomain: WorkDomain = isLockedGame
    ? "game"
    : isLockedWatch
      ? "watch"
      : selectedEntries.length > 0 &&
          selectedEntries.every((entry) => isGameCategory(entry.category))
        ? "game"
        : "watch";
  const batchStatusOptions = getAllowedWorkStatuses(batchStatusDomain);

  useEffect(() => {
    if (!isWorkStatusAllowed(batchStatusDomain, batchStatus)) {
      setBatchStatus("in_progress");
    }
  }, [batchStatusDomain, batchStatus]);

  const domainScopedResults = useMemo(() => {
    if (isLockedGame) {
      return results.filter((item) => isGameCategory(item.category));
    }
    if (isLockedWatch) {
      return results.filter((item) => !isGameCategory(item.category));
    }
    return results;
  }, [results, isLockedGame, isLockedWatch]);

  const categoryChips = useMemo(() => {
    if (isLockedGame) return [];
    const counts = new Map<WorkCategory, number>();
    for (const item of domainScopedResults) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return selectableCategories
      .filter((cat) => (counts.get(cat) ?? 0) > 0 || categoryFilter === cat)
      .map((category) => ({
        category,
        count:
          category === "video_series"
            ? filterLookupCandidatesByCategory(domainScopedResults, category)
                .length
            : (counts.get(category) ?? 0),
      }));
  }, [domainScopedResults, isLockedGame, selectableCategories, categoryFilter]);

  const categoryMatchedResults = useMemo(
    () =>
      isLockedGame
        ? domainScopedResults
        : filterLookupCandidatesByCategory(domainScopedResults, categoryFilter),
    [domainScopedResults, isLockedGame, categoryFilter],
  );

  const providerChips = useMemo(() => {
    const counts = new Map<WorkLookupProvider, number>();
    for (const item of categoryMatchedResults) {
      counts.set(item.provider, (counts.get(item.provider) ?? 0) + 1);
    }
    return PROVIDER_ORDER.filter(
      (prov) => (counts.get(prov) ?? 0) > 0 || providerFilter === prov,
    ).map((provider) => ({
      provider,
      count: counts.get(provider) ?? 0,
    }));
  }, [categoryMatchedResults, providerFilter]);

  const filteredResults = useMemo(
    () =>
      categoryMatchedResults.filter((item) => {
        if (providerFilter !== "all" && item.provider !== providerFilter) {
          return false;
        }
        if (
          !isLockedGame &&
          onlyWithEpisodes &&
          (item.totalEpisodes === null || item.totalEpisodes <= 0)
        ) {
          return false;
        }
        return true;
      }),
    [categoryMatchedResults, providerFilter, isLockedGame, onlyWithEpisodes],
  );

  const hasActiveLocalFilter =
    (!isLockedGame && categoryFilter !== "all") ||
    providerFilter !== "all" ||
    (!isLockedGame && onlyWithEpisodes);

  const resetLocalFilters = () => {
    setCategoryFilter(isLockedGame ? "game" : "all");
    setProviderFilter("all");
    setOnlyWithEpisodes(false);
  };

  const isCandidateDisabled = (item: WorkLookupCandidate): boolean => {
    if (mode === "works") return Boolean(item.existingWorkId);
    return Boolean(
      item.existingWorkId && linkedWorkIds?.has(item.existingWorkId),
    );
  };

  const handleSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    await executeLookup(query, isLockedGame ? "game" : categoryFilter);
  };

  const toggleCandidate = (item: WorkLookupCandidate) => {
    if (isCandidateDisabled(item) || submitting) return;
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.externalRef)) {
        next.delete(item.externalRef);
      } else {
        if (next.size >= 30) {
          toast.error("单次最多批量勾选 30 部作品，请先提交当前选择");
          return prev;
        }
        const initialCat = resolveLookupCandidateInitialCategory({
          candidateCategory: item.category,
          categoryFilter,
          lockedDomain,
        });
        next.set(item.externalRef, {
          candidate: item,
          category: initialCat,
          isCommentary: false,
        });
      }
      return next;
    });
  };

  const updateSelectedCategory = (
    externalRef: string,
    nextCategory: WorkCategory,
  ) => {
    setSelectedMap((prev) => {
      const entry = prev.get(externalRef);
      if (!entry) return prev;
      const next = new Map(prev);
      next.set(externalRef, {
        ...entry,
        category: nextCategory,
        isCommentary: !isGameCategory(nextCategory) && entry.isCommentary,
      });
      return next;
    });
  };

  const updateSelectedCommentary = (externalRef: string, isCommentary: boolean) => {
    setSelectedMap((prev) => {
      const entry = prev.get(externalRef);
      if (!entry || isGameCategory(entry.category)) return prev;
      const next = new Map(prev);
      next.set(externalRef, { ...entry, isCommentary });
      return next;
    });
  };

  const handleConfirmBatch = async () => {
    if (selectedCount === 0 || submitting) return;
    let singleStreamProgress: SingleStreamProgressInput | undefined;
    if (mode === "stream" && selectedCount === 1) {
      singleStreamProgress = {
        episodeEnd: isSingleSelectedGame
          ? null
          : inferEpisodeEndFromRange(singleProgressNote),
        progressNote: singleProgressNote.trim() || null,
      };
    }

    const newItems: CreateWorkInput[] = [];
    const existingWorkIds: string[] = [];

    for (const { candidate, category, isCommentary } of selectedMap.values()) {
      if (candidate.existingWorkId) {
        existingWorkIds.push(candidate.existingWorkId);
      } else {
        const isGameItem = isGameCategory(category);
        const safeStatus: WorkStatus = isWorkStatusAllowed(
          category,
          batchStatus,
        )
          ? batchStatus
          : "in_progress";
        newItems.push({
          title: candidate.title,
          category,
          isCommentary: !isGameItem && isCommentary,
          aliases: buildAliasesFromCandidate(candidate),
          status: safeStatus,
          totalEpisodes: isGameItem ? null : candidate.totalEpisodes,
          externalRef: candidate.externalRef,
          coverUrl: candidate.coverUrl,
          posterUrl: candidate.posterUrl,
        });
      }
    }

    await onConfirmSelection({
      newItems,
      existingWorkIds,
      singleStreamProgress,
    });
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errors: ManualFormErrors = {};
    const effectiveCategory: WorkCategory = isLockedGame
      ? "game"
      : manualForm.category;
    const isGameManual = isGameCategory(effectiveCategory);

    const trimmedTitle = manualForm.title.trim();
    if (!trimmedTitle) errors.title = "请填写作品名称";

    let totalEpisodesValue: number | null = null;
    if (!isGameManual) {
      const totalEpParsed = parsePositiveEpisode(
        manualForm.totalEpisodes,
        "总集数",
      );
      if (!totalEpParsed.ok) {
        errors.totalEpisodes = totalEpParsed.error;
      } else {
        totalEpisodesValue = totalEpParsed.value;
      }
    }

    const trimmedCover = manualForm.coverUrl.trim();
    if (
      trimmedCover &&
      !/^https?:\/\//i.test(trimmedCover) &&
      !trimmedCover.startsWith("/")
    ) {
      errors.coverUrl = "横版封面 URL 需为 http(s) 链接或站内相对路径";
    }

    const trimmedPoster = manualForm.posterUrl.trim();
    if (
      trimmedPoster &&
      !/^https?:\/\//i.test(trimmedPoster) &&
      !trimmedPoster.startsWith("/")
    ) {
      errors.posterUrl = "竖版海报 URL 需为 http(s) 链接或站内相对路径";
    }

    let streamProgress: SingleStreamProgressInput | undefined;
    if (mode === "stream") {
      streamProgress = {
        episodeEnd: isGameManual
          ? null
          : inferEpisodeEndFromRange(manualForm.streamProgressNote),
        progressNote: manualForm.streamProgressNote.trim() || null,
      };
    }

    if (Object.keys(errors).length > 0) {
      setManualErrors(errors);
      return;
    }

    setManualErrors({});
    const safeStatus: WorkStatus = isWorkStatusAllowed(
      effectiveCategory,
      manualForm.status,
    )
      ? manualForm.status
      : "in_progress";
    await onManualCreate(
      {
        title: trimmedTitle,
        category: effectiveCategory,
        isCommentary: !isGameManual && manualForm.isCommentary,
        aliases: parseAliasesInput(manualForm.aliasesText),
        status: safeStatus,
        totalEpisodes: isGameManual ? null : totalEpisodesValue,
        progressSummary: isGameManual
          ? manualForm.progressSummary.trim() || null
          : null,
        externalRef: null,
        coverUrl: trimmedCover || null,
        posterUrl: trimmedPoster || null,
      },
      streamProgress,
    );
  };

  // ==================== 视图 B：冷门手动录入兜底表单 ====================
  if (view === "manual") {
    const manualCategory: WorkCategory = isLockedGame
      ? "game"
      : manualForm.category;
    const isGameManual = isGameCategory(manualCategory);
    const manualStatusOptions = isGameManual
      ? GAME_STATUS_VALUES
      : WATCH_STATUS_VALUES;

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink">
              {isLockedGame ? "手动录入冷门游戏" : "手动录入冷门作品"}
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              仅用于外部库未收录的小众作品；常规作品建议返回目录检索批量勾选。
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={submitting}
            onClick={() => {
              setView("catalog");
              setManualErrors({});
            }}
          >
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
            返回搜索目录
          </Button>
        </div>

        <form
          onSubmit={handleManualSubmit}
          className="flex min-h-0 flex-1 flex-col gap-4"
          noValidate
        >
          <div className="min-h-0 flex-1 overflow-y-auto pr-1 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-6 space-y-1">
              <label
                htmlFor="manual-work-title"
                className="block text-xs font-medium text-ink-secondary"
              >
                作品名称 *
              </label>
              <Input
                id="manual-work-title"
                autoFocus
                aria-invalid={Boolean(manualErrors.title)}
                placeholder={
                  isLockedGame
                    ? "例如：某冷门独立游戏"
                    : isLockedWatch
                      ? "例如：某冷门番剧、电影或纪录片"
                      : "例如：某冷门独立游戏或纪录片"
                }
                value={manualForm.title}
                onChange={(e) => {
                  setManualForm((prev) => ({ ...prev, title: e.target.value }));
                  if (manualErrors.title) {
                    setManualErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
              />
              {manualErrors.title ? (
                <p className="text-xs text-status-danger">{manualErrors.title}</p>
              ) : null}
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="block text-xs font-medium text-ink-secondary">
                作品分类 *
              </label>
              <Select
                value={manualCategory}
                disabled={isLockedGame}
                onValueChange={(val) => {
                  const nextCat = val as WorkCategory;
                  setManualForm((prev) => ({
                    ...prev,
                    category: nextCat,
                    isCommentary: !isGameCategory(nextCat) && prev.isCommentary,
                    status: isWorkStatusAllowed(nextCat, prev.status)
                      ? prev.status
                      : "in_progress",
                  }));
                  if (isGameCategory(nextCat) && manualErrors.totalEpisodes) {
                    setManualErrors((prev) => ({
                      ...prev,
                      totalEpisodes: undefined,
                    }));
                  }
                }}
              >
                <SelectTrigger aria-label="选择作品分类">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {selectableCategories.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {getWorkCategoryLabel(cat)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

           <div className="sm:col-span-3 space-y-1">
              <label className="block text-xs font-medium text-ink-secondary">
                初始状态
              </label>
              <Select
                value={
                  isWorkStatusAllowed(manualCategory, manualForm.status)
                    ? manualForm.status
                    : "in_progress"
                }
                onValueChange={(val) =>
                  setManualForm((prev) => ({
                    ...prev,
                    status: val as WorkStatus,
                  }))
                }
              >
                <SelectTrigger aria-label="选择初始状态">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {manualStatusOptions.map((st) => (
                    <SelectItem key={st} value={st}>
                      {getWorkStatusLabel(st, manualCategory)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isGameManual ? (
              <div className="sm:col-span-6 space-y-1">
                <label
                  htmlFor="manual-work-summary"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  进度摘要（选填）
                </label>
                <Input
                  id="manual-work-summary"
                  placeholder="一句进度摘要，如：一周目通关 · DLC 进行中"
                  value={manualForm.progressSummary}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      progressSummary: e.target.value,
                    }))
                  }
                />
              </div>
            ) : (
              <div className="sm:col-span-4 space-y-1">
                <label
                  htmlFor="manual-work-ep"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  总集数（选填）
                </label>
                <Input
                  id="manual-work-ep"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="例如：12"
                  aria-invalid={Boolean(manualErrors.totalEpisodes)}
                  value={manualForm.totalEpisodes}
                  onChange={(e) => {
                    setManualForm((prev) => ({
                      ...prev,
                      totalEpisodes: e.target.value,
                    }));
                    if (manualErrors.totalEpisodes) {
                      setManualErrors((prev) => ({
                        ...prev,
                        totalEpisodes: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {manualErrors.totalEpisodes ? (
                  <p className="text-xs text-status-danger">
                    {manualErrors.totalEpisodes}
                  </p>
                ) : null}
              </div>
            )}

            <div
              className={cn(
                "space-y-1",
                isGameManual ? "sm:col-span-6" : "sm:col-span-8",
              )}
            >
              <label
                htmlFor="manual-work-aliases"
                className="block text-xs font-medium text-ink-secondary"
              >
                别称 / 原名（选填，逗号分隔）
              </label>
              <Input
                id="manual-work-aliases"
                placeholder="常用简称、英文名..."
                value={manualForm.aliasesText}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    aliasesText: e.target.value,
                  }))
                }
              />
            </div>
          </div>

          {!isGameCategory(manualCategory) && (
            <label className="flex items-center gap-2 text-xs font-medium text-ink-secondary">
              <Checkbox
                checked={manualForm.isCommentary}
                onCheckedChange={(checked) => setManualForm((prev) => ({ ...prev, isCommentary: checked === true }))}
              />
              解说
            </label>
          )}

          <div className="border-t border-line pt-4 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <WorkPosterThumb
                orientation="landscape"
                coverUrl={manualForm.coverUrl}
                posterUrl={null}
                title={manualForm.title}
                categoryLabel="16:9 横图"
                size="md"
              />
              <div className="flex-1 min-w-0 space-y-1">
                <label
                  htmlFor="manual-work-cover"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  横版封面 URL（16:9，选填）
                </label>
                <Input
                  id="manual-work-cover"
                  type="url"
                  placeholder="https://..."
                  aria-invalid={Boolean(manualErrors.coverUrl)}
                  value={manualForm.coverUrl}
                  onChange={(e) => {
                    setManualForm((prev) => ({
                      ...prev,
                      coverUrl: e.target.value,
                    }));
                    if (manualErrors.coverUrl) {
                      setManualErrors((prev) => ({
                        ...prev,
                        coverUrl: undefined,
                      }));
                    }
                  }}
                  className="font-mono text-xs"
                />
                {manualErrors.coverUrl ? (
                  <p className="text-xs text-status-danger">
                    {manualErrors.coverUrl}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center pt-3 border-t border-line">
              <WorkPosterThumb
                orientation="portrait"
                posterUrl={manualForm.posterUrl}
                coverUrl={null}
                title={manualForm.title}
                categoryLabel="2:3 竖图"
                size="sm"
              />
              <div className="flex-1 min-w-0 space-y-1">
                <label
                  htmlFor="manual-work-poster"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  竖版海报 URL（2:3，选填）
                </label>
                <Input
                  id="manual-work-poster"
                  type="url"
                  placeholder="https://..."
                  aria-invalid={Boolean(manualErrors.posterUrl)}
                  value={manualForm.posterUrl}
                  onChange={(e) => {
                    setManualForm((prev) => ({
                      ...prev,
                      posterUrl: e.target.value,
                    }));
                    if (manualErrors.posterUrl) {
                      setManualErrors((prev) => ({
                        ...prev,
                        posterUrl: undefined,
                      }));
                    }
                  }}
                  className="font-mono text-xs"
                />
                {manualErrors.posterUrl ? (
                  <p className="text-xs text-status-danger">
                    {manualErrors.posterUrl}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {mode === "stream" ? (
            <div className="border-t border-line pt-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8 space-y-1">
                <label
                  htmlFor="manual-stream-note"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  {isGameManual ? "本场阶段 / 备注（选填）" : "本场范围（选填）"}
                </label>
                <Input
                  id="manual-stream-note"
                  placeholder={
                    isGameManual
                      ? "本场阶段/备注，如：序章～虎先锋"
                      : "本场范围（如 EP1-2、第一章）"
                  }
                  value={manualForm.streamProgressNote}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      streamProgressNote: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
          ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 pt-3 border-t border-line">
            {onCancel ? (
              <Button variant="ghost" onClick={onCancel} disabled={submitting}>
                取消
              </Button>
            ) : null}
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {mode === "stream" ? "创建并关联本场" : "确认手动建档"}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  // ==================== 视图 A：外部多源目录检索与批量勾选 ====================
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5">
      <form
        onSubmit={handleSearch}
        className="shrink-0 space-y-1.5"
        noValidate
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {!isLockedGame ? (
            <div className="sm:w-36 shrink-0">
              <Select
                value={categoryFilter}
                onValueChange={(val) =>
                  setCategoryFilter(val as WorkCategory | "all")
                }
              >
                <SelectTrigger aria-label="按作品分类检索">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部分类</SelectItem>
                  {selectableCategories.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {getWorkCategoryLabel(cat)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              type="search"
              autoFocus
              aria-label="搜索外部作品库"
              aria-invalid={Boolean(queryError)}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (queryError) setQueryError(null);
              }}
              placeholder={
                isLockedGame
                  ? "搜索统一游戏目录（自动聚合跨源信息与双图）"
                  : isLockedWatch
                    ? "输入番剧、电影、剧集名称回车检索..."
                    : "输入游戏、电影、剧集、番剧名称回车检索..."
              }
              className="pl-9"
            />
          </div>

          <Button
            type="submit"
            disabled={searching || !query.trim()}
            className="shrink-0"
          >
            {searching ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            检索外部库
          </Button>
        </div>
        {queryError ? (
          <p className="text-xs text-status-danger">{queryError}</p>
        ) : null}
      </form>

      {/* 本地瞬时筛选条（有搜索结果时展示，零网络请求，跨筛选保留已勾选） */}
      {!searching && domainScopedResults.length > 0 ? (
        <div className="shrink-0 rounded-md border border-line bg-surface-muted/50 p-3 space-y-2.5">
          {!isLockedGame ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-ink-muted shrink-0">分类：</span>
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                  categoryFilter === "all"
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-line bg-surface text-ink-secondary hover:text-ink",
                )}
              >
                <span>全部</span>
                <span className="font-mono tabular-nums opacity-75">
                  {domainScopedResults.length}
                </span>
              </button>
              {categoryChips.map(({ category, count }) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setCategoryFilter(category)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                    categoryFilter === category
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-line bg-surface text-ink-secondary hover:text-ink",
                  )}
                >
                  <span>{getWorkCategoryLabel(category)}</span>
                  <span className="font-mono tabular-nums opacity-75">
                    {count}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2",
              !isLockedGame && "pt-2 border-t border-line",
            )}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-ink-muted shrink-0">来源：</span>
              <button
                type="button"
                onClick={() => setProviderFilter("all")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                  providerFilter === "all"
                    ? "border-accent bg-accent text-accent-ink"
                    : "border-line bg-surface text-ink-secondary hover:text-ink",
                )}
              >
                <span>全部</span>
                <span className="font-mono tabular-nums opacity-75">
                  {categoryMatchedResults.length}
                </span>
              </button>
              {providerChips.map(({ provider, count }) => (
                <button
                  key={provider}
                  type="button"
                  onClick={() => setProviderFilter(provider)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                    providerFilter === provider
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-line bg-surface text-ink-secondary hover:text-ink",
                  )}
                >
                  <span>{WORK_LOOKUP_PROVIDER_LABEL[provider]}</span>
                  <span className="font-mono tabular-nums opacity-75">
                    {count}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              {!isLockedGame ? (
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-ink-secondary">
                  <Checkbox
                    checked={onlyWithEpisodes}
                    onCheckedChange={(checked) =>
                      setOnlyWithEpisodes(checked === true)
                    }
                  />
                  <span>仅看含集数</span>
                </label>
              ) : null}

              {hasActiveLocalFilter ? (
                <Button
                  variant="link"
                  size="sm"
                  onClick={resetLocalFilters}
                  className="text-xs"
                >
                  清空筛选
                </Button>
              ) : null}
            </div>
          </div>

          {!isLockedGame &&
          lastFetchedCategory === "all" &&
          categoryFilter !== "all" ? (
            <p className="text-xs text-ink-muted tabular-nums">
              本地筛选显示 {filteredResults.length} / {domainScopedResults.length}{" "}
              条；点击「检索外部库」可按「{getWorkCategoryLabel(categoryFilter)}」获取更多。
            </p>
          ) : null}
        </div>
      ) : null}

      {/* 轻量非阻断提示 */}
      {!isLockedGame && !tmdbConfigured && hasSearched ? (
        <p className="shrink-0 text-xs text-status-warn">
          当前环境未配置 TMDB Token，已自动使用 Bangumi 与 Steam 检索。
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <div className="shrink-0 space-y-0.5 text-xs text-status-warn">
          {warnings.map((w, idx) => (
            <p key={idx}>{w}</p>
          ))}
        </div>
      ) : null}

      {/* 候选目录列表 */}
      <div className="min-h-[120px] flex-1 overflow-y-auto pr-1 space-y-2">
        {!hasSearched && !searching ? (
          <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-1.5">
            <p className="text-sm font-medium text-ink">
              {isLockedGame
                ? "搜索 Steam / Bangumi 游戏目录"
                : isLockedWatch
                  ? "搜索 Bangumi / TMDB 影音目录"
                  : "搜索 Bangumi / Steam / TMDB 作品目录"}
            </p>
            <p className="text-xs text-ink-muted">
              点击条目即可批量勾选，支持多次搜索累计选择后一键入库。
            </p>
          </div>
        ) : null}

        {searching ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 rounded-control border border-line p-3"
              >
                <Skeleton className="w-20 aspect-video shrink-0" />
                <div className="flex-1 space-y-2 min-w-0">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {hasSearched && !searching && domainScopedResults.length === 0 ? (
          <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-1.5">
            <p className="text-sm font-medium text-ink">未检索到匹配作品</p>
            <p className="text-xs text-ink-muted">
              可更换关键词或切换分类，冷门作品可点击左下角手动录入。
            </p>
          </div>
        ) : null}

        {!searching &&
        domainScopedResults.length > 0 &&
        filteredResults.length === 0 ? (
          <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-3">
            <p className="text-sm font-medium text-ink">
              当前本地筛选下暂无匹配条目
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" size="sm" onClick={resetLocalFilters}>
                清空本地筛选
              </Button>
              {!isLockedGame &&
              lastFetchedCategory === "all" &&
              categoryFilter !== "all" ? (
                <Button size="sm" onClick={() => void handleSearch()}>
                  按「{getWorkCategoryLabel(categoryFilter)}」深搜外部源
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {!searching && filteredResults.length > 0
          ? filteredResults.map((item) => {
              const disabled = isCandidateDisabled(item);
              const selectedEntry = selectedMap.get(item.externalRef);
              const isSelected = Boolean(selectedEntry);
              const effectiveCategory =
                selectedEntry?.category ?? item.category;
              const canEditCategory =
                isSelected && !item.existingWorkId && !isLockedGame;

              const isAlreadyLinkedStream =
                mode === "stream" &&
                Boolean(
                  item.existingWorkId &&
                    linkedWorkIds?.has(item.existingWorkId),
                );
              const isInLibAvailableForStream =
                mode === "stream" &&
                Boolean(item.existingWorkId) &&
                !isAlreadyLinkedStream;

              return (
                <div
                  key={item.externalRef}
                  role="checkbox"
                  aria-checked={isSelected}
                  aria-disabled={disabled}
                  tabIndex={disabled ? -1 : 0}
                  onClick={() => toggleCandidate(item)}
                  onKeyDown={(e) => {
                    if (disabled || e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleCandidate(item);
                    }
                  }}
                  className={cn(
                    "flex items-start gap-3 rounded-md border p-3 text-left transition-colors duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    disabled
                      ? "border-line bg-surface-muted/45 opacity-60 cursor-not-allowed"
                      : isSelected
                        ? "border-accent bg-accent-soft/60 cursor-pointer"
                        : "border-line bg-surface hover:border-line-strong hover:bg-surface-muted/30 cursor-pointer",
                  )}
                >
                  <WorkPosterThumb
                    coverUrl={item.coverUrl}
                    posterUrl={item.posterUrl}
                    title={item.title}
                    categoryLabel={getWorkCategoryLabel(effectiveCategory)}
                    size="sm"
                  />

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-sm font-medium text-ink truncate max-w-full">
                        {item.title}
                      </span>
                      <Badge>{getWorkCategoryLabel(effectiveCategory)}</Badge>
                      <Badge variant="outline">
                        {WORK_LOOKUP_PROVIDER_LABEL[item.provider]}
                      </Badge>
                      {item.mergedProviders && item.mergedProviders.length > 1 ? (
                        <span className="text-xs text-ink-muted">
                          合并 {item.mergedProviders.map((p) => WORK_LOOKUP_PROVIDER_LABEL[p]).join(" + ")}
                        </span>
                      ) : null}
                    </div>

                    {item.originalTitle && item.originalTitle !== item.title ? (
                      <p className="text-xs text-ink-secondary truncate">
                        {item.originalTitle}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted tabular-nums">
                      {item.releaseDate ? (
                        <span>发行 {item.releaseDate}</span>
                      ) : null}
                      {item.totalEpisodes !== null &&
                      !isGameCategory(effectiveCategory) ? (
                        <span>共 {item.totalEpisodes} 集</span>
                      ) : null}
                      <span>
                        {getArtworkStatusLabel(item.coverUrl, item.posterUrl)}
                      </span>
                    </div>

                    {canEditCategory ? (
                      <div
                        className="flex flex-wrap items-center gap-2 pt-2 mt-1 border-t border-line"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-xs text-ink-muted shrink-0">
                          入库分类：
                        </span>
                        <div className="w-36">
                          <Select
                            value={effectiveCategory}
                            onValueChange={(val) =>
                              updateSelectedCategory(
                                item.externalRef,
                                val as WorkCategory,
                              )
                            }
                          >
                            <SelectTrigger
                              aria-label={`修改《${item.title}》入库分类`}
                              className="h-7 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {selectableCategories.map((cat) => (
                                <SelectItem key={cat} value={cat}>
                                  {getWorkCategoryLabel(cat)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        {!isGameCategory(effectiveCategory) && (
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary">
                            <Checkbox
                              checked={selectedEntry?.isCommentary ?? false}
                              onCheckedChange={(checked) => updateSelectedCommentary(item.externalRef, checked === true)}
                            />
                            解说
                          </label>
                        )}
                      </div>
                    ) : null}
                  </div>

                  <div className="shrink-0 pt-0.5">
                    {mode === "works" && item.existingWorkId ? (
                      <Badge variant="warn">已在库</Badge>
                    ) : isAlreadyLinkedStream ? (
                      <Badge variant="success">已关联</Badge>
                    ) : isSelected ? (
                      <span
                        aria-hidden="true"
                        className="inline-flex size-5 items-center justify-center rounded-pill bg-accent text-accent-ink"
                      >
                        <Check className="size-3.5" strokeWidth={2.25} />
                      </span>
                    ) : isInLibAvailableForStream ? (
                      <Badge>库内可关联</Badge>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-block size-5 rounded-pill border border-line-strong bg-surface"
                      />
                    )}
                  </div>
                </div>
              );
            })
          : null}
      </div>

      {/* 底部确认栏 */}
      <div className="shrink-0 rounded-control border border-line bg-surface-muted p-3.5 space-y-3">
        {mode === "stream" && selectedCount === 1 ? (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pb-3 border-b border-line">
            <div className="sm:col-span-8 space-y-1">
              <label
                htmlFor="picker-single-note"
                className="block text-xs font-medium text-ink-secondary"
              >
                {isSingleSelectedGame
                  ? "本场阶段 / 备注（选填）"
                  : "本场范围（选填）"}
              </label>
              <Input
                id="picker-single-note"
                placeholder={
                  isSingleSelectedGame
                    ? "本场阶段/备注，如：序章～虎先锋"
                    : "本场范围（如 EP1-2、第一章）"
                }
                value={singleProgressNote}
                onChange={(e) => setSingleProgressNote(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-ink tabular-nums">
              已选 <strong className="font-mono text-accent">{selectedCount}</strong> 部
            </span>

            {selectedCount > 0 ? (
              <Button
                variant="link"
                size="sm"
                disabled={submitting}
                onClick={() => setSelectedMap(new Map())}
                className="text-xs text-ink-muted"
              >
                清空
              </Button>
            ) : null}

            <div className="inline-flex items-center gap-1.5">
              <span className="text-xs text-ink-muted shrink-0">新作品状态：</span>
              <div className="w-32">
                <Select
                  value={batchStatus}
                  disabled={submitting}
                  onValueChange={(val) => setBatchStatus(val as WorkStatus)}
                >
                  <SelectTrigger aria-label="选择新作品初始状态" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {batchStatusOptions.map((st) => (
                      <SelectItem key={st} value={st}>
                        {getWorkStatusLabel(st, batchStatusDomain)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {onCancel ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={onCancel}
              >
                取消
              </Button>
            ) : null}
            <Button
              disabled={selectedCount === 0 || submitting}
              onClick={() => void handleConfirmBatch()}
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {mode === "stream"
                ? `入库并关联本场（${selectedCount}）`
                : `批量加入作品库（${selectedCount}）`}
            </Button>
          </div>
        </div>

        <div className="pt-1 border-t border-line">
          <Button
            variant="link"
            size="sm"
            disabled={submitting}
            onClick={() => {
              const nextCategory: WorkCategory = isLockedGame
                ? "game"
                : isLockedWatch
                  ? categoryFilter === "all"
                    ? "anime"
                    : categoryFilter
                  : categoryFilter === "all"
                    ? "game"
                    : categoryFilter;
              setManualForm({
                ...createEmptyManualForm(lockedDomain),
                title: query.trim(),
                category: nextCategory,
                status: isWorkStatusAllowed(nextCategory, batchStatus)
                  ? batchStatus
                  : "in_progress",
              });
              setManualErrors({});
              setView("manual");
            }}
            className="text-xs text-ink-muted hover:text-accent"
          >
            {isLockedGame
              ? "外部库搜不到？手动录入冷门游戏"
              : "外部库搜不到？手动录入冷门作品"}
          </Button>
        </div>
      </div>
    </div>
  );
}
