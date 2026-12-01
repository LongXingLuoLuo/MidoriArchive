import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import type {
  ClipFilterConfig,
  WorkArtworkProvider,
  WorkCategory,
  WorkLookupConfig,
} from "@/shared/types";
import {
  getClipFilterSettings,
  getStreamQuickTags,
  getWorkLookupSettings,
  resetClipFilterSettings,
  resetStreamQuickTags,
  resetWorkLookupSettings,
  saveClipFilterSettings,
  saveStreamQuickTags,
  saveWorkLookupSettings,
  type SettingResponse,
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
  Input,
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import {
  WORK_ARTWORK_PROVIDER_LABEL,
  WORK_CATEGORIES,
  WORK_LOOKUP_PROVIDER_LABEL,
  extractErrorMessage,
  formatBeijingDateTime,
  getWorkCategoryLabel,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

interface ClipFormState {
  minDurationSec: string;
  maxDurationSec: string;
  minViews: string;
  maxPerWork: string;
  maxPerStream: string;
  excludeKeywords: string[];
}

interface ClipFormErrors {
  minDurationSec?: string;
  maxDurationSec?: string;
  minViews?: string;
  maxPerWork?: string;
  maxPerStream?: string;
  newKeyword?: string;
}

type ResetTarget = "tags" | "clip" | "lookup" | null;

function clipConfigToForm(config: ClipFilterConfig): ClipFormState {
  return {
    minDurationSec:
      config.minDurationSec != null ? String(config.minDurationSec) : "",
    maxDurationSec:
      config.maxDurationSec != null ? String(config.maxDurationSec) : "",
    minViews: config.minViews != null ? String(config.minViews) : "",
    maxPerWork: config.maxPerWork != null ? String(config.maxPerWork) : "",
    maxPerStream:
      config.maxPerStream != null ? String(config.maxPerStream) : "",
    excludeKeywords: [...(config.excludeKeywords ?? [])],
  };
}

function parseOptionalInt(
  raw: string,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) {
    return { ok: false, error: `${label}需为非负整数` };
  }
  return { ok: true, value: n };
}

const ARTWORK_PROVIDERS: readonly WorkArtworkProvider[] = [
  "bangumi",
  "tmdb",
  "steam",
  "anilist",
];

export function SettingsManager() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 1. 直播快捷标签
  const [quickTagsMeta, setQuickTagsMeta] =
    useState<SettingResponse<string[]> | null>(null);
  const [quickTagsDraft, setQuickTagsDraft] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState("");
  const [newTagError, setNewTagError] = useState<string | null>(null);
  const [savingTags, setSavingTags] = useState(false);

  // 2. 切片过滤配置
  const [clipMeta, setClipMeta] =
    useState<SettingResponse<ClipFilterConfig> | null>(null);
  const [clipForm, setClipForm] = useState<ClipFormState>(() =>
    clipConfigToForm({}),
  );
  const [clipErrors, setClipErrors] = useState<ClipFormErrors>({});
  const [newKeywordInput, setNewKeywordInput] = useState("");
  const [savingClip, setSavingClip] = useState(false);

  // 3. 外部作品库检索配置
  const [lookupMeta, setLookupMeta] =
    useState<SettingResponse<WorkLookupConfig> | null>(null);
  const [savingLookup, setSavingLookup] = useState(false);

  // 恢复默认二次确认 AlertDialog
  const [resetTarget, setResetTarget] = useState<ResetTarget>(null);
  const [resetting, setResetting] = useState(false);

  const loadAll = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    try {
      const [tagsRes, clipRes, lookupRes] = await Promise.all([
        getStreamQuickTags(controller.signal),
        getClipFilterSettings(controller.signal),
        getWorkLookupSettings(controller.signal),
      ]);
      setQuickTagsMeta(tagsRes);
      setQuickTagsDraft(tagsRes.config);
      setClipMeta(clipRes);
      setClipForm(clipConfigToForm(clipRes.config));
      setLookupMeta(lookupRes);
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadAll]);

  // ==================== 1. 直播快捷标签 ====================
  const handleAddQuickTag = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newTagInput.trim();
    if (!cleaned) return;
    if (quickTagsDraft.includes(cleaned)) {
      setNewTagError(`标签「${cleaned}」已存在`);
      return;
    }
    setNewTagError(null);
    setQuickTagsDraft((prev) => [...prev, cleaned]);
    setNewTagInput("");
  };

  const handleSaveQuickTags = async () => {
    setSavingTags(true);
    try {
      const res = await saveStreamQuickTags(quickTagsDraft);
      setQuickTagsMeta(res);
      setQuickTagsDraft(res.config);
      toast.success("已保存直播快捷筛选标签");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingTags(false);
    }
  };

  // ==================== 2. 切片过滤配置 ====================
  const handleAddKeyword = () => {
    const cleaned = newKeywordInput.trim();
    if (!cleaned) return;
    if (clipForm.excludeKeywords.includes(cleaned)) {
      setClipErrors((prev) => ({
        ...prev,
        newKeyword: `排除词「${cleaned}」已存在`,
      }));
      return;
    }
    setClipErrors((prev) => ({ ...prev, newKeyword: undefined }));
    setClipForm((prev) => ({
      ...prev,
      excludeKeywords: [...prev.excludeKeywords, cleaned],
    }));
    setNewKeywordInput("");
  };

  const handleSaveClipFilter = async (e: FormEvent) => {
    e.preventDefault();
    const errors: ClipFormErrors = {};
    const minDur = parseOptionalInt(clipForm.minDurationSec, "最小时长");
    if (!minDur.ok) errors.minDurationSec = minDur.error;

    const maxDur = parseOptionalInt(clipForm.maxDurationSec, "最大时长");
    if (!maxDur.ok) errors.maxDurationSec = maxDur.error;

    if (
      minDur.ok &&
      maxDur.ok &&
      minDur.value !== null &&
      maxDur.value !== null &&
      minDur.value > maxDur.value
    ) {
      errors.maxDurationSec = "最大时长不能小于最小时长";
    }

    const minViews = parseOptionalInt(clipForm.minViews, "最低播放量");
    if (!minViews.ok) errors.minViews = minViews.error;

    const maxPerWork = parseOptionalInt(clipForm.maxPerWork, "单作品上限");
    if (!maxPerWork.ok) errors.maxPerWork = maxPerWork.error;

    const maxPerStream = parseOptionalInt(clipForm.maxPerStream, "单场次上限");
    if (!maxPerStream.ok) errors.maxPerStream = maxPerStream.error;

    if (Object.keys(errors).length > 0) {
      setClipErrors(errors);
      return;
    }

    setClipErrors({});
    setSavingClip(true);
    try {
      const payload: ClipFilterConfig = {
        minDurationSec: minDur.ok ? minDur.value : null,
        maxDurationSec: maxDur.ok ? maxDur.value : null,
        minViews: minViews.ok ? minViews.value : null,
        maxPerWork: maxPerWork.ok ? maxPerWork.value : null,
        maxPerStream: maxPerStream.ok ? maxPerStream.value : null,
        excludeKeywords: clipForm.excludeKeywords,
      };
      const res = await saveClipFilterSettings(payload);
      setClipMeta(res);
      setClipForm(clipConfigToForm(res.config));
      toast.success("已保存切片过滤参数");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingClip(false);
    }
  };

  // ==================== 3. 外部作品库检索配置 ====================
  const handleToggleProvider = async (provider: WorkArtworkProvider) => {
    if (!lookupMeta) return;
    setSavingLookup(true);
    try {
      const nextEnabled = !lookupMeta.config.providers[provider].enabled;
      const res = await saveWorkLookupSettings({
        providers: { [provider]: { enabled: nextEnabled } },
      });
      setLookupMeta(res);
      toast.success(
        `已${nextEnabled ? "启用" : "停用"} ${WORK_ARTWORK_PROVIDER_LABEL[provider]} 数据源`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingLookup(false);
    }
  };

  const handleToggleTmdbEnrich = async () => {
    if (!lookupMeta) return;
    setSavingLookup(true);
    try {
      const next = !lookupMeta.config.enrichTmdbTvEpisodes;
      const res = await saveWorkLookupSettings({ enrichTmdbTvEpisodes: next });
      setLookupMeta(res);
      toast.success(`已${next ? "开启" : "关闭"} TMDB 剧集总集数自动补全`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingLookup(false);
    }
  };

  // ==================== 统一恢复默认确认 ====================
  const handleConfirmReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      if (resetTarget === "tags") {
        const res = await resetStreamQuickTags();
        setQuickTagsMeta(res);
        setQuickTagsDraft(res.config);
        toast.success("已恢复默认直播快捷筛选标签");
      } else if (resetTarget === "clip") {
        const res = await resetClipFilterSettings();
        setClipMeta(res);
        setClipForm(clipConfigToForm(res.config));
        setClipErrors({});
        toast.success("已恢复默认无门槛切片过滤配置");
      } else if (resetTarget === "lookup") {
        const res = await resetWorkLookupSettings();
        setLookupMeta(res);
        toast.success("已恢复外部作品库检索默认配置");
      }
      setResetTarget(null);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl space-y-6">
        <div className="border-b border-line pb-3 space-y-2">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-3.5 w-64" />
        </div>
        {Array.from({ length: 3 }).map((_, idx) => (
          <div key={idx} className="space-y-3 border-b border-line pb-6">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3.5 w-72" />
            <Skeleton className="h-14 w-full" />
          </div>
        ))}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-3xl py-12 text-center space-y-3 border-t border-line">
        <AlertCircle
          className="mx-auto size-5 text-status-danger"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p className="text-[13px] text-ink-secondary">{loadError}</p>
        <Button variant="outline" size="sm" onClick={() => void loadAll()}>
          <RefreshCw
            className="size-3.5"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          重试
        </Button>
      </div>
    );
  }

  const resetMeta: Record<
    Exclude<ResetTarget, null>,
    { title: string; description: string }
  > = {
    tags: {
      title: "恢复默认直播快捷标签？",
      description:
        "将把 stream_quick_tags 重置为系统内置默认标签，已打在历史场次上的标签不会被删除。",
    },
    clip: {
      title: "恢复默认切片过滤配置？",
      description:
        "将清空 clip_filter_config 的全部时长、播放量上限与排除词，恢复无硬性门槛默认状态。",
    },
    lookup: {
      title: "恢复默认外部作品库检索配置？",
      description:
        "将把 work_lookup_config 的数据源开关、分类优先级与排序权重恢复为系统默认设置。",
    },
  };

  return (
    <div className="max-w-3xl space-y-0 min-w-0">
      {/* 页面页头 */}
      <header className="border-b border-line pb-4 space-y-1">
        <h1 className="text-lg font-semibold tracking-tight text-ink">设置</h1>
        <p className="text-xs text-ink-muted">
          管理直播快捷标签、切片动态过滤规则与外部作品库数据源策略。
        </p>
      </header>

      <div className="divide-y divide-line">
        {/* 1. 直播快捷标签 */}
        <section className="py-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-ink">
                  直播快捷标签
                </h2>
                <Badge variant={quickTagsMeta?.customized ? "accent" : "default"}>
                  {quickTagsMeta?.customized ? "已自定义" : "系统默认"}
                </Badge>
              </div>
              <p className="text-xs text-ink-muted">
                用于审核收件箱打标与前台直播记录的非作品常驻场次筛选。
              </p>
            </div>
            {quickTagsMeta?.updatedAt ? (
              <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                更新于 {formatBeijingDateTime(quickTagsMeta.updatedAt)}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {quickTagsDraft.length === 0 ? (
              <span className="text-xs text-ink-muted">当前无快捷标签</span>
            ) : (
              quickTagsDraft.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-md bg-surface-muted pl-2 pr-1 py-0.5 text-xs font-medium text-ink"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    disabled={savingTags}
                    aria-label={`移除标签 ${tag}`}
                    onClick={() =>
                      setQuickTagsDraft((prev) =>
                        prev.filter((item) => item !== tag),
                      )
                    }
                    className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer transition-colors"
                  >
                    <X className="size-3" strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              ))
            )}
          </div>

          <form onSubmit={handleAddQuickTag} className="space-y-1" noValidate>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                aria-label="新快捷标签名称"
                aria-invalid={Boolean(newTagError)}
                value={newTagInput}
                onChange={(e) => {
                  setNewTagInput(e.target.value);
                  if (newTagError) setNewTagError(null);
                }}
                placeholder="输入新标签后回车添加（如：生日回 / 联动）"
                className="sm:max-w-xs border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={savingTags || !newTagInput.trim()}
                className="shrink-0 self-start sm:self-auto"
              >
                <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                添加
              </Button>
            </div>
            {newTagError ? (
              <p className="text-xs text-status-danger">{newTagError}</p>
            ) : null}
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={savingTags}
              onClick={() => setResetTarget("tags")}
              className="text-ink-muted hover:text-ink"
            >
              <RotateCcw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              恢复默认
            </Button>
            <Button
              size="sm"
              disabled={savingTags}
              onClick={() => void handleSaveQuickTags()}
            >
              {savingTags ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              保存标签配置
            </Button>
          </div>
        </section>

        {/* 2. 切片动态过滤规则 */}
        <section className="py-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-ink">
                  切片动态过滤规则
                </h2>
                <Badge variant={clipMeta?.customized ? "accent" : "default"}>
                  {clipMeta?.customized ? "已自定义" : "系统默认（不限门槛）"}
                </Badge>
              </div>
              <p className="text-xs text-ink-muted">
                所有参数均为动态可选，留空表示不做硬性限制，不写死播放量门槛。
              </p>
            </div>
            {clipMeta?.updatedAt ? (
              <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                更新于 {formatBeijingDateTime(clipMeta.updatedAt)}
              </span>
            ) : null}
          </div>

          <form onSubmit={handleSaveClipFilter} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="space-y-1">
                <label
                  htmlFor="clip-min-dur"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  最小时长（秒，留空不限）
                </label>
                <Input
                  id="clip-min-dur"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="不限"
                  aria-invalid={Boolean(clipErrors.minDurationSec)}
                  value={clipForm.minDurationSec}
                  onChange={(e) => {
                    setClipForm((prev) => ({
                      ...prev,
                      minDurationSec: e.target.value,
                    }));
                    if (clipErrors.minDurationSec) {
                      setClipErrors((prev) => ({
                        ...prev,
                        minDurationSec: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {clipErrors.minDurationSec ? (
                  <p className="text-xs text-status-danger">
                    {clipErrors.minDurationSec}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="clip-max-dur"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  最大时长（秒，留空不限）
                </label>
                <Input
                  id="clip-max-dur"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="不限"
                  aria-invalid={Boolean(clipErrors.maxDurationSec)}
                  value={clipForm.maxDurationSec}
                  onChange={(e) => {
                    setClipForm((prev) => ({
                      ...prev,
                      maxDurationSec: e.target.value,
                    }));
                    if (clipErrors.maxDurationSec) {
                      setClipErrors((prev) => ({
                        ...prev,
                        maxDurationSec: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {clipErrors.maxDurationSec ? (
                  <p className="text-xs text-status-danger">
                    {clipErrors.maxDurationSec}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="clip-min-views"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  最低播放量参考（留空不设门槛）
                </label>
                <Input
                  id="clip-min-views"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="不限"
                  aria-invalid={Boolean(clipErrors.minViews)}
                  value={clipForm.minViews}
                  onChange={(e) => {
                    setClipForm((prev) => ({
                      ...prev,
                      minViews: e.target.value,
                    }));
                    if (clipErrors.minViews) {
                      setClipErrors((prev) => ({
                        ...prev,
                        minViews: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {clipErrors.minViews ? (
                  <p className="text-xs text-status-danger">
                    {clipErrors.minViews}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="clip-max-work"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  单作品保留上限（条，留空不限）
                </label>
                <Input
                  id="clip-max-work"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="不限"
                  aria-invalid={Boolean(clipErrors.maxPerWork)}
                  value={clipForm.maxPerWork}
                  onChange={(e) => {
                    setClipForm((prev) => ({
                      ...prev,
                      maxPerWork: e.target.value,
                    }));
                    if (clipErrors.maxPerWork) {
                      setClipErrors((prev) => ({
                        ...prev,
                        maxPerWork: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {clipErrors.maxPerWork ? (
                  <p className="text-xs text-status-danger">
                    {clipErrors.maxPerWork}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="clip-max-stream"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  单场次保留上限（条，留空不限）
                </label>
                <Input
                  id="clip-max-stream"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="不限"
                  aria-invalid={Boolean(clipErrors.maxPerStream)}
                  value={clipForm.maxPerStream}
                  onChange={(e) => {
                    setClipForm((prev) => ({
                      ...prev,
                      maxPerStream: e.target.value,
                    }));
                    if (clipErrors.maxPerStream) {
                      setClipErrors((prev) => ({
                        ...prev,
                        maxPerStream: undefined,
                      }));
                    }
                  }}
                  className="font-mono tabular-nums"
                />
                {clipErrors.maxPerStream ? (
                  <p className="text-xs text-status-danger">
                    {clipErrors.maxPerStream}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-medium text-ink-secondary">
                排除噪音关键词
              </p>
              <div className="flex flex-wrap gap-1.5">
                {clipForm.excludeKeywords.length === 0 ? (
                  <span className="text-xs text-ink-muted">暂未配置排除词</span>
                ) : (
                  clipForm.excludeKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 rounded-md bg-surface-muted pl-2 pr-1 py-0.5 text-xs text-ink-secondary"
                    >
                      <span>{kw}</span>
                      <button
                        type="button"
                        disabled={savingClip}
                        onClick={() =>
                          setClipForm((prev) => ({
                            ...prev,
                            excludeKeywords: prev.excludeKeywords.filter(
                              (x) => x !== kw,
                            ),
                          }))
                        }
                        aria-label={`移除排除词 ${kw}`}
                        className="inline-flex size-4 items-center justify-center rounded text-ink-muted hover:bg-surface hover:text-ink cursor-pointer transition-colors"
                      >
                        <X className="size-3" strokeWidth={2} aria-hidden="true" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="space-y-1">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    aria-label="新增排除关键词"
                    aria-invalid={Boolean(clipErrors.newKeyword)}
                    value={newKeywordInput}
                    onChange={(e) => {
                      setNewKeywordInput(e.target.value);
                      if (clipErrors.newKeyword) {
                        setClipErrors((prev) => ({
                          ...prev,
                          newKeyword: undefined,
                        }));
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddKeyword();
                      }
                    }}
                    placeholder="输入要过滤的噪音词后回车添加..."
                    className="sm:max-w-xs border-transparent bg-surface-muted/70 shadow-none hover:bg-surface-muted focus-visible:border-line-strong focus-visible:bg-surface"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={savingClip || !newKeywordInput.trim()}
                    onClick={handleAddKeyword}
                    className="shrink-0 self-start sm:self-auto"
                  >
                    <Plus
                      className="size-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    添加排除词
                  </Button>
                </div>
                {clipErrors.newKeyword ? (
                  <p className="text-xs text-status-danger">
                    {clipErrors.newKeyword}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={savingClip}
                onClick={() => setResetTarget("clip")}
                className="text-ink-muted hover:text-ink"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                恢复默认
              </Button>
              <Button type="submit" size="sm" disabled={savingClip}>
                {savingClip ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                保存过滤配置
              </Button>
            </div>
          </form>
        </section>

        {/* 3. 外部作品库检索配置 */}
        {lookupMeta ? (
          <section className="py-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink">
                    外部作品库检索配置
                  </h2>
                  <Badge variant={lookupMeta.customized ? "accent" : "default"}>
                    {lookupMeta.customized ? "已自定义" : "系统默认"}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  控制外部多源检索的数据源开关、分类优先顺序与 TMDB 集数补全。
                </p>
              </div>
              {lookupMeta.updatedAt ? (
                <span className="text-[11px] font-mono tabular-nums text-ink-muted">
                  更新于 {formatBeijingDateTime(lookupMeta.updatedAt)}
                </span>
              ) : null}
            </div>

            {/* 数据源开关行 */}
            <div className="divide-y divide-line border-y border-line">
              {ARTWORK_PROVIDERS.map((provider) => {
                const cfg = lookupMeta.config.providers[provider];
                return (
                  <div
                    key={provider}
                    className="py-2.5 flex items-center justify-between gap-4 min-w-0"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-ink">
                        {WORK_ARTWORK_PROVIDER_LABEL[provider]}
                      </p>
                      <p
                        className="text-xs font-mono tabular-nums text-ink-muted truncate"
                        title={cfg.apiBaseUrl ?? "官方默认接口"}
                      >
                        单源上限 {cfg.maxResults} 条 ·{" "}
                        {cfg.apiBaseUrl ?? "官方默认接口"}
                      </p>
                    </div>
                    <Switch
                      checked={cfg.enabled}
                      disabled={savingLookup}
                      aria-label={`切换 ${WORK_ARTWORK_PROVIDER_LABEL[provider]} 数据源`}
                      onCheckedChange={() => void handleToggleProvider(provider)}
                    />
                  </div>
                );
              })}

              <div className="py-2.5 flex items-center justify-between gap-4 min-w-0">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-ink">
                    TMDB 剧集总集数自动补全
                  </p>
                  <p className="text-xs text-ink-muted">
                    检索剧集候选时自动拉取详情接口以补充总集数元数据。
                  </p>
                </div>
                <Switch
                  checked={lookupMeta.config.enrichTmdbTvEpisodes}
                  disabled={savingLookup}
                  aria-label="切换 TMDB 剧集自动补全总集数"
                  onCheckedChange={() => void handleToggleTmdbEnrich()}
                />
              </div>
            </div>

            {/* 5 类来源优先级概要 */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-ink-secondary">
                分类检索源优先级
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5 text-xs">
                {(
                  ["all", ...WORK_CATEGORIES] as Array<WorkCategory | "all">
                ).map((cat) => (
                  <div
                    key={cat}
                    className="flex items-center justify-between gap-2 py-1.5 border-b border-line/60 min-w-0"
                  >
                    <span className="text-ink-muted shrink-0">
                      {cat === "all" ? "全部分类" : getWorkCategoryLabel(cat)}
                    </span>
                    <span className="font-mono text-ink truncate">
                      {lookupMeta.config.categoryProviders[cat]
                        .map((p) => WORK_LOOKUP_PROVIDER_LABEL[p])
                        .join(" / ")}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs font-mono tabular-nums text-ink-muted">
                排序权重：含集数 {lookupMeta.config.ranking.hasEpisodesWeight} ·
                双图 {lookupMeta.config.ranking.hasDualArtworkWeight} · 降权噪音
                {lookupMeta.config.ranking.demoteUnmatchedNoise ? "开启" : "关闭"}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={savingLookup}
                onClick={() => setResetTarget("lookup")}
                className="text-ink-muted hover:text-ink"
              >
                <RotateCcw
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                恢复默认
              </Button>
            </div>
          </section>
        ) : null}
      </div>

      {/* 恢复默认确认 AlertDialog */}
      <AlertDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open && !resetting) setResetTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {resetTarget ? resetMeta[resetTarget].title : "确认恢复默认？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {resetTarget ? resetMeta[resetTarget].description : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={resetting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmReset();
              }}
            >
              {resetting ? (
                <Loader2
                  className="size-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : null}
              确认恢复默认
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
