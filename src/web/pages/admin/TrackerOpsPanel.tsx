import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  Bell,
  CheckCircle2,
  Download,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Server,
  SlidersHorizontal,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { getCookieStateMeta } from "@/shared/ingest";
import {
  deleteTrackerAlertChannel,
  getTrackerOpsConfig,
  getTrackerRuntimeSettings,
  listTrackerAlertChannels,
  patchTrackerAlertChannel,
  patchTrackerRuntimeSettings,
  probeTrackerHealth,
  resetTrackerRuntimeSettings,
  saveTrackerOpsConfig,
  syncLivesFromTrackerApi,
  testTrackerAlertChannel,
  type ArchiveSyncSecretFieldDto,
  type TrackerAlertChannelDto,
  type TrackerAlertChannelsResponse,
  type TrackerHealthProbeResponse,
  type TrackerOpsConfigDto,
  type TrackerRuntimeSettingsSnapshotDto,
  type TrackerSyncLivesResponse,
} from "@/web/api/admin";
import { AdminConfirmDialog, AdminStateView } from "@/web/components/admin";
import { Badge, Button, Input, Skeleton, Switch, toast } from "@/web/components/ui";
import { extractErrorMessage, formatBeijingDateTime, isAbortError } from "@/web/pages/admin/adminUtils";
import { TrackerAlertChannelDialog } from "./TrackerAlertChannelDialog";
import { TrackerBiliQrCard } from "./TrackerBiliQrCard";

interface RuntimeFieldMeta {
  key: string;
  label: string;
  hint: string;
  kind: "boolean" | "number" | "string" | "secret";
  group: "gateway" | "tracker" | "alert";
  unit?: string;
  fullWidth?: boolean;
}

const RUNTIME_FIELDS: readonly RuntimeFieldMeta[] = [
  { key: "biliGatewayEnabled", label: "启用 Bili Gateway (/api/bili/*)", hint: "关闭时所有网关只读接口返回 404，不影响 45s 直播心跳", kind: "boolean", group: "gateway" },
  { key: "biliGatewayToken", label: "Bili Gateway Token", hint: "留空不改；热改后请同步更新自动采集设置中的网关 Token", kind: "secret", group: "gateway" },
  { key: "biliGatewayMinDelayMs", label: "串行最小间隔", hint: "网关请求 B 站最小随机间隔", kind: "number", group: "gateway", unit: "ms" },
  { key: "biliGatewayMaxDelayMs", label: "串行最大间隔", hint: "须大于等于最小间隔", kind: "number", group: "gateway", unit: "ms" },
  { key: "biliGatewayTimeoutMs", label: "网关上游超时", hint: "单次请求 B 站超时时间", kind: "number", group: "gateway", unit: "ms" },
  { key: "biliGatewayCircuitCooldownSec", label: "风控熔断冷却", hint: "触发 412/429/-352 后冷却时长", kind: "number", group: "gateway", unit: "秒" },
  { key: "biliUserAgent", label: "B 站请求 User-Agent", hint: "网关与直播跟踪器请求 B 站使用的 UA，不能为空", kind: "string", group: "gateway", fullWidth: true },
  { key: "pollIntervalMs", label: "直播轮询间隔", hint: "默认 45000ms", kind: "number", group: "tracker", unit: "ms" },
  { key: "sampleIntervalMs", label: "在线/观看采样间隔", hint: "开播期间采样间隔", kind: "number", group: "tracker", unit: "ms" },
  { key: "biliHttpTimeoutMs", label: "直播跟踪 B 站超时", hint: "直播轮询请求 B 站接口的超时时间", kind: "number", group: "tracker", unit: "ms" },
  { key: "biliBatchDelayMs", label: "直播跟踪批次间隔", hint: "多主播轮询批次间延迟", kind: "number", group: "tracker", unit: "ms" },
  { key: "mergeWindowMs", label: "断流重连合并窗口", hint: "默认 600000ms (10 分钟)", kind: "number", group: "tracker", unit: "ms" },
  { key: "offlineGraceMs", label: "下播判定宽限窗口", hint: "默认 300000ms (5 分钟)", kind: "number", group: "tracker", unit: "ms" },
  { key: "downloadCovers", label: "本地缓存直播封面", hint: "是否将封面与头像下载到国内节点本地目录", kind: "boolean", group: "tracker" },
  { key: "publicApiKey", label: "Public API Key", hint: "留空不改；保护 /api/v1/channels/* 公共查询接口", kind: "secret", group: "tracker" },
  { key: "webhookTimeoutMs", label: "Webhook 投递超时", hint: "单次推送超时时间", kind: "number", group: "tracker", unit: "ms" },
  { key: "webhookPollIntervalMs", label: "Webhook 队列轮询", hint: "Outbox 队列检查间隔", kind: "number", group: "tracker", unit: "ms" },
  { key: "alertMessagePrefix", label: "告警消息前缀", hint: "推送到 OneBot / SMTP / Webhook 的统一前缀", kind: "string", group: "alert" },
  { key: "alertCookieExpiredCooldownMs", label: "Cookie 过期告警冷却", hint: "默认 86400000ms (24 小时)", kind: "number", group: "alert", unit: "ms" },
  { key: "alertRiskControlCooldownMs", label: "风控告警冷却", hint: "默认 10800000ms (3 小时)", kind: "number", group: "alert", unit: "ms" },
  { key: "alertHttpTimeoutMs", label: "告警 HTTP 推送超时", hint: "OneBot / Webhook 告警超时时间", kind: "number", group: "alert", unit: "ms" },
];

function SecretStatusHint({
  label,
  field,
  onClear,
  clearing,
}: {
  label: string;
  field: ArchiveSyncSecretFieldDto;
  onClear: () => void;
  clearing: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
      <div className="flex items-center gap-1.5">
        <KeyRound className="size-3.5 text-ink-muted" aria-hidden="true" />
        {field.configured ? (
          <span>
            {label}已配置（{field.source === "db" ? "网页加密存储" : "环境变量 .env"}
            {field.masked ? ` · ${field.masked}` : ""}）
          </span>
        ) : (
          <span className="text-ink-muted">未配置{label}</span>
        )}
      </div>
      {field.source === "db" && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-xs text-ink-secondary hover:text-status-danger"
          disabled={clearing}
          onClick={onClear}
        >
          <Trash2 className="size-3" aria-hidden="true" />
          清除网页存储
        </Button>
      )}
    </div>
  );
}

function channelTypeLabel(type: TrackerAlertChannelDto["type"]): string {
  if (type === "onebot") return "OneBot / NapCat";
  if (type === "smtp") return "SMTP 邮件";
  return "Webhook";
}

function summarizeAlertConfig(ch: TrackerAlertChannelDto): string {
  const cfg = ch.config ?? {};
  if (ch.type === "onebot") {
    const target = cfg.targetType === "private" ? `私聊 ${cfg.targetId ?? ""}` : `群聊 ${cfg.targetId ?? ""}`;
    return `${String(cfg.apiUrl ?? "")} · ${target}`;
  }
  if (ch.type === "smtp") {
    return `${String(cfg.host ?? "")}:${String(cfg.port ?? 465)} · ${String(cfg.to || cfg.user || "")}`;
  }
  return `${String(cfg.format ?? "generic")} · ${String(cfg.url ?? "")}`;
}

function parseDraftNumber(raw: unknown): {
  empty: boolean;
  valid: boolean;
  value?: number;
} {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && Number.isInteger(raw)
      ? { empty: false, valid: true, value: raw }
      : { empty: false, valid: false };
  }
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") {
    return { empty: true, valid: false };
  }
  const num = Number(text);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { empty: false, valid: false };
  }
  return { empty: false, valid: true, value: num };
}

export function TrackerOpsPanel() {
  const [config, setConfig] = useState<TrackerOpsConfigDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Local connection form
  const [trackerUrl, setTrackerUrl] = useState("");
  const [adminApiToken, setAdminApiToken] = useState("");
  const [publicApiKey, setPublicApiKey] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  // Health probe
  const [probing, setProbing] = useState(false);
  const [healthProbe, setHealthProbe] = useState<TrackerHealthProbeResponse | null>(null);

  // Live sessions backfill
  const [syncDate, setSyncDate] = useState("");
  const [syncLimit, setSyncLimit] = useState("100");
  const [syncIncludeShort, setSyncIncludeShort] = useState(false);
  const [syncIncludeActive, setSyncIncludeActive] = useState(false);
  const [syncingLives, setSyncingLives] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<TrackerSyncLivesResponse | null>(null);

  // Remote runtime settings
  const [remoteSettings, setRemoteSettings] = useState<TrackerRuntimeSettingsSnapshotDto | null>(null);
  const [remoteDraft, setRemoteDraft] = useState<Record<string, unknown>>({});
  const [remoteSecrets, setRemoteSecrets] = useState<Record<string, string>>({});
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [savingRemote, setSavingRemote] = useState(false);
  const [resettingKey, setResettingKey] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // Remote alert channels
  const [alertData, setAlertData] = useState<TrackerAlertChannelsResponse | null>(null);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<TrackerAlertChannelDto | null>(null);
  const [deletingChannel, setDeletingChannel] = useState<TrackerAlertChannelDto | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);
  const [togglingChannelId, setTogglingChannelId] = useState<string | null>(null);

  const hydrateRemoteDraft = useCallback((snapshot: TrackerRuntimeSettingsSnapshotDto) => {
    setRemoteSettings(snapshot);
    const nextDraft: Record<string, unknown> = {};
    for (const field of RUNTIME_FIELDS) {
      if (field.kind === "secret") continue;
      nextDraft[field.key] = snapshot.values[field.key];
    }
    setRemoteDraft(nextDraft);
    setRemoteSecrets({});
  }, []);

  const loadRemoteAdminData = useCallback(async (signal?: AbortSignal) => {
    setLoadingRemote(true);
    setLoadingAlerts(true);
    setRemoteError(null);
    setAlertsError(null);
    const [settingsRes, alertsRes] = await Promise.allSettled([
      getTrackerRuntimeSettings(signal),
      listTrackerAlertChannels(signal),
    ]);
    if (settingsRes.status === "fulfilled") {
      hydrateRemoteDraft(settingsRes.value.snapshot);
    } else if (!isAbortError(settingsRes.reason)) {
      setRemoteError(extractErrorMessage(settingsRes.reason));
    }
    if (alertsRes.status === "fulfilled") {
      setAlertData(alertsRes.value);
    } else if (!isAbortError(alertsRes.reason)) {
      setAlertsError(extractErrorMessage(alertsRes.reason));
    }
    setLoadingRemote(false);
    setLoadingAlerts(false);
  }, [hydrateRemoteDraft]);

  const loadInitial = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getTrackerOpsConfig(signal);
      setConfig(res.config);
      setTrackerUrl(res.config.trackerUrl);
      setAdminApiToken("");
      setPublicApiKey("");
      if (res.config.effectiveBaseUrl && res.config.adminApiToken.configured) {
        void loadRemoteAdminData(signal);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [loadRemoteAdminData]);

  useEffect(() => {
    const controller = new AbortController();
    void loadInitial(controller.signal);
    return () => controller.abort();
  }, [loadInitial]);

  const configDirty = useMemo(() => {
    if (!config) return false;
    return (
      trackerUrl.trim() !== config.trackerUrl ||
      adminApiToken.trim().length > 0 ||
      publicApiKey.trim().length > 0
    );
  }, [config, trackerUrl, adminApiToken, publicApiKey]);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await saveTrackerOpsConfig({
        trackerUrl: trackerUrl.trim(),
        ...(adminApiToken.trim() ? { adminApiToken: adminApiToken.trim() } : {}),
        ...(publicApiKey.trim() ? { publicApiKey: publicApiKey.trim() } : {}),
      });
      setConfig(res.config);
      setTrackerUrl(res.config.trackerUrl);
      setAdminApiToken("");
      setPublicApiKey("");
      toast.success("节点连接凭据已保存");
      if (res.config.effectiveBaseUrl && res.config.adminApiToken.configured) {
        void loadRemoteAdminData();
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearSecret = async (which: "admin" | "public") => {
    setSavingConfig(true);
    try {
      const res = await saveTrackerOpsConfig(
        which === "admin" ? { clearAdminApiToken: true } : { clearPublicApiKey: true },
      );
      setConfig(res.config);
      toast.success("已清除网页加密存储的凭据");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleProbeHealth = async () => {
    setProbing(true);
    try {
      const res = await probeTrackerHealth();
      setHealthProbe(res);
      if (res.reachable) toast.success(`国内节点在线（${res.latencyMs ?? 0}ms）`);
      else toast.error(res.error || "国内节点不可达");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setProbing(false);
    }
  };

  const handleSyncLives = async (e: FormEvent) => {
    e.preventDefault();
    const limitNum = Number(syncLimit);
    if (!Number.isInteger(limitNum) || limitNum < 1 || limitNum > 200) {
      toast.error("拉取数量上限须为 1–200 之间的整数");
      return;
    }
    if (syncDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(syncDate.trim())) {
      toast.error("日期格式须为 YYYY-MM-DD");
      return;
    }
    setSyncingLives(true);
    try {
      const res = await syncLivesFromTrackerApi({
        ...(syncDate.trim() ? { date: syncDate.trim() } : {}),
        limit: limitNum,
        includeShort: syncIncludeShort,
        includeActive: syncIncludeActive,
      });
      setLastSyncResult(res);
      toast.success(`补拉完成：获取 ${res.fetched} 场，新增 ${res.imported} 场，更新 ${res.updated} 场`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSyncingLives(false);
    }
  };

  const { remotePatch, invalidNumberFields } = useMemo(() => {
    if (!remoteSettings) {
      return {
        remotePatch: {} as Record<string, unknown>,
        invalidNumberFields: [] as Array<{ field: RuntimeFieldMeta; empty: boolean }>,
      };
    }
    const patch: Record<string, unknown> = {};
    const invalidNumbers: Array<{ field: RuntimeFieldMeta; empty: boolean }> = [];
    for (const field of RUNTIME_FIELDS) {
      if (field.kind === "secret") {
        const val = (remoteSecrets[field.key] ?? "").trim();
        if (val) patch[field.key] = val;
        continue;
      }
      const orig = remoteSettings.values[field.key];
      const curr = remoteDraft[field.key];
      if (field.kind === "number") {
        const parsed = parseDraftNumber(curr);
        if (!parsed.valid || parsed.value === undefined) {
          invalidNumbers.push({ field, empty: parsed.empty });
        } else if (parsed.value !== orig) {
          patch[field.key] = parsed.value;
        }
      } else if (curr !== orig) {
        patch[field.key] = curr;
      }
    }
    return { remotePatch: patch, invalidNumberFields: invalidNumbers };
  }, [remoteSettings, remoteDraft, remoteSecrets]);

  const remoteDirty = Object.keys(remotePatch).length > 0 || invalidNumberFields.length > 0;

  const handleSaveRemoteSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (invalidNumberFields.length > 0) {
      const first = invalidNumberFields[0];
      toast.error(
        first.empty
          ? `「${first.field.label}」不能为空，请输入有效整数`
          : `「${first.field.label}」须为有效整数`,
      );
      return;
    }
    if (Object.keys(remotePatch).length === 0) return;
    setSavingRemote(true);
    try {
      const res = await patchTrackerRuntimeSettings(remotePatch);
      hydrateRemoteDraft(res.snapshot);
      toast.success("国内节点运行时配置已热更新");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSavingRemote(false);
    }
  };

  const handleResetRemoteKey = async (key: string) => {
    setResettingKey(key);
    try {
      const res = await resetTrackerRuntimeSettings(key);
      setRemoteSettings(res.snapshot);
      const fieldMeta = RUNTIME_FIELDS.find((f) => f.key === key);
      if (fieldMeta?.kind === "secret") {
        setRemoteSecrets((prev) => {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      } else {
        setRemoteDraft((prev) => ({
          ...prev,
          [key]: res.snapshot.values[key],
        }));
      }
      toast.success(`已恢复 ${key} 为 .env 默认值`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setResettingKey(null);
    }
  };

  const handleResetAllRemote = async () => {
    setResettingKey("__all__");
    try {
      const res = await resetTrackerRuntimeSettings();
      hydrateRemoteDraft(res.snapshot);
      toast.success("已重置国内节点全部运行时覆盖项");
      setConfirmResetAll(false);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setResettingKey(null);
    }
  };

  const handleToggleAlertChannel = async (ch: TrackerAlertChannelDto, nextEnabled: boolean) => {
    setTogglingChannelId(ch.id);
    try {
      const res = await patchTrackerAlertChannel(ch.id, { enabled: nextEnabled });
      setAlertData((prev) =>
        prev ? { ...prev, items: prev.items.map((item) => (item.id === ch.id ? res.item : item)) } : prev,
      );
      toast.success(nextEnabled ? `已启用「${ch.name}」` : `已停用「${ch.name}」`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTogglingChannelId(null);
    }
  };

  const handleTestAlertChannel = async (ch: TrackerAlertChannelDto) => {
    setTestingChannelId(ch.id);
    try {
      await testTrackerAlertChannel(ch.id);
      toast.success(`测试告警已发送至「${ch.name}」`);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTestingChannelId(null);
    }
  };

  const handleDeleteAlertChannel = async () => {
    if (!deletingChannel) return;
    setDeletingBusy(true);
    try {
      await deleteTrackerAlertChannel(deletingChannel.id);
      setAlertData((prev) =>
        prev ? { ...prev, items: prev.items.filter((item) => item.id !== deletingChannel.id) } : prev,
      );
      toast.success(`已删除报警渠道「${deletingChannel.name}」`);
      setDeletingChannel(null);
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setDeletingBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-36 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !config) {
    return <AdminStateView variant="error" message={error || "无法加载节点运维配置"} onRetry={() => void loadInitial()} />;
  }

  const canAccessAdmin = Boolean(config.effectiveBaseUrl && config.adminApiToken.configured);
  const trackerConnectionKey = `${config.effectiveBaseUrl ?? ""}::${config.adminApiToken.source ?? ""}::${config.adminApiToken.masked ?? ""}`;
  const cookieMeta = healthProbe?.health?.biliGateway
    ? getCookieStateMeta(healthProbe.health.biliGateway.cookieState)
    : null;

  return (
    <div className="space-y-6">
      {/* 1. 节点连接凭据与健康探测 */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Server className="size-4 text-accent" aria-hidden="true" />
              国内节点连接与健康探测（bili-live-tracker）
            </h3>
            <p className="text-xs text-ink-secondary">
              用于从本后台补拉历史直播场次、热改国内节点运行时参数及管理 OneBot / SMTP / Webhook 远程报警渠道。
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={probing || !config.effectiveBaseUrl}
            onClick={() => void handleProbeHealth()}
          >
            {probing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Activity aria-hidden="true" />}
            探测节点健康
          </Button>
        </div>

        <form onSubmit={(e) => void handleSaveConfig(e)} className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="space-y-1.5">
            <label htmlFor="tracker-url" className="text-xs font-medium text-ink">
              节点基地址（可选，留空自动复用自动采集中的 Bili Gateway 地址）
            </label>
            <Input
              id="tracker-url"
              value={trackerUrl}
              placeholder={config.effectiveBaseUrl || "https://bili.example.com"}
              spellCheck={false}
              onChange={(e) => setTrackerUrl(e.target.value)}
            />
            <p className="text-xs text-ink-muted">
              当前生效地址：
              {config.effectiveBaseUrl ? (
                <span className="font-mono text-ink-secondary">
                  {config.effectiveBaseUrl}（
                  {config.baseUrlSource === "custom"
                    ? "自定义"
                    : config.baseUrlSource === "env"
                      ? "环境变量 TRACKER_BASE_URL"
                      : "复用 Bili Gateway 地址"}
                  ）
                </span>
              ) : (
                <span className="text-status-warn">尚未配置</span>
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="tracker-admin-token" className="text-xs font-medium text-ink">
                ADMIN_API_TOKEN（管理接口凭据）
              </label>
              <Input
                id="tracker-admin-token"
                type="password"
                value={adminApiToken}
                placeholder="输入新 Token 将加密落库，留空保持不变"
                autoComplete="new-password"
                onChange={(e) => setAdminApiToken(e.target.value)}
              />
              <SecretStatusHint
                label="管理 Token "
                field={config.adminApiToken}
                clearing={savingConfig}
                onClear={() => void handleClearSecret("admin")}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tracker-public-key" className="text-xs font-medium text-ink">
                PUBLIC_API_KEY（公共查询接口密钥，可选）
              </label>
              <Input
                id="tracker-public-key"
                type="password"
                value={publicApiKey}
                placeholder="仅国内节点开启 PUBLIC_API_KEY 时填写"
                autoComplete="new-password"
                onChange={(e) => setPublicApiKey(e.target.value)}
              />
              <SecretStatusHint
                label="Public Key "
                field={config.publicApiKey}
                clearing={savingConfig}
                onClear={() => void handleClearSecret("public")}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-ink-muted">
              {config.updatedAt ? `上次更新：${formatBeijingDateTime(config.updatedAt)}` : "密钥基于 SESSION_SECRET AES-256-GCM 加密存储"}
            </span>
            <Button type="submit" size="sm" disabled={!configDirty || savingConfig}>
              {savingConfig ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
              保存连接凭据
            </Button>
          </div>
        </form>

        {healthProbe && (
          <div className="mt-4 border-t border-line pt-4 text-xs">
            {healthProbe.reachable && healthProbe.health ? (
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="space-y-0.5">
                  <div className="text-ink-muted">节点连通性</div>
                  <div className="flex items-center gap-1.5 font-medium text-status-ok tabular-nums">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    在线 · {healthProbe.latencyMs ?? 0}ms
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="text-ink-muted">直播轮询</div>
                  <div className="font-medium text-ink tabular-nums">
                    {healthProbe.health.poller?.enabledChannels ?? 0} 频道 · {healthProbe.health.poller?.activeStreams ?? 0} 开播中
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="text-ink-muted">Webhook 队列</div>
                  <div className="font-medium text-ink tabular-nums">
                    待发 {healthProbe.health.webhooks?.pendingDeliveries ?? 0} · 死信 {healthProbe.health.webhooks?.deadLetterDeliveries ?? 0}
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div className="text-ink-muted">Bili Gateway</div>
                  <div className="font-medium text-ink">
                    {healthProbe.health.biliGateway?.enabled ? (
                      <span>
                        已启用 · {cookieMeta?.label ?? healthProbe.health.biliGateway.cookieState}
                        {healthProbe.health.biliGateway.globalCircuitOpen
                          ? `（熔断冷却 ${healthProbe.health.biliGateway.cooldownRemainingSec}s）`
                          : ""}
                      </span>
                    ) : (
                      <span className="text-ink-muted">未开启</span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-status-danger">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{healthProbe.error || "无法连接国内节点"}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. 国内节点 B 站小号远程扫码登录 */}
      <TrackerBiliQrCard
        key={trackerConnectionKey}
        canAccessAdmin={canAccessAdmin}
        onAuthConfirmed={() => void handleProbeHealth()}
      />

      {/* 3. 历史直播场次一键补拉 */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Download className="size-4 text-accent" aria-hidden="true" />
            从国内节点补拉历史直播场次
          </h3>
          <p className="text-xs text-ink-secondary">
            调用国内节点 <span className="font-mono">/api/v1/channels/:uid/lives</span> 幂等同步到本地{" "}
            <span className="font-mono">live_sessions</span>，用于建站补档或 Webhook 死信后的场次兜底补齐。
          </p>
        </div>

        <form onSubmit={(e) => void handleSyncLives(e)} className="mt-4 space-y-3 border-t border-line pt-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="sync-date" className="text-xs font-medium text-ink">
                指定日期（可选）
              </label>
              <Input
                id="sync-date"
                value={syncDate}
                placeholder="YYYY-MM-DD，留空拉取最近"
                spellCheck={false}
                onChange={(e) => setSyncDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="sync-limit" className="text-xs font-medium text-ink">
                单次最多拉取条数（1–200）
              </label>
              <Input
                id="sync-limit"
                value={syncLimit}
                inputMode="numeric"
                onChange={(e) => setSyncLimit(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                size="sm"
                className="w-full sm:w-auto"
                disabled={syncingLives || !config.effectiveBaseUrl}
              >
                {syncingLives ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                立即补拉场次
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-ink-secondary">
            <label className="flex items-center gap-2">
              <Switch checked={syncIncludeShort} onCheckedChange={setSyncIncludeShort} />
              包含短场（&lt; 5 分钟）
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={syncIncludeActive} onCheckedChange={setSyncIncludeActive} />
              包含正在直播中的场次
            </label>
          </div>

          {lastSyncResult && (
            <p className="text-xs text-ink-secondary tabular-nums">
              最近一次补拉（UID {lastSyncResult.uid}）：获取 {lastSyncResult.fetched} 场 · 新增 {lastSyncResult.imported} 场 ·
              更新 {lastSyncResult.updated} 场 · 跳过 {lastSyncResult.skipped} 场
            </p>
          )}
        </form>
      </section>

      {/* 3. 远端运行时配置（热更新） */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <SlidersHorizontal className="size-4 text-accent" aria-hidden="true" />
              国内节点运行时配置（热更新）
            </h3>
            <p className="text-xs text-ink-secondary">
              对应国内节点 <span className="font-mono">/api/v1/admin/settings</span>，修改后即时生效并持久化到国内节点 SQLite，无需重启容器。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingRemote || !config.effectiveBaseUrl || !config.adminApiToken.configured}
              onClick={() => void loadRemoteAdminData()}
            >
              {loadingRemote ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
              刷新远端
            </Button>
            {remoteSettings && Object.keys(remoteSettings.overrides).length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resettingKey !== null}
                onClick={() => setConfirmResetAll(true)}
              >
                <RotateCcw aria-hidden="true" />
                全部恢复默认
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4 border-t border-line pt-4">
          {!config.effectiveBaseUrl || !config.adminApiToken.configured ? (
            <p className="text-xs text-ink-muted">
              请先在上方配置国内节点地址与 <span className="font-mono">ADMIN_API_TOKEN</span> 后加载远端运行时配置。
            </p>
          ) : loadingRemote && !remoteSettings ? (
            <Skeleton className="h-40 w-full rounded-lg" />
          ) : remoteError ? (
            <AdminStateView variant="error" message={remoteError} onRetry={() => void loadRemoteAdminData()} />
          ) : remoteSettings ? (
            <form onSubmit={(e) => void handleSaveRemoteSettings(e)} className="space-y-5">
              {(["gateway", "tracker", "alert"] as const).map((group) => {
                const groupTitle =
                  group === "gateway" ? "Bili Gateway 网关与风控" : group === "tracker" ? "直播追踪与 Webhook" : "告警策略";
                const fields = RUNTIME_FIELDS.filter((f) => f.group === group);
                return (
                  <div key={group} className="space-y-3">
                    <h4 className="text-xs font-semibold text-ink-secondary">{groupTitle}</h4>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {fields.map((field) => {
                        const source = remoteSettings.sources[field.key] ?? "env";
                        const isOverridden = source === "db";
                        return (
                          <div
                            key={field.key}
                            className={`space-y-1.5 rounded-lg border border-line bg-canvas p-3${field.fullWidth ? " sm:col-span-2" : ""}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-ink">{field.label}</span>
                              <div className="flex items-center gap-1.5">
                                {isOverridden && (
                                  <>
                                    <Badge variant="accent">已覆盖</Badge>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="size-6"
                                      aria-label={`恢复 ${field.label} 为默认值`}
                                      title="恢复 .env 默认值"
                                      disabled={resettingKey === field.key}
                                      onClick={() => void handleResetRemoteKey(field.key)}
                                    >
                                      {resettingKey === field.key ? (
                                        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                                      ) : (
                                        <RotateCcw className="size-3" aria-hidden="true" />
                                      )}
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>

                            {field.kind === "boolean" ? (
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <span className="text-xs text-ink-muted">{field.hint}</span>
                                <Switch
                                  checked={Boolean(remoteDraft[field.key])}
                                  onCheckedChange={(checked) =>
                                    setRemoteDraft((prev) => ({ ...prev, [field.key]: checked }))
                                  }
                                />
                              </div>
                            ) : field.kind === "secret" ? (
                              <>
                                <Input
                                  type="password"
                                  value={remoteSecrets[field.key] ?? ""}
                                  placeholder={
                                    remoteSettings.values[field.key]
                                      ? `已配置（${String(remoteSettings.values[field.key])}），留空不改`
                                      : "尚未配置，输入新密钥"
                                  }
                                  autoComplete="new-password"
                                  onChange={(e) =>
                                    setRemoteSecrets((prev) => ({ ...prev, [field.key]: e.target.value }))
                                  }
                                />
                                <p className="text-xs text-ink-muted">{field.hint}</p>
                              </>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <Input
                                    type={field.kind === "number" ? "number" : "text"}
                                    value={remoteDraft[field.key] === undefined ? "" : String(remoteDraft[field.key])}
                                    onChange={(e) =>
                                      setRemoteDraft((prev) => ({
                                        ...prev,
                                        [field.key]: field.kind === "number" ? e.target.value : e.target.value,
                                      }))
                                    }
                                  />
                                  {field.unit && (
                                    <span className="shrink-0 text-xs text-ink-muted">{field.unit}</span>
                                  )}
                                </div>
                                <p className="break-words text-xs text-ink-muted">
                                  {field.hint}（默认：{String(remoteSettings.defaults[field.key] ?? "")}）
                                </p>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
                {remoteDirty && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={savingRemote}
                    onClick={() => hydrateRemoteDraft(remoteSettings)}
                  >
                    放弃更改
                  </Button>
                )}
                <Button type="submit" size="sm" disabled={!remoteDirty || savingRemote}>
                  {savingRemote ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
                  应用到国内节点
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      </section>

      {/* 4. 远端报警渠道管理 */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Bell className="size-4 text-accent" aria-hidden="true" />
              远程报警渠道（OneBot / NapCat、SMTP、Webhook）
            </h3>
            <p className="text-xs text-ink-secondary">
              当国内节点 B 站小号 Cookie 过期或触发风控熔断时自动推送通知；配置任一远程渠道后将接管{" "}
              <span className="font-mono">.env</span> 遗留 SMTP 配置。
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={!config.effectiveBaseUrl || !config.adminApiToken.configured}
            onClick={() => {
              setEditingChannel(null);
              setDialogOpen(true);
            }}
          >
            <Plus aria-hidden="true" />
            新增报警渠道
          </Button>
        </div>

        <div className="mt-4 border-t border-line pt-4">
          {!config.effectiveBaseUrl || !config.adminApiToken.configured ? (
            <p className="text-xs text-ink-muted">
              请先配置国内节点地址与 <span className="font-mono">ADMIN_API_TOKEN</span>。
            </p>
          ) : loadingAlerts && !alertData ? (
            <Skeleton className="h-28 w-full rounded-lg" />
          ) : alertsError ? (
            <AdminStateView variant="error" message={alertsError} onRetry={() => void loadRemoteAdminData()} />
          ) : alertData ? (
            <div className="space-y-3">
              {alertData.envSmtpFallback?.active && (
                <p className="text-xs text-ink-secondary">
                  当前未配置远程渠道，正在使用国内节点 <span className="font-mono">.env</span> 的 SMTP 回退配置
                  {alertData.envSmtpFallback.host ? `（${alertData.envSmtpFallback.host}）` : ""}。
                </p>
              )}

              {alertData.items.length === 0 ? (
                <p className="text-xs text-ink-muted">暂未配置远程报警渠道，点击右上角「新增报警渠道」添加。</p>
              ) : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {alertData.items.map((ch) => (
                    <li key={ch.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-ink">{ch.name}</span>
                          <Badge variant="outline">{channelTypeLabel(ch.type)}</Badge>
                          {!ch.enabled && <Badge variant="warn">已停用</Badge>}
                        </div>
                        <p className="truncate text-xs text-ink-secondary">{summarizeAlertConfig(ch)}</p>
                        <p className="text-xs text-ink-muted">
                          订阅：{ch.categories.map((c) => (c === "cookie_expired" ? "Cookie 过期" : "风控熔断")).join(" / ")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={ch.enabled}
                          disabled={togglingChannelId === ch.id}
                          aria-label={`切换 ${ch.name} 启用状态`}
                          onCheckedChange={(checked) => void handleToggleAlertChannel(ch, checked)}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={testingChannelId === ch.id}
                          onClick={() => void handleTestAlertChannel(ch)}
                        >
                          {testingChannelId === ch.id ? (
                            <Loader2 className="animate-spin" aria-hidden="true" />
                          ) : (
                            <Send aria-hidden="true" />
                          )}
                          试发
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`编辑 ${ch.name}`}
                          title="编辑"
                          onClick={() => {
                            setEditingChannel(ch);
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-ink-secondary hover:text-status-danger"
                          aria-label={`删除 ${ch.name}`}
                          title="删除"
                          onClick={() => setDeletingChannel(ch)}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </section>

      <TrackerAlertChannelDialog
        open={dialogOpen}
        editing={editingChannel}
        onOpenChange={setDialogOpen}
        onSaved={(saved) => {
          setAlertData((prev) => {
            if (!prev) return { ok: true, items: [saved] };
            const exists = prev.items.some((item) => item.id === saved.id);
            return {
              ...prev,
              items: exists ? prev.items.map((item) => (item.id === saved.id ? saved : item)) : [saved, ...prev.items],
            };
          });
        }}
      />

      <AdminConfirmDialog
        open={Boolean(deletingChannel)}
        onOpenChange={(open) => {
          if (!open && !deletingBusy) setDeletingChannel(null);
        }}
        title="确认删除远程报警渠道？"
        description={
          deletingChannel
            ? `将从国内节点永久移除报警渠道「${deletingChannel.name}」。删除后该渠道不再接收 Cookie 过期或风控通知。`
            : ""
        }
        confirmLabel="确认删除"
        variant="destructive"
        busy={deletingBusy}
        onConfirm={() => void handleDeleteAlertChannel()}
      />

      <AdminConfirmDialog
        open={confirmResetAll}
        onOpenChange={(open) => {
          if (!open && resettingKey === null) setConfirmResetAll(false);
        }}
        title="确认重置国内节点全部运行时配置？"
        description="将清空国内节点 SQLite 中的所有运行时覆盖项，全部参数回退至国内节点 .env 默认值并立即生效。"
        confirmLabel="确认全部重置"
        variant="destructive"
        busy={resettingKey === "__all__"}
        onConfirm={() => void handleResetAllRemote()}
      />
    </div>
  );
}
