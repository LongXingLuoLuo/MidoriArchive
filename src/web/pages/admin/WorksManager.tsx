import { useCallback, useEffect, useState, type FormEvent } from "react";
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
  WORK_STATUS_BADGE,
  computeEpisodePercent,
  extractErrorMessage,
  getWorkCategoryLabel,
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

export function WorksManager() {
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "">("");
  const [statusFilter, setStatusFilter] = useState<WorkStatus | "">("");
  const [onlyActiveVideo, setOnlyActiveVideo] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [works, setWorks] = useState<WorkDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 卡片内联集数草稿值
  const [episodeDrafts, setEpisodeDrafts] = useState<Record<string, string>>(
    {},
  );
  const [episodeBusyId, setEpisodeBusyId] = useState<string | null>(null);

  // 「+ 新建作品」逛目录批量勾选弹窗
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingWorks, setCreatingWorks] = useState(false);
  const [createModalError, setCreateModalError] = useState<string | null>(null);

  // 外部托管作品：「改分类」轻量弹窗
  const [reclassifyingWork, setReclassifyingWork] = useState<WorkDto | null>(
    null,
  );
  const [reclassifyCategory, setReclassifyCategory] =
    useState<WorkCategory>("anime");
  const [reclassifyStatus, setReclassifyStatus] =
    useState<WorkStatus>("in_progress");
  const [savingReclassify, setSavingReclassify] = useState(false);
  const [reclassifyError, setReclassifyError] = useState<string | null>(null);

  // 手动录入冷门作品：完整「编辑」弹窗
  const [editingManualWork, setEditingManualWork] = useState<WorkDto | null>(
    null,
  );
  const [manualEditForm, setManualEditForm] =
    useState<ManualEditFormState | null>(null);
  const [savingManualEdit, setSavingManualEdit] = useState(false);
  const [manualEditError, setManualEditError] = useState<string | null>(null);

  // 独立「换图」与「换源」弹窗状态
  const [artworkWork, setArtworkWork] = useState<WorkDto | null>(null);
  const [rebindWork, setRebindWork] = useState<WorkDto | null>(null);

  // 卡片内直接切状态 & 删除状态
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadWorks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listWorks({
        category: categoryFilter,
        status: statusFilter,
        q: appliedQuery,
        hasActiveVideo: onlyActiveVideo,
      });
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
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, statusFilter, appliedQuery, onlyActiveVideo]);

  useEffect(() => {
    void loadWorks();
  }, [loadWorks]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setCategoryFilter("");
    setStatusFilter("");
    setOnlyActiveVideo(false);
    setSearchInput("");
    setAppliedQuery("");
  };

  // ==================== 卡片内直接切换进度状态 ====================
  const handleInlineStatusChange = async (
    work: WorkDto,
    nextStatus: WorkStatus,
  ) => {
    if (work.status === nextStatus) return;
    const prevStatus = work.status;
    setStatusBusyId(work.id);
    setError(null);
    setNotice(null);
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
      setNotice(
        `已将《${work.title}》状态更新为「${siteConfig.workStatuses[nextStatus].label}」。`,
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
      setError(extractErrorMessage(err));
    } finally {
      setStatusBusyId(null);
    }
  };

  // ==================== 卡片内直接微调当前集数 ====================
  const commitCurrentEpisode = async (
    work: WorkDto,
    nextValue: number | null,
  ) => {
    if (work.currentEpisode === nextValue) return;
    setEpisodeBusyId(work.id);
    setError(null);
    setNotice(null);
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
      setNotice(
        nextValue === null
          ? `已清空《${work.title}》的当前已看集数。`
          : `已将《${work.title}》当前进度更新为已看 ${nextValue} 集。`,
      );
    } catch (err) {
      setEpisodeDrafts((prev) => ({
        ...prev,
        [work.id]:
          work.currentEpisode !== null ? String(work.currentEpisode) : "",
      }));
      setError(extractErrorMessage(err));
    } finally {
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
      setError("当前已看集数需为大于等于 0 的整数，或留空");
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

  // ==================== 逛目录批量入库 / 手动兜底创建 ====================
  const openCreateModal = () => {
    setCreateModalError(null);
    setCreateModalOpen(true);
  };

  const closeCreateModal = () => {
    if (creatingWorks) return;
    setCreateModalOpen(false);
    setCreateModalError(null);
  };

  const handleBatchCreateSelection = async (
    selection: WorkLookupPickerSelection,
  ) => {
    if (selection.newItems.length === 0) {
      setCreateModalError("当前勾选项均已在作品库中");
      return;
    }
    setCreatingWorks(true);
    setCreateModalError(null);
    setNotice(null);
    try {
      const res = await batchCreateWorks(selection.newItems);
      const parts: string[] = [];
      if (res.created.length > 0) {
        parts.push(`新增 ${res.created.length} 部作品`);
      }
      if (res.existing.length > 0) {
        parts.push(`跳过 ${res.existing.length} 部已在库作品`);
      }
      setNotice(
        parts.length > 0 ? `批量入库完成：${parts.join("，")}。` : "已同步作品库。",
      );
      setCreateModalOpen(false);
      await loadWorks();
    } catch (err) {
      setCreateModalError(extractErrorMessage(err));
    } finally {
      setCreatingWorks(false);
    }
  };

  const handleManualCreate = async (input: CreateWorkInput) => {
    setCreatingWorks(true);
    setCreateModalError(null);
    setNotice(null);
    try {
      const created = await createWork(input);
      setNotice(`已手动创建作品档案「${created.title}」。`);
      setCreateModalOpen(false);
      await loadWorks();
    } catch (err) {
      setCreateModalError(extractErrorMessage(err));
    } finally {
      setCreatingWorks(false);
    }
  };

  // ==================== 托管作品：轻量「改分类」 ====================
  const openReclassifyModal = (work: WorkDto) => {
    setReclassifyingWork(work);
    setReclassifyCategory(work.category);
    setReclassifyStatus(work.status);
    setReclassifyError(null);
  };

  const closeReclassifyModal = () => {
    if (savingReclassify) return;
    setReclassifyingWork(null);
    setReclassifyError(null);
  };

  const handleReclassifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reclassifyingWork) return;
    setSavingReclassify(true);
    setReclassifyError(null);
    setNotice(null);
    try {
      const updated = await updateWork(reclassifyingWork.id, {
        category: reclassifyCategory,
        status: reclassifyStatus,
      });
      setNotice(
        `已更新《${updated.title}》分类为「${getWorkCategoryLabel(updated.category)}」。`,
      );
      setReclassifyingWork(null);
      await loadWorks();
    } catch (err) {
      setReclassifyError(extractErrorMessage(err));
    } finally {
      setSavingReclassify(false);
    }
  };

  // ==================== 手动录入冷门作品：完整「编辑」 ====================
  const openManualEditModal = (work: WorkDto) => {
    setEditingManualWork(work);
    setManualEditForm(workToManualEditForm(work));
    setManualEditError(null);
  };

  const closeManualEditModal = () => {
    if (savingManualEdit) return;
    setEditingManualWork(null);
    setManualEditForm(null);
    setManualEditError(null);
  };

  const handleManualEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingManualWork || !manualEditForm) return;
    const trimmedTitle = manualEditForm.title.trim();
    if (!trimmedTitle) {
      setManualEditError("请填写作品名称");
      return;
    }

    let currentEpisodeNum: number | null = null;
    const trimmedCur = manualEditForm.currentEpisode.trim();
    if (trimmedCur) {
      const parsed = Number(trimmedCur);
      if (!Number.isSafeInteger(parsed) || parsed < 0) {
        setManualEditError("已看集数需为大于等于 0 的整数，或留空");
        return;
      }
      currentEpisodeNum = parsed;
    }

    let totalEpisodesNum: number | null = null;
    const trimmedEp = manualEditForm.totalEpisodes.trim();
    if (trimmedEp) {
      const parsed = Number(trimmedEp);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        setManualEditError("总集数需为正整数，或留空");
        return;
      }
      totalEpisodesNum = parsed;
    }

    const trimmedCover = manualEditForm.coverUrl.trim();
    if (
      trimmedCover &&
      !/^https?:\/\//i.test(trimmedCover) &&
      !trimmedCover.startsWith("/")
    ) {
      setManualEditError("横图封面 URL 需为 http(s) 链接或站内相对路径");
      return;
    }

    const trimmedPoster = manualEditForm.posterUrl.trim();
    if (
      trimmedPoster &&
      !/^https?:\/\//i.test(trimmedPoster) &&
      !trimmedPoster.startsWith("/")
    ) {
      setManualEditError("竖版海报 URL 需为 http(s) 链接或站内相对路径");
      return;
    }

    setSavingManualEdit(true);
    setManualEditError(null);
    setNotice(null);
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
      setNotice(`已更新作品档案「${updated.title}」。`);
      setEditingManualWork(null);
      setManualEditForm(null);
      await loadWorks();
    } catch (err) {
      setManualEditError(extractErrorMessage(err));
    } finally {
      setSavingManualEdit(false);
    }
  };

  const handleDelete = async (work: WorkDto) => {
    setDeletingId(work.id);
    setError(null);
    setNotice(null);
    try {
      await deleteWork(work.id);
      setConfirmDeleteId(null);
      if (editingManualWork?.id === work.id) closeManualEditModal();
      if (reclassifyingWork?.id === work.id) closeReclassifyModal();
      if (artworkWork?.id === work.id) setArtworkWork(null);
      if (rebindWork?.id === work.id) setRebindWork(null);
      setNotice(`已删除作品档案「${work.title}」。`);
      setWorks((prev) => prev.filter((item) => item.id !== work.id));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const hasFilters = Boolean(
    categoryFilter ||
      statusFilter ||
      onlyActiveVideo ||
      appliedQuery ||
      searchInput,
  );

  return (
    <div className="space-y-6">
      {/* 筛选与新建顶栏 */}
      <section className="ui-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="按作品分类筛选"
              className="inline-flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface-muted p-1"
            >
              <button
                type="button"
                onClick={() => setCategoryFilter("")}
                className={[
                  "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                  categoryFilter === ""
                    ? "bg-surface text-ink font-medium shadow-card"
                    : "text-ink-secondary hover:text-ink",
                ].join(" ")}
              >
                全部分类
              </button>
              {WORK_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={[
                      "px-2.5 py-1 text-xs rounded-control cursor-pointer transition-colors ui-focus-ring",
                      active
                        ? "bg-surface text-ink font-medium shadow-card"
                        : "text-ink-secondary hover:text-ink",
                    ].join(" ")}
                  >
                    {getWorkCategoryLabel(cat)}
                  </button>
                );
              })}
            </div>

            <div className="w-36">
              <label htmlFor="work-status-filter" className="sr-only">
                按进度状态筛选
              </label>
              <select
                id="work-status-filter"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as WorkStatus | "")
                }
                className="ui-select py-1.5 text-xs"
              >
                <option value="">全部状态</option>
                {WORK_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {siteConfig.workStatuses[st].label}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer select-none px-1">
              <input
                type="checkbox"
                checked={onlyActiveVideo}
                onChange={(e) => setOnlyActiveVideo(e.target.checked)}
                className="ui-checkbox"
              />
              <span>仅看有可用录播</span>
            </label>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="ui-btn-primary shrink-0"
          >
            + 新建作品
          </button>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex-1">
            <label htmlFor="work-search" className="sr-only">
              搜索作品关键词
            </label>
            <input
              id="work-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索作品名称、别称或 Slug..."
              className="ui-input"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="submit" className="ui-btn-secondary">
              搜索
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="ui-btn-ghost"
              >
                重置
              </button>
            )}
          </div>
        </form>
      </section>

      {notice && (
        <div
          role="status"
          className="ui-alert-ok flex items-center justify-between gap-2"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            关闭
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="ui-alert-danger flex items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadWorks()}
            className="ui-btn-secondary ui-btn-sm shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* 作品列表 */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted px-1">
          <span>
            {loading ? "正在加载作品档案..." : `共 ${works.length} 部作品档案`}
          </span>
          <span>卡片内可直接切换追更状态与微调已看集数，支持多源换图与换源</span>
        </div>

        {loading ? (
          <div className="ui-card p-8 text-center text-sm text-ink-muted">
            正在读取作品数据...
          </div>
        ) : works.length === 0 ? (
          <div className="ui-card p-8 sm:p-10 text-center space-y-3">
            <p className="text-base font-medium text-ink">
              暂无符合条件的作品档案
            </p>
            <p className="text-xs sm:text-sm text-ink-muted">
              {hasFilters
                ? "你可以清空当前筛选条件，或新建作品。"
                : "点击上方「+ 新建作品」，直接检索 Bangumi / TMDB / Steam 目录批量勾选入库。"}
            </p>
            <div className="pt-1 flex justify-center gap-2.5">
              {hasFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="ui-btn-secondary"
                >
                  清空筛选
                </button>
              )}
              <button
                type="button"
                onClick={openCreateModal}
                className="ui-btn-primary"
              >
                + 新建作品
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {works.map((work) => {
              const isDeleting = deletingId === work.id;
              const isConfirming = confirmDeleteId === work.id;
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
              const epChanged =
                draftEp.trim() !==
                (work.currentEpisode !== null
                  ? String(work.currentEpisode)
                  : "");

              return (
                <article
                  key={work.id}
                  className="ui-card overflow-hidden flex flex-col justify-between"
                >
                  {/* 上半部：全宽 16:9 横版封面 + 分类/状态浮标 */}
                  <div className="relative border-b border-line">
                    <WorkPosterThumb
                      coverUrl={work.coverUrl}
                      posterUrl={work.posterUrl}
                      title={work.title}
                      categoryLabel={getWorkCategoryLabel(work.category)}
                      size="fluid"
                      framed={false}
                    />
                    <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 z-20">
                      <span className="ui-badge ui-badge-accent ui-poster-overlay">
                        {getWorkCategoryLabel(work.category)}
                      </span>
                    </div>
                    <div className="absolute top-2.5 right-2.5 flex flex-wrap items-center gap-1.5 z-20">
                      <span
                        className={`${WORK_STATUS_BADGE[work.status]} ui-poster-overlay`}
                      >
                        {siteConfig.workStatuses[work.status].label}
                      </span>
                    </div>
                  </div>

                  {/* 中间区：标题、场次统计、进度条与内联集数微调 */}
                  <div className="p-4 flex-1 flex flex-col gap-3 min-w-0">
                    <div className="space-y-1.5 min-w-0">
                      <h3 className="text-base font-semibold text-ink break-words line-clamp-2 leading-snug">
                        {work.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="ui-badge font-mono">
                          关联 {work.streamCount} 场
                        </span>
                        <span
                          className={
                            work.activeVideoStreamCount > 0
                              ? "ui-badge ui-badge-ok font-mono"
                              : "ui-badge font-mono"
                          }
                        >
                          可用录播 {work.activeVideoStreamCount} 场
                        </span>
                      </div>
                    </div>

                    {work.aliases.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {work.aliases.slice(0, 3).map((alias) => (
                          <span
                            key={alias}
                            className="text-[11px] px-2 py-0.5 rounded-pill border border-line bg-surface-muted text-ink-secondary max-w-full truncate"
                          >
                            {alias}
                          </span>
                        ))}
                        {work.aliases.length > 3 && (
                          <span className="text-[11px] text-ink-muted px-1">
                            +{work.aliases.length - 3}
                          </span>
                        )}
                      </div>
                    )}

                    {/* 集数进度条 + 内联当前集数微调 */}
                    <div className="mt-auto pt-2 border-t border-line space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-medium text-ink">
                          {work.currentEpisode !== null &&
                          work.totalEpisodes !== null
                            ? `已看 ${work.currentEpisode} / ${work.totalEpisodes} 集`
                            : work.currentEpisode !== null
                              ? `已看 ${work.currentEpisode} 集`
                              : work.totalEpisodes !== null
                                ? `已看 0 / ${work.totalEpisodes} 集`
                                : "未记录集数"}
                        </span>
                        {percent !== null && (
                          <span className="font-mono text-ink-muted">
                            {percent}%
                          </span>
                        )}
                      </div>

                      {percent !== null && (
                        <div
                          className="ui-progress-track"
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
                      )}

                      <div className="flex items-center justify-between gap-1.5">
                        <label
                          htmlFor={`work-ep-inline-${work.id}`}
                          className="text-xs text-ink-muted shrink-0"
                        >
                          已看集数
                        </label>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={
                              isEpisodeBusy ||
                              isDeleting ||
                              (work.currentEpisode ?? 0) <= 0
                            }
                            onClick={() => void handleStepEpisode(work, -1)}
                            aria-label={`减少《${work.title}》已看集数`}
                            className="ui-btn-secondary ui-btn-sm px-2"
                          >
                            -
                          </button>
                          <input
                            id={`work-ep-inline-${work.id}`}
                            type="number"
                            min={0}
                            step={1}
                            placeholder="—"
                            value={draftEp}
                            disabled={isEpisodeBusy || isDeleting}
                            onChange={(e) =>
                              setEpisodeDrafts((prev) => ({
                                ...prev,
                                [work.id]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleSaveInlineEpisode(work);
                              }
                            }}
                            className="ui-input py-1 px-2 w-16 text-center text-xs font-mono"
                          />
                          <button
                            type="button"
                            disabled={isEpisodeBusy || isDeleting}
                            onClick={() => void handleStepEpisode(work, 1)}
                            aria-label={`增加《${work.title}》已看集数`}
                            className="ui-btn-secondary ui-btn-sm px-2"
                          >
                            +
                          </button>
                          {epChanged && (
                            <button
                              type="button"
                              disabled={isEpisodeBusy || isDeleting}
                              onClick={() => void handleSaveInlineEpisode(work)}
                              className="ui-btn-primary ui-btn-sm"
                            >
                              {isEpisodeBusy ? "..." : "存"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 底部栏：卡片内直接切状态 + 换源/换图/改分类/删除 */}
                  <div className="px-4 py-3 border-t border-line flex flex-wrap items-center justify-between gap-2 bg-surface-muted/40">
                    <div className="inline-flex items-center gap-1.5">
                      <label
                        htmlFor={`work-status-inline-${work.id}`}
                        className="text-xs text-ink-muted"
                      >
                        状态：
                      </label>
                      <select
                        id={`work-status-inline-${work.id}`}
                        aria-label={`切换《${work.title}》追更状态`}
                        value={work.status}
                        disabled={isStatusBusy || isDeleting}
                        onChange={(e) =>
                          void handleInlineStatusChange(
                            work,
                            e.target.value as WorkStatus,
                          )
                        }
                        className="ui-select-compact"
                      >
                        {WORK_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {siteConfig.workStatuses[st].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setRebindWork(work)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        换源
                      </button>

                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setArtworkWork(work)}
                        className="ui-btn-secondary ui-btn-sm"
                      >
                        换图
                      </button>

                      {isManaged ? (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => openReclassifyModal(work)}
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          改分类
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => openManualEditModal(work)}
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          编辑
                        </button>
                      )}

                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDelete(work)}
                            className="ui-btn-danger ui-btn-sm"
                          >
                            {isDeleting ? "删除中..." : "确认删除"}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="ui-btn-ghost ui-btn-sm"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(work.id)}
                          className="ui-btn-ghost ui-btn-sm text-status-danger"
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ==================== 弹窗 1：逛目录批量新建作品 ==================== */}
      <AdminModal
        open={createModalOpen}
        onClose={closeCreateModal}
        title="从作品目录批量建档"
        subtitle="搜索 Bangumi / TMDB / Steam 目录直接勾选多部作品，一键批量加入作品库。"
        size="lg"
      >
        <WorkLookupPicker
          mode="works"
          submitting={creatingWorks}
          submitError={createModalError}
          onConfirmSelection={handleBatchCreateSelection}
          onManualCreate={handleManualCreate}
          onCancel={closeCreateModal}
        />
      </AdminModal>

      {/* ==================== 弹窗 2：托管作品轻量「改分类」 ==================== */}
      <AdminModal
        open={Boolean(reclassifyingWork)}
        onClose={closeReclassifyModal}
        title="微调作品分类与状态"
        subtitle="该作品元数据由外部作品库托管，可快速调整 5 类分类与追更状态。"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeReclassifyModal}
              disabled={savingReclassify}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="reclassify-work-form"
              disabled={savingReclassify}
              className="ui-btn-primary"
            >
              {savingReclassify ? "保存中..." : "保存调整"}
            </button>
          </>
        }
      >
        {reclassifyingWork && (
          <form
            id="reclassify-work-form"
            onSubmit={handleReclassifySubmit}
            className="space-y-4"
          >
            {reclassifyError && (
              <div role="alert" className="ui-alert-danger">
                {reclassifyError}
              </div>
            )}

            <div className="ui-panel p-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <WorkPosterThumb
                  orientation="landscape"
                  coverUrl={reclassifyingWork.coverUrl}
                  posterUrl={null}
                  title={reclassifyingWork.title}
                  categoryLabel="未设横图"
                  size="md"
                />
                <WorkPosterThumb
                  orientation="portrait"
                  posterUrl={reclassifyingWork.posterUrl}
                  coverUrl={null}
                  title={reclassifyingWork.title}
                  categoryLabel="未设竖图"
                  size="sm"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-ink break-words leading-snug">
                  {reclassifyingWork.title}
                </p>
                {reclassifyingWork.aliases.length > 0 && (
                  <p className="text-[11px] text-ink-muted line-clamp-2">
                    别称：{reclassifyingWork.aliases.join(" / ")}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-ink-muted">
                  {reclassifyingWork.totalEpisodes !== null && (
                    <span>共 {reclassifyingWork.totalEpisodes} 集</span>
                  )}
                  {reclassifyingWork.externalRef && (
                    <span>{reclassifyingWork.externalRef}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="reclassify-cat" className="ui-label">
                  作品分类
                </label>
                <select
                  id="reclassify-cat"
                  value={reclassifyCategory}
                  onChange={(e) =>
                    setReclassifyCategory(e.target.value as WorkCategory)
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

              <div>
                <label htmlFor="reclassify-status" className="ui-label">
                  追更状态
                </label>
                <select
                  id="reclassify-status"
                  value={reclassifyStatus}
                  onChange={(e) =>
                    setReclassifyStatus(e.target.value as WorkStatus)
                  }
                  className="ui-select"
                >
                  {WORK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {siteConfig.workStatuses[st].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </form>
        )}
      </AdminModal>

      {/* ==================== 弹窗 3：手动录入冷门作品完整「编辑」 ==================== */}
      <AdminModal
        open={Boolean(editingManualWork && manualEditForm)}
        onClose={closeManualEditModal}
        title="编辑手动录入作品"
        subtitle="该条目为手动录入的冷门作品，可自由修改基础元数据与集数进度。"
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={closeManualEditModal}
              disabled={savingManualEdit}
              className="ui-btn-ghost"
            >
              取消
            </button>
            <button
              type="submit"
              form="manual-edit-work-form"
              disabled={savingManualEdit}
              className="ui-btn-primary"
            >
              {savingManualEdit ? "保存中..." : "保存修改"}
            </button>
          </>
        }
      >
        {manualEditForm && (
          <form
            id="manual-edit-work-form"
            onSubmit={handleManualEditSubmit}
            className="space-y-4"
          >
            {manualEditError && (
              <div role="alert" className="ui-alert-danger">
                {manualEditError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-6">
                <label htmlFor="edit-manual-title" className="ui-label">
                  作品名称 *
                </label>
                <input
                  id="edit-manual-title"
                  type="text"
                  required
                  value={manualEditForm.title}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, title: e.target.value } : prev,
                    )
                  }
                  className="ui-input"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="edit-manual-cat" className="ui-label">
                  作品分类 *
                </label>
                <select
                  id="edit-manual-cat"
                  value={manualEditForm.category}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev
                        ? { ...prev, category: e.target.value as WorkCategory }
                        : prev,
                    )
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
                <label htmlFor="edit-manual-status" className="ui-label">
                  追更状态
                </label>
                <select
                  id="edit-manual-status"
                  value={manualEditForm.status}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev
                        ? { ...prev, status: e.target.value as WorkStatus }
                        : prev,
                    )
                  }
                  className="ui-select"
                >
                  {WORK_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {siteConfig.workStatuses[st].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="edit-manual-cur" className="ui-label">
                  已看集数
                </label>
                <input
                  id="edit-manual-cur"
                  type="number"
                  min={0}
                  step={1}
                  value={manualEditForm.currentEpisode}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev
                        ? { ...prev, currentEpisode: e.target.value }
                        : prev,
                    )
                  }
                  className="ui-input font-mono"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="edit-manual-ep" className="ui-label">
                  总集数（选填）
                </label>
                <input
                  id="edit-manual-ep"
                  type="number"
                  min={1}
                  step={1}
                  value={manualEditForm.totalEpisodes}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, totalEpisodes: e.target.value } : prev,
                    )
                  }
                  className="ui-input font-mono"
                />
              </div>

              <div className="sm:col-span-6">
                <label htmlFor="edit-manual-aliases" className="ui-label">
                  别称 / 原名（逗号分隔）
                </label>
                <input
                  id="edit-manual-aliases"
                  type="text"
                  value={manualEditForm.aliasesText}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev ? { ...prev, aliasesText: e.target.value } : prev,
                    )
                  }
                  className="ui-input"
                />
              </div>
            </div>

            <div className="ui-panel p-3.5 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <WorkPosterThumb
                  orientation="landscape"
                  coverUrl={manualEditForm.coverUrl}
                  posterUrl={null}
                  title={manualEditForm.title}
                  categoryLabel="16:9 横图"
                  size="md"
                />
                <div className="flex-1 min-w-0">
                  <label htmlFor="edit-manual-cover" className="ui-label">
                    横版封面 URL（16:9，选填）
                  </label>
                  <input
                    id="edit-manual-cover"
                    type="url"
                    placeholder="https://..."
                    value={manualEditForm.coverUrl}
                    onChange={(e) =>
                      setManualEditForm((prev) =>
                        prev ? { ...prev, coverUrl: e.target.value } : prev,
                      )
                    }
                    className="ui-input font-mono text-xs"
                  />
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
                <div className="flex-1 min-w-0">
                  <label htmlFor="edit-manual-poster" className="ui-label">
                    竖版海报 URL（2:3，选填）
                  </label>
                  <input
                    id="edit-manual-poster"
                    type="url"
                    placeholder="https://..."
                    value={manualEditForm.posterUrl}
                    onChange={(e) =>
                      setManualEditForm((prev) =>
                        prev ? { ...prev, posterUrl: e.target.value } : prev,
                      )
                    }
                    className="ui-input font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          </form>
        )}
      </AdminModal>

      {/* ==================== 弹窗 4：独立「换图」双图选择器 ==================== */}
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

      {/* ==================== 弹窗 5：独立「换源」数据源重绑 ==================== */}
      <WorkRebindSourceModal
        work={rebindWork}
        onClose={() => setRebindWork(null)}
        onUpdated={(updated, previousTitle) => {
          setWorks((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item)),
          );
          setRebindWork(null);
          setNotice(
            previousTitle !== updated.title
              ? `已将《${previousTitle}》换源并更新为《${updated.title}》。`
              : `已为《${updated.title}》完成数据源换源。`,
          );
        }}
      />
    </div>
  );
}
