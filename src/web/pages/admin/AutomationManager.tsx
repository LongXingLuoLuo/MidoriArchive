import { CLIPS_ENABLED } from "@/shared/features";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Coins,
  Eye,
  Loader2,
  Play,
  RefreshCw,
  Server,
  Settings,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  getCookieStateMeta,
  getIngestJobStatusMeta,
  getIngestJobTypeLabel,
  parseIngestJobSummary,
} from "@/shared/ingest";
import type { IngestJobStatus } from "@/shared/types";
import {
  getArchiveSyncOverview,
  runArchiveSync,
  testArchiveSyncGateway,
  testArchiveSyncLlm,
  type ArchiveSyncGatewayTestResponse,
  type ArchiveSyncLlmTestResponse,
  type ArchiveSyncOverviewResponse,
  type ArchiveSyncRunReportDto,
} from "@/web/api/admin";
import { AdminPageHeader, AdminStateView } from "@/web/components/admin";
import { Badge, Button, Input, Skeleton, Switch, toast, type BadgeProps } from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { extractErrorMessage, formatBeijingDateTime, isAbortError } from "@/web/pages/admin/adminUtils";
import { IncompleteVideoScanPanel } from "./IncompleteVideoScanPanel";

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const JOB_TYPE_LABEL_MAP: Record<string, string> = {
  cron_sync: "定时同步",
  manual_sync: "手动同步",
  availability_check: "存量巡检",
  availability: "存量巡检",
  backfill: "历史回溯",
  history_backfill: "历史回溯",
  work_backfill: "作品回溯",
  full: "全量巡检",
  full_sync: "全量同步",
  full_check: "全量巡检",
  incremental: "增量同步",
  incremental_sync: "增量同步",
  manual: "手动触发",
  manual_trigger: "手动触发",
  cron: "定时调度",
  scheduled: "定时调度",
  schedule: "定时调度",
  dry_run: "干跑预览",
  dryrun: "干跑预览",
  live_webhook: "直播推送",
  webhook: "事件推送",
  clip_sync: "切片同步",
};

const TRIGGER_LABEL_MAP: Record<string, string> = {
  manual: "手动触发",
  cron: "定时调度",
  scheduled: "定时调度",
  schedule: "定时调度",
  webhook: "事件推送",
  backfill: "历史回溯",
  api: "接口触发",
  system: "系统调度",
};

const MODE_LABEL_MAP: Record<string, string> = {
  backfill: "历史回溯",
  full: "全量巡检",
  incremental: "增量同步",
  dry_run: "干跑预览",
  dryrun: "干跑预览",
  live: "实时写入",
  availability: "存量巡检",
};

const EXTRA_STATUS_META_MAP: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "accent" }> = {
  success: { label: "成功", tone: "ok" },
  completed: { label: "已完成", tone: "ok" },
  pending: { label: "等待中", tone: "accent" },
  queued: { label: "排队中", tone: "accent" },
  cancelled: { label: "已取消", tone: "warn" },
  canceled: { label: "已取消", tone: "warn" },
  skipped: { label: "已跳过", tone: "warn" },
  aborted: { label: "已中止", tone: "danger" },
  timeout: { label: "执行超时", tone: "danger" },
};

const EXTRA_COOKIE_STATE_MAP: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" }> = {
  unknown: { label: "未知", tone: "neutral" },
  none: { label: "未配置", tone: "neutral" },
  empty: { label: "未配置", tone: "neutral" },
  stale: { label: "已过期", tone: "danger" },
  error: { label: "异常", tone: "danger" },
};

function normalizeEnumKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function formatJobTypeLabel(jobType: string): string {
  const key = normalizeEnumKey(jobType);
  return JOB_TYPE_LABEL_MAP[key] ?? getIngestJobTypeLabel(jobType);
}

function formatEnumLabel(value: unknown, map: Record<string, string>): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const key = normalizeEnumKey(value);
  return map[key] ?? JOB_TYPE_LABEL_MAP[key] ?? null;
}

function getJobStatusMeta(status: string): { label: string; tone: "ok" | "warn" | "danger" | "accent" } {
  const key = normalizeEnumKey(status);
  if (key in EXTRA_STATUS_META_MAP) return EXTRA_STATUS_META_MAP[key];
  return getIngestJobStatusMeta(status as IngestJobStatus);
}

function getSafeCookieStateMeta(state: string | null): { label: string; tone: "ok" | "warn" | "danger" | "neutral" } {
  if (!state) return { label: "未知", tone: "neutral" };
  const key = normalizeEnumKey(state);
  if (key in EXTRA_COOKIE_STATE_MAP) return EXTRA_COOKIE_STATE_MAP[key];
  return getCookieStateMeta(state);
}

function currencySymbol(currency: string): string {
  const c = currency.trim().toUpperCase();
  if (c === "CNY" || c === "RMB") return "¥";
  if (c === "USD") return "$";
  if (c === "EUR") return "€";
  return `${c} `;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatCost(amount: number, currency: string): string {
  const sym = currencySymbol(currency);
  if (amount <= 0) return `${sym}0.00`;
  if (amount < 0.01) return `${sym}${amount.toFixed(4)}`;
  return `${sym}${amount.toFixed(2)}`;
}

function toneToBadgeVariant(tone: "ok" | "warn" | "danger" | "accent" | "neutral"): BadgeVariant {
  if (tone === "ok") return "success";
  if (tone === "warn") return "warn";
  if (tone === "danger") return "destructive";
  if (tone === "accent") return "accent";
  return "outline";
}

export function AutomationManager() {
  const [overview, setOverview] = useState<ArchiveSyncOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [testingGateway, setTestingGateway] = useState(false);
  const [gatewayProbe, setGatewayProbe] = useState<ArchiveSyncGatewayTestResponse | null>(null);
  const [testingLlm, setTestingLlm] = useState(false);
  const [llmProbe, setLlmProbe] = useState<ArchiveSyncLlmTestResponse | null>(null);

  const [runningMode, setRunningMode] = useState<"dryRun" | "live" | null>(null);
  const [runLookbackDays, setRunLookbackDays] = useState("14");
  const [skipClips, setSkipClips] = useState(false);
  const [skipAvailability, setSkipAvailability] = useState(false);
  const [lastReport, setLastReport] = useState<ArchiveSyncRunReportDto | null>(null);

  const loadOverview = useCallback(async (opts?: { silent?: boolean; signal?: AbortSignal }) => {
    if (opts?.silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await getArchiveSyncOverview(opts?.signal);
      setOverview(data);
      if (!opts?.silent) {
        setRunLookbackDays(String(data.settings.archiveLookbackDays));
        setSkipClips(data.settings.disableClips);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadOverview({ signal: controller.signal });
    return () => controller.abort();
  }, [loadOverview]);

  const handleTestGateway = async () => {
    setTestingGateway(true);
    try {
      const result = await testArchiveSyncGateway();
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
    setTestingLlm(true);
    try {
      const result = await testArchiveSyncLlm();
      setLlmProbe(result);
      if (result.reachable) toast.success(`LLM 连通测试成功（${result.latencyMs ?? 0}ms）`);
      else toast.error(result.error || "LLM 连通测试失败");
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setTestingLlm(false);
    }
  };

  const handleRun = async (dryRun: boolean) => {
    const days = Number(runLookbackDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      toast.error("回溯天数须为 1–90 的整数");
      return;
    }
    setRunningMode(dryRun ? "dryRun" : "live");
    try {
      const { report } = await runArchiveSync({
        dryRun,
        lookbackDays: days,
        ...(CLIPS_ENABLED ? { skipClips } : {}),
        skipAvailability,
      });
      setLastReport(report);
      await loadOverview({ silent: true });
      if (report.status === "aborted_risk_control") {
        toast.error("触发国内网关风控熔断，本次采集已安全中止");
      } else if (report.status === "failed") {
        toast.error(report.errorMessage || "自动采集执行失败");
      } else {
        const clipSummary = CLIPS_ENABLED ? `、${report.clipsPrepared.length} 条切片` : "";
        toast.success(
          dryRun
            ? `干跑完成：拟准备 ${report.streamsPrepared.length} 场${clipSummary}（未写库）`
            : `同步完成：写入 ${report.streamsPrepared.length} 场${clipSummary}`,
        );
      }
    } catch (err) {
      toast.error(extractErrorMessage(err));
    } finally {
      setRunningMode(null);
    }
  };

  if (loading && !overview) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-full rounded-card" />
        <Skeleton className="h-44 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
        <Skeleton className="h-56 w-full rounded-card" />
      </div>
    );
  }

  if (error && !overview) {
    return (
      <AdminStateView
        variant="error"
        title="加载自动采集监控失败"
        message={error}
        retryLabel="重新加载"
        onRetry={() => void loadOverview()}
      />
    );
  }

  if (!overview) return null;

  const { status, settings, metrics, recentJobs } = overview;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="自动采集监控"
        description="站长专属：实时观测自动采集运行状态、LLM 消耗花费、执行干跑预览与手动触发。网关与模型参数可在设置页统一维护。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" asChild>
              <Link to="/admin/settings?section=automation">
                <Settings className="size-3.5" aria-hidden="true" />
                采集与网关设置
              </Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={refreshing}
              onClick={() => void loadOverview({ silent: true })}
            >
              <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} aria-hidden="true" />
              刷新状态
            </Button>
          </div>
        }
      />

      {/* 1. 运行态与快捷操作 */}
      <section className="rounded-card border border-line bg-surface shadow-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">服务运行状态与手动触发</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={status.schedulerRunning ? "success" : "outline"} className="tabular-nums">
              {status.schedulerRunning ? `定时调度中（每 ${Math.round(settings.intervalMs / 60_000)} 分钟）` : "定时调度已关闭"}
            </Badge>
            {status.inFlight ? (
              <Badge variant="accent">正在执行同步…</Badge>
            ) : CLIPS_ENABLED && settings.disableClips ? (
              <Badge variant="warn">已禁止拉取切片</Badge>
            ) : null}
          </div>
        </div>

        <div className="grid lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-line">
          {/* 左栏：连通性状态与探测 */}
          <div className="p-4 sm:px-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">连通性探测</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingGateway}
                  onClick={() => void handleTestGateway()}
                >
                  {testingGateway ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Server className="size-3.5" aria-hidden="true" />
                  )}
                  测试网关
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingLlm}
                  onClick={() => void handleTestLlm()}
                >
                  {testingLlm ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="size-3.5" aria-hidden="true" />
                  )}
                  测试 LLM
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 text-xs leading-relaxed text-ink-secondary">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-ink-muted">国内网关：</span>
                {gatewayProbe ? (
                  gatewayProbe.reachable && gatewayProbe.gatewayStatus ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 text-status-ok tabular-nums">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      正常（{gatewayProbe.latencyMs}ms）· Cookie：
                      {getSafeCookieStateMeta(gatewayProbe.gatewayStatus.cookieState).label}
                      {gatewayProbe.gatewayStatus.account ? `（${gatewayProbe.gatewayStatus.account.uname}）` : ""}
                      {gatewayProbe.gatewayStatus.globalCircuitOpen
                        ? ` · 熔断冷却 ${gatewayProbe.gatewayStatus.cooldownRemainingSec}s`
                        : " · 未熔断"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-status-danger">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      异常：{gatewayProbe.error}
                    </span>
                  )
                ) : (
                  <span className={status.gatewayConfigured ? "text-ink" : "text-status-warn"}>
                    {status.gatewayConfigured ? "已配置（点击「测试网关」探测实时状态）" : "未配置"}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-ink-muted">LLM 服务：</span>
                {llmProbe ? (
                  llmProbe.reachable ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5 text-status-ok tabular-nums">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      正常（{llmProbe.latencyMs}ms）· {llmProbe.model}
                      {llmProbe.reply ? ` · 回复：${llmProbe.reply}` : ""}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-status-danger">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      异常：{llmProbe.error}
                    </span>
                  )
                ) : (
                  <span className={status.llmConfigured ? "text-ink" : "text-ink-muted"}>
                    {status.llmConfigured ? `已配置（${settings.llmModel}）` : "未配置"}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 右栏：站长手动触发与回溯参数 */}
          <div className="p-4 sm:px-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">站长手动触发</span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={runningMode !== null || status.inFlight}
                  onClick={() => void handleRun(true)}
                >
                  {runningMode === "dryRun" ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Eye className="size-3.5" aria-hidden="true" />
                  )}
                  干跑预览
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={runningMode !== null || status.inFlight}
                  onClick={() => void handleRun(false)}
                >
                  {runningMode === "live" ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="size-3.5" aria-hidden="true" />
                  )}
                  立即同步
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-secondary">
              <label className="inline-flex items-center gap-1.5">
                <span>回溯天数</span>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={runLookbackDays}
                  onChange={e => setRunLookbackDays(e.target.value)}
                  className="h-7 w-16 px-2 text-xs tabular-nums"
                />
              </label>
              {CLIPS_ENABLED && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <Switch checked={skipClips} onCheckedChange={setSkipClips} />
                  <span>本次跳过切片</span>
                </label>
              )}
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <Switch checked={skipAvailability} onCheckedChange={setSkipAvailability} />
                <span>跳过存活巡检</span>
              </label>
            </div>
          </div>
        </div>

        {/* 干跑 / 手动同步即时结果预览 */}
        {lastReport && (
          <div className="border-t border-line px-4 py-3.5 sm:px-5 space-y-2.5 bg-surface-muted/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bot className="size-4 text-accent" aria-hidden="true" />
                <span className="text-xs font-semibold text-ink">
                  {lastReport.dryRun ? "干跑预览结果（未写入数据库）" : "本次同步执行结果"}
                </span>
                <Badge variant={toneToBadgeVariant(getJobStatusMeta(lastReport.status).tone)}>
                  {getJobStatusMeta(lastReport.status).label}
                </Badge>
              </div>
              <span className="text-xs text-ink-muted tabular-nums">
                LLM：{lastReport.llmUsage.requests} 次请求 · {formatTokens(lastReport.llmUsage.promptTokens + lastReport.llmUsage.completionTokens)} Tokens
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-ink-secondary tabular-nums">
              <div>拟同步场次：<strong className="text-ink">{lastReport.streamsPrepared.length}</strong></div>
              {CLIPS_ENABLED && (
                <div>拟上架切片：<strong className="text-ink">{lastReport.clipsPrepared.length}</strong></div>
              )}
              <div>未匹配录播：<strong className="text-ink">{lastReport.unmatchedArchives.length}</strong></div>
            </div>
            {lastReport.errorMessage && (
              <p className="text-xs text-status-danger">错误：{lastReport.errorMessage}</p>
            )}
            {lastReport.streamsPrepared.length > 0 && (
              <div className="space-y-1 pt-1">
                <p className="text-[11px] font-medium text-ink-muted">拟处理场次预览：</p>
                <ul className="space-y-1 text-xs text-ink-secondary">
                  {lastReport.streamsPrepared.slice(0, 8).map(s => (
                    <li key={s.externalLiveId} className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums">{s.streamDate}</span>
                      <span className="text-ink">{s.title}</span>
                      <span className="text-ink-muted tabular-nums">（{s.videos.length} 条录播 · {s.works.length} 部作品）</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {lastReport.warnings.length > 0 && (
              <div className="text-xs text-status-warn space-y-0.5">
                {lastReport.warnings.slice(0, 5).map((w, idx) => (
                  <p key={idx}>• {w}</p>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. LLM 消耗与花费监控（单行 4 列无外框紧凑指标条） */}
      <section className="rounded-card border border-line bg-surface shadow-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <Coins className="size-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">LLM 消耗与花费监控</h2>
          </div>
          <span className="text-xs text-ink-muted tabular-nums">
            计费单价：输入 {currencySymbol(metrics.currency)}{metrics.inputPricePer1M}/1M · 输出 {currencySymbol(metrics.currency)}{metrics.outputPricePer1M}/1M · 单轮预算阀 {formatTokens(settings.llmMaxTokensPerRun)}
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-line">
          {([
            ["今日（北京时间）", metrics.today],
            ["近 7 天", metrics.last7d],
            ["近 30 天", metrics.last30d],
            ["历史累计", metrics.total],
          ] as const).map(([title, bucket], idx) => {
            const hasTokenBreakdown = bucket.promptTokens > 0 || bucket.completionTokens > 0;
            const breakdownText = `输入 ${formatTokens(bucket.promptTokens)} / 输出 ${formatTokens(bucket.completionTokens)}`;
            return (
              <div
                key={title}
                title={hasTokenBreakdown ? breakdownText : undefined}
                className={cn(
                  "px-4 py-3 sm:px-5 space-y-0.5",
                  idx % 2 === 1 && "border-l border-line",
                  idx >= 2 && "border-t border-line lg:border-t-0",
                  idx > 0 && "lg:border-l lg:border-line",
                )}
              >
                <div className="text-xs text-ink-muted">{title}</div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-base font-semibold tabular-nums text-ink">
                    {formatCost(bucket.estimatedCost, metrics.currency)}
                  </span>
                  <span className="text-xs text-ink-secondary tabular-nums">
                    {formatTokens(bucket.totalTokens)} Tokens · {bucket.requests} 次
                  </span>
                </div>
                {hasTokenBreakdown && (
                  <div className="text-[11px] text-ink-muted tabular-nums">{breakdownText}</div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. 最近运行历史 */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-accent" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">最近同步与巡检记录（近 30 条）</h2>
        </div>
        {recentJobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">暂无自动采集运行记录</p>
        ) : (
          <div className="divide-y divide-line">
            {recentJobs.map(job => {
              const parsed = parseIngestJobSummary(job.summaryJson);
              const statusMeta = getJobStatusMeta(job.status);
              const jobTypeLabel = formatJobTypeLabel(job.jobType);
              const triggerLabel = formatEnumLabel(parsed.raw?.trigger, TRIGGER_LABEL_MAP);
              const modeLabel = formatEnumLabel(parsed.raw?.mode, MODE_LABEL_MAP);
              const extraMetaLabels = [triggerLabel, modeLabel].filter(
                (label, index, arr): label is string =>
                  label !== null && label !== jobTypeLabel && arr.indexOf(label) === index,
              );
              const cookieMeta = parsed.cookieState ? getSafeCookieStateMeta(parsed.cookieState) : null;
              const usage = parsed.llmUsage;
              const promptTokens = usage?.promptTokens ?? 0;
              const completionTokens = usage?.completionTokens ?? 0;
              const calls = usage?.calls ?? 0;
              const jobCost = usage
                ? (promptTokens / 1_000_000) * metrics.inputPricePer1M +
                  (completionTokens / 1_000_000) * metrics.outputPricePer1M
                : 0;
              return (
                <div key={job.id} className="py-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={toneToBadgeVariant(statusMeta.tone)}>{statusMeta.label}</Badge>
                      <span className="text-xs font-medium text-ink">{jobTypeLabel}</span>
                      {extraMetaLabels.length > 0 && (
                        <span className="text-xs text-ink-muted">· {extraMetaLabels.join(" · ")}</span>
                      )}
                      {cookieMeta && <Badge variant={toneToBadgeVariant(cookieMeta.tone)}>Cookie：{cookieMeta.label}</Badge>}
                    </div>
                    <span className="text-xs text-ink-muted tabular-nums">{formatBeijingDateTime(job.updatedAt)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary tabular-nums">
                    {parsed.serverStats && (
                      <span>
                        场次 +{parsed.serverStats.streamsCreated ?? 0} / 更新 {parsed.serverStats.streamsUpdated ?? 0} · 录播 +{parsed.serverStats.videosInserted ?? 0}
                        {(CLIPS_ENABLED || (parsed.serverStats.clipsInserted ?? 0) > 0) && (
                          <> · 切片 +{parsed.serverStats.clipsInserted ?? 0}</>
                        )}
                      </span>
                    )}
                    {usage && (calls > 0 || promptTokens > 0 || completionTokens > 0) && (
                      <span>
                        LLM：{calls} 次 · {formatTokens(promptTokens + completionTokens)} Tokens · 约 {formatCost(jobCost, metrics.currency)}
                      </span>
                    )}
                    {parsed.unmatchedArchives.length > 0 && (
                      <span className="text-status-warn">未匹配录播 {parsed.unmatchedArchives.length} 条</span>
                    )}
                  </div>
                  {parsed.warnings.length > 0 && (
                    <div className="text-[11px] text-status-warn space-y-0.5">
                      {parsed.warnings.slice(0, 3).map((w, i) => (
                        <p key={i}>• {w}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. 历史录播不全体检 */}
      <IncompleteVideoScanPanel />
    </div>
  );
}
