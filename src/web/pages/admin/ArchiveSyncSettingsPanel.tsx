import { CLIPS_ENABLED } from "@/shared/features";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Sparkles,
  Trash2,
} from "lucide-react";
import { getCookieStateMeta } from "@/shared/ingest";
import {
  fetchArchiveSyncLlmModels,
  getArchiveSyncOverview,
  saveArchiveSyncSettings,
  testArchiveSyncGateway,
  testArchiveSyncLlm,
  type ArchiveSyncGatewayTestResponse,
  type ArchiveSyncLlmTestResponse,
  type ArchiveSyncSecretFieldDto,
  type ArchiveSyncSettingsDto,
} from "@/web/api/admin";
import { AdminStateView } from "@/web/components/admin";
import {
  Button,
  Input,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Skeleton,
  Switch,
  toast,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage, formatBeijingDateTime, isAbortError } from "@/web/pages/admin/adminUtils";

interface FormState {
  enabled: boolean;
  disableClips: boolean;
  autoPublishEnabled: boolean;
  autoPublishDelayHours: string;
  autoPublishAllowNewWorks: boolean;
  intervalMinutes: string;
  archiveLookbackDays: string;
  clipLookbackDays: string;
  liveSettleMinutes: string;
  availabilityBatchSize: string;
  gatewayUrl: string;
  gatewayToken: string;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  llmTimeoutSec: string;
  llmMaxTokensPerRun: string;
  llmCurrency: string;
  llmInputPricePer1M: string;
  llmOutputPricePer1M: string;
}

function toFormState(s: ArchiveSyncSettingsDto): FormState {
  return {
    enabled: s.enabled,
    disableClips: s.disableClips,
    autoPublishEnabled: s.autoPublishEnabled,
    autoPublishDelayHours: String(s.autoPublishDelayHours),
    autoPublishAllowNewWorks: s.autoPublishAllowNewWorks,
    intervalMinutes: String(Math.round(s.intervalMs / 60_000)),
    archiveLookbackDays: String(s.archiveLookbackDays),
    clipLookbackDays: String(s.clipLookbackDays),
    liveSettleMinutes: String(Math.round(s.liveSettleDelayMs / 60_000)),
    availabilityBatchSize: String(s.availabilityBatchSize),
    gatewayUrl: s.gatewayUrl,
    gatewayToken: "",
    llmBaseUrl: s.llmBaseUrl,
    llmApiKey: "",
    llmModel: s.llmModel,
    llmTimeoutSec: String(Math.round(s.llmTimeoutMs / 1000)),
    llmMaxTokensPerRun: String(s.llmMaxTokensPerRun),
    llmCurrency: s.pricing.currency,
    llmInputPricePer1M: String(s.pricing.inputPricePer1M),
    llmOutputPricePer1M: String(s.pricing.outputPricePer1M),
  };
}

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
          <span className="text-status-warn">尚未配置{label}</span>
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

export function ArchiveSyncSettingsPanel() {
  const [settings, setSettings] = useState<ArchiveSyncSettingsDto | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [testingGateway, setTestingGateway] = useState(false);
  const [gatewayProbe, setGatewayProbe] = useState<ArchiveSyncGatewayTestResponse | null>(null);
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmProbe, setLlmProbe] = useState<ArchiveSyncLlmTestResponse | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getArchiveSyncOverview(signal);
      setSettings(data.settings);
      setForm(toFormState(data.settings));
    } catch (err) {
      if (isAbortError(err)) return;
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const intervalMinutes = Number(form.intervalMinutes);
    const archiveLookbackDays = Number(form.archiveLookbackDays);
    const clipLookbackDays = Number(form.clipLookbackDays);
    const liveSettleMinutes = Number(form.liveSettleMinutes);
    const availabilityBatchSize = Number(form.availabilityBatchSize);
    const autoPublishDelayHours = Number(form.autoPublishDelayHours);
    const llmTimeoutSec = Number(form.llmTimeoutSec);
    const llmMaxTokensPerRun = Number(form.llmMaxTokensPerRun);
    const llmInputPricePer1M = Number(form.llmInputPricePer1M);
    const llmOutputPricePer1M = Number(form.llmOutputPricePer1M);

    if (!Number.isFinite(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 1440) {
      toast.error("同步间隔须在 5 至 1440 分钟之间");
      return;
    }
    if (!Number.isFinite(archiveLookbackDays) || archiveLookbackDays < 1 || archiveLookbackDays > 90) {
      toast.error("录播回溯天数须在 1 至 90 天之间");
      return;
    }
    if (CLIPS_ENABLED && (!Number.isFinite(clipLookbackDays) || clipLookbackDays < 1 || clipLookbackDays > 30)) {
      toast.error("切片回溯天数须在 1 至 30 天之间");
      return;
    }
    if (!Number.isFinite(liveSettleMinutes) || liveSettleMinutes < 1 || liveSettleMinutes > 120) {
      toast.error("下播冷静期须在 1 至 120 分钟之间");
      return;
    }
    if (!Number.isFinite(availabilityBatchSize) || availabilityBatchSize < 1 || availabilityBatchSize > 200) {
      toast.error("存量巡检批次须在 1 至 200 之间");
      return;
    }
    if (
      !form.autoPublishDelayHours.trim() ||
      !Number.isInteger(autoPublishDelayHours) ||
      autoPublishDelayHours < 0 ||
      autoPublishDelayHours > 72
    ) {
      toast.error("下播冷却等待须为 0 至 72 之间的整数（小时）");
      return;
    }
    if (!Number.isFinite(llmTimeoutSec) || llmTimeoutSec < 5 || llmTimeoutSec > 180) {
      toast.error("LLM 超时须在 5 至 180 秒之间");
      return;
    }
    if (!Number.isFinite(llmMaxTokensPerRun) || llmMaxTokensPerRun < 2000 || llmMaxTokensPerRun > 5_000_000) {
      toast.error("单轮 Token 上限须在 2,000 至 5,000,000 之间");
      return;
    }
    if (!Number.isFinite(llmInputPricePer1M) || llmInputPricePer1M < 0 || !Number.isFinite(llmOutputPricePer1M) || llmOutputPricePer1M < 0) {
      toast.error("Token 单价不能为负数");
      return;
    }

    setSaving(true);
    try {
      const res = await saveArchiveSyncSettings({
        enabled: form.enabled,
        autoPublishEnabled: form.autoPublishEnabled,
        autoPublishDelayHours,
        autoPublishAllowNewWorks: form.autoPublishAllowNewWorks,
        intervalMs: Math.round(intervalMinutes) * 60_000,
        archiveLookbackDays: Math.round(archiveLookbackDays),
        ...(CLIPS_ENABLED ? {
          disableClips: form.disableClips,
          clipLookbackDays: Math.round(clipLookbackDays),
        } : {}),
        liveSettleDelayMs: Math.round(liveSettleMinutes) * 60_000,
        availabilityBatchSize: Math.round(availabilityBatchSize),
        gatewayUrl: form.gatewayUrl.trim(),
        ...(form.gatewayToken.trim() ? { gatewayToken: form.gatewayToken.trim() } : {}),
        llmBaseUrl: form.llmBaseUrl.trim(),
        ...(form.llmApiKey.trim() ? { llmApiKey: form.llmApiKey.trim() } : {}),
        llmModel: form.llmModel.trim() || "deepseek-chat",
        llmTimeoutMs: Math.round(llmTimeoutSec) * 1000,
        llmMaxTokensPerRun: Math.round(llmMaxTokensPerRun),
        llmCurrency: form.llmCurrency.trim() || "CNY",
        llmInputPricePer1M,
        llmOutputPricePer1M,
      });
      setSettings(res.settings);
      setForm(toFormState(res.settings));
      toast.success("自动采集与网关配置已保存并热生效");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleClearSecret = async (target: "gateway" | "llm") => {
    setSaving(true);
    try {
      const res = await saveArchiveSyncSettings(
        target === "gateway" ? { clearGatewayToken: true } : { clearLlmApiKey: true },
      );
      setSettings(res.settings);
      setForm(toFormState(res.settings));
      toast.success(target === "gateway" ? "已清除网页保存的网关 Token" : "已清除网页保存的 LLM API Key");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestGateway = async () => {
    if (!form) return;
    setTestingGateway(true);
    try {
      const result = await testArchiveSyncGateway({
        ...(form.gatewayUrl.trim() ? { gatewayUrl: form.gatewayUrl.trim() } : {}),
        ...(form.gatewayToken.trim() ? { gatewayToken: form.gatewayToken.trim() } : {}),
      });
      setGatewayProbe(result);
      if (result.reachable) toast.success(`国内网关连接成功（${result.latencyMs ?? 0}ms）`);
      else toast.error(result.error || "国内网关连接失败");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTestingGateway(false);
    }
  };

  const handleTestLlm = async () => {
    if (!form) return;
    setTestingLlm(true);
    try {
      const result = await testArchiveSyncLlm({
        ...(form.llmBaseUrl.trim() ? { llmBaseUrl: form.llmBaseUrl.trim() } : {}),
        ...(form.llmApiKey.trim() ? { llmApiKey: form.llmApiKey.trim() } : {}),
        ...(form.llmModel.trim() ? { llmModel: form.llmModel.trim() } : {}),
      });
      setLlmProbe(result);
      if (result.reachable) toast.success(`LLM 连通测试成功（${result.latencyMs ?? 0}ms）`);
      else toast.error(result.error || "LLM 连通测试失败");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTestingLlm(false);
    }
  };

  const handleLoadModels = async (openAfter = true) => {
    if (!form) return;
    setLoadingModels(true);
    try {
      const result = await fetchArchiveSyncLlmModels({
        ...(form.llmBaseUrl.trim() ? { llmBaseUrl: form.llmBaseUrl.trim() } : {}),
        ...(form.llmApiKey.trim() ? { llmApiKey: form.llmApiKey.trim() } : {}),
      });
      if (result.reachable) {
        setAvailableModels(result.models);
        setModelQuery("");
        if (openAfter) setModelPickerOpen(true);
        if (result.models.length > 0) {
          toast.success(`已读取 ${result.models.length} 个可用模型（${result.latencyMs ?? 0}ms）`);
        } else {
          toast.info("接口连通但未返回模型列表，可直接手动输入模型名");
        }
      } else {
        toast.error(result.error || "读取模型列表失败");
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setLoadingModels(false);
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter((id) => id.toLowerCase().includes(q));
  }, [availableModels, modelQuery]);

  if (loading && !settings) {
    return <Skeleton className="h-96 w-full rounded-card" />;
  }

  if (error && !settings) {
    return (
      <AdminStateView
        variant="error"
        title="加载自动采集配置失败"
        message={error}
        retryLabel="重新加载"
        onRetry={() => void load()}
      />
    );
  }

  if (!settings || !form) return null;

  return (
    <form onSubmit={handleSave} className="rounded-card border border-line bg-surface overflow-hidden">
      <div className="px-5 py-4 border-b border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="size-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">自动采集、国内网关与 LLM 配置</h2>
          </div>
          <p className="text-xs leading-relaxed text-ink-secondary">
            密钥通过 AES-256-GCM 加密存储并覆盖环境变量；保存后自动调度立即热生效，无需重启容器。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {settings.updatedAt && (
            <span className="text-xs text-ink-muted">上次保存：{formatBeijingDateTime(settings.updatedAt)}</span>
          )}
          <Button type="button" size="sm" variant="outline" asChild>
            <Link to="/admin/automation">
              <Activity className="size-3.5" aria-hidden="true" />
              监控与干跑
            </Link>
          </Button>
        </div>
      </div>

      <div className="p-5 space-y-6">
        {/* 1. 自动调度与切片开关 */}
        <div className="space-y-3">
          <div className={CLIPS_ENABLED ? "grid gap-3 md:grid-cols-2" : undefined}>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-muted/40 p-3">
              <div>
                <div className="text-xs font-semibold text-ink">启用定时自动采集</div>
                <div className="text-xs text-ink-secondary">按设定间隔自动拉取录播与存量 BV 存活巡检</div>
              </div>
              <Switch
                checked={form.enabled}
                onCheckedChange={checked => setForm(prev => (prev ? { ...prev, enabled: checked } : prev))}
              />
            </div>

            {CLIPS_ENABLED && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-muted/40 p-3">
                <div>
                  <div className="text-xs font-semibold text-ink">禁止拉取切片</div>
                  <div className="text-xs text-ink-secondary">开启后定时与默认同步将跳过切片发现与切片 AI 裁决</div>
                </div>
                <Switch
                  checked={form.disableClips}
                  onCheckedChange={checked => setForm(prev => (prev ? { ...prev, disableClips: checked } : prev))}
                />
              </div>
            )}
          </div>

          <div className={CLIPS_ENABLED ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-5" : "grid gap-3 sm:grid-cols-2 lg:grid-cols-4"}>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">同步间隔（分钟）</span>
              <Input type="number" min={5} max={1440} value={form.intervalMinutes} onChange={e => setForm(prev => prev ? { ...prev, intervalMinutes: e.target.value } : prev)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">录播回溯（天）</span>
              <Input type="number" min={1} max={90} value={form.archiveLookbackDays} onChange={e => setForm(prev => prev ? { ...prev, archiveLookbackDays: e.target.value } : prev)} />
            </label>
            {CLIPS_ENABLED && (
              <label className="space-y-1 text-xs">
                <span className="text-ink-secondary">切片回溯（天）</span>
                <Input type="number" min={1} max={30} disabled={form.disableClips} value={form.clipLookbackDays} onChange={e => setForm(prev => prev ? { ...prev, clipLookbackDays: e.target.value } : prev)} />
              </label>
            )}
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">下播冷静期（分钟）</span>
              <Input type="number" min={1} max={120} value={form.liveSettleMinutes} onChange={e => setForm(prev => prev ? { ...prev, liveSettleMinutes: e.target.value } : prev)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">存活巡检批次</span>
              <Input type="number" min={1} max={200} value={form.availabilityBatchSize} onChange={e => setForm(prev => prev ? { ...prev, availabilityBatchSize: e.target.value } : prev)} />
            </label>
          </div>
        </div>

        {/* 1.5 条件自动发布 */}
        <div className="space-y-3 border-t border-line pt-4">
          <h3 className="text-xs font-semibold text-ink">条件自动发布</h3>
          <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface-muted/40 p-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-ink">允许满足条件时自动发布场次</div>
              <p className="text-xs leading-relaxed text-ink-secondary">
                前置门禁：至少 1 条有效录播、无未决新作品、解析无报错。自动发布场次在人工编辑前仍可被后续同步补全，人工编辑或修改状态后立即锁定。
              </p>
            </div>
            <Switch
              checked={form.autoPublishEnabled}
              onCheckedChange={checked => setForm(prev => (prev ? { ...prev, autoPublishEnabled: checked } : prev))}
            />
          </div>

          <div
            className={cn(
              "grid gap-3 md:grid-cols-2 transition-opacity duration-150",
              !form.autoPublishEnabled && "opacity-60",
            )}
          >
            <label className="space-y-1 text-xs rounded-lg border border-line bg-surface-muted/25 p-3">
              <span className="block font-medium text-ink">下播冷却等待（小时）</span>
              <Input
                type="number"
                min={0}
                max={72}
                step={1}
                disabled={!form.autoPublishEnabled}
                value={form.autoPublishDelayHours}
                onChange={e => setForm(prev => (prev ? { ...prev, autoPublishDelayHours: e.target.value } : prev))}
              />
              <span className="block text-ink-secondary leading-relaxed">
                范围 0–72，默认 6 小时，为录播投稿与课代表目录留出到位窗口。
              </span>
            </label>

            <div className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface-muted/25 p-3">
              <div className="space-y-1">
                <div className="text-xs font-medium text-ink">允许包含自动新建作品的场次自动发布</div>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  默认关闭；关闭时遇到自动新建作品的场次仍留在草稿箱等待人工核对元数据。
                </p>
              </div>
              <Switch
                disabled={!form.autoPublishEnabled}
                checked={form.autoPublishAllowNewWorks}
                onCheckedChange={checked =>
                  setForm(prev => (prev ? { ...prev, autoPublishAllowNewWorks: checked } : prev))
                }
              />
            </div>
          </div>
        </div>

        {/* 2. 国内 B 站网关 */}
        <div className="space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-ink">国内 B 站数据网关（bili-live-tracker）</h3>
            <Button type="button" size="sm" variant="outline" disabled={testingGateway} onClick={() => void handleTestGateway()}>
              {testingGateway ? <Loader2 className="size-3.5 animate-spin" /> : <Server className="size-3.5" />}
              测试网关连通
            </Button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">网关地址（BILI_GATEWAY_URL）</span>
              <Input
                type="url"
                placeholder="https://bili.example.com"
                value={form.gatewayUrl}
                onChange={e => setForm(prev => prev ? { ...prev, gatewayUrl: e.target.value } : prev)}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">共享密钥（BILI_GATEWAY_TOKEN，留空保持不变）</span>
              <Input
                type="password"
                autoComplete="new-password"
                placeholder={settings.gatewayToken.configured ? "已配置，留空保持不变；输入新值可覆盖" : "输入与国内 VPS 一致的 Bearer Token"}
                value={form.gatewayToken}
                onChange={e => setForm(prev => prev ? { ...prev, gatewayToken: e.target.value } : prev)}
              />
            </label>
          </div>
          <SecretStatusHint
            label="网关 Token"
            field={settings.gatewayToken}
            clearing={saving}
            onClear={() => void handleClearSecret("gateway")}
          />
          {gatewayProbe && (
            <div className="text-xs leading-relaxed">
              {gatewayProbe.reachable && gatewayProbe.gatewayStatus ? (
                <span className="inline-flex flex-wrap items-center gap-1.5 text-status-ok">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  网关正常（{gatewayProbe.latencyMs}ms）· Cookie：
                  {getCookieStateMeta(gatewayProbe.gatewayStatus.cookieState).label}
                  {gatewayProbe.gatewayStatus.account ? `（${gatewayProbe.gatewayStatus.account.uname}）` : ""}
                  {gatewayProbe.gatewayStatus.globalCircuitOpen
                    ? ` · 熔断冷却剩余 ${gatewayProbe.gatewayStatus.cooldownRemainingSec}s`
                    : " · 未熔断"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-status-danger">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  网关异常：{gatewayProbe.error}
                </span>
              )}
            </div>
          )}
        </div>

        {/* 3. LLM 推理服务与花费计价 */}
        <div className="space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-ink">LLM 推理服务与花费计价</h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingModels}
                onClick={() => void handleLoadModels(true)}
              >
                {loadingModels ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                读取模型
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={testingLlm} onClick={() => void handleTestLlm()}>
                {testingLlm ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                测试 LLM 连通
              </Button>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">Base URL（OpenAI 兼容）</span>
              <Input
                type="url"
                placeholder="https://api.deepseek.com/v1"
                value={form.llmBaseUrl}
                onChange={e => setForm(prev => prev ? { ...prev, llmBaseUrl: e.target.value } : prev)}
              />
            </label>
            <div className="space-y-1 text-xs">
              <label htmlFor="archive-sync-llm-model" className="block text-ink-secondary">
                模型名（支持读取选择或直接输入）
              </label>
              <Popover open={modelPickerOpen} onOpenChange={setModelPickerOpen}>
                <PopoverAnchor asChild>
                  <div className="relative flex items-center">
                    <Input
                      id="archive-sync-llm-model"
                      type="text"
                      placeholder="deepseek-chat"
                      className="pr-9"
                      value={form.llmModel}
                      onChange={e => setForm(prev => prev ? { ...prev, llmModel: e.target.value } : prev)}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="absolute right-1 size-7 text-ink-secondary hover:text-ink"
                      aria-label="展开模型选择列表"
                      title="展开或读取模型列表"
                      disabled={loadingModels}
                      onClick={() => {
                        if (modelPickerOpen) {
                          setModelPickerOpen(false);
                        } else if (availableModels.length > 0) {
                          setModelPickerOpen(true);
                        } else {
                          void handleLoadModels(true);
                        }
                      }}
                    >
                      {loadingModels ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </PopoverAnchor>
                <PopoverContent align="start" className="w-80 p-2">
                  <div className="flex items-center gap-1.5 pb-2">
                    <Input
                      type="text"
                      value={modelQuery}
                      placeholder="筛选已读取的模型..."
                      className="h-8 text-xs"
                      onChange={e => setModelQuery(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="size-8 shrink-0"
                      aria-label="重新读取模型列表"
                      title="重新读取"
                      disabled={loadingModels}
                      onClick={() => void handleLoadModels(true)}
                    >
                      {loadingModels ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                  <div className="max-h-60 overflow-y-auto divide-y divide-line/50">
                    {filteredModels.length > 0 ? (
                      filteredModels.map((modelId) => {
                        const selected = form.llmModel.trim() === modelId;
                        return (
                          <button
                            key={modelId}
                            type="button"
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs transition-colors hover:bg-surface-hover",
                              selected ? "bg-accent/10 text-accent font-medium" : "text-ink",
                            )}
                            onClick={() => {
                              setForm(prev => prev ? { ...prev, llmModel: modelId } : prev);
                              setModelPickerOpen(false);
                            }}
                          >
                            <span className="truncate">{modelId}</span>
                            {selected && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
                          </button>
                        );
                      })
                    ) : (
                      <p className="px-2 py-4 text-center text-xs text-ink-muted">
                        {availableModels.length === 0
                          ? "尚未读取到模型，点击右上角刷新或直接手动输入。"
                          : "无匹配模型，可直接关闭并在输入框手动填写。"}
                      </p>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">API Key（留空保持不变）</span>
              <Input
                type="password"
                autoComplete="new-password"
                placeholder={settings.llmApiKey.configured ? "已配置，留空保持不变；输入新值可覆盖" : "sk-..."}
                value={form.llmApiKey}
                onChange={e => setForm(prev => prev ? { ...prev, llmApiKey: e.target.value } : prev)}
              />
            </label>
          </div>
          <SecretStatusHint
            label="LLM API Key"
            field={settings.llmApiKey}
            clearing={saving}
            onClear={() => void handleClearSecret("llm")}
          />
          {llmProbe && (
            <div className="text-xs leading-relaxed">
              {llmProbe.reachable ? (
                <span className="inline-flex flex-wrap items-center gap-1.5 text-status-ok">
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  LLM 正常（{llmProbe.latencyMs}ms）· 模型：{llmProbe.model}
                  {llmProbe.reply ? ` · 回复：${llmProbe.reply}` : ""}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-status-danger">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  LLM 异常：{llmProbe.error}
                </span>
              )}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 pt-1">
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">请求超时（秒）</span>
              <Input type="number" min={5} max={180} value={form.llmTimeoutSec} onChange={e => setForm(prev => prev ? { ...prev, llmTimeoutSec: e.target.value } : prev)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">单轮 Token 上限</span>
              <Input type="number" min={2000} max={5000000} value={form.llmMaxTokensPerRun} onChange={e => setForm(prev => prev ? { ...prev, llmMaxTokensPerRun: e.target.value } : prev)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">计费币种</span>
              <Input type="text" maxLength={16} placeholder="CNY" value={form.llmCurrency} onChange={e => setForm(prev => prev ? { ...prev, llmCurrency: e.target.value } : prev)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">输入单价（/1M Tokens）</span>
              <Input type="number" step="0.01" min={0} value={form.llmInputPricePer1M} onChange={e => setForm(prev => prev ? { ...prev, llmInputPricePer1M: e.target.value } : prev)} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-ink-secondary">输出单价（/1M Tokens）</span>
              <Input type="number" step="0.01" min={0} value={form.llmOutputPricePer1M} onChange={e => setForm(prev => prev ? { ...prev, llmOutputPricePer1M: e.target.value } : prev)} />
            </label>
          </div>
        </div>

        <div className="flex justify-end border-t border-line pt-4">
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            保存配置并热生效
          </Button>
        </div>
      </div>
    </form>
  );
}
