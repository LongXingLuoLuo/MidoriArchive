import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CheckCheck,
  Clapperboard,
  Image,
  Link2,
  Loader2,
  Minus,
  Plus,
} from "lucide-react";
import {
  getAllowedWorkStatuses,
  isGameCategory,
  isWorkStatusAllowed,
  type WorkCategory,
  type WorkDto,
  type WorkStatus,
} from "@/shared/types";
import { updateWork, type UpdateWorkInput } from "@/web/api/admin";
import { CoverMedia } from "@/web/components/CoverMedia";
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { AdminModal } from "@/web/pages/admin/AdminModal";
import {
  WORK_CATEGORIES,
  extractErrorMessage,
  getWorkCategoryLabel,
  getWorkStatusLabel,
  parseAliasesInput,
} from "@/web/pages/admin/adminUtils";

interface UnifiedEditFormState {
  category: WorkCategory;
  isCommentary: boolean;
  status: WorkStatus;
  currentEpisode: string;
  totalEpisodes: string;
  progressSummary: string;
  title: string;
  slug: string;
  aliasesText: string;
}

interface UnifiedEditErrors {
  title?: string;
  slug?: string;
  currentEpisode?: string;
  totalEpisodes?: string;
}

function getExternalSourceDisplay(externalRef: string | null): string {
  const ref = externalRef?.trim().toLowerCase() ?? "";
  if (!ref) return "手动录入";
  if (ref.startsWith("bgm:") || ref.startsWith("bangumi:")) return "Bangumi";
  if (ref.startsWith("tmdb:")) return "TMDB";
  if (ref.startsWith("steam:")) return "Steam";
  if (ref.startsWith("anilist:")) return "AniList";
  if (ref.startsWith("igdb:")) return "IGDB";
  if (ref.startsWith("vndb:")) return "VNDB";
  return "外部数据源";
}

function getStatusDotClass(status: WorkStatus): string {
  switch (status) {
    case "completed":
      return "bg-status-ok";
    case "paused":
      return "bg-status-warn";
    case "in_progress":
    case "recurring":
      return "bg-accent";
  }
}

function workToFormState(work: WorkDto): UnifiedEditFormState {
  const isGame = isGameCategory(work.category);
  return {
    category: work.category,
    isCommentary: !isGame && work.isCommentary,
    status: isWorkStatusAllowed(work.category, work.status)
      ? work.status
      : "in_progress",
    currentEpisode:
      !isGame && work.currentEpisode !== null
        ? String(work.currentEpisode)
        : "",
    totalEpisodes:
      !isGame && work.totalEpisodes !== null ? String(work.totalEpisodes) : "",
    progressSummary: isGame ? (work.progressSummary ?? "") : "",
    title: work.title,
    slug: work.slug,
    aliasesText: work.aliases.join("，"),
  };
}

export interface WorkUnifiedEditModalProps {
  work: WorkDto | null;
  onClose: () => void;
  onUpdated: (updated: WorkDto) => void;
  onOpenArtwork?: (work: WorkDto) => void;
  onOpenClips?: (work: WorkDto) => void;
  onOpenRebind?: (work: WorkDto) => void;
}

export function WorkUnifiedEditModal({
  work,
  onClose,
  onUpdated,
  onOpenArtwork,
  onOpenClips,
  onOpenRebind,
}: WorkUnifiedEditModalProps) {
  const [form, setForm] = useState<UnifiedEditFormState | null>(null);
  const [errors, setErrors] = useState<UnifiedEditErrors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(work ? workToFormState(work) : null);
    setErrors({});
  }, [work]);

  const isManaged = Boolean(work?.externalRef);
  const isGameTarget = form ? isGameCategory(form.category) : false;

  const isDirty = useMemo(() => {
    if (!work || !form) return false;
    const initial = workToFormState(work);
    const targetIsGame = isGameCategory(form.category);

    if (form.category !== initial.category) return true;
    if (form.status !== initial.status) return true;

    if (targetIsGame) {
      if (form.progressSummary.trim() !== initial.progressSummary.trim()) {
        return true;
      }
    } else {
      if (form.isCommentary !== initial.isCommentary) return true;
      if (form.currentEpisode.trim() !== initial.currentEpisode.trim()) {
        return true;
      }
      if (form.totalEpisodes.trim() !== initial.totalEpisodes.trim()) {
        return true;
      }
    }

    if (!work.externalRef) {
      if (form.title.trim() !== initial.title.trim()) return true;
      if (form.slug.trim() !== initial.slug.trim()) return true;
      const nextAliases = parseAliasesInput(form.aliasesText);
      if (
        nextAliases.length !== work.aliases.length ||
        nextAliases.some((item, idx) => item !== work.aliases[idx])
      ) {
        return true;
      }
    }

    return false;
  }, [work, form]);

  const handleCategoryChange = (nextCategory: WorkCategory) => {
    setForm((prev) => {
      if (!prev) return prev;
      const nextIsGame = isGameCategory(nextCategory);
      const nextStatus = isWorkStatusAllowed(nextCategory, prev.status)
        ? prev.status
        : "in_progress";
      return {
        ...prev,
        category: nextCategory,
        isCommentary: nextIsGame ? false : prev.isCommentary,
        status: nextStatus,
      };
    });
    setErrors((prev) => ({
      ...prev,
      currentEpisode: undefined,
      totalEpisodes: undefined,
    }));
  };

  const handleStepEpisode = (delta: -1 | 1) => {
    setForm((prev) => {
      if (!prev) return prev;
      const parsed = Number.parseInt(prev.currentEpisode.trim(), 10);
      const base = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      const next = Math.max(0, base + delta);
      return { ...prev, currentEpisode: String(next) };
    });
    if (errors.currentEpisode) {
      setErrors((prev) => ({ ...prev, currentEpisode: undefined }));
    }
  };

  const handleMarkCompleted = () => {
    setForm((prev) => {
      if (!prev) return prev;
      const parsedTotal = Number.parseInt(prev.totalEpisodes.trim(), 10);
      const alignedEpisode =
        Number.isSafeInteger(parsedTotal) && parsedTotal > 0
          ? String(parsedTotal)
          : prev.currentEpisode;
      return {
        ...prev,
        status: "completed",
        currentEpisode: alignedEpisode,
      };
    });
    if (errors.currentEpisode) {
      setErrors((prev) => ({ ...prev, currentEpisode: undefined }));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!work || !form || !isDirty) return;

    const nextErrors: UnifiedEditErrors = {};
    const targetIsGame = isGameCategory(form.category);

    let currentEpisodeNum: number | null = null;
    let totalEpisodesNum: number | null = null;

    if (!targetIsGame) {
      const trimmedCur = form.currentEpisode.trim();
      if (trimmedCur) {
        const parsed = Number(trimmedCur);
        if (!Number.isSafeInteger(parsed) || parsed < 0) {
          nextErrors.currentEpisode = "已看集数需为非负整数";
        } else {
          currentEpisodeNum = parsed;
        }
      }

      const trimmedTotal = form.totalEpisodes.trim();
      if (trimmedTotal) {
        const parsed = Number(trimmedTotal);
        if (!Number.isSafeInteger(parsed) || parsed < 1) {
          nextErrors.totalEpisodes = "总集数需为正整数";
        } else {
          totalEpisodesNum = parsed;
        }
      }
    }

    const trimmedTitle = form.title.trim();
    const trimmedSlug = form.slug.trim();
    if (!isManaged) {
      if (!trimmedTitle) {
        nextErrors.title = "请填写作品名称";
      }
      if (!trimmedSlug) {
        nextErrors.slug = "请填写作品 Slug";
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const payload: UpdateWorkInput = {
        category: form.category,
        status: form.status,
        isCommentary: !targetIsGame && form.isCommentary,
        currentEpisode: targetIsGame ? null : currentEpisodeNum,
        totalEpisodes: targetIsGame ? null : totalEpisodesNum,
        progressSummary: targetIsGame
          ? form.progressSummary.trim() || null
          : null,
      };

      if (!isManaged) {
        payload.title = trimmedTitle;
        payload.slug = trimmedSlug;
        payload.aliases = parseAliasesInput(form.aliasesText);
      }

      const updated = await updateWork(work.id, payload);
      toast.success(`已保存《${updated.title}》的修改`);
      onUpdated(updated);
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const allowedStatuses = form ? getAllowedWorkStatuses(form.category) : [];
  const sourceLabel = work ? getExternalSourceDisplay(work.externalRef) : "";
  const clipCount = work?.clipCount ?? 0;

  return (
    <AdminModal
      open={Boolean(work && form)}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="编辑作品"
      subtitle="一站式调整作品状态、进度、分类与基础信息。"
      size="md"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={onClose}
          >
            取消
          </Button>
          <Button
            type="submit"
            size="sm"
            form="work-unified-edit-form"
            disabled={saving || !isDirty}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            保存修改
          </Button>
        </>
      }
    >
      {work && form ? (
        <form
          id="work-unified-edit-form"
          onSubmit={handleSubmit}
          className="space-y-5"
          noValidate
        >
          {/* 顶部作品摘要头 */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 rounded-card border border-line bg-surface-muted/45 p-3 min-w-0">
            <div className="w-24 sm:w-28 aspect-video shrink-0 rounded-md overflow-hidden border border-line/70 bg-surface">
              <CoverMedia
                coverUrl={work.coverUrl}
                posterUrl={work.posterUrl}
                orientation="landscape"
                sizePreset="thumb"
                sizes="112px"
                title={work.title}
                fallbackLabel={getWorkCategoryLabel(work.category)}
                framed={false}
                className="h-full w-full"
              />
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <p
                  title={work.title}
                  className="text-sm font-semibold text-ink truncate min-w-0"
                >
                  {work.title}
                </p>
                <Badge variant={isManaged ? "default" : "outline"}>
                  {sourceLabel}
                </Badge>
              </div>

              {work.externalRef ? (
                <p className="text-[11px] font-mono text-ink-muted truncate">
                  {work.externalRef}
                </p>
              ) : null}

              {(onOpenArtwork || onOpenClips || onOpenRebind) ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                  {onOpenArtwork ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenArtwork(work);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-accent transition-colors cursor-pointer"
                    >
                      <Image
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>更换封面</span>
                    </button>
                  ) : null}
                  {onOpenClips ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenClips(work);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-accent transition-colors cursor-pointer tabular-nums"
                    >
                      <Clapperboard
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>
                        {clipCount > 0 ? `管理切片 (${clipCount})` : "管理切片"}
                      </span>
                    </button>
                  ) : null}
                  {onOpenRebind ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenRebind(work);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-accent transition-colors cursor-pointer"
                    >
                      <Link2
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>换源</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* 追更 / 游玩状态分段单选组 */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-ink-secondary">
              {isGameTarget ? "游玩状态" : "追更状态"}
            </legend>
            <div
              role="radiogroup"
              aria-label={isGameTarget ? "选择游玩状态" : "选择追更状态"}
              className={cn(
                "grid gap-2",
                allowedStatuses.length === 4
                  ? "grid-cols-2 sm:grid-cols-4"
                  : "grid-cols-3",
              )}
            >
              {allowedStatuses.map((st) => {
                const active = form.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() =>
                      setForm((prev) => (prev ? { ...prev, status: st } : prev))
                    }
                    className={cn(
                      "inline-flex h-10 items-center justify-center gap-2 rounded-control border px-3 text-[13px] transition-[background-color,border-color,color] duration-150 cursor-pointer",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      active
                        ? "border-accent bg-accent-soft text-accent-soft-text font-semibold"
                        : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted/60 hover:text-ink font-medium",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-2 rounded-full shrink-0",
                        getStatusDotClass(st),
                      )}
                    />
                    <span>{getWorkStatusLabel(st, form.category)}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* 进度编辑 */}
          {isGameTarget ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="unified-work-progress-summary"
                  className="text-xs font-medium text-ink-secondary"
                >
                  游玩进度摘要
                </label>
                <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                  {form.progressSummary.trim().length}/120
                </span>
              </div>
              <Input
                id="unified-work-progress-summary"
                maxLength={120}
                placeholder="例如：第三章 / 支线清图中"
                value={form.progressSummary}
                onChange={(e) =>
                  setForm((prev) =>
                    prev ? { ...prev, progressSummary: e.target.value } : prev,
                  )
                }
                className="h-9"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink-secondary">
                  观看进度
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleMarkCompleted}
                  className="h-7 px-2.5 text-xs"
                >
                  <CheckCheck
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  标记看完
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="unified-work-current-ep"
                    className="block text-xs text-ink-muted"
                  >
                    已看集数
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="减少已看集数"
                      disabled={
                        (Number.parseInt(form.currentEpisode, 10) || 0) <= 0
                      }
                      onClick={() => handleStepEpisode(-1)}
                      className="size-9 shrink-0"
                    >
                      <Minus
                        className="size-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </Button>
                    <Input
                      id="unified-work-current-ep"
                      type="text"
                      inputMode="numeric"
                      aria-invalid={Boolean(errors.currentEpisode)}
                      placeholder="未填写"
                      value={form.currentEpisode}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/\D/g, "");
                        setForm((prev) =>
                          prev ? { ...prev, currentEpisode: cleaned } : prev,
                        );
                        if (errors.currentEpisode) {
                          setErrors((prev) => ({
                            ...prev,
                            currentEpisode: undefined,
                          }));
                        }
                      }}
                      className="h-9 text-center font-mono tabular-nums"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="增加已看集数"
                      onClick={() => handleStepEpisode(1)}
                      className="size-9 shrink-0"
                    >
                      <Plus
                        className="size-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                  {errors.currentEpisode ? (
                    <p className="text-xs text-status-danger">
                      {errors.currentEpisode}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="unified-work-total-ep"
                    className="block text-xs text-ink-muted"
                  >
                    总集数
                  </label>
                  <Input
                    id="unified-work-total-ep"
                    type="text"
                    inputMode="numeric"
                    aria-invalid={Boolean(errors.totalEpisodes)}
                    placeholder="未知可留空"
                    value={form.totalEpisodes}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/\D/g, "");
                      setForm((prev) =>
                        prev ? { ...prev, totalEpisodes: cleaned } : prev,
                      );
                      if (errors.totalEpisodes) {
                        setErrors((prev) => ({
                          ...prev,
                          totalEpisodes: undefined,
                        }));
                      }
                    }}
                    className="h-9 font-mono tabular-nums"
                  />
                  {errors.totalEpisodes ? (
                    <p className="text-xs text-status-danger">
                      {errors.totalEpisodes}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {/* 分类与解说 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end pt-1 border-t border-line/70">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-ink-secondary">
                作品分类
              </label>
              <Select
                value={form.category}
                onValueChange={(val) =>
                  handleCategoryChange(val as WorkCategory)
                }
              >
                <SelectTrigger aria-label="选择作品分类" className="h-9">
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

            {!isGameTarget ? (
              <label className="flex h-9 items-center justify-between gap-3 rounded-control border border-line bg-surface-muted/40 px-3 text-xs font-medium text-ink-secondary cursor-pointer select-none">
                <span>解说类作品</span>
                <Switch
                  checked={form.isCommentary}
                  onCheckedChange={(checked) =>
                    setForm((prev) =>
                      prev ? { ...prev, isCommentary: checked } : prev,
                    )
                  }
                />
              </label>
            ) : (
              <div className="flex h-9 items-center text-xs text-ink-muted">
                切换为影音分类时将自动适配追更状态与集数字段
              </div>
            )}
          </div>

          {/* 基本信息 */}
          <div className="space-y-3 pt-1 border-t border-line/70">
            <h3 className="text-xs font-medium text-ink-secondary">基本信息</h3>

            {isManaged ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-control border border-line bg-surface-muted/35 px-3.5 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs text-ink-secondary">
                    标题与外部标识由{" "}
                    <span className="font-medium text-ink">{sourceLabel}</span>{" "}
                    托管，保持只读。
                  </p>
                  <p className="text-[11px] font-mono text-ink-muted truncate">
                    Slug: {work.slug}
                  </p>
                </div>
                {onOpenRebind ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenRebind(work);
                    }}
                    className="shrink-0"
                  >
                    <Link2
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    换源 / 绑定外部源
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="unified-work-title"
                      className="block text-xs text-ink-muted"
                    >
                      作品标题 *
                    </label>
                    <Input
                      id="unified-work-title"
                      aria-invalid={Boolean(errors.title)}
                      value={form.title}
                      onChange={(e) => {
                        setForm((prev) =>
                          prev ? { ...prev, title: e.target.value } : prev,
                        );
                        if (errors.title) {
                          setErrors((prev) => ({ ...prev, title: undefined }));
                        }
                      }}
                      className="h-9"
                    />
                    {errors.title ? (
                      <p className="text-xs text-status-danger">
                        {errors.title}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="unified-work-slug"
                      className="block text-xs text-ink-muted"
                    >
                      Slug *
                    </label>
                    <Input
                      id="unified-work-slug"
                      aria-invalid={Boolean(errors.slug)}
                      value={form.slug}
                      onChange={(e) => {
                        setForm((prev) =>
                          prev ? { ...prev, slug: e.target.value } : prev,
                        );
                        if (errors.slug) {
                          setErrors((prev) => ({ ...prev, slug: undefined }));
                        }
                      }}
                      className="h-9 font-mono"
                    />
                    {errors.slug ? (
                      <p className="text-xs text-status-danger">
                        {errors.slug}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="unified-work-aliases"
                    className="block text-xs text-ink-muted"
                  >
                    别名（支持逗号或换行分隔）
                  </label>
                  <Textarea
                    id="unified-work-aliases"
                    rows={2}
                    placeholder="用于站内搜索与自动匹配，多个别名用逗号或换行分隔"
                    value={form.aliasesText}
                    onChange={(e) =>
                      setForm((prev) =>
                        prev ? { ...prev, aliasesText: e.target.value } : prev,
                      )
                    }
                  />
                </div>
              </div>
            )}
          </div>
        </form>
      ) : null}
    </AdminModal>
  );
}
