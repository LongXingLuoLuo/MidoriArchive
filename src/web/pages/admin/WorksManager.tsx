import { useCallback, useEffect, useState, type FormEvent } from "react";
import { siteConfig } from "@/config/site.config";
import type {
  WorkCategory,
  WorkDto,
  WorkProgressStatus,
} from "@/shared/types";
import {
  batchCreateWorks,
  createWork,
  deleteWork,
  listWorks,
  updateWork,
  type CreateWorkInput,
} from "@/web/api/admin";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  WorkLookupPicker,
  type WorkLookupPickerSelection,
} from "@/web/pages/admin/WorkLookupPicker";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import {
  WORK_CATEGORIES,
  WORK_PROGRESS_BADGE,
  WORK_PROGRESS_STATUSES,
  computeEpisodePercent,
  extractErrorMessage,
  getWorkCategoryLabel,
  parseAliasesInput,
} from "@/web/pages/admin/adminUtils";

interface ManualEditFormState {
  title: string;
  category: WorkCategory;
  aliasesText: string;
  progressStatus: WorkProgressStatus;
  totalEpisodes: string;
  coverUrl: string;
}

function workToManualEditForm(work: WorkDto): ManualEditFormState {
  return {
    title: work.title,
    category: work.category,
    aliasesText: work.aliases.join("，"),
    progressStatus: work.progressStatus,
    totalEpisodes:
      work.totalEpisodes !== null ? String(work.totalEpisodes) : "",
    coverUrl: work.coverUrl ?? "",
  };
}

export function WorksManager() {
  const [categoryFilter, setCategoryFilter] = useState<WorkCategory | "">("");
  const [progressFilter, setProgressFilter] = useState<WorkProgressStatus | "">(
    "",
  );
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");

  const [works, setWorks] = useState<WorkDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 「+ 新建作品」逛目录批量勾选弹窗
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingWorks, setCreatingWorks] = useState(false);
  const [createModalError, setCreateModalError] = useState<string | null>(null);

  // 托管非游戏作品：「改分类」轻量弹窗
  const [reclassifyingWork, setReclassifyingWork] = useState<WorkDto | null>(
    null,
  );
  const [reclassifyCategory, setReclassifyCategory] =
    useState<WorkCategory>("anime");
  const [reclassifyStatus, setReclassifyStatus] =
    useState<WorkProgressStatus>("in_progress");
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
        progressStatus: progressFilter,
        q: appliedQuery,
      });
      setWorks(items);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, progressFilter, appliedQuery]);

  useEffect(() => {
    void loadWorks();
  }, [loadWorks]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleResetFilters = () => {
    setCategoryFilter("");
    setProgressFilter("");
    setSearchInput("");
    setAppliedQuery("");
  };

  // ==================== 卡片内直接切换进度状态 ====================
  const handleInlineStatusChange = async (
    work: WorkDto,
    nextStatus: WorkProgressStatus,
  ) => {
    if (work.progressStatus === nextStatus) return;
    const prevStatus = work.progressStatus;
    setStatusBusyId(work.id);
    setError(null);
    setNotice(null);
    // 乐观更新
    setWorks((prev) =>
      prev.map((item) =>
        item.id === work.id ? { ...item, progressStatus: nextStatus } : item,
      ),
    );
    try {
      const updated = await updateWork(work.id, { progressStatus: nextStatus });
      setWorks((prev) =>
        prev.map((item) => (item.id === work.id ? updated : item)),
      );
      setNotice(
        `已将《${work.title}》状态更新为「${siteConfig.workStatuses[nextStatus].label}」。`,
      );
      if (progressFilter && progressFilter !== nextStatus) {
        await loadWorks();
      }
    } catch (err) {
      // 回滚
      setWorks((prev) =>
        prev.map((item) =>
          item.id === work.id ? { ...item, progressStatus: prevStatus } : item,
        ),
      );
      setError(extractErrorMessage(err));
    } finally {
      setStatusBusyId(null);
    }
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
      setNotice(parts.length > 0 ? `批量入库完成：${parts.join("，")}。` : "已同步作品库。");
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

  // ==================== 托管非游戏作品：轻量「改分类」 ====================
  const openReclassifyModal = (work: WorkDto) => {
    setReclassifyingWork(work);
    setReclassifyCategory(work.category);
    setReclassifyStatus(work.progressStatus);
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
        progressStatus: reclassifyStatus,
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
      setManualEditError("封面 URL 需为 http(s) 链接或站内相对路径");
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
        progressStatus: manualEditForm.progressStatus,
        totalEpisodes: totalEpisodesNum,
        coverUrl: trimmedCover || null,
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
      if (editingManualWork?.id === work.id) {
        closeManualEditModal();
      }
      if (reclassifyingWork?.id === work.id) {
        closeReclassifyModal();
      }
      setNotice(`已删除作品档案「${work.title}」。`);
      setWorks((prev) => prev.filter((item) => item.id !== work.id));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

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

            <div className="w-40">
              <label htmlFor="work-progress-filter" className="sr-only">
                按进度状态筛选
              </label>
              <select
                id="work-progress-filter"
                value={progressFilter}
                onChange={(e) =>
                  setProgressFilter(e.target.value as WorkProgressStatus | "")
                }
                className="ui-select py-1.5 text-xs"
              >
                <option value="">全部进度状态</option>
                {WORK_PROGRESS_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {siteConfig.workStatuses[st].label}
                  </option>
                ))}
              </select>
            </div>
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
            {(categoryFilter || progressFilter || appliedQuery || searchInput) && (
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
          <span>卡片内可直接切换状态；外部托管作品元数据自动维护，免手动编辑</span>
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
              {categoryFilter || progressFilter || appliedQuery
                ? "你可以清空当前筛选条件，或新建作品。"
                : "点击上方「+ 新建作品」，直接逛 Bangumi / Steam / TMDB 目录批量勾选入库。"}
            </p>
            <div className="pt-1 flex justify-center gap-2.5">
              {(categoryFilter || progressFilter || appliedQuery) && (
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {works.map((work) => {
              const isDeleting = deletingId === work.id;
              const isConfirming = confirmDeleteId === work.id;
              const isStatusBusy = statusBusyId === work.id;
              const isManaged = work.externalRef !== null;
              const isManagedGame = isManaged && work.category === "game";
              const isManagedNonGame = isManaged && work.category !== "game";
              const percent = computeEpisodePercent(
                work.latestEpisode,
                work.totalEpisodes,
              );

              return (
                <article
                  key={work.id}
                  className="ui-card p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    <WorkPosterThumb
                      url={work.coverUrl}
                      title={work.title}
                      categoryLabel={getWorkCategoryLabel(work.category)}
                      size="md"
                    />

                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="ui-badge ui-badge-accent">
                          {getWorkCategoryLabel(work.category)}
                        </span>
                        <span className={WORK_PROGRESS_BADGE[work.progressStatus]}>
                          {siteConfig.workStatuses[work.progressStatus].label}
                        </span>
                        <span className="ui-badge font-mono">
                          关联 {work.streamCount} 场
                        </span>
                      </div>

                      <div>
                        <h3 className="text-base font-semibold text-ink break-words leading-snug">
                          {work.title}
                        </h3>
                        {work.aliases.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {work.aliases.slice(0, 4).map((alias) => (
                              <span
                                key={alias}
                                className="text-[11px] px-2 py-0.5 rounded-pill border border-line bg-surface-muted text-ink-secondary"
                              >
                                {alias}
                              </span>
                            ))}
                            {work.aliases.length > 4 && (
                              <span className="text-[11px] text-ink-muted px-1">
                                +{work.aliases.length - 4}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 自动聚合进度条与最新进度 */}
                      {(percent !== null ||
                        work.latestEpisode !== null ||
                        work.totalEpisodes !== null ||
                        work.latestProgressNote) && (
                        <div className="space-y-1.5 pt-0.5">
                          {percent !== null && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-mono font-medium text-ink">
                                  {work.latestEpisode} / {work.totalEpisodes} 集
                                </span>
                                <span className="font-mono text-ink-muted">
                                  {percent}%
                                </span>
                              </div>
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
                            </div>
                          )}

                          {percent === null && work.latestEpisode !== null && (
                            <p className="text-xs font-mono text-accent font-medium">
                              最新进度：第 {work.latestEpisode} 集
                            </p>
                          )}

                          {percent === null &&
                            work.latestEpisode === null &&
                            work.totalEpisodes !== null && (
                              <p className="text-xs font-mono text-ink-muted">
                                共 {work.totalEpisodes} 集
                              </p>
                            )}

                          {work.latestProgressNote && (
                            <p className="text-xs text-accent font-medium leading-relaxed">
                              最新记录：{work.latestProgressNote}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 底部操作栏：左侧直接切状态，右侧托管差异化动作 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
                    <div className="inline-flex items-center gap-1.5">
                      <label
                        htmlFor={`work-status-inline-${work.id}`}
                        className="text-xs text-ink-muted"
                      >
                        状态：
                      </label>
                      <select
                        id={`work-status-inline-${work.id}`}
                        aria-label={`切换《${work.title}》进度状态`}
                        value={work.progressStatus}
                        disabled={isStatusBusy || isDeleting}
                        onChange={(e) =>
                          void handleInlineStatusChange(
                            work,
                            e.target.value as WorkProgressStatus,
                          )
                        }
                        className="ui-select-compact"
                      >
                        {WORK_PROGRESS_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {siteConfig.workStatuses[st].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isManaged && (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => openManualEditModal(work)}
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          编辑
                        </button>
                      )}

                      {isManagedNonGame && (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => openReclassifyModal(work)}
                          className="ui-btn-secondary ui-btn-sm"
                        >
                          改分类
                        </button>
                      )}

                      {isManagedGame && (
                        <span className="text-[11px] text-ink-muted px-1">
                          外部库托管
                        </span>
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
        subtitle="搜索 Bangumi / Steam / TMDB 目录直接勾选多部作品，一键批量加入作品库。"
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

      {/* ==================== 弹窗 2：托管非游戏作品轻量「改分类」 ==================== */}
      <AdminModal
        open={Boolean(reclassifyingWork)}
        onClose={closeReclassifyModal}
        title="微调作品分类与状态"
        subtitle="该作品元数据由外部作品库只读托管，仅支持调整分类与进度状态。"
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

            {/* 只读元数据展示卡 */}
            <div className="ui-panel p-3.5 flex items-start gap-3">
              <WorkPosterThumb
                url={reclassifyingWork.coverUrl}
                title={reclassifyingWork.title}
                categoryLabel={getWorkCategoryLabel(reclassifyCategory)}
                size="sm"
              />
              <div className="min-w-0 flex-1 space-y-1">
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
                  进度状态
                </label>
                <select
                  id="reclassify-status"
                  value={reclassifyStatus}
                  onChange={(e) =>
                    setReclassifyStatus(e.target.value as WorkProgressStatus)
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
            </div>
          </form>
        )}
      </AdminModal>

      {/* ==================== 弹窗 3：手动录入冷门作品完整「编辑」 ==================== */}
      <AdminModal
        open={Boolean(editingManualWork && manualEditForm)}
        onClose={closeManualEditModal}
        title="编辑手动录入作品"
        subtitle="该条目为手动录入的冷门作品，可自由修改基础元数据。"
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
                  进度状态
                </label>
                <select
                  id="edit-manual-status"
                  value={manualEditForm.progressStatus}
                  onChange={(e) =>
                    setManualEditForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            progressStatus: e.target
                              .value as WorkProgressStatus,
                          }
                        : prev,
                    )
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

              <div className="sm:col-span-8">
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

            <div className="ui-panel p-3.5 flex flex-col gap-3 sm:flex-row sm:items-center">
              <WorkPosterThumb
                url={manualEditForm.coverUrl}
                title={manualEditForm.title}
                categoryLabel={getWorkCategoryLabel(manualEditForm.category)}
                size="sm"
              />
              <div className="flex-1 min-w-0">
                <label htmlFor="edit-manual-cover" className="ui-label">
                  封面图 URL（选填，建议 2:3 竖版）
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
          </form>
        )}
      </AdminModal>
    </div>
  );
}
