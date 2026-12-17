import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Globe, Loader2, Moon, RotateCcw, Sparkles, Sun } from "lucide-react";
import type {
  RecapEntryConfig,
  RecapEntryConfigResponse,
  RecapRecordsConfig,
  RecapRecordsConfigResponse,
  SiteProfileConfig,
  SiteProfileResponse,
  ThemeId,
} from "@/shared/types";
import {
  getSiteProfileConfig,
  resetSiteProfileConfig,
  updateSiteProfileConfig,
} from "@/web/api/admin";
import { isRecapMonthDay } from "@/web/api/public";
import {
  fetchRecapEntryConfig,
  fetchRecapRecordsConfig,
  resetRecapEntryConfig,
  resetRecapRecordsConfig,
  updateRecapEntryConfig,
  updateRecapRecordsConfig,
} from "@/web/api/recap";
import { AdminConfirmDialog, AdminStateView } from "@/web/components/admin";
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  toast,
} from "@/web/components/ui";
import { refreshSiteMeta, useSiteMeta } from "@/web/hooks/useSiteMeta";
import { cn } from "@/web/lib/utils";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

interface SiteProfileFormErrors {
  name?: string;
  subtitle?: string;
  streamerName?: string;
  streamerUid?: string;
  streamerRoomId?: string;
  disclaimer?: string;
  repositoryUrl?: string;
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return true;
  if (!/^https?:\/\/[^\s\\]+$/i.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

const RECAP_DATE_FIELDS = [
  { key: "windowStart", label: "窗口开始日期", placeholder: "12-15" },
  { key: "windowEnd", label: "窗口结束日期", placeholder: "01-15" },
] as const;

function RecapEntrySettingsCard({ onDirtyChange }: SiteProfileSettingsPanelProps) {
  const { recapEntry } = useSiteMeta();
  const [data, setData] = useState<RecapEntryConfigResponse | null>(null);
  const [form, setForm] = useState<RecapEntryConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validateDates, setValidateDates] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, setPending] = useState<"save" | "reset" | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoadError(null);
    try {
      const response = await fetchRecapEntryConfig(signal);
      if (signal?.aborted) return;
      setData(response);
      setForm(response.config);
    } catch (err) {
      if (!signal?.aborted && !isAbortError(err)) {
        setLoadError(extractErrorMessage(err));
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isDirty = Boolean(data && form && (
    form.visibilityMode !== data.config.visibilityMode ||
    form.windowStart !== data.config.windowStart ||
    form.windowEnd !== data.config.windowEnd
  ));

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const commit = async (action: "save" | "reset", config: RecapEntryConfig) => {
    if (pending) return;
    setPending(action);
    try {
      const response = action === "reset"
        ? await resetRecapEntryConfig()
        : await updateRecapEntryConfig(config);
      setData(response);
      setForm(response.config);
      setValidateDates(false);
      setConfirmReset(false);
      await refreshSiteMeta();
      toast.success(action === "reset" ? "已恢复年度回顾入口默认设置" : "年度回顾入口设置已保存");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setPending(null);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!form || !isDirty || pending) return;
    setValidateDates(true);
    if (RECAP_DATE_FIELDS.some(({ key }) => !isRecapMonthDay(form[key]))) return;
    void commit("save", form);
  };

  return (
    <section className="min-w-0 overflow-hidden rounded-card border border-line bg-surface">
      <div className="space-y-1 border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-ink-secondary" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">年度回顾入口显示</h2>
          {data && (
            <Badge variant={recapEntry.isEntryVisible ? "accent" : "default"}>
              {recapEntry.isEntryVisible ? "顶部导航已显示" : "顶部导航已隐藏"}
            </Badge>
          )}
        </div>
        <p className="text-xs text-ink-muted">
          窗口期外仅隐藏顶部导航入口，直接访问 <code>/recap</code> 或使用页脚入口依然可用。
        </p>
      </div>
      {data && form ? (
        <>
          <form onSubmit={handleSubmit} noValidate>
            <div className="space-y-2 px-5 py-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div className="min-w-0 space-y-1">
                  <label htmlFor="recap-visibility" className="block text-xs font-medium text-ink-secondary">
                    显示模式
                  </label>
                  <Select
                    value={form.visibilityMode}
                    disabled={pending !== null}
                    onValueChange={(visibilityMode: RecapEntryConfig["visibilityMode"]) =>
                      setForm({ ...form, visibilityMode })
                    }
                  >
                    <SelectTrigger id="recap-visibility" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="window">按时间窗口自动显示</SelectItem>
                      <SelectItem value="always">始终显示</SelectItem>
                      <SelectItem value="hidden">始终隐藏</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {RECAP_DATE_FIELDS.map(({ key, label, placeholder }) => {
                  const id = `recap-${key}`;
                  const invalid = validateDates && !isRecapMonthDay(form[key]);
                  return (
                    <div key={key} className="min-w-0 space-y-1">
                      <label htmlFor={id} className="block text-xs font-medium text-ink-secondary">
                        {label}（MM-DD）
                      </label>
                      <Input
                        id={id}
                        className="font-mono tabular-nums"
                        value={form[key]}
                        placeholder={placeholder}
                        maxLength={5}
                        spellCheck={false}
                        disabled={pending !== null}
                        aria-invalid={invalid}
                        aria-describedby={invalid ? `${id}-error recap-window-hint` : "recap-window-hint"}
                        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                      />
                      {invalid && (
                        <p id={`${id}-error`} className="text-xs text-status-danger" role="alert">
                          请输入有效的 MM-DD 日期
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              <p id="recap-window-hint" className="text-xs text-ink-muted">
                支持跨年窗口，如 12-15 至 01-15（北京时间）
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-muted/30 px-5 py-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending !== null || !data.customized}
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                恢复默认
              </Button>
              <Button type="submit" size="sm" disabled={!isDirty || pending !== null}>
                {pending === "save" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                保存设置
              </Button>
            </div>
          </form>
          <AdminConfirmDialog
            open={confirmReset}
            onOpenChange={setConfirmReset}
            title="恢复年度回顾入口默认设置？"
            description="显示模式将恢复为按时间窗口自动显示，窗口为 12-15 至 01-15（北京时间）。"
            confirmLabel="恢复默认"
            variant="default"
            busy={pending === "reset"}
            onConfirm={() => commit("reset", form)}
          />
        </>
      ) : loadError ? (
        <AdminStateView
          variant="error"
          title="加载年度回顾入口设置失败"
          message={loadError}
          retryLabel="重新加载"
          onRetry={() => void load()}
        />
      ) : (
        <div aria-busy="true" className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-3">
          {RECAP_DATE_FIELDS.map(({ key }) => <Skeleton key={key} className="h-12 w-full" />)}
          <Skeleton className="h-12 w-full" />
        </div>
      )}
    </section>
  );
}

const RECAP_RECORDS_FIELDS = [
  {
    key: "dayCutoffHour",
    label: "作息日切线（小时）",
    max: 12,
    hint: "例如 8 表示 08:00 至次日 08:00 记为同一直播作息日，用于计算最晚下播与最晚开播",
  },
  {
    key: "mergeGapMin",
    label: "重开合并阈值（分钟）",
    max: 360,
    hint: "相邻两场间隔不超过该时长视为同轮断流/换区重开，不计入最晚开播与最短休整间隔；设为 0 表示不合并",
  },
] as const;

function toRecapRecordsForm(config: RecapRecordsConfig) {
  return {
    dayCutoffHour: String(config.dayCutoffHour),
    mergeGapMin: String(config.mergeGapMin),
  };
}

function RecapRecordsSettingsCard({ onDirtyChange }: SiteProfileSettingsPanelProps) {
  const [data, setData] = useState<RecapRecordsConfigResponse | null>(null);
  const [form, setForm] = useState<ReturnType<typeof toRecapRecordsForm> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validateFields, setValidateFields] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, setPending] = useState<"save" | "reset" | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoadError(null);
    try {
      const response = await fetchRecapRecordsConfig(signal);
      if (signal?.aborted) return;
      setData(response);
      setForm(toRecapRecordsForm(response.config));
    } catch (err) {
      if (!signal?.aborted && !isAbortError(err)) {
        setLoadError(extractErrorMessage(err));
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isDirty = Boolean(data && form && RECAP_RECORDS_FIELDS.some(
    ({ key }) => form[key] !== String(data.config[key]),
  ));

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const commit = async (config?: RecapRecordsConfig) => {
    if (pending) return;
    setPending(config ? "save" : "reset");
    try {
      const response = config
        ? await updateRecapRecordsConfig(config)
        : await resetRecapRecordsConfig();
      setData(response);
      setForm(toRecapRecordsForm(response.config));
      setValidateFields(false);
      setConfirmReset(false);
      toast.success(config ? "年度回顾统计口径已保存" : "已恢复年度回顾默认统计口径");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setPending(null);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form || !isDirty || pending) return;
    setValidateFields(true);
    const invalidInput = event.currentTarget.querySelector<HTMLInputElement>("input:invalid");
    if (invalidInput) {
      invalidInput.focus();
      return;
    }
    void commit({
      dayCutoffHour: Number(form.dayCutoffHour),
      mergeGapMin: Number(form.mergeGapMin),
    });
  };

  return (
    <section className="min-w-0 overflow-hidden rounded-card border border-line bg-surface">
      <div className="space-y-1 border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-ink-secondary" strokeWidth={1.75} aria-hidden="true" />
          <h2 id="recap-records-heading" className="text-sm font-semibold text-ink">年度回顾最肝统计口径</h2>
          {data && (
            <Badge variant={data.customized ? "accent" : "default"}>
              {data.customized ? "已自定义" : "默认值"}
            </Badge>
          )}
        </div>
      </div>
      {data && form ? (
        <>
          <form aria-labelledby="recap-records-heading" onSubmit={handleSubmit} noValidate>
            <div className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
              {RECAP_RECORDS_FIELDS.map(({ key, label, max, hint }) => {
                const id = `recap-records-${key}`;
                const value = Number(form[key]);
                const invalid = validateFields && (
                  form[key] === "" || !Number.isInteger(value) || value < 0 || value > max
                );
                return (
                  <div key={key} className="min-w-0 space-y-1">
                    <label htmlFor={id} className="block text-xs font-medium text-ink-secondary">
                      {label}
                    </label>
                    <Input
                      id={id}
                      name={key}
                      type="number"
                      min={0}
                      max={max}
                      step={1}
                      required
                      className="font-mono tabular-nums"
                      value={form[key]}
                      disabled={pending !== null}
                      aria-invalid={invalid}
                      aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
                      onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                    />
                    {invalid && (
                      <p id={`${id}-error`} className="text-xs text-status-danger" role="alert">
                        请输入 0 至 {max} 的整数
                      </p>
                    )}
                    <p id={`${id}-hint`} className="text-xs text-ink-muted">{hint}</p>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-muted/30 px-5 py-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending !== null || !data.customized}
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                恢复默认
              </Button>
              <Button type="submit" size="sm" disabled={!isDirty || pending !== null}>
                {pending === "save" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                保存设置
              </Button>
            </div>
          </form>
          <AdminConfirmDialog
            open={confirmReset}
            onOpenChange={setConfirmReset}
            title="恢复年度回顾默认统计口径？"
            description="作息日切线将恢复为 8 小时，重开合并阈值将恢复为 60 分钟。"
            confirmLabel="恢复默认"
            variant="default"
            busy={pending === "reset"}
            onConfirm={() => commit()}
          />
        </>
      ) : loadError ? (
        <AdminStateView
          variant="error"
          title="加载年度回顾统计口径失败"
          message={loadError}
          retryLabel="重新加载"
          onRetry={() => void load()}
        />
      ) : (
        <div aria-busy="true" className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
          {RECAP_RECORDS_FIELDS.map(({ key }) => <Skeleton key={key} className="h-12 w-full" />)}
        </div>
      )}
    </section>
  );
}

export interface SiteProfileSettingsPanelProps {
  onDirtyChange?: (dirty: boolean) => void;
}

export function SiteProfileSettingsPanel({ onDirtyChange }: SiteProfileSettingsPanelProps) {
  const [profileDirty, setProfileDirty] = useState(false);
  const [recapDirty, setRecapDirty] = useState(false);
  const [recapRecordsDirty, setRecapRecordsDirty] = useState(false);
  const isDirty = profileDirty || recapDirty || recapRecordsDirty;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  return (
    <div className="space-y-4">
      <SiteProfileCard onDirtyChange={setProfileDirty} />
      <RecapEntrySettingsCard onDirtyChange={setRecapDirty} />
      <RecapRecordsSettingsCard onDirtyChange={setRecapRecordsDirty} />
    </div>
  );
}

function SiteProfileCard({
  onDirtyChange,
}: SiteProfileSettingsPanelProps) {
  const [data, setData] = useState<SiteProfileResponse | null>(null);
  const [form, setForm] = useState<SiteProfileConfig | null>(null);
  const [errors, setErrors] = useState<SiteProfileFormErrors>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getSiteProfileConfig(signal);
      if (signal?.aborted) return;
      setData(res);
      setForm({ ...res.config });
      setErrors({});
    } catch (err) {
      if (isAbortError(err)) return;
      setLoadError(extractErrorMessage(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isDirty = useMemo(() => {
    if (!data || !form) return false;
    const saved = data.config;
    return (
      form.name.trim() !== saved.name ||
      form.subtitle.trim() !== saved.subtitle ||
      form.streamerName.trim() !== saved.streamerName ||
      form.streamerUid.trim() !== saved.streamerUid ||
      form.streamerRoomId.trim() !== saved.streamerRoomId ||
      form.defaultTheme !== saved.defaultTheme ||
      form.disclaimer.trim() !== saved.disclaimer ||
      form.repositoryUrl.trim() !== saved.repositoryUrl
    );
  }, [data, form]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const updateField = <K extends keyof SiteProfileConfig>(
    key: K,
    value: SiteProfileConfig[K],
  ) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    if (key in errors) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const handleDiscard = () => {
    if (!data) return;
    setForm({ ...data.config });
    setErrors({});
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || !isDirty || saving) return;

    const trimmed: SiteProfileConfig = {
      name: form.name.trim(),
      subtitle: form.subtitle.trim(),
      streamerName: form.streamerName.trim(),
      streamerUid: form.streamerUid.trim(),
      streamerRoomId: form.streamerRoomId.trim(),
      defaultTheme: form.defaultTheme,
      disclaimer: form.disclaimer.trim(),
      repositoryUrl: form.repositoryUrl.trim(),
    };

    const nextErrors: SiteProfileFormErrors = {};
    if (!trimmed.name) {
      nextErrors.name = "站点名称不能为空";
    } else if (trimmed.name.length > 500) {
      nextErrors.name = "站点名称不能超过 500 字";
    }
    if (trimmed.subtitle.length > 500) {
      nextErrors.subtitle = "站点副标题不能超过 500 字";
    }
    if (!trimmed.streamerName) {
      nextErrors.streamerName = "主播名称不能为空";
    } else if (trimmed.streamerName.length > 500) {
      nextErrors.streamerName = "主播名称不能超过 500 字";
    }
    if (!/^\d+$/.test(trimmed.streamerUid)) {
      nextErrors.streamerUid = "主播 B 站 UID 须为纯数字";
    } else if (trimmed.streamerUid.length > 64) {
      nextErrors.streamerUid = "UID 长度不能超过 64 位";
    }
    if (!/^\d+$/.test(trimmed.streamerRoomId)) {
      nextErrors.streamerRoomId = "直播间号须为纯数字";
    } else if (trimmed.streamerRoomId.length > 64) {
      nextErrors.streamerRoomId = "直播间号长度不能超过 64 位";
    }
    if (trimmed.disclaimer.length > 10000) {
      nextErrors.disclaimer = "免责声明不能超过 10000 字";
    }
    if (trimmed.repositoryUrl.length > 2048 || !isValidHttpUrl(trimmed.repositoryUrl)) {
      nextErrors.repositoryUrl = "请输入有效的 http:// 或 https:// 仓库地址，或留空";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const res = await updateSiteProfileConfig(trimmed);
      setData(res);
      setForm({ ...res.config });
      void refreshSiteMeta();
      toast.success("站点基础设置已保存并立即生效");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setResetting(true);
    try {
      const res = await resetSiteProfileConfig();
      setData(res);
      setForm({ ...res.config });
      setErrors({});
      setConfirmResetOpen(false);
      void refreshSiteMeta();
      toast.success("已恢复站点基础默认配置");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  if (loading && !data) {
    return (
      <div
        aria-busy="true"
        className="rounded-card border border-line bg-surface overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-line space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="px-5 py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Skeleton className="h-14 w-full rounded-md" />
            <Skeleton className="h-14 w-full rounded-md" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Skeleton className="h-14 w-full rounded-md" />
            <Skeleton className="h-14 w-full rounded-md" />
            <Skeleton className="h-14 w-full rounded-md" />
          </div>
          <Skeleton className="h-24 w-full rounded-md" />
        </div>
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <div className="rounded-card border border-line bg-surface overflow-hidden">
        <AdminStateView
          variant="error"
          title="加载站点基础配置失败"
          message={loadError}
          retryLabel="重新加载"
          onRetry={() => void load()}
        />
      </div>
    );
  }

  if (!data || !form) return null;

  const busy = saving || resetting;

  return (
    <>
      <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Globe className="size-4 text-ink-secondary shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink">站点基础身份</h2>
              <Badge variant={data.customized ? "accent" : "default"}>
                {data.customized ? "已自定义" : "系统默认"}
              </Badge>
            </div>
            <p className="text-xs text-ink-muted">
              控制全站导航品牌名、页面标题、页脚免责声明、默认主题及目标主播标识；保存后前台即时刷新。
            </p>
          </div>
          {data.updatedAt ? (
            <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
              更新于 {formatBeijingDateTime(data.updatedAt)}
            </span>
          ) : null}
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="px-5 py-4 space-y-5">
            {/* 站点名称与副标题 */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-medium text-ink">站点品牌与标题</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1 min-w-0">
                  <label
                    htmlFor="site-profile-name"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    站点名称
                  </label>
                  <Input
                    id="site-profile-name"
                    value={form.name}
                    disabled={busy}
                    maxLength={500}
                    aria-invalid={Boolean(errors.name)}
                    placeholder="如：MidoriArchive"
                    onChange={(e) => updateField("name", e.target.value)}
                  />
                  {errors.name ? (
                    <p className="text-xs text-status-danger">{errors.name}</p>
                  ) : null}
                </div>

                <div className="space-y-1 min-w-0">
                  <label
                    htmlFor="site-profile-subtitle"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    站点副标题
                  </label>
                  <Input
                    id="site-profile-subtitle"
                    value={form.subtitle}
                    disabled={busy}
                    maxLength={500}
                    aria-invalid={Boolean(errors.subtitle)}
                    placeholder="用于浏览器标题栏后缀"
                    onChange={(e) => updateField("subtitle", e.target.value)}
                  />
                  {errors.subtitle ? (
                    <p className="text-xs text-status-danger">{errors.subtitle}</p>
                  ) : null}
                </div>
              </div>
            </div>

            {/* 目标主播信息 */}
            <div className="space-y-2.5 pt-4 border-t border-line/70">
              <h3 className="text-xs font-medium text-ink">目标主播标识</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1 min-w-0">
                  <label
                    htmlFor="site-profile-streamer-name"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    主播名称
                  </label>
                  <Input
                    id="site-profile-streamer-name"
                    value={form.streamerName}
                    disabled={busy}
                    maxLength={500}
                    aria-invalid={Boolean(errors.streamerName)}
                    onChange={(e) => updateField("streamerName", e.target.value)}
                  />
                  {errors.streamerName ? (
                    <p className="text-xs text-status-danger">
                      {errors.streamerName}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1 min-w-0">
                  <label
                    htmlFor="site-profile-streamer-uid"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    主播 B 站 UID
                  </label>
                  <Input
                    id="site-profile-streamer-uid"
                    inputMode="numeric"
                    spellCheck={false}
                    value={form.streamerUid}
                    disabled={busy}
                    maxLength={64}
                    aria-invalid={Boolean(errors.streamerUid)}
                    className="font-mono tabular-nums"
                    onChange={(e) => updateField("streamerUid", e.target.value)}
                  />
                  {errors.streamerUid ? (
                    <p className="text-xs text-status-danger">
                      {errors.streamerUid}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1 min-w-0">
                  <label
                    htmlFor="site-profile-streamer-room"
                    className="block text-xs font-medium text-ink-secondary"
                  >
                    主播直播间号
                  </label>
                  <Input
                    id="site-profile-streamer-room"
                    inputMode="numeric"
                    spellCheck={false}
                    value={form.streamerRoomId}
                    disabled={busy}
                    maxLength={64}
                    aria-invalid={Boolean(errors.streamerRoomId)}
                    className="font-mono tabular-nums"
                    onChange={(e) =>
                      updateField("streamerRoomId", e.target.value)
                    }
                  />
                  {errors.streamerRoomId ? (
                    <p className="text-xs text-status-danger">
                      {errors.streamerRoomId}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            {/* 默认主题 */}
            <div className="space-y-2.5 pt-4 border-t border-line/70">
              <div className="space-y-0.5">
                <h3 className="text-xs font-medium text-ink">访客默认主题</h3>
                <p className="text-xs text-ink-muted">
                  仅对尚未手动切换过主题的新访客生效，不会覆盖访客已保存在本地的主题偏好。
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="默认主题"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-md"
              >
                {(
                  [
                    {
                      id: "light" as ThemeId,
                      label: "亮色主题",
                      desc: "默认暖纸浅色界面",
                      icon: Sun,
                    },
                    {
                      id: "dark" as ThemeId,
                      label: "暗色主题",
                      desc: "深焙暖炭护眼界面",
                      icon: Moon,
                    },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const selected = form.defaultTheme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={busy}
                      onClick={() => updateField("defaultTheme", opt.id)}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors duration-150 cursor-pointer ui-press ui-focus-ring disabled:opacity-50",
                        selected
                          ? "border-accent bg-accent-soft text-ink"
                          : "border-line bg-surface-muted/40 text-ink-secondary hover:bg-surface-muted hover:text-ink",
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          selected ? "text-accent-soft-text" : "text-ink-muted",
                        )}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-ink">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-ink-muted truncate">
                          {opt.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 页脚免责声明与开源仓库 */}
            <div className="space-y-3.5 pt-4 border-t border-line/70">
              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="site-profile-disclaimer"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  页脚免责声明
                </label>
                <Textarea
                  id="site-profile-disclaimer"
                  rows={3}
                  value={form.disclaimer}
                  disabled={busy}
                  maxLength={10000}
                  aria-invalid={Boolean(errors.disclaimer)}
                  placeholder="展示在前台页面底部免责声明区域"
                  onChange={(e) => updateField("disclaimer", e.target.value)}
                />
                {errors.disclaimer ? (
                  <p className="text-xs text-status-danger">
                    {errors.disclaimer}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="site-profile-repo"
                  className="block text-xs font-medium text-ink-secondary"
                >
                  开源仓库地址（可选）
                </label>
                <Input
                  id="site-profile-repo"
                  type="url"
                  spellCheck={false}
                  value={form.repositoryUrl}
                  disabled={busy}
                  maxLength={2048}
                  aria-invalid={Boolean(errors.repositoryUrl)}
                  placeholder="https://github.com/..."
                  onChange={(e) => updateField("repositoryUrl", e.target.value)}
                />
                {errors.repositoryUrl ? (
                  <p className="text-xs text-status-danger">
                    {errors.repositoryUrl}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || !data.customized}
              onClick={() => setConfirmResetOpen(true)}
              className="text-ink-muted hover:text-ink"
            >
              <RotateCcw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              恢复默认
            </Button>
            <div className="flex items-center gap-2">
              {isDirty ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={handleDiscard}
                  className="text-ink-secondary hover:text-ink"
                >
                  放弃更改
                </Button>
              ) : null}
              <Button type="submit" size="sm" disabled={!isDirty || busy}>
                {saving ? (
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                保存设置
              </Button>
            </div>
          </div>
        </form>
      </section>

      <AdminConfirmDialog
        open={confirmResetOpen}
        onOpenChange={(open) => {
          if (!open && !resetting) setConfirmResetOpen(false);
        }}
        title="恢复站点基础默认配置？"
        description="将清空网页自定义的站点名称、副标题、主播标识、默认主题、免责声明与仓库地址，恢复为内置默认配置。"
        confirmLabel="确认恢复默认"
        variant="destructive"
        busy={resetting}
        onConfirm={handleConfirmReset}
      />
    </>
  );
}
