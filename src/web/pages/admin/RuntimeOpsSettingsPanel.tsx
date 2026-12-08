import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  HardDrive,
  KeyRound,
  Loader2,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import type {
  ImageCacheStatsDto,
  RuntimeOpsConfigPatch,
  RuntimeOpsConfigView,
  SecretFieldView,
} from "@/shared/types";
import {
  getImageCacheStats,
  getRuntimeOpsConfig,
  pruneImageCache,
  updateRuntimeOpsConfig,
} from "@/web/api/admin";
import { AdminConfirmDialog, AdminStateView } from "@/web/components/admin";
import {
  Badge,
  Button,
  Input,
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import {
  extractErrorMessage,
  formatBeijingDateTime,
  isAbortError,
} from "@/web/pages/admin/adminUtils";

function SecretSourceBadge({ field }: { field: SecretFieldView }) {
  if (field.source === "db") {
    return <Badge variant="success">数据库已加密</Badge>;
  }
  if (field.source === "env") {
    return <Badge variant="outline">环境变量</Badge>;
  }
  return <Badge variant="default">未配置</Badge>;
}

function PlainSourceBadge({
  source,
}: {
  source: "db" | "env" | "default" | "none";
}) {
  if (source === "db") return <Badge variant="accent">数据库</Badge>;
  if (source === "env") return <Badge variant="outline">环境变量</Badge>;
  if (source === "default") return <Badge variant="default">系统默认</Badge>;
  return <Badge variant="default">未配置</Badge>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const digits = idx <= 1 ? 0 : value >= 100 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[idx]}`;
}

function generateHexSecret64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface RuntimeOpsSettingsPanelProps {
  onDirtyChange?: (dirty: boolean) => void;
}

export function RuntimeOpsSettingsPanel({
  onDirtyChange,
}: RuntimeOpsSettingsPanelProps) {
  const [config, setConfig] = useState<RuntimeOpsConfigView | null>(null);
  const [cacheStats, setCacheStats] = useState<ImageCacheStatsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 统一保存锁：任一分区提交期间阻止其他分区并发写入，避免响应乱序覆盖表单或来源徽章
  const [savingSection, setSavingSection] = useState<
    "webhook" | "poll" | "turnstile" | "cacheLimit" | null
  >(null);
  const isAnySaving = savingSection !== null;
  const savingWebhook = savingSection === "webhook";
  const savingPoll = savingSection === "poll";
  const savingTurnstile = savingSection === "turnstile";
  const savingCacheLimit = savingSection === "cacheLimit";

  // 1. Webhook 密钥草稿
  const [webhookTokenInput, setWebhookTokenInput] = useState("");
  const [webhookJustGenerated, setWebhookJustGenerated] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // 2. 直播兜底轮询草稿
  const [pollEnabled, setPollEnabled] = useState(true);
  const [pollIntervalSec, setPollIntervalSec] = useState("120");
  const [pollIntervalError, setPollIntervalError] = useState<string | null>(null);

  // 3. Turnstile 与算术题防刷草稿
  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileSecretInput, setTurnstileSecretInput] = useState("");
  const [allowMathFallback, setAllowMathFallback] = useState(true);

  // 4. 海外图片本地缓存草稿
  const [cacheMaxMbInput, setCacheMaxMbInput] = useState("1024");
  const [cacheMaxMbError, setCacheMaxMbError] = useState<string | null>(null);
  const [refreshingStats, setRefreshingStats] = useState(false);
  const [pruningMode, setPruningMode] = useState<"limit" | "all" | null>(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);

  const hydrateConfig = useCallback((view: RuntimeOpsConfigView) => {
    setConfig(view);
    setPollEnabled(view.livePollEnabled);
    setPollIntervalSec(String(Math.round(view.livePollIntervalMs / 1000)));
    setPollIntervalError(null);
    setTurnstileSiteKey(view.turnstileSiteKey);
    setTurnstileSecretInput("");
    setAllowMathFallback(view.suggestionAllowMathFallback);
    setCacheMaxMbInput(String(view.imageCacheMaxMb));
    setCacheMaxMbError(null);
  }, []);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [opsRes, statsRes] = await Promise.all([
          getRuntimeOpsConfig(signal),
          getImageCacheStats(signal),
        ]);
        if (signal?.aborted) return;
        hydrateConfig(opsRes);
        setCacheStats(statsRes);
      } catch (err) {
        if (isAbortError(err)) return;
        setLoadError(extractErrorMessage(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [hydrateConfig],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  // 脏态计算
  const webhookDirty = webhookTokenInput.trim().length > 0;

  const pollDirty = useMemo(() => {
    if (!config) return false;
    const savedSec = String(Math.round(config.livePollIntervalMs / 1000));
    return (
      pollEnabled !== config.livePollEnabled ||
      pollIntervalSec.trim() !== savedSec
    );
  }, [config, pollEnabled, pollIntervalSec]);

  const turnstileDirty = useMemo(() => {
    if (!config) return false;
    return (
      turnstileSiteKey.trim() !== config.turnstileSiteKey ||
      turnstileSecretInput.trim().length > 0 ||
      allowMathFallback !== config.suggestionAllowMathFallback
    );
  }, [config, turnstileSiteKey, turnstileSecretInput, allowMathFallback]);

  const cacheLimitDirty = useMemo(() => {
    if (!config) return false;
    return cacheMaxMbInput.trim() !== String(config.imageCacheMaxMb);
  }, [config, cacheMaxMbInput]);

  const anyDirty =
    webhookDirty || pollDirty || turnstileDirty || cacheLimitDirty;

  useEffect(() => {
    onDirtyChange?.(anyDirty);
    return () => onDirtyChange?.(false);
  }, [anyDirty, onDirtyChange]);

  // 1. Webhook 密钥操作
  const handleGenerateWebhookToken = () => {
    const token = generateHexSecret64();
    setWebhookTokenInput(token);
    setWebhookJustGenerated(true);
    setCopiedWebhook(false);
  };

  const handleCopyWebhookToken = async () => {
    const val = webhookTokenInput.trim();
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedWebhook(true);
      toast.success("已复制新密钥到剪贴板");
      window.setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };

  const handleSaveWebhook = async (e: FormEvent) => {
    e.preventDefault();
    const token = webhookTokenInput.trim();
    if (!token || savingSection !== null) return;
    setSavingSection("webhook");
    try {
      const next = await updateRuntimeOpsConfig({ liveIngestToken: token });
      setConfig(next);
      setWebhookTokenInput("");
      setWebhookJustGenerated(false);
      toast.success("直播 Webhook 接收密钥已加密保存");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleClearWebhook = async () => {
    if (savingSection !== null) return;
    setSavingSection("webhook");
    try {
      const next = await updateRuntimeOpsConfig({ clearLiveIngestToken: true });
      setConfig(next);
      setWebhookTokenInput("");
      setWebhookJustGenerated(false);
      toast.success("已清除网页存储的 Webhook 密钥，回退至环境变量");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  // 2. 直播兜底轮询操作
  const handleSavePoll = async (e: FormEvent) => {
    e.preventDefault();
    if (!pollDirty || savingSection !== null) return;
    const sec = Number(pollIntervalSec.trim());
    if (!Number.isInteger(sec) || sec < 30 || sec > 3600) {
      setPollIntervalError("轮询间隔须为 30 至 3600 之间的整数（秒）");
      return;
    }
    setPollIntervalError(null);
    setSavingSection("poll");
    try {
      const next = await updateRuntimeOpsConfig({
        livePollEnabled: pollEnabled,
        livePollIntervalMs: sec * 1000,
      });
      setConfig(next);
      setPollEnabled(next.livePollEnabled);
      setPollIntervalSec(String(Math.round(next.livePollIntervalMs / 1000)));
      toast.success("直播状态兜底轮询配置已保存并立即热重载");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleResetPoll = async () => {
    if (savingSection !== null) return;
    setSavingSection("poll");
    try {
      const next = await updateRuntimeOpsConfig({
        resetLivePollEnabled: true,
        resetLivePollIntervalMs: true,
      });
      setConfig(next);
      setPollEnabled(next.livePollEnabled);
      setPollIntervalSec(String(Math.round(next.livePollIntervalMs / 1000)));
      setPollIntervalError(null);
      toast.success("已恢复直播轮询默认配置并热重载");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  // 3. Turnstile 与防刷操作
  const handleSaveTurnstile = async (e: FormEvent) => {
    e.preventDefault();
    if (!config || !turnstileDirty || savingSection !== null) return;
    const patch: RuntimeOpsConfigPatch = {};
    const trimmedSiteKey = turnstileSiteKey.trim();
    if (trimmedSiteKey !== config.turnstileSiteKey) {
      if (trimmedSiteKey) {
        patch.turnstileSiteKey = trimmedSiteKey;
      } else {
        patch.clearTurnstileSiteKey = true;
      }
    }
    if (turnstileSecretInput.trim()) {
      patch.turnstileSecretKey = turnstileSecretInput.trim();
    }
    if (allowMathFallback !== config.suggestionAllowMathFallback) {
      patch.suggestionAllowMathFallback = allowMathFallback;
    }
    setSavingSection("turnstile");
    try {
      const next = await updateRuntimeOpsConfig(patch);
      setConfig(next);
      setTurnstileSiteKey(next.turnstileSiteKey);
      setTurnstileSecretInput("");
      setAllowMathFallback(next.suggestionAllowMathFallback);
      toast.success("粉丝反馈防刷配置已保存");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleClearTurnstileKey = async (target: "site" | "secret") => {
    if (savingSection !== null) return;
    setSavingSection("turnstile");
    try {
      const next = await updateRuntimeOpsConfig(
        target === "site"
          ? { clearTurnstileSiteKey: true }
          : { clearTurnstileSecretKey: true },
      );
      setConfig(next);
      if (target === "site") setTurnstileSiteKey(next.turnstileSiteKey);
      else setTurnstileSecretInput("");
      toast.success(
        target === "site"
          ? "已清除网页存储的 Turnstile Site Key"
          : "已清除网页存储的 Turnstile Secret Key",
      );
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleClearTurnstileAll = async () => {
    if (savingSection !== null) return;
    setSavingSection("turnstile");
    try {
      const next = await updateRuntimeOpsConfig({
        clearTurnstileSiteKey: true,
        clearTurnstileSecretKey: true,
      });
      setConfig(next);
      setTurnstileSiteKey(next.turnstileSiteKey);
      setTurnstileSecretInput("");
      toast.success("已清除整组 Turnstile 配置，回退至环境变量");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  // 4. 海外图片本地缓存操作
  const handleRefreshCacheStats = async () => {
    if (refreshingStats) return;
    setRefreshingStats(true);
    try {
      const stats = await getImageCacheStats();
      setCacheStats(stats);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setRefreshingStats(false);
    }
  };

  const handleSaveCacheLimit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cacheLimitDirty || savingSection !== null) return;
    const mb = Number(cacheMaxMbInput.trim());
    if (!Number.isInteger(mb) || mb < 64 || mb > 102400) {
      setCacheMaxMbError("缓存上限须为 64 至 102400 之间的整数（MB）");
      return;
    }
    setCacheMaxMbError(null);
    setSavingSection("cacheLimit");
    try {
      const next = await updateRuntimeOpsConfig({ imageCacheMaxMb: mb });
      setConfig(next);
      setCacheMaxMbInput(String(next.imageCacheMaxMb));
      const stats = await getImageCacheStats();
      setCacheStats(stats);
      toast.success("海外图片缓存上限已更新");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleResetCacheLimit = async () => {
    if (savingSection !== null) return;
    setSavingSection("cacheLimit");
    try {
      const next = await updateRuntimeOpsConfig({ resetImageCacheMaxMb: true });
      setConfig(next);
      setCacheMaxMbInput(String(next.imageCacheMaxMb));
      setCacheMaxMbError(null);
      const stats = await getImageCacheStats();
      setCacheStats(stats);
      toast.success("已恢复海外图片缓存默认上限");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handlePruneCache = async (mode: "limit" | "all") => {
    if (pruningMode) return;
    setPruningMode(mode);
    try {
      const res = await pruneImageCache(mode);
      setCacheStats(res.stats);
      if (mode === "all") {
        setConfirmClearAllOpen(false);
        toast.success(
          `已清空全部缓存（移除 ${res.removedFiles} 个文件，释放 ${formatBytes(res.freedBytes)}）`,
        );
      } else if (res.removedFiles > 0) {
        toast.success(
          `已按上限清理 ${res.removedFiles} 个旧缓存文件，释放 ${formatBytes(res.freedBytes)}`,
        );
      } else {
        toast.info("当前磁盘占用未超出上限，无需清理");
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setPruningMode(null);
    }
  };

  if (loading && !config) {
    return (
      <div aria-busy="true" className="space-y-4">
        <Skeleton className="h-44 w-full rounded-card" />
        <Skeleton className="h-40 w-full rounded-card" />
        <Skeleton className="h-52 w-full rounded-card" />
        <Skeleton className="h-52 w-full rounded-card" />
      </div>
    );
  }

  if (loadError && !config) {
    return (
      <div className="rounded-card border border-line bg-surface overflow-hidden">
        <AdminStateView
          variant="error"
          title="加载运行与安全配置失败"
          message={loadError}
          retryLabel="重新加载"
          onRetry={() => void loadAll()}
        />
      </div>
    );
  }

  if (!config) return null;

  const usageRatio =
    cacheStats && cacheStats.maxBytes > 0
      ? Math.min(100, Math.round((cacheStats.totalBytes / cacheStats.maxBytes) * 100))
      : 0;
  const usageToneClass =
    usageRatio >= 100
      ? "bg-status-danger"
      : usageRatio >= 85
        ? "bg-status-warn"
        : "bg-accent";

  return (
    <div className="space-y-4 min-w-0">
      {/* 卡片 1：直播 Webhook 接收密钥 */}
      <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <KeyRound
                className="size-4 text-ink-secondary shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-ink">
                直播 Webhook 接收密钥
              </h2>
              <SecretSourceBadge field={config.liveIngestToken} />
            </div>
            <p className="text-xs text-ink-muted">
              用于校验国内节点向{" "}
              <code className="font-mono text-ink-secondary">
                POST /api/ingest/live-webhook
              </code>{" "}
              推送开播/下播事件时的 Bearer Token（对应环境变量{" "}
              <code className="font-mono text-ink-secondary">LIVE_INGEST_TOKEN</code>）。
            </p>
          </div>
          {config.updatedAt ? (
            <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
              更新于 {formatBeijingDateTime(config.updatedAt)}
            </span>
          ) : null}
        </div>

        <form onSubmit={handleSaveWebhook} noValidate>
          <div className="px-5 py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
              <span className="font-mono tabular-nums">
                {config.liveIngestToken.configured
                  ? `当前脱敏值：${config.liveIngestToken.masked ?? "已配置"}`
                  : "当前未配置密钥，Webhook 接收端将拒绝所有推送请求"}
              </span>
              {config.liveIngestToken.source === "db" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-xs text-ink-secondary hover:text-status-danger"
                  disabled={isAnySaving}
                  onClick={() => void handleClearWebhook()}
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                  清除网页存储
                </Button>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ops-webhook-token"
                className="block text-xs font-medium text-ink-secondary"
              >
                新接收密钥（留空保持不变）
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  id="ops-webhook-token"
                  type={webhookJustGenerated ? "text" : "password"}
                  autoComplete="new-password"
                  spellCheck={false}
                  value={webhookTokenInput}
                  disabled={savingWebhook}
                  placeholder={
                    config.liveIngestToken.configured
                      ? "已配置，留空保持不变；输入或生成新密钥可覆盖"
                      : "输入或点击右侧一键生成 64 位随机密钥"
                  }
                  className="font-mono flex-1"
                  onChange={(e) => {
                    setWebhookTokenInput(e.target.value);
                    setWebhookJustGenerated(false);
                  }}
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingWebhook}
                    onClick={handleGenerateWebhookToken}
                  >
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    生成 64 位密钥
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!webhookTokenInput.trim()}
                    aria-label="复制新密钥"
                    onClick={() => void handleCopyWebhookToken()}
                  >
                    {copiedWebhook ? (
                      <Check className="size-3.5 text-status-ok" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    {copiedWebhook ? "已复制" : "复制"}
                  </Button>
                </div>
              </div>
              {webhookJustGenerated ? (
                <p className="text-xs text-status-warn">
                  已生成 64 位随机十六进制密钥，请立即复制并同步更新国内 bili-live-tracker 的推送密钥，然后点击下方「保存密钥」生效。
                </p>
              ) : null}
            </div>
          </div>

          <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-end gap-2">
            {webhookDirty ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={savingWebhook}
                onClick={() => {
                  setWebhookTokenInput("");
                  setWebhookJustGenerated(false);
                }}
                className="text-ink-secondary hover:text-ink"
              >
                放弃更改
              </Button>
            ) : null}
            <Button
              type="submit"
              size="sm"
              disabled={!webhookDirty || isAnySaving}
            >
              {savingWebhook ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              保存密钥
            </Button>
          </div>
        </form>
      </section>

      {/* 卡片 2：直播状态兜底轮询 */}
      <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Radio
                className="size-4 text-ink-secondary shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-ink">直播状态兜底轮询</h2>
              <PlainSourceBadge
                source={
                  config.livePollEnabledSource === "db" ||
                  config.livePollIntervalSource === "db"
                    ? "db"
                    : config.livePollEnabledSource
                }
              />
            </div>
            <p className="text-xs text-ink-muted">
              当国内节点 Webhook 暂时不可达时，由本站进程定时向 B 站探测直播状态；保存后立即热重载，无需重启容器。
            </p>
          </div>
        </div>

        <form onSubmit={handleSavePoll} noValidate>
          <div className="px-5 py-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-ink">
                    启用进程内兜底轮询
                  </span>
                  <PlainSourceBadge source={config.livePollEnabledSource} />
                </div>
                <p className="text-xs text-ink-muted">
                  关闭后仅依赖外部 Webhook 推送更新直播状态。
                </p>
              </div>
              <Switch
                checked={pollEnabled}
                disabled={savingPoll}
                aria-label="启用直播状态兜底轮询"
                onCheckedChange={setPollEnabled}
              />
            </div>

            <div className="pt-3.5 border-t border-line/70 space-y-1.5 max-w-xs">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ops-poll-interval"
                  className="text-xs font-medium text-ink-secondary"
                >
                  轮询间隔（秒）
                </label>
                <PlainSourceBadge source={config.livePollIntervalSource} />
              </div>
              <Input
                id="ops-poll-interval"
                type="number"
                min={30}
                max={3600}
                step={1}
                disabled={savingPoll}
                value={pollIntervalSec}
                aria-invalid={Boolean(pollIntervalError)}
                className="font-mono tabular-nums"
                onChange={(e) => {
                  setPollIntervalSec(e.target.value);
                  if (pollIntervalError) setPollIntervalError(null);
                }}
              />
              {pollIntervalError ? (
                <p className="text-xs text-status-danger">{pollIntervalError}</p>
              ) : (
                <p className="text-[11px] text-ink-muted">
                  允许范围 30–3600 秒（默认 120 秒）。
                </p>
              )}
            </div>
          </div>

          <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={
                isAnySaving ||
                (config.livePollEnabledSource !== "db" &&
                  config.livePollIntervalSource !== "db")
              }
              onClick={() => void handleResetPoll()}
              className="text-ink-muted hover:text-ink"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              恢复默认 / 环境变量
            </Button>
            <div className="flex items-center gap-2">
              {pollDirty ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={savingPoll}
                  onClick={() => {
                    setPollEnabled(config.livePollEnabled);
                    setPollIntervalSec(
                      String(Math.round(config.livePollIntervalMs / 1000)),
                    );
                    setPollIntervalError(null);
                  }}
                  className="text-ink-secondary hover:text-ink"
                >
                  放弃更改
                </Button>
              ) : null}
              <Button
                type="submit"
                size="sm"
                disabled={!pollDirty || isAnySaving}
              >
                {savingPoll ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                保存并热重载
              </Button>
            </div>
          </div>
        </form>
      </section>

      {/* 卡片 3：粉丝反馈防刷 / Turnstile 验证 */}
      <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck
                className="size-4 text-ink-secondary shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-ink">
                粉丝反馈防刷 / Turnstile 验证
              </h2>
            </div>
            <p className="text-xs text-ink-muted">
              为公开的「反馈与协助」表单配置 Cloudflare Turnstile 人机校验；Site Key 与 Secret Key 须成对配置或同时清空，Secret Key 以 AES-256-GCM 加密落库。
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveTurnstile} noValidate>
          <div className="px-5 py-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Site Key */}
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="ops-turnstile-site-key"
                    className="text-xs font-medium text-ink-secondary"
                  >
                    Turnstile Site Key
                  </label>
                  <div className="flex items-center gap-1.5">
                    <PlainSourceBadge source={config.turnstileSiteKeySource} />
                    {config.turnstileSiteKeySource === "db" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-5 px-1.5 text-[11px] text-ink-secondary hover:text-status-danger"
                        title="仅清除此项网页存储；若未配置对应环境变量，请使用底部一键清除整组配置"
                        disabled={isAnySaving}
                        onClick={() => void handleClearTurnstileKey("site")}
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                        清除
                      </Button>
                    ) : null}
                  </div>
                </div>
                <Input
                  id="ops-turnstile-site-key"
                  spellCheck={false}
                  value={turnstileSiteKey}
                  disabled={savingTurnstile}
                  placeholder="0x4AAAAAAA...（留空则不启用前端组件）"
                  className="font-mono"
                  onChange={(e) => setTurnstileSiteKey(e.target.value)}
                />
              </div>

              {/* Secret Key */}
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="ops-turnstile-secret-key"
                    className="text-xs font-medium text-ink-secondary"
                  >
                    Turnstile Secret Key
                  </label>
                  <div className="flex items-center gap-1.5">
                    <SecretSourceBadge field={config.turnstileSecretKey} />
                    {config.turnstileSecretKey.source === "db" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-5 px-1.5 text-[11px] text-ink-secondary hover:text-status-danger"
                        title="仅清除此项网页存储；若未配置对应环境变量，请使用底部一键清除整组配置"
                        disabled={isAnySaving}
                        onClick={() => void handleClearTurnstileKey("secret")}
                      >
                        <Trash2 className="size-3" aria-hidden="true" />
                        清除
                      </Button>
                    ) : null}
                  </div>
                </div>
                <Input
                  id="ops-turnstile-secret-key"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  value={turnstileSecretInput}
                  disabled={savingTurnstile}
                  placeholder={
                    config.turnstileSecretKey.configured
                      ? `已配置（${config.turnstileSecretKey.masked ?? "已加密"}），留空保持不变`
                      : "输入服务端校验 Secret Key"
                  }
                  className="font-mono"
                  onChange={(e) => setTurnstileSecretInput(e.target.value)}
                />
              </div>
            </div>

            <p className="text-[11px] text-ink-muted">
              注意：Turnstile Site Key 与 Secret Key 须成对有效或同时清空，单独清空其中一项（且无环境变量兜底）将被服务端拒绝；如需停用网页覆盖并回退环境变量，请点击下方「一键清除整组 Turnstile 配置」。
            </p>

            {/* 算术题回退开关 */}
            <div className="pt-3.5 border-t border-line/70 flex items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-ink">
                    允许算术题回退
                  </span>
                  <PlainSourceBadge
                    source={config.suggestionAllowMathFallbackSource}
                  />
                </div>
                <p className="text-xs text-ink-muted">
                  未配置 Turnstile 时自动启用内置算术题；配置后可按需开启算术题回退，避免部分访客因网络无法加载 Turnstile 而无法提交反馈。
                </p>
              </div>
              <Switch
                checked={allowMathFallback}
                disabled={savingTurnstile}
                aria-label="允许算术题回退"
                onCheckedChange={setAllowMathFallback}
              />
            </div>
          </div>

          <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={
                isAnySaving ||
                (config.turnstileSiteKeySource !== "db" &&
                  config.turnstileSecretKey.source !== "db")
              }
              onClick={() => void handleClearTurnstileAll()}
              className="text-ink-muted hover:text-status-danger"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              一键清除整组 Turnstile 配置（回退环境变量）
            </Button>
            <div className="flex items-center gap-2">
              {turnstileDirty ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={savingTurnstile}
                  onClick={() => {
                    setTurnstileSiteKey(config.turnstileSiteKey);
                    setTurnstileSecretInput("");
                    setAllowMathFallback(config.suggestionAllowMathFallback);
                  }}
                  className="text-ink-secondary hover:text-ink"
                >
                  放弃更改
                </Button>
              ) : null}
              <Button
                type="submit"
                size="sm"
                disabled={!turnstileDirty || isAnySaving}
              >
                {savingTurnstile ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                保存防刷配置
              </Button>
            </div>
          </div>
        </form>
      </section>

      {/* 卡片 4：海外图片本地缓存 */}
      <section className="rounded-card border border-line bg-surface overflow-hidden min-w-0">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <HardDrive
                className="size-4 text-ink-secondary shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-ink">海外图片本地缓存</h2>
              <PlainSourceBadge source={config.imageCacheMaxMbSource} />
            </div>
            <p className="text-xs text-ink-muted">
              白名单海外作品图经{" "}
              <code className="font-mono text-ink-secondary">/api/media/proxy</code>{" "}
              落盘缓存于数据目录，避免国内访客直连裂图。
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshingStats || Boolean(pruningMode)}
            onClick={() => void handleRefreshCacheStats()}
          >
            <RefreshCw
              className={cn("size-3.5", refreshingStats && "animate-spin")}
              aria-hidden="true"
            />
            刷新统计
          </Button>
        </div>

        <div className="px-5 py-4 space-y-4">
          {/* 磁盘统计概览与进度条 */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-line bg-surface-muted/40 px-3.5 py-2.5">
                <div className="text-[11px] text-ink-muted">已缓存文件</div>
                <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-ink">
                  {cacheStats ? cacheStats.fileCount.toLocaleString("zh-CN") : "—"}
                  <span className="ml-1 text-xs font-normal text-ink-muted">
                    个
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surface-muted/40 px-3.5 py-2.5">
                <div className="text-[11px] text-ink-muted">当前磁盘占用</div>
                <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-ink">
                  {cacheStats ? formatBytes(cacheStats.totalBytes) : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surface-muted/40 px-3.5 py-2.5">
                <div className="text-[11px] text-ink-muted">配置上限</div>
                <div className="mt-0.5 text-base font-semibold font-mono tabular-nums text-ink">
                  {cacheStats
                    ? `${cacheStats.maxMb.toLocaleString("zh-CN")} MB`
                    : `${config.imageCacheMaxMb.toLocaleString("zh-CN")} MB`}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>缓存空间使用率</span>
                <span className="font-mono tabular-nums">{usageRatio}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="海外图片缓存空间使用率"
                aria-valuenow={usageRatio}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full rounded-full bg-surface-muted overflow-hidden"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-200",
                    usageToneClass,
                  )}
                  style={{ width: `${usageRatio}%` }}
                />
              </div>
            </div>
          </div>

          {/* 上限编辑表单 */}
          <form
            onSubmit={handleSaveCacheLimit}
            noValidate
            className="pt-3.5 border-t border-line/70 space-y-2"
          >
            <label
              htmlFor="ops-image-cache-max-mb"
              className="block text-xs font-medium text-ink-secondary"
            >
              缓存容量上限（MB，范围 64–102400）
            </label>
            <div className="flex flex-wrap items-start gap-2">
              <div className="w-44 space-y-1">
                <Input
                  id="ops-image-cache-max-mb"
                  type="number"
                  min={64}
                  max={102400}
                  step={1}
                  disabled={savingCacheLimit}
                  value={cacheMaxMbInput}
                  aria-invalid={Boolean(cacheMaxMbError)}
                  className="font-mono tabular-nums"
                  onChange={(e) => {
                    setCacheMaxMbInput(e.target.value);
                    if (cacheMaxMbError) setCacheMaxMbError(null);
                  }}
                />
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={!cacheLimitDirty || isAnySaving}
              >
                {savingCacheLimit ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                保存上限
              </Button>
              {cacheLimitDirty ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={savingCacheLimit}
                  onClick={() => {
                    setCacheMaxMbInput(String(config.imageCacheMaxMb));
                    setCacheMaxMbError(null);
                  }}
                  className="text-ink-secondary hover:text-ink"
                >
                  放弃更改
                </Button>
              ) : null}
              {config.imageCacheMaxMbSource === "db" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isAnySaving}
                  onClick={() => void handleResetCacheLimit()}
                  className="text-ink-muted hover:text-ink"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  恢复默认
                </Button>
              ) : null}
            </div>
            {cacheMaxMbError ? (
              <p className="text-xs text-status-danger">{cacheMaxMbError}</p>
            ) : null}
          </form>
        </div>

        <div className="px-5 py-3 border-t border-line bg-surface-muted/30 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-ink-muted">
            按上限清理会优先淘汰最久未访问的缓存文件；清空后下次访问自动回源重建。
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(pruningMode)}
              onClick={() => void handlePruneCache("limit")}
            >
              {pruningMode === "limit" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              按上限清理
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="text-status-danger hover:text-status-danger"
              disabled={Boolean(pruningMode) || (cacheStats?.fileCount ?? 0) === 0}
              onClick={() => setConfirmClearAllOpen(true)}
            >
              {pruningMode === "all" ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="size-3.5" aria-hidden="true" />
              )}
              清空全部缓存
            </Button>
          </div>
        </div>
      </section>

      <AdminConfirmDialog
        open={confirmClearAllOpen}
        onOpenChange={(open) => {
          if (!open && pruningMode !== "all") setConfirmClearAllOpen(false);
        }}
        title="清空全部海外图片本地缓存？"
        description={`将删除本地磁盘中全部 ${cacheStats?.fileCount ?? 0} 个海外作品图缓存文件（共 ${formatBytes(cacheStats?.totalBytes ?? 0)}）。此操作不会影响数据库中的作品原图链接，但前台再次加载这些图片时需重新回源拉取。`}
        confirmLabel="确认清空全部"
        variant="destructive"
        busy={pruningMode === "all"}
        onConfirm={() => void handlePruneCache("all")}
      />
    </div>
  );
}
