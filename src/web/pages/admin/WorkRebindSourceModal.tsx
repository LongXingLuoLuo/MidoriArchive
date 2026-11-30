import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  extractErrorMessage,
  getWorkCategoryLabel,
} from "@/web/pages/admin/adminUtils";

const PROVIDER_ORDER: readonly WorkLookupProvider[] = [
  "bangumi",
  "tmdb",
  "steam",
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
  return ref;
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

function mergeCandidateAliases(candidate: WorkLookupCandidate): string[] {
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
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<WorkLookupCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [tmdbConfigured, setTmdbConfigured] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // 两个默认关闭的同步开关
  const [syncArtwork, setSyncArtwork] = useState(false);
  const [syncCategory, setSyncCategory] = useState(false);

  // 换源提交态
  const [rebindingRef, setRebindingRef] = useState<string | null>(null);
  const [rebindError, setRebindError] = useState<string | null>(null);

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

  const runLookup = useCallback(
    async (q: string, cat: WorkCategory | "all") => {
      const trimmed = q.trim();
      if (!trimmed) {
        setSearchError("请输入作品关键词再搜索");
        return;
      }
      setSearching(true);
      setSearchError(null);
      setRebindError(null);
      try {
        const res = await lookupExternalWorks({ q: trimmed, category: cat });
        setResults(res.items);
        setWarnings(res.warnings);
        setTmdbConfigured(res.tmdbConfigured);
        setLastFetchedCategory(cat);
        setProviderFilter("all");
        setHasSearched(true);
      } catch (err) {
        setSearchError(extractErrorMessage(err));
      } finally {
        setSearching(false);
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
    setResults([]);
    setWarnings([]);
    setTmdbConfigured(true);
    setSearchError(null);
    setRebindError(null);
    setHasSearched(false);
    setSyncArtwork(false);
    setSyncCategory(false);
    setRebindingRef(null);
    if (initialWorkTitle.trim()) {
      void runLookup(initialWorkTitle, "all");
    }
  }, [workId, initialWorkTitle, runLookup]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runLookup(query, categoryFilter);
  };

  const handleRebind = async (candidate: WorkLookupCandidate) => {
    if (!work || rebindingRef) return;
    const previousTitle = work.title;
    setRebindingRef(candidate.externalRef);
    setRebindError(null);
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
        setRebindError(
          "该外部数据源已被库中另一部作品绑定，无法重复关联。",
        );
      } else {
        setRebindError(extractErrorMessage(err));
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
      subtitle="将当前作品切换或绑定到更准确的外部权威数据源（Bangumi / Steam / TMDB）。"
      size="lg"
      footer={
        <button
          type="button"
          disabled={isBusy}
          onClick={onClose}
          className="ui-btn-secondary"
        >
          取消关闭
        </button>
      }
    >
      {work && (
        <div className="space-y-4">
          {/* 顶部当前源概览条 */}
          <div className="ui-panel p-3.5 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-ink break-words">
                {work.title}
              </span>
              <span className="ui-badge ui-badge-accent">
                {getWorkCategoryLabel(work.category)}
              </span>
              <span className="ui-badge font-mono">
                {formatExternalSourceLabel(work.externalRef)}
              </span>
              {work.totalEpisodes !== null && (
                <span className="ui-badge font-mono">
                  共 {work.totalEpisodes} 集
                </span>
              )}
            </div>
            <p className="text-xs text-ink-muted leading-relaxed">
              换源会替换为新数据源的标题、原名/别名与总集数，完整保留已关联的直播场次、时间轴节点与进度状态。
            </p>
          </div>

          {/* 搜索栏与同步选项 */}
          <div className="space-y-2.5">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <div className="sm:w-40 shrink-0">
                <label htmlFor="rebind-cat" className="sr-only">
                  按作品分类筛选
                </label>
                <select
                  id="rebind-cat"
                  value={categoryFilter}
                  disabled={searching || isBusy}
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
                <label htmlFor="rebind-query" className="sr-only">
                  搜索外部作品源
                </label>
                <input
                  id="rebind-query"
                  type="search"
                  value={query}
                  disabled={isBusy}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="输入中文名、英文名或日文原名重搜..."
                  className="ui-input"
                />
              </div>

              <button
                type="submit"
                disabled={searching || isBusy || !query.trim()}
                className="ui-btn-primary shrink-0"
              >
                {searching ? "检索中..." : "搜索候选源"}
              </button>
            </form>

            {/* 两个默认关闭的贴心开关 */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-0.5 text-xs text-ink-secondary">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncArtwork}
                  disabled={isBusy}
                  onChange={(e) => setSyncArtwork(e.target.checked)}
                  className="ui-checkbox"
                />
                <span>同时替换当前横图与竖图</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncCategory}
                  disabled={isBusy}
                  onChange={(e) => setSyncCategory(e.target.checked)}
                  className="ui-checkbox"
                />
                <span>同时采用新源的分类</span>
              </label>
            </div>
          </div>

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
                  disabled={isBusy}
                  onClick={() => setCategoryFilter("all")}
                  className="ui-chip-toggle"
                >
                  <span>全部分类</span>
                  <span className="font-mono opacity-75">
                    ({results.length})
                  </span>
                </button>
                {categoryChips.map(({ category, count }) => (
                  <button
                    key={category}
                    type="button"
                    data-active={categoryFilter === category}
                    disabled={isBusy}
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
                    disabled={isBusy}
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
                      disabled={isBusy}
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
                      disabled={isBusy}
                      onChange={(e) => setOnlyWithEpisodes(e.target.checked)}
                      className="ui-checkbox"
                    />
                    <span>仅看含集数</span>
                  </label>

                  {hasActiveLocalFilter && (
                    <button
                      type="button"
                      disabled={isBusy}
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
                  {results.length} 条），点击「搜索候选源」可按「
                  {getWorkCategoryLabel(categoryFilter)}」向外部源获取更多条目。
                </p>
              )}
            </div>
          )}

          {/* 告警与错误提示 */}
          {!tmdbConfigured && hasSearched && (
            <div className="ui-alert-warn text-xs">
              当前环境未配置 TMDB Token，已自动使用 Bangumi 与 Steam 检索候选源。
            </div>
          )}

          {warnings.length > 0 && (
            <div className="ui-alert-warn text-xs space-y-0.5">
              {warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          {(rebindError || searchError) && (
            <div role="alert" className="ui-alert-danger text-xs">
              {rebindError ?? searchError}
            </div>
          )}

          {/* 信息优先单列候选列表 */}
          <div className="min-h-[200px] max-h-[46vh] overflow-y-auto pr-1 space-y-2">
            {searching ? (
              <div className="ui-panel p-8 text-center text-sm text-ink-muted">
                正在检索 Bangumi / Steam / TMDB 候选源...
              </div>
            ) : hasSearched && results.length === 0 ? (
              <div className="ui-panel p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-ink">
                  未检索到匹配候选源
                </p>
                <p className="text-xs text-ink-muted">
                  可尝试输入日文/英文原名或切换分类后重新搜索。
                </p>
              </div>
            ) : results.length > 0 && filteredResults.length === 0 ? (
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
                    disabled={isBusy}
                    onClick={resetLocalFilters}
                    className="ui-btn-secondary ui-btn-sm"
                  >
                    清空本地筛选
                  </button>
                  {lastFetchedCategory === "all" && categoryFilter !== "all" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runLookup(query, categoryFilter)}
                      className="ui-btn-primary ui-btn-sm"
                    >
                      按「{getWorkCategoryLabel(categoryFilter)}」深搜外部源
                    </button>
                  )}
                </div>
              </div>
            ) : (
              filteredResults.map((item) => {
                const isCurrent = item.existingWorkId === work.id;
                const isOccupiedByOther = Boolean(
                  item.existingWorkId && item.existingWorkId !== work.id,
                );
                const isApplying = rebindingRef === item.externalRef;
                const artworkMeta = getArtworkStatusMeta(
                  item.coverUrl,
                  item.posterUrl,
                );

                return (
                  <div
                    key={item.externalRef}
                    data-selected={isCurrent}
                    data-disabled={isOccupiedByOther}
                    className="ui-source-selectable p-3 pl-3.5 flex flex-col gap-3 sm:flex-row sm:items-start"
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-ink break-words leading-snug">
                            {item.title}
                          </span>
                          <span className="ui-badge ui-badge-accent shrink-0">
                            {getWorkCategoryLabel(item.category)}
                          </span>
                          <span className="ui-badge shrink-0">
                            {WORK_LOOKUP_PROVIDER_LABEL[item.provider]}
                          </span>
                        </div>

                        {item.originalTitle &&
                          item.originalTitle !== item.title && (
                            <p className="text-xs text-ink-secondary break-words leading-snug">
                              {item.originalTitle}
                            </p>
                          )}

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
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center justify-end sm:pt-0.5">
                      {isCurrent ? (
                        <span className="ui-badge ui-badge-ok">当前使用</span>
                      ) : isOccupiedByOther ? (
                        <span className="ui-badge">已被其他作品占用</span>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRebind(item)}
                          className="ui-btn-primary ui-btn-sm"
                        >
                          {isApplying ? "切换中..." : "切换到此源"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </AdminModal>
  );
}
