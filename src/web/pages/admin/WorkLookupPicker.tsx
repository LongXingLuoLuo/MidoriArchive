import { useEffect, useMemo, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site.config";
import type {
  WorkCategory,
  WorkLookupCandidate,
  WorkLookupProvider,
  WorkProgressStatus,
} from "@/shared/types";
import {
  lookupExternalWorks,
  type CreateWorkInput,
} from "@/web/api/admin";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  WORK_PROGRESS_STATUSES,
  extractErrorMessage,
  getWorkCategoryLabel,
  parseAliasesInput,
} from "@/web/pages/admin/adminUtils";

const PROVIDER_ORDER: readonly WorkLookupProvider[] = [
  "bangumi",
  "tmdb",
  "steam",
];

export interface SingleStreamProgressInput {
  episodeEnd: number | null;
  progressNote: string | null;
}

function getArtworkStatusMeta(
  coverUrl: string | null,
  posterUrl: string | null,
): { label: string; badgeClass: string } {
  const hasCover = Boolean(coverUrl?.trim());
  const hasPoster = Boolean(posterUrl?.trim());
  if (hasCover && hasPoster) {
    return { label: "含横图+竖图", badgeClass: "ui-badge ui-badge-ok" };
  }
  if (hasCover) {
    return { label: "仅横图", badgeClass: "ui-badge" };
  }
  if (hasPoster) {
    return { label: "仅竖图", badgeClass: "ui-badge" };
  }
  return { label: "无默认图", badgeClass: "ui-badge" };
}

export interface WorkLookupPickerSelection {
  newItems: CreateWorkInput[];
  existingWorkIds: string[];
  singleStreamProgress?: SingleStreamProgressInput;
}

interface WorkLookupPickerProps {
  mode: "works" | "stream";
  initialQuery?: string;
  linkedWorkIds?: ReadonlySet<string>;
  submitting?: boolean;
  submitError?: string | null;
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
}

interface ManualFormState {
  title: string;
  category: WorkCategory;
  progressStatus: WorkProgressStatus;
  totalEpisodes: string;
  aliasesText: string;
  coverUrl: string;
  posterUrl: string;
  streamEpisodeEnd: string;
  streamProgressNote: string;
}

const EMPTY_MANUAL_FORM: ManualFormState = {
  title: "",
  category: "game",
  progressStatus: "in_progress",
  totalEpisodes: "",
  aliasesText: "",
  coverUrl: "",
  posterUrl: "",
  streamEpisodeEnd: "",
  streamProgressNote: "",
};

function buildAliasesFromCandidate(candidate: WorkLookupCandidate): string[] {
  const seen = new Set<string>();
  const mainTitle = candidate.title.trim();
  if (candidate.originalTitle) {
    const orig = candidate.originalTitle.trim();
    if (orig && orig !== mainTitle) {
      seen.add(orig);
    }
  }
  for (const alias of candidate.aliases) {
    const cleaned = alias.trim();
    if (cleaned && cleaned !== mainTitle) {
      seen.add(cleaned);
    }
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
  initialQuery = "",
  linkedWorkIds,
  submitting = false,
  submitError = null,
  onConfirmSelection,
  onManualCreate,
  onCancel,
}: WorkLookupPickerProps) {
  const [view, setView] = useState<"catalog" | "manual">("catalog");

  // 目录检索状态与三维本地筛选状态
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "all">(
    "all",
  );
  const [lastFetchedCategory, setLastFetchedCategory] = useState<
    WorkCategory | "all" | null
  >(null);
  const [providerFilter, setProviderFilter] = useState<
    WorkLookupProvider | "all"
  >("all");
  const [onlyWithEpisodes, setOnlyWithEpisodes] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<WorkLookupCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [tmdbConfigured, setTmdbConfigured] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // 多选购物篮状态（跨多次搜索保留已选条目）
  const [selectedMap, setSelectedMap] = useState<
    Map<string, SelectedCandidateEntry>
  >(() => new Map());
  const [batchStatus, setBatchStatus] =
    useState<WorkProgressStatus>("in_progress");
  const [singleEpisodeEnd, setSingleEpisodeEnd] = useState("");
  const [singleProgressNote, setSingleProgressNote] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  // 冷门手动兜底表单状态
  const [manualForm, setManualForm] =
    useState<ManualFormState>(EMPTY_MANUAL_FORM);
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const selectedCount = selectedMap.size;

  const categoryChips = useMemo(() => {
    const counts = new Map<WorkCategory, number>();
    for (const item of results) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return WORK_CATEGORIES.filter(
      (cat) => (counts.get(cat) ?? 0) > 0 || categoryFilter === cat,
    ).map((category) => ({
      category,
      count: counts.get(category) ?? 0,
    }));
  }, [results, categoryFilter]);

  const categoryMatchedResults = useMemo(
    () =>
      categoryFilter === "all"
        ? results
        : results.filter((item) => item.category === categoryFilter),
    [results, categoryFilter],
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
          onlyWithEpisodes &&
          (item.totalEpisodes === null || item.totalEpisodes <= 0)
        ) {
          return false;
        }
        return true;
      }),
    [categoryMatchedResults, providerFilter, onlyWithEpisodes],
  );

  const hasActiveLocalFilter =
    categoryFilter !== "all" || providerFilter !== "all" || onlyWithEpisodes;

  const resetLocalFilters = () => {
    setCategoryFilter("all");
    setProviderFilter("all");
    setOnlyWithEpisodes(false);
  };

  const isCandidateDisabled = (item: WorkLookupCandidate): boolean => {
    if (mode === "works") {
      return Boolean(item.existingWorkId);
    }
    return Boolean(
      item.existingWorkId && linkedWorkIds?.has(item.existingWorkId),
    );
  };

  const handleSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchError("请输入作品关键词再搜索");
      return;
    }
    setSearching(true);
    setSearchError(null);
    setLocalError(null);
    try {
      const requestedCategory = categoryFilter;
      const res = await lookupExternalWorks({
        q: trimmed,
        category: requestedCategory,
      });
      setResults(res.items);
      setWarnings(res.warnings);
      setTmdbConfigured(res.tmdbConfigured);
      setLastFetchedCategory(requestedCategory);
      setProviderFilter("all");
      setHasSearched(true);
    } catch (err) {
      setSearchError(extractErrorMessage(err));
    } finally {
      setSearching(false);
    }
  };

  const toggleCandidate = (item: WorkLookupCandidate) => {
    if (isCandidateDisabled(item) || submitting) return;
    setLocalError(null);
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.externalRef)) {
        next.delete(item.externalRef);
      } else {
        if (next.size >= 30) {
          setLocalError("单次最多批量勾选 30 部作品，请先提交当前选择。");
          return prev;
        }
        next.set(item.externalRef, {
          candidate: item,
          category: item.category,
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
      next.set(externalRef, { ...entry, category: nextCategory });
      return next;
    });
  };

  const handleConfirmBatch = async () => {
    if (selectedCount === 0 || submitting) return;
    setLocalError(null);

    let singleStreamProgress: SingleStreamProgressInput | undefined;
    if (mode === "stream" && selectedCount === 1) {
      const epParsed = parsePositiveEpisode(
        singleEpisodeEnd,
        "本场看到第几集",
      );
      if (!epParsed.ok) {
        setLocalError(epParsed.error);
        return;
      }
      singleStreamProgress = {
        episodeEnd: epParsed.value,
        progressNote: singleProgressNote.trim() || null,
      };
    }

    const newItems: CreateWorkInput[] = [];
    const existingWorkIds: string[] = [];

    for (const { candidate, category } of selectedMap.values()) {
      if (candidate.existingWorkId) {
        existingWorkIds.push(candidate.existingWorkId);
      } else {
        newItems.push({
          title: candidate.title,
          category,
          aliases: buildAliasesFromCandidate(candidate),
          progressStatus: batchStatus,
          totalEpisodes: candidate.totalEpisodes,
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
    const trimmedTitle = manualForm.title.trim();
    if (!trimmedTitle) {
      setManualError("请填写作品名称");
      return;
    }

    const totalEpParsed = parsePositiveEpisode(
      manualForm.totalEpisodes,
      "总集数",
    );
    if (!totalEpParsed.ok) {
      setManualError(totalEpParsed.error);
      return;
    }

    const trimmedCover = manualForm.coverUrl.trim();
    if (
      trimmedCover &&
      !/^https?:\/\//i.test(trimmedCover) &&
      !trimmedCover.startsWith("/")
    ) {
      setManualError("横版封面 URL 需为 http(s) 链接或站内相对路径");
      return;
    }

    const trimmedPoster = manualForm.posterUrl.trim();
    if (
      trimmedPoster &&
      !/^https?:\/\//i.test(trimmedPoster) &&
      !trimmedPoster.startsWith("/")
    ) {
      setManualError("竖版海报 URL 需为 http(s) 链接或站内相对路径");
      return;
    }

    let streamProgress: SingleStreamProgressInput | undefined;
    if (mode === "stream") {
      const streamEpParsed = parsePositiveEpisode(
        manualForm.streamEpisodeEnd,
        "本场看到第几集",
      );
      if (!streamEpParsed.ok) {
        setManualError(streamEpParsed.error);
        return;
      }
      streamProgress = {
        episodeEnd: streamEpParsed.value,
        progressNote: manualForm.streamProgressNote.trim() || null,
      };
    }

    setManualError(null);
    await onManualCreate(
      {
        title: trimmedTitle,
        category: manualForm.category,
        aliases: parseAliasesInput(manualForm.aliasesText),
        progressStatus: manualForm.progressStatus,
        totalEpisodes: totalEpParsed.value,
        externalRef: null,
        coverUrl: trimmedCover || null,
        posterUrl: trimmedPoster || null,
      },
      streamProgress,
    );
  };

  // ==================== 视图 B：冷门手动录入兜底表单 ====================
  if (view === "manual") {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              手动录入冷门作品
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              仅用于外部库（Bangumi / Steam / TMDB）未收录的小众作品；常规作品建议返回搜索目录批量勾选。
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setView("catalog");
              setManualError(null);
            }}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            ← 返回搜索目录
          </button>
        </div>

        {(manualError || submitError) && (
          <div role="alert" className="ui-alert-danger">
            {manualError ?? submitError}
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-6">
              <label htmlFor="manual-work-title" className="ui-label">
                作品名称 *
              </label>
              <input
                id="manual-work-title"
                type="text"
                required
                autoFocus
                placeholder="例如：某冷门独立游戏或纪录片"
                value={manualForm.title}
                onChange={(e) =>
                  setManualForm((prev) => ({ ...prev, title: e.target.value }))
                }
                className="ui-input"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="manual-work-cat" className="ui-label">
                作品分类 *
              </label>
              <select
                id="manual-work-cat"
                value={manualForm.category}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    category: e.target.value as WorkCategory,
                  }))
                }
                className="ui-select"
              >
                {WORK_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {getWorkCategoryLabel(cat)}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="manual-work-status" className="ui-label">
                初始状态
              </label>
              <select
                id="manual-work-status"
                value={manualForm.progressStatus}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    progressStatus: e.target.value as WorkProgressStatus,
                  }))
                }
                className="ui-select"
              >
                {WORK_PROGRESS_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {siteConfig.workStatuses[st].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="manual-work-ep" className="ui-label">
                总集数（选填）
              </label>
              <input
                id="manual-work-ep"
                type="number"
                min={1}
                step={1}
                placeholder="例如：12"
                value={manualForm.totalEpisodes}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    totalEpisodes: e.target.value,
                  }))
                }
                className="ui-input font-mono"
              />
            </div>

            <div className="sm:col-span-8">
              <label htmlFor="manual-work-aliases" className="ui-label">
                别称 / 原名（选填，逗号分隔）
              </label>
              <input
                id="manual-work-aliases"
                type="text"
                placeholder="常用简称、英文名..."
                value={manualForm.aliasesText}
                onChange={(e) =>
                  setManualForm((prev) => ({
                    ...prev,
                    aliasesText: e.target.value,
                  }))
                }
                className="ui-input"
              />
            </div>
          </div>

          <div className="ui-panel p-3.5 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <WorkPosterThumb
                orientation="landscape"
                coverUrl={manualForm.coverUrl}
                posterUrl={null}
                title={manualForm.title}
                categoryLabel="16:9 横图"
                size="md"
              />
              <div className="flex-1 min-w-0">
                <label htmlFor="manual-work-cover" className="ui-label">
                  横版封面 URL（16:9，选填）
                </label>
                <input
                  id="manual-work-cover"
                  type="url"
                  placeholder="https://..."
                  value={manualForm.coverUrl}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      coverUrl: e.target.value,
                    }))
                  }
                  className="ui-input font-mono text-xs"
                />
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
              <div className="flex-1 min-w-0">
                <label htmlFor="manual-work-poster" className="ui-label">
                  竖版海报 URL（2:3，选填）
                </label>
                <input
                  id="manual-work-poster"
                  type="url"
                  placeholder="https://..."
                  value={manualForm.posterUrl}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      posterUrl: e.target.value,
                    }))
                  }
                  className="ui-input font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {mode === "stream" && (
            <div className="ui-panel p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-4">
                <label htmlFor="manual-stream-ep" className="ui-label">
                  本场看到第几集（选填）
                </label>
                <input
                  id="manual-stream-ep"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="例如：1"
                  value={manualForm.streamEpisodeEnd}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      streamEpisodeEnd: e.target.value,
                    }))
                  }
                  className="ui-input font-mono"
                />
              </div>
              <div className="sm:col-span-8">
                <label htmlFor="manual-stream-note" className="ui-label">
                  本场进度说明（选填）
                </label>
                <input
                  id="manual-stream-note"
                  type="text"
                  placeholder="例如：初见试玩 / EP01-02"
                  value={manualForm.streamProgressNote}
                  onChange={(e) =>
                    setManualForm((prev) => ({
                      ...prev,
                      streamProgressNote: e.target.value,
                    }))
                  }
                  className="ui-input"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-line">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                disabled={submitting}
                className="ui-btn-ghost"
              >
                取消
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="ui-btn-primary"
            >
              {submitting
                ? "保存中..."
                : mode === "stream"
                  ? "创建并关联本场"
                  : "确认手动建档"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ==================== 视图 A：逛目录批量勾选 ====================
  return (
    <div className="space-y-4">
      {/* 顶部搜索栏 */}
      <form
        onSubmit={handleSearch}
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="sm:w-40 shrink-0">
          <label htmlFor="picker-cat" className="sr-only">
            筛选作品分类
          </label>
          <select
            id="picker-cat"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as WorkCategory | "all")
            }
            className="ui-select"
          >
            <option value="all">全部分类</option>
            {WORK_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {getWorkCategoryLabel(cat)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-0">
          <label htmlFor="picker-query" className="sr-only">
            搜索外部作品库
          </label>
          <input
            id="picker-query"
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入游戏、番剧、电影、特摄、剧集或书籍名称回车搜索..."
            className="ui-input"
          />
        </div>

        <button
          type="submit"
          disabled={searching || !query.trim()}
          className="ui-btn-primary shrink-0"
        >
          {searching ? "检索中..." : "搜索"}
        </button>
      </form>

      {/* 三维本地瞬时筛选条（有搜索结果时展示，零网络请求） */}
      {!searching && results.length > 0 && (
        <div className="ui-panel p-3 space-y-2.5">
          {/* 分类筛选芯片（与顶部分类下拉双向联动） */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-ink-muted mr-0.5 shrink-0">
              分类：
            </span>
            <button
              type="button"
              data-active={categoryFilter === "all"}
              onClick={() => setCategoryFilter("all")}
              className="ui-chip-toggle"
            >
              <span>全部分类</span>
              <span className="font-mono opacity-75">({results.length})</span>
            </button>
            {categoryChips.map(({ category, count }) => (
              <button
                key={category}
                type="button"
                data-active={categoryFilter === category}
                onClick={() => setCategoryFilter(category)}
                className="ui-chip-toggle"
              >
                <span>{getWorkCategoryLabel(category)}</span>
                <span className="font-mono opacity-75">({count})</span>
              </button>
            ))}
          </div>

          {/* 来源筛选芯片 + 仅看含集数开关 */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-ink-muted mr-0.5 shrink-0">
                来源：
              </span>
              <button
                type="button"
                data-active={providerFilter === "all"}
                onClick={() => setProviderFilter("all")}
                className="ui-chip-toggle"
              >
                <span>全部来源</span>
                <span className="font-mono opacity-75">
                  ({categoryMatchedResults.length})
                </span>
              </button>
              {providerChips.map(({ provider, count }) => (
                <button
                  key={provider}
                  type="button"
                  data-active={providerFilter === provider}
                  onClick={() => setProviderFilter(provider)}
                  className="ui-chip-toggle"
                >
                  <span>{WORK_LOOKUP_PROVIDER_LABEL[provider]}</span>
                  <span className="font-mono opacity-75">({count})</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-ink-secondary">
                <input
                  type="checkbox"
                  checked={onlyWithEpisodes}
                  onChange={(e) => setOnlyWithEpisodes(e.target.checked)}
                  className="ui-checkbox"
                />
                <span>仅看含集数</span>
              </label>

              {hasActiveLocalFilter && (
                <button
                  type="button"
                  onClick={resetLocalFilters}
                  className="text-xs text-accent hover:underline cursor-pointer"
                >
                  清空本地筛选
                </button>
              )}
            </div>
          </div>

          {lastFetchedCategory === "all" && categoryFilter !== "all" && (
            <p className="text-[11px] text-ink-muted leading-relaxed">
              当前为本地筛选结果（展示 {filteredResults.length} /{" "}
              {results.length} 条），点击「搜索」可按「
              {getWorkCategoryLabel(categoryFilter)}」向外部源获取更多条目。
            </p>
          )}
        </div>
      )}

      {/* 状态与告警提示 */}
      {!tmdbConfigured && hasSearched && (
        <div className="ui-alert-warn text-xs">
          当前环境未配置 TMDB Token，电影/剧集已自动降级使用 Bangumi 与 Steam 检索。
        </div>
      )}

      {warnings.length > 0 && (
        <div className="ui-alert-warn text-xs space-y-0.5">
          {warnings.map((w, idx) => (
            <p key={idx}>{w}</p>
          ))}
        </div>
      )}

      {(searchError || localError || submitError) && (
        <div role="alert" className="ui-alert-danger text-xs">
          {searchError ?? localError ?? submitError}
        </div>
      )}

      {/* 多选候选目录列表 */}
      <div className="min-h-[200px] max-h-[46vh] overflow-y-auto pr-1 space-y-3">
        {!hasSearched && !searching && (
          <div className="ui-panel p-8 text-center space-y-2">
            <p className="text-sm font-medium text-ink">
              搜索 Bangumi / Steam / TMDB 作品目录
            </p>
            <p className="text-xs text-ink-muted max-w-md mx-auto leading-relaxed">
              直接点击卡片即可批量勾选多部作品，支持多次搜索累计勾选后一键入库；无需手填 Slug 或编辑游戏元数据。
            </p>
          </div>
        )}

        {searching && (
          <div className="ui-panel p-8 text-center text-sm text-ink-muted">
            正在检索外部作品库...
          </div>
        )}

        {hasSearched && !searching && results.length === 0 && (
          <div className="ui-panel p-8 text-center space-y-2.5">
            <p className="text-sm font-medium text-ink">
              未检索到匹配作品
            </p>
            <p className="text-xs text-ink-muted">
              可尝试更换关键词或切换分类，若为冷门条目可点击左下角手动录入。
            </p>
          </div>
        )}

        {!searching && results.length > 0 && filteredResults.length === 0 && (
          <div className="ui-panel p-8 text-center space-y-3">
            <p className="text-sm font-medium text-ink">
              当前筛选条件下暂无匹配结果
            </p>
            <p className="text-xs text-ink-muted">
              原始搜索已返回 {results.length} 条候选，可清空本地筛选或按当前分类向外部源深度检索。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={resetLocalFilters}
                className="ui-btn-secondary ui-btn-sm"
              >
                清空本地筛选
              </button>
              {lastFetchedCategory === "all" && categoryFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  className="ui-btn-primary ui-btn-sm"
                >
                  按「{getWorkCategoryLabel(categoryFilter)}」深搜外部源
                </button>
              )}
            </div>
          </div>
        )}

        {!searching && filteredResults.length > 0 && (
          <div className="space-y-2">
            {filteredResults.map((item) => {
              const disabled = isCandidateDisabled(item);
              const selectedEntry = selectedMap.get(item.externalRef);
              const isSelected = Boolean(selectedEntry);
              const effectiveCategory =
                selectedEntry?.category ?? item.category;
              const canEditCategory = isSelected && !item.existingWorkId;
              const artworkMeta = getArtworkStatusMeta(
                item.coverUrl,
                item.posterUrl,
              );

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
                  data-selected={isSelected}
                  data-disabled={disabled}
                  onClick={() => toggleCandidate(item)}
                  onKeyDown={(e) => {
                    if (disabled || e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleCandidate(item);
                    }
                  }}
                  className={[
                    "ui-source-selectable p-3 pl-3.5 flex items-start gap-3 text-left ui-focus-ring",
                    disabled ? "" : "cursor-pointer",
                  ].join(" ")}
                >
                  {/* 左侧：小巧 16:9 参考缩略图 */}
                  <WorkPosterThumb
                    coverUrl={item.coverUrl}
                    posterUrl={item.posterUrl}
                    title={item.title}
                    categoryLabel={getWorkCategoryLabel(effectiveCategory)}
                    size="sm"
                  />

                  {/* 中间：信息优先主内容区 */}
                  <div className="min-w-0 flex-1 space-y-1">
                    {/* 第一行：完整中文主标题 + 分类徽章 + 来源徽章 */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-ink break-words leading-snug">
                        {item.title}
                      </span>
                      <span className="ui-badge ui-badge-accent shrink-0">
                        {getWorkCategoryLabel(effectiveCategory)}
                      </span>
                      <span className="ui-badge shrink-0">
                        {WORK_LOOKUP_PROVIDER_LABEL[item.provider]}
                      </span>
                    </div>

                    {/* 第二行：完整原名（便于辨认版本） */}
                    {item.originalTitle && item.originalTitle !== item.title && (
                      <p className="text-xs text-ink-secondary break-words leading-snug">
                        {item.originalTitle}
                      </p>
                    )}

                    {/* 第三行：结构化元数据条（完整发行日期、总集数、双图就绪标记） */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-ink-muted pt-0.5">
                      {item.releaseDate && (
                        <span className="font-mono">
                          发行/首播：{item.releaseDate}
                        </span>
                      )}
                      {item.totalEpisodes !== null && (
                        <span className="font-mono">
                          共 {item.totalEpisodes} 集
                        </span>
                      )}
                      <span className={artworkMeta.badgeClass}>
                        {artworkMeta.label}
                      </span>
                    </div>

                    {/* 任意已勾选且未入库条目均支持自由修改为 7 类之一 */}
                    {canEditCategory && (
                      <div
                        className="flex flex-wrap items-center gap-2 pt-2 mt-1.5 border-t border-line"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-[11px] text-ink-muted shrink-0">
                          入库分类：
                        </span>
                        <select
                          aria-label={`修改《${item.title}》入库分类`}
                          value={effectiveCategory}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            e.stopPropagation();
                            updateSelectedCategory(
                              item.externalRef,
                              e.target.value as WorkCategory,
                            );
                          }}
                          className="ui-select-compact"
                        >
                          {WORK_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {getWorkCategoryLabel(cat)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* 右侧：勾选 / 状态指示区 */}
                  <div className="shrink-0 pt-0.5">
                    {mode === "works" && item.existingWorkId ? (
                      <span className="ui-badge ui-badge-warn">已在库中</span>
                    ) : isAlreadyLinkedStream ? (
                      <span className="ui-badge ui-badge-ok">本场已关联</span>
                    ) : isSelected ? (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-pill bg-accent text-accent-ink text-xs font-bold shadow-card"
                      >
                        ✓
                      </span>
                    ) : isInLibAvailableForStream ? (
                      <span className="ui-badge">已在库中 · 勾选即关联</span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-block h-6 w-6 rounded-pill border border-line-strong bg-surface"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 底部固定确认栏 */}
      <div className="rounded-control border border-line bg-surface-muted p-3.5 space-y-3">
        {/* 仅在 stream 模式且只勾选 1 部时显示本场进度选填行 */}
        {mode === "stream" && selectedCount === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pb-3 border-b border-line">
            <div className="sm:col-span-4">
              <label htmlFor="picker-single-ep" className="ui-label">
                本场看到第几集（选填）
              </label>
              <input
                id="picker-single-ep"
                type="number"
                min={1}
                step={1}
                placeholder="例如：12"
                value={singleEpisodeEnd}
                onChange={(e) => setSingleEpisodeEnd(e.target.value)}
                className="ui-input py-1.5 text-xs font-mono"
              />
            </div>
            <div className="sm:col-span-8">
              <label htmlFor="picker-single-note" className="ui-label">
                本场进度说明（选填）
              </label>
              <input
                id="picker-single-note"
                type="text"
                placeholder="例如：EP11-12 / 主线一周目通关"
                value={singleProgressNote}
                onChange={(e) => setSingleProgressNote(e.target.value)}
                className="ui-input py-1.5 text-xs"
              />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-medium text-ink">
              已选{" "}
              <strong className="font-mono text-accent">{selectedCount}</strong>{" "}
              部
            </span>

            {selectedCount > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSelectedMap(new Map())}
                className="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
              >
                清空
              </button>
            )}

            <div className="inline-flex items-center gap-1.5">
              <label
                htmlFor="picker-batch-status"
                className="text-xs text-ink-muted shrink-0"
              >
                新作品状态：
              </label>
              <select
                id="picker-batch-status"
                value={batchStatus}
                onChange={(e) =>
                  setBatchStatus(e.target.value as WorkProgressStatus)
                }
                disabled={submitting}
                className="ui-select-compact"
              >
                {WORK_PROGRESS_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {siteConfig.workStatuses[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {onCancel && (
              <button
                type="button"
                disabled={submitting}
                onClick={onCancel}
                className="ui-btn-ghost ui-btn-sm"
              >
                取消
              </button>
            )}
            <button
              type="button"
              disabled={selectedCount === 0 || submitting}
              onClick={() => void handleConfirmBatch()}
              className="ui-btn-primary"
            >
              {submitting
                ? mode === "stream"
                  ? "入库并关联中..."
                  : "批量入库中..."
                : mode === "stream"
                  ? `批量加入并关联本场（${selectedCount}）`
                  : `批量加入作品库（${selectedCount}）`}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setManualForm({
                ...EMPTY_MANUAL_FORM,
                title: query.trim(),
                category:
                  categoryFilter === "all" ? "game" : categoryFilter,
                progressStatus: batchStatus,
              });
              setManualError(null);
              setView("manual");
            }}
            className="text-xs text-ink-muted hover:text-accent underline cursor-pointer"
          >
            外部库搜不到？手动录入
          </button>
        </div>
      </div>
    </div>
  );
}
