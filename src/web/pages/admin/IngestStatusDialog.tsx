import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { buildBilibiliUrl } from "@/shared/bilibili";
import {
  getCookieStateMeta,
  getIngestJobStatusMeta,
  getIngestJobTypeLabel,
  parseIngestJobSummary,
  partitionClaimCandidateStreams,
  type ParsedIngestJobSummary,
  type ParsedIngestLlmUsage,
  type ParsedIngestServerStats,
  type ParsedUnmatchedArchive,
} from "@/shared/ingest";
import type {
  ClaimedIngestVideoDto,
  IngestJobDto,
  StreamStatus,
  StreamSummaryDto,
} from "@/shared/types";
import { AdminStateView } from "@/web/components/admin";
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  toast,
  type BadgeProps,
} from "@/web/components/ui";
import { cn } from "@/web/lib/utils";
import { formatBeijingDateTime } from "@/web/pages/admin/adminUtils";

export interface IngestStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobs: IngestJobDto[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
  availableStreams: StreamSummaryDto[];
  claimedVideos: Record<string, ClaimedIngestVideoDto>;
  onClaimArchiveToStream: (
    stream: StreamSummaryDto,
    bvid: string,
  ) => void | Promise<void>;
  onOpenClaimedStream?: (streamId: string) => void | Promise<void>;
}

const STREAM_STATUS_TAG: Record<
  StreamStatus,
  { label: string; className: string }
> = {
  draft: { label: "草稿", className: "text-status-warn" },
  published: { label: "已发布", className: "text-status-ok" },
  archived: { label: "已归档", className: "text-ink-muted" },
};

type JobTone = "ok" | "warn" | "danger" | "accent";
type CookieTone = "ok" | "warn" | "danger" | "neutral";
type BadgeVariant = NonNullable<BadgeProps["variant"]>;

function getJobToneDotClass(tone: JobTone): string {
  if (tone === "ok") return "bg-status-ok";
  if (tone === "warn") return "bg-status-warn";
  if (tone === "danger") return "bg-status-danger";
  return "bg-accent";
}

function getJobToneBadgeVariant(tone: JobTone): BadgeVariant {
  if (tone === "ok") return "success";
  if (tone === "warn") return "warn";
  if (tone === "danger") return "destructive";
  return "accent";
}

function getCookieToneDotClass(tone: CookieTone): string {
  if (tone === "ok") return "bg-status-ok";
  if (tone === "warn") return "bg-status-warn";
  if (tone === "danger") return "bg-status-danger";
  return "bg-ink-muted";
}

function safeBilibiliUrl(bvid: string): string {
  try {
    return buildBilibiliUrl(bvid);
  } catch {
    return `https://www.bilibili.com/video/${encodeURIComponent(bvid)}`;
  }
}

const SERVER_STAT_LABELS: ReadonlyArray<{
  key: keyof ParsedIngestServerStats;
  label: string;
}> = [
  { key: "streamsCreated", label: "新建场次" },
  { key: "streamsUpdated", label: "更新场次" },
  { key: "streamsProtected", label: "已保护场次" },
  { key: "streamsAutoPublished", label: "自动发布" },
  { key: "videosInserted", label: "新增录播" },
  { key: "videosUpdated", label: "更新录播" },
  { key: "videosSkippedBlocked", label: "屏蔽录播" },
  { key: "clipsInserted", label: "新增切片" },
  { key: "clipsMerged", label: "合并切片" },
  { key: "clipsSkippedBlocked", label: "屏蔽切片" },
  { key: "clipsCapped", label: "触顶切片" },
  { key: "clipsSkippedInvalid", label: "无效切片" },
  { key: "activeCount", label: "巡检可用" },
  { key: "brokenCount", label: "巡检失效" },
  { key: "videoUpdated", label: "更新录播" },
  { key: "clipUpdated", label: "更新切片" },
  { key: "updatedCount", label: "巡检更新" },
];

function collectNonZeroStats(
  stats: ParsedIngestServerStats | null,
): Array<{ key: string; label: string; value: number }> {
  if (!stats) return [];
  const hasSplitAvailabilityUpdates =
    (stats.videoUpdated ?? 0) > 0 || (stats.clipUpdated ?? 0) > 0;
  const result: Array<{ key: string; label: string; value: number }> = [];
  for (const item of SERVER_STAT_LABELS) {
    if (item.key === "updatedCount" && hasSplitAvailabilityUpdates) continue;
    const value = stats[item.key];
    if (typeof value === "number" && value > 0) {
      result.push({ key: item.key, label: item.label, value });
    }
  }
  return result;
}

function formatLlmTooltip(usage: ParsedIngestLlmUsage): string {
  const parts: string[] = [];
  if (usage.model) parts.push(`模型：${usage.model}`);
  if (usage.calls !== null) parts.push(`调用：${usage.calls} 次`);
  if (usage.promptTokens !== null) {
    parts.push(`输入：${usage.promptTokens.toLocaleString()} tokens`);
  }
  if (usage.completionTokens !== null) {
    parts.push(`输出：${usage.completionTokens.toLocaleString()} tokens`);
  }
  if (usage.totalTokens !== null) {
    parts.push(`总计：${usage.totalTokens.toLocaleString()} tokens`);
  }
  if (usage.costUsd !== null) {
    parts.push(`预估费用：$${usage.costUsd.toFixed(4)}`);
  }
  return parts.join(" · ");
}

function buildCompactRowSummary(
  summary: ParsedIngestJobSummary,
  claimedVideos: Record<string, ClaimedIngestVideoDto>,
): string {
  const parts: string[] = [];
  const stats = summary.serverStats;
  if (stats) {
    if (stats.streamsCreated && stats.streamsCreated > 0) {
      parts.push(`新建 ${stats.streamsCreated} 场`);
    }
    if (stats.streamsAutoPublished && stats.streamsAutoPublished > 0) {
      parts.push(`自动发布 ${stats.streamsAutoPublished} 场`);
    }
    const videoChanges =
      (stats.videosInserted ?? 0) + (stats.videosUpdated ?? 0);
    if (videoChanges > 0) parts.push(`录播 ${videoChanges}`);
    const clipChanges = (stats.clipsInserted ?? 0) + (stats.clipsMerged ?? 0);
    if (clipChanges > 0) parts.push(`切片 ${clipChanges}`);
    if (stats.brokenCount && stats.brokenCount > 0) {
      parts.push(`失效 ${stats.brokenCount}`);
    }
  }
  if (summary.unmatchedArchives.length > 0) {
    const pendingCount = summary.unmatchedArchives.filter(
      (item) => !claimedVideos[item.bvid],
    ).length;
    if (pendingCount > 0) {
      parts.push(`待认领 ${pendingCount}`);
    } else {
      parts.push("已全部挂载");
    }
  }
  if (summary.warnings.length > 0) {
    parts.push(`告警 ${summary.warnings.length}`);
  }
  return parts.join(" · ");
}

interface ClaimArchivePopoverProps {
  archive: ParsedUnmatchedArchive;
  availableStreams: StreamSummaryDto[];
  onSelectStream: (stream: StreamSummaryDto) => void | Promise<void>;
}

function ClaimArchivePopover({
  archive,
  availableStreams,
  onSelectStream,
}: ClaimArchivePopoverProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const { recommended, others } = useMemo(
    () => partitionClaimCandidateStreams(availableStreams, archive, query),
    [availableStreams, archive, query],
  );

  const hasAnyResult = recommended.length > 0 || others.length > 0;

  const renderStreamOption = (stream: StreamSummaryDto) => {
    const statusTag = STREAM_STATUS_TAG[stream.status];
    return (
      <button
        key={stream.id}
        type="button"
        onClick={() => {
          setOpen(false);
          void onSelectStream(stream);
        }}
        className={cn(
          "w-full flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-150 cursor-pointer",
          "hover:bg-surface-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
        )}
      >
        <span className="shrink-0 font-mono tabular-nums text-[11px] text-ink-muted">
          {stream.streamDate}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium text-ink">
          {stream.title}
        </span>
        <span
          className={cn(
            "shrink-0 text-[11px] font-medium",
            statusTag.className,
          )}
        >
          {statusTag.label}
        </span>
      </button>
    );
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-7 px-2 text-xs">
          <Link2 className="size-3" strokeWidth={1.75} aria-hidden="true" />
          认领挂载
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(20rem,calc(100vw-2rem))] sm:w-80 p-2.5 space-y-2"
      >
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink">
            选择目标场次并预填 {archive.bvid}
          </p>
          {availableStreams.length > 5 ? (
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选场次标题或日期..."
                aria-label="筛选目标场次"
                className="h-8 sm:h-7 pl-7 text-base sm:text-xs"
              />
            </div>
          ) : null}
        </div>

        <div className="max-h-56 overflow-y-auto -mx-1 px-1 space-y-2">
          {!hasAnyResult ? (
            <p className="py-4 text-center text-xs text-ink-muted">
              无匹配场次。
            </p>
          ) : (
            <>
              {recommended.length > 0 ? (
                <div className="space-y-0.5">
                  <p className="px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                    候选推荐场次
                  </p>
                  {recommended.map(renderStreamOption)}
                </div>
              ) : null}

              {others.length > 0 ? (
                <div className="space-y-0.5">
                  {recommended.length > 0 ? (
                    <p className="px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                      其他场次
                    </p>
                  ) : null}
                  {others.map(renderStreamOption)}
                </div>
              ) : null}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function IngestStatusDialog({
  open,
  onOpenChange,
  jobs,
  loading,
  refreshing,
  error,
  onRefresh,
  availableStreams,
  claimedVideos,
  onClaimArchiveToStream,
  onOpenClaimedStream,
}: IngestStatusDialogProps) {
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [copiedBvid, setCopiedBvid] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      setSelectedJobId(null);
      setCopiedBvid(null);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const parsedJobs = useMemo(
    () =>
      jobs.map((job) => ({
        job,
        statusMeta: getIngestJobStatusMeta(job.status),
        typeLabel: getIngestJobTypeLabel(job.jobType),
        summary: parseIngestJobSummary(job.summaryJson),
      })),
    [jobs],
  );

  const defaultJobId = useMemo(() => {
    const syncJob = jobs.find((item) => item.jobType !== "availability_check");
    return syncJob?.id ?? jobs[0]?.id ?? null;
  }, [jobs]);

  const activeEntry = useMemo(() => {
    if (parsedJobs.length === 0) return null;
    if (selectedJobId) {
      const found = parsedJobs.find((entry) => entry.job.id === selectedJobId);
      if (found) return found;
    }
    return (
      parsedJobs.find((entry) => entry.job.id === defaultJobId) ?? parsedJobs[0]
    );
  }, [parsedJobs, selectedJobId, defaultJobId]);

  const handleCopyBvid = async (bvid: string) => {
    try {
      await navigator.clipboard.writeText(bvid);
      setCopiedBvid(bvid);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedBvid(null);
      }, 1800);
      toast.success(`已复制 ${bvid}`);
    } catch {
      toast.error("复制失败，请手动选中 BV 号复制");
    }
  };

  const activeStats = useMemo(
    () => collectNonZeroStats(activeEntry?.summary.serverStats ?? null),
    [activeEntry],
  );

  const activeCookieMeta = useMemo(
    () =>
      activeEntry?.summary.cookieState
        ? getCookieStateMeta(activeEntry.summary.cookieState)
        : null,
    [activeEntry],
  );

  const activeLlmUsage = activeEntry?.summary.llmUsage ?? null;
  const hasActiveInfoBar = Boolean(
    activeCookieMeta || activeLlmUsage || activeStats.length > 0,
  );

  const activeIsDanger =
    activeEntry?.job.status === "aborted_risk_control" ||
    activeEntry?.job.status === "failed";
  const showActiveWarnings = Boolean(
    activeEntry &&
      (activeEntry.summary.warnings.length > 0 || activeIsDanger),
  );

  const activeUnmatchedStats = useMemo(() => {
    const list = activeEntry?.summary.unmatchedArchives ?? [];
    let pendingCount = 0;
    for (const item of list) {
      if (!claimedVideos[item.bvid]) pendingCount += 1;
    }
    return { totalCount: list.length, pendingCount };
  }, [activeEntry, claimedVideos]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="2xl"
        closeLabel="关闭自动采集状态"
        className="max-w-3xl"
      >
        <DialogHeader className="flex-row items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <DialogTitle>自动采集状态</DialogTitle>
            <DialogDescription className="sr-only">
              查看自动采集批次状态、Cookie 健康度、风控告警及待认领未匹配录播。
            </DialogDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || refreshing}
            onClick={onRefresh}
            className="shrink-0"
          >
            {refreshing ? (
              <Loader2
                className="size-3.5 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <RefreshCw
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            刷新
          </Button>
        </DialogHeader>

        <DialogBody className="space-y-5">
          {(loading || refreshing) && jobs.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-line bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-5 w-14 rounded-md" />
                  </div>
                  <Skeleton className="h-3.5 w-28" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3.5 w-24" />
                <div className="rounded-lg border border-line bg-surface divide-y divide-line">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <Skeleton className="size-2 rounded-full shrink-0" />
                        <Skeleton className="h-3.5 w-16 shrink-0" />
                        <Skeleton className="h-3.5 w-32" />
                      </div>
                      <Skeleton className="h-3.5 w-28 shrink-0" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : error && jobs.length === 0 ? (
            <AdminStateView
              variant="error"
              message={error}
              onRetry={onRefresh}
              className="py-10"
            />
          ) : !activeEntry ? (
            <AdminStateView
              variant="empty"
              message="暂未收到自动采集任务记录。"
              className="py-12"
            />
          ) : (
            <>
              {error && jobs.length > 0 ? (
                <div
                  role="alert"
                  className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-md border border-status-danger-border bg-status-danger-soft px-3 py-2.5 text-xs text-status-danger"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle
                      className="size-3.5 shrink-0 mt-0.5"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5 leading-relaxed">
                      <p className="font-medium">
                        刷新失败，当前展示上次成功加载的数据
                      </p>
                      <p className="break-words opacity-90">{error}</p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={refreshing}
                    onClick={onRefresh}
                    className="h-7 shrink-0 self-end sm:self-center border-status-danger-border bg-surface text-status-danger hover:bg-status-danger-soft hover:text-status-danger px-2.5 text-xs"
                  >
                    {refreshing ? (
                      <Loader2
                        className="size-3 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : null}
                    重试
                  </Button>
                </div>
              ) : null}

              {/* 区块 1：当前选中批次概览 */}
              <section
                aria-label="当前选中批次概览"
                className="rounded-lg border border-line bg-surface p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-sm font-semibold text-ink">
                      {activeEntry.typeLabel}
                    </h3>
                    <Badge
                      variant={getJobToneBadgeVariant(
                        activeEntry.statusMeta.tone,
                      )}
                    >
                      {activeEntry.statusMeta.label}
                    </Badge>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-ink-muted">
                    {formatBeijingDateTime(activeEntry.job.updatedAt)}
                  </span>
                </div>

                {hasActiveInfoBar ? (
                  <div className="rounded-md bg-surface-muted/55 px-3 py-2.5 space-y-2 text-xs">
                    {activeCookieMeta || activeLlmUsage ? (
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                        {activeCookieMeta ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-ink-muted">Cookie</span>
                            <span className="inline-flex items-center gap-1 font-medium text-ink">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "size-1.5 rounded-full shrink-0",
                                  getCookieToneDotClass(activeCookieMeta.tone),
                                )}
                              />
                              <span>{activeCookieMeta.label}</span>
                            </span>
                          </div>
                        ) : null}

                        {activeLlmUsage ? (
                          <div
                            title={formatLlmTooltip(activeLlmUsage)}
                            className="inline-flex items-center gap-1.5"
                          >
                            <span className="text-ink-muted">LLM 消耗</span>
                            <span className="font-mono tabular-nums font-medium text-ink">
                              {activeLlmUsage.totalTokens !== null
                                ? `${activeLlmUsage.totalTokens.toLocaleString()} tokens`
                                : activeLlmUsage.calls !== null
                                  ? `${activeLlmUsage.calls} 次调用`
                                  : activeLlmUsage.model}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {activeStats.length > 0 ? (
                      <div
                        className={cn(
                          "flex flex-wrap items-center gap-x-2 gap-y-1",
                          (activeCookieMeta || activeLlmUsage) &&
                            "border-t border-line/70 pt-2",
                        )}
                      >
                        {activeStats.map((stat, idx) => (
                          <span
                            key={stat.key}
                            className="inline-flex items-center gap-1"
                          >
                            {idx > 0 ? (
                              <span
                                aria-hidden="true"
                                className="text-line-strong mr-1"
                              >
                                ·
                              </span>
                            ) : null}
                            <span className="text-ink-muted">{stat.label}</span>
                            <span className="font-mono tabular-nums font-medium text-ink">
                              {stat.value}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {showActiveWarnings ? (
                  <div
                    role="status"
                    className={cn(
                      "rounded-md border px-3 py-2.5 text-xs space-y-1",
                      activeIsDanger
                        ? "border-status-danger-border bg-status-danger-soft text-status-danger"
                        : "border-status-warn-border bg-status-warn-soft text-status-warn",
                    )}
                  >
                    {activeEntry.summary.warnings.length > 0 ? (
                      activeEntry.summary.warnings.map((warning, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-1.5 leading-relaxed"
                        >
                          <AlertTriangle
                            className="size-3.5 shrink-0 mt-0.5"
                            strokeWidth={1.9}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 break-words">{warning}</span>
                        </div>
                      ))
                    ) : (
                      <div className="flex items-start gap-1.5 leading-relaxed">
                        <AlertTriangle
                          className="size-3.5 shrink-0 mt-0.5"
                          strokeWidth={1.9}
                          aria-hidden="true"
                        />
                        <span>
                          {activeEntry.job.status === "aborted_risk_control"
                            ? "本次采集因触发风控保护已中止，请核查 Cookie 状态后重试。"
                            : "本次采集任务执行失败，请检查采集端日志。"}
                        </span>
                      </div>
                    )}
                  </div>
                ) : null}
              </section>

              {/* 区块 2：待认领未匹配录播 */}
              {activeUnmatchedStats.totalCount > 0 ? (
                <section
                  aria-label={
                    activeUnmatchedStats.pendingCount === 0
                      ? "未匹配录播"
                      : "待认领未匹配录播"
                  }
                  className="space-y-2 min-w-0"
                >
                  <div className="flex flex-wrap items-center gap-2 px-0.5">
                    <h3 className="text-xs font-semibold tracking-wide text-ink-muted">
                      {activeUnmatchedStats.pendingCount === 0
                        ? "未匹配录播"
                        : "待认领未匹配录播"}
                    </h3>
                    {activeUnmatchedStats.pendingCount === 0 ? (
                      <Badge variant="success">
                        <Check
                          className="size-3"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        已全部挂载
                      </Badge>
                    ) : activeUnmatchedStats.pendingCount <
                      activeUnmatchedStats.totalCount ? (
                      <span className="text-xs font-mono tabular-nums text-ink-muted">
                        待认领 {activeUnmatchedStats.pendingCount} / 共{" "}
                        {activeUnmatchedStats.totalCount}
                      </span>
                    ) : (
                      <span className="text-xs font-mono tabular-nums text-ink-muted">
                        {activeUnmatchedStats.pendingCount}
                      </span>
                    )}
                  </div>

                  <div className="rounded-lg border border-line bg-surface divide-y divide-line overflow-hidden">
                    {activeEntry.summary.unmatchedArchives.map((item) => {
                      const isCopied = copiedBvid === item.bvid;
                      const claimed = claimedVideos[item.bvid];
                      return (
                        <div
                          key={item.bvid}
                          className={cn(
                            "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-3.5 py-2.5 min-w-0",
                            claimed && "bg-surface-muted/25",
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="min-w-0">
                              <a
                                href={safeBilibiliUrl(item.bvid)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={item.title || item.bvid}
                                className="group/archive inline-flex items-center gap-1 max-w-full text-[13px] font-medium text-ink hover:underline underline-offset-4"
                              >
                                <span className="truncate">
                                  {item.title || "未提供标题"}
                                </span>
                                <ExternalLink
                                  className="size-3 shrink-0 text-ink-muted group-hover/archive:text-ink"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              </a>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                              <button
                                type="button"
                                onClick={() => void handleCopyBvid(item.bvid)}
                                title={`点击复制 ${item.bvid}`}
                                className="inline-flex items-center gap-1 font-mono text-ink-secondary hover:text-ink transition-colors cursor-pointer"
                              >
                                <span>{item.bvid}</span>
                                {isCopied ? (
                                  <Check
                                    className="size-3 text-status-ok"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </button>

                              {item.uploaderName ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[140px]">
                                    {item.uploaderName}
                                  </span>
                                </>
                              ) : null}

                              {item.pubDate ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {item.pubDate}
                                  </span>
                                </>
                              ) : null}

                              {item.reason ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-ink-secondary">
                                    {item.reason}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          {claimed ? (
                            <div className="flex flex-wrap sm:flex-nowrap items-center justify-start sm:justify-end gap-x-2 gap-y-1 min-w-0 sm:max-w-[46%]">
                              <span className="inline-flex items-center gap-1 shrink-0 text-xs font-medium text-status-ok">
                                <Check
                                  className="size-3.5 shrink-0"
                                  strokeWidth={2}
                                  aria-hidden="true"
                                />
                                <span>已挂载</span>
                              </span>

                              {onOpenClaimedStream ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onOpenClaimedStream(claimed.streamId)
                                  }
                                  title={`查看已挂载场次：${claimed.streamDate} · ${claimed.streamTitle}`}
                                  className={cn(
                                    "group/claimed inline-flex items-center gap-1 min-w-0 max-w-full rounded-md border border-line bg-surface px-2 py-1 text-left text-xs text-ink-secondary transition-colors duration-150 cursor-pointer",
                                    "hover:border-line-strong hover:bg-surface-muted hover:text-ink",
                                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                                  )}
                                >
                                  <span className="shrink-0 font-mono tabular-nums text-[11px] text-ink-muted group-hover/claimed:text-ink-secondary">
                                    {claimed.streamDate}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="shrink-0 text-ink-muted"
                                  >
                                    ·
                                  </span>
                                  <span className="min-w-0 truncate font-medium text-ink">
                                    {claimed.streamTitle}
                                  </span>
                                  <ChevronRight
                                    className="size-3 shrink-0 text-ink-muted transition-transform duration-150 group-hover/claimed:translate-x-0.5 group-hover/claimed:text-ink"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                </button>
                              ) : (
                                <span
                                  title={`${claimed.streamDate} · ${claimed.streamTitle}`}
                                  className="inline-flex items-center gap-1 min-w-0 max-w-full rounded-md bg-surface-muted/60 px-2 py-1 text-xs text-ink-secondary"
                                >
                                  <span className="shrink-0 font-mono tabular-nums text-[11px] text-ink-muted">
                                    {claimed.streamDate}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="shrink-0 text-ink-muted"
                                  >
                                    ·
                                  </span>
                                  <span className="min-w-0 truncate">
                                    {claimed.streamTitle}
                                  </span>
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-1.5 shrink-0">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleCopyBvid(item.bvid)}
                                className="h-7 px-2 text-xs text-ink-secondary hover:text-ink"
                              >
                                {isCopied ? (
                                  <Check
                                    key="check"
                                    className="size-3 text-status-ok ui-icon-swap-static"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Copy
                                    key="copy"
                                    className="size-3"
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                )}
                                {isCopied ? "已复制" : "复制 BV"}
                              </Button>

                              {availableStreams.length > 0 ? (
                                <ClaimArchivePopover
                                  archive={item}
                                  availableStreams={availableStreams}
                                  onSelectStream={(stream) =>
                                    onClaimArchiveToStream(stream, item.bvid)
                                  }
                                />
                              ) : null}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* 区块 3：最近任务记录 */}
              <section aria-label="最近任务记录" className="space-y-2 min-w-0">
                <h3 className="px-0.5 text-xs font-semibold tracking-wide text-ink-muted">
                  最近任务记录
                </h3>

                <div className="rounded-lg border border-line bg-surface divide-y divide-line overflow-hidden">
                  {parsedJobs.map((entry) => {
                    const isSelected = entry.job.id === activeEntry.job.id;
                    const compactSummary = buildCompactRowSummary(
                      entry.summary,
                      claimedVideos,
                    );

                    return (
                      <button
                        key={entry.job.id}
                        type="button"
                        aria-current={isSelected ? "true" : undefined}
                        onClick={() => setSelectedJobId(entry.job.id)}
                        className={cn(
                          "w-full flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3 px-3.5 py-2.5 text-left transition-colors duration-150 cursor-pointer min-w-0",
                          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                          isSelected
                            ? "bg-surface-muted/70"
                            : "hover:bg-surface-muted/40",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-0">
                          <div className="flex items-center gap-2 min-w-0 flex-1 text-xs">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "size-1.5 rounded-full shrink-0",
                                getJobToneDotClass(entry.statusMeta.tone),
                              )}
                            />
                            <span className="font-medium text-ink shrink-0">
                              {entry.typeLabel}
                            </span>
                            <span className="text-ink-secondary shrink-0">
                              {entry.statusMeta.label}
                            </span>
                            {compactSummary ? (
                              <span
                                title={compactSummary}
                                className="hidden sm:inline min-w-0 truncate text-ink-muted tabular-nums"
                              >
                                {compactSummary}
                              </span>
                            ) : null}
                          </div>

                          <span className="sm:hidden shrink-0 text-xs font-mono tabular-nums text-ink-muted">
                            {formatBeijingDateTime(entry.job.updatedAt)}
                          </span>
                        </div>

                        {compactSummary ? (
                          <span
                            title={compactSummary}
                            className="sm:hidden pl-3.5 text-[11px] text-ink-muted tabular-nums truncate"
                          >
                            {compactSummary}
                          </span>
                        ) : null}

                        <span className="hidden sm:inline shrink-0 text-xs font-mono tabular-nums text-ink-muted">
                          {formatBeijingDateTime(entry.job.updatedAt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
