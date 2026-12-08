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

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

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
        skipClips,
        skipAvailability,
      });
      setLastReport(report);
      await loadOverview({ silent: true });
      if (report.status === "aborted_risk_control") {
        toast.error("触发国内网关风控熔断，本次采集已安全中止");
      } else if (report.status === "failed") {
        toast.error(report.errorMessage || "自动采集执行失败");
      } else {
        toast.success(
          dryRun
            ? `干跑完成：拟准备 ${report.streamsPrepared.length} 场、${report.clipsPrepared.length} 条切片（未写库）`
            : `同步完成：写入 ${report.streamsPrepared.length} 场、${report.clipsPrepared.length} 条切片`,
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
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-card" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-card" />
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
    <div className="space-y-6">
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
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">服务运行状态与手动触发</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={status.schedulerRunning ? "success" : "outline"}>
              {status.schedulerRunning ? `定时调度中（每 ${Math.round(settings.intervalMs / 60_000)} 分钟）` : "定时调度已关闭"}
            </Badge>
            {settings.disableClips && <Badge variant="warn">已禁止拉取切片</Badge>}
            <Badge variant={status.gatewayConfigured ? "success" : "warn"}>
              {status.gatewayConfigured ? "国内网关已配置" : "国内网关未配置"}
            </Badge>
            <Badge variant={status.llmConfigured ? "success" : "outline"}>
              {status.llmConfigured ? `LLM：${settings.llmModel}` : "LLM 未配置"}
            </Badge>
            {status.inFlight && <Badge variant="accent">正在执行同步…</Badge>}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface-muted/50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink">连通性探测</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingGateway}
                  onClick={() => void handleTestGateway()}
                >
                  {testingGateway ? <Loader2 className="size-3.5 animate-spin" /> : <Server className="size-3.5" />}
                  测试网关
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingLlm}
                  onClick={() => void handleTestLlm()}
                >
                  {testingLlm ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  测试 LLM
                </Button>
              </div>
            </div>
            {gatewayProbe && (
              <div className="text-xs leading-relaxed text-ink-secondary">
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
            {llmProbe && (
              <div className="text-xs leading-relaxed text-ink-secondary">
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
          </div>

          <div className="rounded-lg border border-line bg-surface-muted/50 p-3 space-y-2.5">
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
                  {runningMode === "dryRun" ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />}
                  干跑预览
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={runningMode !== null || status.inFlight}
                  onClick={() => void handleRun(false)}
                >
                  {runningMode === "live" ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                  立即同步
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-secondary">
              <label className="inline-flex items-center gap-1.5">
                <span>回溯天数</span>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={runLookbackDays}
                  onChange={e => setRunLookbackDays(e.target.value)}
                  className="h-7 w-16 px-2 text-xs"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <Switch checked={skipClips} onCheckedChange={setSkipClips} />
                <span>本次跳过切片</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <Switch checked={skipAvailability} onCheckedChange={setSkipAvailability} />
                <span>跳过存活巡检</span>
              </label>
            </div>
          </div>
        </div>

        {/* 干跑 / 手动同步即时结果预览 */}
        {lastReport && (
          <div className="rounded-lg border border-line bg-surface-muted/40 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bot className="size-4 text-brand" aria-hidden="true" />
                <span className="text-xs font-semibold text-ink">
                  {lastReport.dryRun ? "干跑预览结果（未写入数据库）" : "本次同步执行结果"}
                </span>
                <Badge variant={toneToBadgeVariant(getIngestJobStatusMeta(lastReport.status).tone)}>
                  {getIngestJobStatusMeta(lastReport.status).label}
                </Badge>
              </div>
              <span className="text-xs text-ink-muted">
                LLM：{lastReport.llmUsage.requests} 次请求 · {formatTokens(lastReport.llmUsage.promptTokens + lastReport.llmUsage.completionTokens)} Tokens
              </span>
            </div>
            <div className="grid gap-2 text-xs sm:grid-cols-3 text-ink-secondary">
              <div>拟同步场次：<strong className="text-ink">{lastReport.streamsPrepared.length}</strong></div>
              <div>拟上架切片：<strong className="text-ink">{lastReport.clipsPrepared.length}</strong></div>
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
                      <span className="font-mono text-[11px] text-ink-muted">{s.streamDate}</span>
                      <span className="text-ink">{s.title}</span>
                      <span className="text-ink-muted">（{s.videos.length} 条录播 · {s.works.length} 部作品）</span>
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

      {/* 2. LLM 消耗与花费监控 */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Coins className="size-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">LLM 消耗与花费监控</h2>
          </div>
          <span className="text-xs text-ink-muted">
            计费单价：输入 {currencySymbol(metrics.currency)}{metrics.inputPricePer1M}/1M · 输出 {currencySymbol(metrics.currency)}{metrics.outputPricePer1M}/1M · 单轮预算阀 {formatTokens(settings.llmMaxTokensPerRun)}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([
            ["今日（北京时间）", metrics.today],
            ["近 7 天", metrics.last7d],
            ["近 30 天", metrics.last30d],
            ["历史累计", metrics.total],
          ] as const).map(([title, bucket]) => (
            <div key={title} className="rounded-lg border border-line bg-surface-muted/40 p-3.5 space-y-1.5">
              <div className="text-xs text-ink-muted">{title}</div>
              <div className="text-lg font-semibold tabular-nums text-ink">
                {formatCost(bucket.estimatedCost, metrics.currency)}
              </div>
              <div className="text-xs text-ink-secondary tabular-nums">
                {formatTokens(bucket.totalTokens)} Tokens · {bucket.requests} 次请求
              </div>
              <div className="text-[11px] text-ink-muted tabular-nums">
                输入 {formatTokens(bucket.promptTokens)} / 输出 {formatTokens(bucket.completionTokens)}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. 最近运行历史 */}
      <section className="rounded-card border border-line bg-surface p-4 sm:p-5 shadow-card space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-brand" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">最近同步与巡检记录（近 30 条）</h2>
        </div>
        {recentJobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">暂无自动采集运行记录</p>
        ) : (
          <div className="divide-y divide-line">
            {recentJobs.map(job => {
              const parsed = parseIngestJobSummary(job.summaryJson);
              const statusMeta = getIngestJobStatusMeta(job.status);
              const cookieMeta = parsed.cookieState ? getCookieStateMeta(parsed.cookieState) : null;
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
                      <span className="text-xs font-medium text-ink">{getIngestJobTypeLabel(job.jobType)}</span>
                      {cookieMeta && <Badge variant={toneToBadgeVariant(cookieMeta.tone)}>Cookie：{cookieMeta.label}</Badge>}
                    </div>
                    <span className="text-xs text-ink-muted tabular-nums">{formatBeijingDateTime(job.updatedAt)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
                    {parsed.serverStats && (
                      <span>
                        场次 +{parsed.serverStats.streamsCreated ?? 0} / 更新 {parsed.serverStats.streamsUpdated ?? 0} · 录播 +{parsed.serverStats.videosInserted ?? 0} · 切片 +{parsed.serverStats.clipsInserted ?? 0}
                      </span>
                    )}
                    {usage && (calls > 0 || promptTokens > 0 || completionTokens > 0) && (
                      <span className="tabular-nums">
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
    </div>
  );
}
