import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { getAllowedWorkStatuses, isGameCategory, isWorkStatusAllowed, type WorkCategory, type WorkDto, type WorkStatus } from "@/shared/types";
import { updateWork } from "@/web/api/admin";
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, toast } from "@/web/components/ui";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import { WorkPosterThumb } from "@/web/pages/admin/WorkPosterThumb";
import { WORK_CATEGORIES, extractErrorMessage, getWorkCategoryLabel, getWorkStatusLabel, parseAliasesInput } from "@/web/pages/admin/adminUtils";

interface ManualEditFormState {
  title: string;
  category: WorkCategory;
  isCommentary: boolean;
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
    isCommentary: !isGameCategory(work.category) && work.isCommentary,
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

export interface WorkReclassifyModalProps {
  work: WorkDto | null;
  onClose: () => void;
  onUpdated: (updated: WorkDto) => void;
}
export type WorkManualEditModalProps = WorkReclassifyModalProps;

export function WorkReclassifyModal({ work: reclassifyingWork, onClose, onUpdated }: WorkReclassifyModalProps) {
  const [reclassifyCategory, setReclassifyCategory] = useState<WorkCategory>("anime");
  const [reclassifyIsCommentary, setReclassifyIsCommentary] = useState(false);
  const [reclassifyStatus, setReclassifyStatus] = useState<WorkStatus>("in_progress");
  const [reclassifyProgressSummary, setReclassifyProgressSummary] = useState("");
  const [savingReclassify, setSavingReclassify] = useState(false);
  useEffect(() => {
    if (!reclassifyingWork) return;
    setReclassifyCategory(reclassifyingWork.category);
    setReclassifyIsCommentary(!isGameCategory(reclassifyingWork.category) && reclassifyingWork.isCommentary);
    setReclassifyStatus(isWorkStatusAllowed(reclassifyingWork.category, reclassifyingWork.status) ? reclassifyingWork.status : "in_progress");
    setReclassifyProgressSummary(reclassifyingWork.progressSummary ?? "");
  }, [reclassifyingWork]);
  const handleReclassifyCategoryChange = (nextCategory: WorkCategory) => {
    setReclassifyCategory(nextCategory);
    if (isGameCategory(nextCategory)) setReclassifyIsCommentary(false);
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
        isCommentary: !isGameTarget && reclassifyIsCommentary,
        status: reclassifyStatus,
        ...(isGameTarget
          ? { progressSummary: reclassifyProgressSummary.trim() || null }
          : {}),
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingReclassify(false);
    }
  };

  return (
      <AdminModal
        open={Boolean(reclassifyingWork)}
        onClose={() => {
          if (!savingReclassify) onClose();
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
              onClick={() => onClose()}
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
            ) : (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary">
                <Switch checked={reclassifyIsCommentary} onCheckedChange={setReclassifyIsCommentary} />
                解说
              </label>
            )}
          </form>
        ) : null}
      </AdminModal>
  );
}

export function WorkManualEditModal({ work: editingManualWork, onClose, onUpdated }: WorkManualEditModalProps) {
  const [manualEditForm, setManualEditForm] = useState<ManualEditFormState | null>(null);
  const [manualEditErrors, setManualEditErrors] = useState<ManualEditErrors>({});
  const [savingManualEdit, setSavingManualEdit] = useState(false);
  useEffect(() => {
    setManualEditForm(editingManualWork ? workToManualEditForm(editingManualWork) : null);
    setManualEditErrors({});
  }, [editingManualWork]);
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
        isCommentary: !isGameTarget && manualEditForm.isCommentary,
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
      onUpdated(updated);
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingManualEdit(false);
    }
  };

  return (
      <AdminModal
        open={Boolean(editingManualWork && manualEditForm)}
        onClose={() => {
          if (!savingManualEdit) {
            onClose();
          }
        }}
        title="编辑作品信息"
        subtitle="可修改作品的基础元数据、进度信息与双图链接。"
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={savingManualEdit}
              onClick={() => {
                onClose();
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
                      return {
                        ...prev, category: nextCat, status: nextStatus,
                        isCommentary: !isGameCategory(nextCat) && prev.isCommentary,
                      };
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

            {!isGameCategory(manualEditForm.category) && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-secondary">
                <Switch
                  checked={manualEditForm.isCommentary}
                  onCheckedChange={(isCommentary) => setManualEditForm((prev) => prev ? { ...prev, isCommentary } : prev)}
                />
                解说
              </label>
            )}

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
  );
}
