import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Loader2, Search } from "lucide-react";
import type {
  WorkCategory,
  WorkDto,
  WorkLookupCandidate,
  WorkLookupProvider,
} from "@/shared/types";
import {
  AdminApiError,
  lookupExternalWorks,
  updateWork,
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
  Switch,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  extractErrorMessage,
  filterLookupCandidatesByCategory,
  getWorkCategoryLabel,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

const PROVIDER_ORDER: readonly WorkLookupProvider[] = [
  "igdb",
  "steam",
  "bangumi",
  "vndb",
  "tmdb",
];

interface WorkRebindSourceModalProps {
  work: WorkDto | null;
  onClose: () => void;
  onUpdated: (updated: WorkDto, previousTitle: string) => void;
}

function formatExternalSourceLabel(externalRef: string | null): string {
  const ref = externalRef?.trim();
  if (!ref) return "手动录入";
  if (ref.startsWith("bgm:")) return `Bangumi · ${ref}`;
  if (ref.startsWith("steam:")) return `Steam · ${ref}`;
  if (ref.startsWith("tmdb:")) return `TMDB · ${ref}`;
  if (ref.startsWith("igdb:")) return `IGDB · ${ref}`;
  if (ref.startsWith("vndb:")) return `VNDB · ${ref}`;
  return ref;
}

function getArtworkLabel(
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

function mergeCandidateAliases(candidate: WorkLookupCandidate): string[] {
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

export function WorkRebindSourceModal({
  work,
  onClose,
  onUpdated,
}: WorkRebindSourceModalProps) {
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
  const [query, setQuery] = useState("");
  const [queryError, setQueryError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<WorkLookupCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [tmdbConfigured, setTmdbConfigured] = useState(true);
  const [hasSearched, setHasSearched] = useState(false);

  const [syncArtwork, setSyncArtwork] = useState(false);
  const [syncCategory, setSyncCategory] = useState(false);
  const [rebindingRef, setRebindingRef] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const workId = work?.id ?? null;
  const initialWorkTitle = work?.title ?? "";

  const categoryChips = useMemo(() => {
    const counts = new Map<WorkCategory, number>();
    for (const item of results) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return WORK_CATEGORIES.filter(
      (cat) => (counts.get(cat) ?? 0) > 0 || categoryFilter === cat,
    ).map((category) => ({
      category,
      count:
        category === "commentary" || category === "video_series"
          ? filterLookupCandidatesByCategory(results, category).length
          : (counts.get(category) ?? 0),
    }));
  }, [results, categoryFilter]);

  const categoryMatchedResults = useMemo(
    () => filterLookupCandidatesByCategory(results, categoryFilter),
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

  const runLookup = useCallback(
    async (q: string, cat: WorkCategory | "all") => {
      const trimmed = q.trim();
      if (!trimmed) {
        setQueryError("请输入作品关键词");
        return;
      }
      setQueryError(null);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSearching(true);
      try {
        const res = await lookupExternalWorks(
          { q: trimmed, category: cat },
          controller.signal,
        );
        setResults(res.items);
        setWarnings(res.warnings);
        setTmdbConfigured(res.tmdbConfigured);
        setLastFetchedCategory(cat);
        setProviderFilter("all");
        setHasSearched(true);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        toast.error(extractErrorMessage(err));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setSearching(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!workId) return;
    setCategoryFilter("all");
    setLastFetchedCategory(null);
    setProviderFilter("all");
    setOnlyWithEpisodes(false);
    setQuery(initialWorkTitle);
    setQueryError(null);
    setResults([]);
    setWarnings([]);
    setTmdbConfigured(true);
    setHasSearched(false);
    setSyncArtwork(false);
    setSyncCategory(false);
    setRebindingRef(null);
    if (initialWorkTitle.trim()) {
      void runLookup(initialWorkTitle, "all");
    }
    return () => {
      const active = abortRef.current;
      abortRef.current = null;
      active?.abort();
      setSearching(false);
    };
  }, [workId, initialWorkTitle, runLookup]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runLookup(query, categoryFilter);
  };

  const handleRebind = async (candidate: WorkLookupCandidate) => {
    if (!work || rebindingRef) return;
    const previousTitle = work.title;
    setRebindingRef(candidate.externalRef);
    try {
      const updated = await updateWork(work.id, {
        title: candidate.title,
        aliases: mergeCandidateAliases(candidate),
        totalEpisodes: candidate.totalEpisodes,
        externalRef: candidate.externalRef,
        ...(syncCategory ? { category: candidate.category } : {}),
        ...(syncArtwork
          ? { coverUrl: candidate.coverUrl, posterUrl: candidate.posterUrl }
          : {}),
      });
      onUpdated(updated, previousTitle);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 409) {
        toast.error("该外部数据源已被库中另一部作品绑定，无法重复关联");
      } else {
        toast.error(extractErrorMessage(err));
      }
    } finally {
      setRebindingRef(null);
    }
  };

  const isBusy = Boolean(rebindingRef);

  return (
    <AdminModal
      open={Boolean(work)}
      onClose={isBusy ? () => {} : onClose}
      title={work ? `作品信息换源 · 《${work.title}》` : "作品信息换源"}
      subtitle="切换元数据来源，完整保留已关联直播场次、集数进度与追更状态。"
      size="lg"
      footer={
        <Button variant="outline" disabled={isBusy} onClick={onClose}>
          关闭
        </Button>
      }
    >
      {work ? (
        <div className="space-y-4">
          <div className="rounded-control border border-line bg-surface-muted px-3.5 py-2.5 flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-sm font-medium text-ink truncate">
              {work.title}
            </span>
            <Badge>{getWorkCategoryLabel(work.category)}</Badge>
            <span className="text-xs font-mono text-ink-muted">
              {formatExternalSourceLabel(work.externalRef)}
            </span>
            {work.totalEpisodes !== null ? (
              <span className="text-xs font-mono tabular-nums text-ink-muted">
                · 共 {work.totalEpisodes} 集
              </span>
            ) : null}
          </div>

          <div className="space-y-2.5">
            <form onSubmit={handleSearchSubmit} className="space-y-1.5" noValidate>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="sm:w-36 shrink-0">
                  <Select
                    value={categoryFilter}
                    disabled={searching || isBusy}
                    onValueChange={(val) =>
                      setCategoryFilter(val as WorkCategory | "all")
                    }
                  >
                    <SelectTrigger aria-label="按分类检索候选源">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部分类</SelectItem>
                      {WORK_CATEGORIES.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {getWorkCategoryLabel(cat)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="relative flex-1 min-w-0">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    aria-label="搜索外部作品源"
                    aria-invalid={Boolean(queryError)}
                    value={query}
                    disabled={isBusy}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      if (queryError) setQueryError(null);
                    }}
                    placeholder="输入中文名、英文名或日文原名重搜..."
                    className="pl-9"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={searching || isBusy || !query.trim()}
                  className="shrink-0"
                >
                  {searching ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  检索候选源
                </Button>
              </div>
              {queryError ? (
                <p className="text-xs text-status-danger">{queryError}</p>
              ) : null}
            </form>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-secondary">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <Switch
                  checked={syncArtwork}
                  disabled={isBusy}
                  onCheckedChange={setSyncArtwork}
                />
                <span>同时替换当前横图与竖图</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <Switch
                  checked={syncCategory}
                  disabled={isBusy}
                  onCheckedChange={setSyncCategory}
                />
                <span>同时采用新源的分类</span>
              </label>
            </div>
          </div>

          {/* 三维本地瞬时筛选 */}
          {!searching && results.length > 0 ? (
            <div className="rounded-control border border-line bg-surface-muted p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-ink-muted shrink-0">分类：</span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setCategoryFilter("all")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                    categoryFilter === "all"
                      ? "border-line-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-secondary hover:text-ink",
                  )}
                >
                  <span>全部</span>
                  <span className="font-mono tabular-nums opacity-75">
                    {results.length}
                  </span>
                </button>
                {categoryChips.map(({ category, count }) => (
                  <button
                    key={category}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setCategoryFilter(category)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                      categoryFilter === category
                        ? "border-line-accent bg-accent-soft text-accent"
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-ink-muted shrink-0">来源：</span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setProviderFilter("all")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                      providerFilter === "all"
                        ? "border-line-accent bg-accent-soft text-accent"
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
                      disabled={isBusy}
                      onClick={() => setProviderFilter(provider)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-pill border px-2.5 py-0.5 text-xs font-medium cursor-pointer transition-colors",
                        providerFilter === provider
                          ? "border-line-accent bg-accent-soft text-accent"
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
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-ink-secondary">
                    <Checkbox
                      checked={onlyWithEpisodes}
                      disabled={isBusy}
                      onCheckedChange={(checked) =>
                        setOnlyWithEpisodes(checked === true)
                      }
                    />
                    <span>仅看含集数</span>
                  </label>

                  {hasActiveLocalFilter ? (
                    <Button
                      variant="link"
                      size="sm"
                      disabled={isBusy}
                      onClick={resetLocalFilters}
                      className="text-xs"
                    >
                      清空筛选
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {!tmdbConfigured && hasSearched ? (
            <p className="text-xs text-status-warn">
              当前未配置 TMDB Token，已自动使用 Bangumi 与 Steam 检索候选源。
            </p>
          ) : null}

          {warnings.length > 0 ? (
            <div className="space-y-0.5 text-xs text-status-warn">
              {warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          ) : null}

          {/* 候选源列表 */}
          <div className="min-h-[200px] max-h-[44vh] overflow-y-auto pr-1 space-y-2">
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
            ) : hasSearched && results.length === 0 ? (
              <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-ink">未检索到匹配候选源</p>
                <p className="text-xs text-ink-muted">
                  可尝试输入日文/英文原名或切换分类后重新检索。
                </p>
              </div>
            ) : results.length > 0 && filteredResults.length === 0 ? (
              <div className="rounded-control border border-line bg-surface-muted/60 p-8 text-center space-y-3">
                <p className="text-sm font-medium text-ink">
                  当前本地筛选条件下暂无匹配结果
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={resetLocalFilters}
                  >
                    清空本地筛选
                  </Button>
                  {lastFetchedCategory === "all" && categoryFilter !== "all" ? (
                    <Button
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void runLookup(query, categoryFilter)}
                    >
                      按「{getWorkCategoryLabel(categoryFilter)}」深搜外部源
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              filteredResults.map((item) => {
                const isCurrent = item.existingWorkId === work.id;
                const isOccupiedByOther = Boolean(
                  item.existingWorkId && item.existingWorkId !== work.id,
                );
                const isApplying = rebindingRef === item.externalRef;

                return (
                  <div
                    key={item.externalRef}
                    className={cn(
                      "rounded-control border p-3 flex flex-col gap-3 sm:flex-row sm:items-start",
                      isCurrent
                        ? "border-accent bg-accent-soft/30"
                        : isOccupiedByOther
                          ? "border-line bg-surface-muted/50 opacity-60"
                          : "border-line bg-surface",
                    )}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <WorkPosterThumb
                        coverUrl={item.coverUrl}
                        posterUrl={item.posterUrl}
                        title={item.title}
                        categoryLabel={getWorkCategoryLabel(item.category)}
                        size="sm"
                      />

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="text-sm font-medium text-ink truncate max-w-full">
                            {item.title}
                          </span>
                          <Badge>{getWorkCategoryLabel(item.category)}</Badge>
                          <Badge variant="outline">
                            {WORK_LOOKUP_PROVIDER_LABEL[item.provider]}
                          </Badge>
                          {item.mergedProviders && item.mergedProviders.length > 1 ? (
                            <span className="text-xs text-ink-muted">
                              合并 {item.mergedProviders.map((p) => WORK_LOOKUP_PROVIDER_LABEL[p]).join(" + ")}
                            </span>
                          ) : null}
                        </div>

                        {item.originalTitle &&
                        item.originalTitle !== item.title ? (
                          <p className="text-xs text-ink-secondary truncate">
                            {item.originalTitle}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-muted tabular-nums">
                          {item.releaseDate ? (
                            <span>发行 {item.releaseDate}</span>
                          ) : null}
                          {item.totalEpisodes !== null ? (
                            <span>共 {item.totalEpisodes} 集</span>
                          ) : null}
                          <span>
                            {getArtworkLabel(item.coverUrl, item.posterUrl)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center justify-end gap-2 sm:pt-0.5">
                      {isCurrent ? (
                        <>
                          <Badge variant="success">当前使用</Badge>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void handleRebind(item)}
                          >
                            {isApplying ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            ) : null}
                            刷新此源
                          </Button>
                        </>
                      ) : isOccupiedByOther ? (
                        <Badge>已被占用</Badge>
                      ) : (
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleRebind(item)}
                        >
                          {isApplying ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : null}
                          切换到此源
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </AdminModal>
  );
}
