import { normalizeBvid } from "./bilibili";
import { WORK_CATEGORY_VALUES, type IngestJobStatus, type WorkCategory } from "./types";

export interface ParsedUnresolvedWorkCandidate { title: string; externalRef: string | null; provider: string | null; category: WorkCategory | null }
export interface ParsedUnresolvedWork { queryTitle: string; category: WorkCategory | null; reason: string | null; topCandidates: ParsedUnresolvedWorkCandidate[] }
export interface ParsedStreamAiDraft { summary: string | null; autoCreatedWorkIds: string[]; unresolvedNewWorks: ParsedUnresolvedWork[]; rawJson: string }
export interface ParsedIngestLlmUsage { promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; calls: number | null; costUsd: number | null; model: string | null }
export interface ParsedUnmatchedArchive { bvid: string; title: string | null; uploaderName: string | null; uploaderUid: string | null; pubDate: string | null; reason: string | null; candidateLiveIds: string[]; candidateStreamIds: string[] }
export interface ParsedIngestServerStats {
  streamsCreated?: number; streamsUpdated?: number; streamsProtected?: number; streamsAutoPublished?: number; videosInserted?: number; videosUpdated?: number;
  videosSkippedBlocked?: number; clipsInserted?: number; clipsMerged?: number; clipsSkippedBlocked?: number; clipsCapped?: number;
  clipsSkippedInvalid?: number; updatedCount?: number; activeCount?: number; brokenCount?: number; videoUpdated?: number; clipUpdated?: number;
}
export interface ParsedIngestJobSummary {
  cookieState: string | null; llmUsage: ParsedIngestLlmUsage | null; warnings: string[];
  unmatchedArchives: ParsedUnmatchedArchive[]; serverStats: ParsedIngestServerStats | null; raw: Record<string, unknown> | null;
}
const object = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const text = (v: unknown): string | null => typeof v === "string" && v.trim() ? v.trim() : null;
const number = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null;
const strings = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.map(text).filter((x): x is string => x !== null))] : [];
const category = (v: unknown): WorkCategory | null => typeof v === "string" && (WORK_CATEGORY_VALUES as readonly string[]).includes(v) ? v as WorkCategory : null;
function parseObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try { return object(JSON.parse(raw)); } catch { return null; }
}

export function parseStreamAiDraft(rawJson: string | null | undefined): ParsedStreamAiDraft | null {
  const raw = parseObject(rawJson);
  if (!raw || !rawJson) return null;
  const summary = text(raw.summary), autoCreatedWorkIds = strings(raw.autoCreatedWorkIds);
  const unresolvedNewWorks: ParsedUnresolvedWork[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.unresolvedNewWorks) ? raw.unresolvedNewWorks : []) {
    const data = object(item);
    const queryTitle = text(item) ?? text(data?.queryTitle) ?? text(data?.candidateTitle) ?? text(data?.title) ?? text(data?.name);
    if (!queryTitle || seen.has(queryTitle.toLowerCase())) continue;
    seen.add(queryTitle.toLowerCase());
    const topCandidates: ParsedUnresolvedWorkCandidate[] = [];
    for (const candidate of Array.isArray(data?.topCandidates) ? data.topCandidates : []) {
      const c = object(candidate), title = text(c?.title);
      if (title) topCandidates.push({ title, externalRef: text(c?.externalRef), provider: text(c?.provider), category: category(c?.category) });
    }
    unresolvedNewWorks.push({ queryTitle, category: category(data?.category), reason: text(data?.reason), topCandidates });
  }
  return summary || autoCreatedWorkIds.length || unresolvedNewWorks.length ? { summary, autoCreatedWorkIds, unresolvedNewWorks, rawJson } : null;
}

export function parseIngestJobSummary(rawJson: string | null | undefined): ParsedIngestJobSummary {
  const raw = parseObject(rawJson), usage = object(raw?.llmUsage);
  let llmUsage: ParsedIngestLlmUsage | null = null;
  if (usage) {
    const promptTokens = number(usage.promptTokens ?? usage.prompt_tokens ?? usage.inputTokens ?? usage.input_tokens);
    const completionTokens = number(usage.completionTokens ?? usage.completion_tokens ?? usage.outputTokens ?? usage.output_tokens);
    llmUsage = { promptTokens, completionTokens, totalTokens: number(usage.totalTokens ?? usage.total_tokens) ?? (promptTokens !== null || completionTokens !== null ? (promptTokens ?? 0) + (completionTokens ?? 0) : null), calls: number(usage.calls ?? usage.requests ?? usage.requestCount), costUsd: number(usage.costUsd ?? usage.cost_usd ?? usage.estimatedCostUsd ?? usage.estimatedCost), model: text(usage.model) };
    if (Object.values(llmUsage).every(v => v === null)) llmUsage = null;
  }
  const unmatchedArchives: ParsedUnmatchedArchive[] = [], seen = new Set<string>();
  for (const item of Array.isArray(raw?.unmatchedArchives) ? raw.unmatchedArchives : []) {
    const data = object(item), id = text(item) ?? text(data?.bvid), bvid = id ? normalizeBvid(id) : null;
    if (!bvid || seen.has(bvid)) continue;
    seen.add(bvid);
    unmatchedArchives.push({ bvid, title: text(data?.title), uploaderName: text(data?.uploaderName) ?? text(data?.uploader), uploaderUid: text(data?.uploaderUid), pubDate: text(data?.pubDate), reason: text(data?.reason), candidateLiveIds: strings(data?.candidateLiveIds), candidateStreamIds: strings(data?.candidateStreamIds) });
  }
  const stats = object(raw?.serverStats);
  const serverStats: ParsedIngestServerStats = {};
  const keys: (keyof ParsedIngestServerStats)[] = ["streamsCreated", "streamsUpdated", "streamsProtected", "streamsAutoPublished", "videosInserted", "videosUpdated", "videosSkippedBlocked", "clipsInserted", "clipsMerged", "clipsSkippedBlocked", "clipsCapped", "clipsSkippedInvalid", "updatedCount", "activeCount", "brokenCount", "videoUpdated", "clipUpdated"];
  for (const key of keys) {
    const alias = key === "updatedCount" ? "totalUpdates" : key === "videoUpdated" ? "updatedVideos" : key === "clipUpdated" ? "updatedClips" : key;
    const value = number(stats?.[key] ?? raw?.[key] ?? raw?.[alias]);
    if (value !== null) serverStats[key] = value;
  }
  return { cookieState: text(raw?.cookieState), llmUsage, warnings: strings(raw?.warnings), unmatchedArchives, serverStats: Object.keys(serverStats).length ? serverStats : null, raw };
}
export function partitionClaimCandidateStreams<T extends { id: string; externalLiveId?: string | null; title: string; streamDate: string }>(
  streams: readonly T[],
  archive: Pick<ParsedUnmatchedArchive, "candidateLiveIds" | "candidateStreamIds">,
  query = "",
): { recommended: T[]; others: T[] } {
  const trimmed = query.trim().toLowerCase();
  const recommended: T[] = [], others: T[] = [];
  for (const stream of streams) {
    if (!stream.title.toLowerCase().includes(trimmed) && !stream.streamDate.includes(trimmed)) continue;
    const matches = (stream.externalLiveId != null && archive.candidateLiveIds.includes(stream.externalLiveId)) || archive.candidateStreamIds.includes(stream.id);
    (matches ? recommended : others).push(stream);
  }
  return { recommended, others };
}
export function getIngestJobStatusMeta(status: IngestJobStatus): { label: string; tone: "ok" | "warn" | "danger" | "accent" } {
  const map: Record<IngestJobStatus, { label: string; tone: "ok" | "warn" | "danger" | "accent" }> = {
    running: { label: "运行中", tone: "accent" }, succeeded: { label: "成功", tone: "ok" }, partial: { label: "部分成功", tone: "warn" },
    failed: { label: "失败", tone: "danger" }, aborted_risk_control: { label: "风控中止", tone: "danger" },
  };
  return map[status] ?? { label: status, tone: "warn" };
}
export function getIngestJobTypeLabel(jobType: string): string {
  return ({ cron_sync: "定时同步", manual_sync: "手动同步", availability_check: "存量巡检" } as Record<string, string>)[jobType] ?? jobType;
}
export function getCookieStateMeta(state: string | null): { label: string; tone: "ok" | "warn" | "danger" | "neutral" } {
  if (!state) return { label: "未知", tone: "neutral" };
  if (["ok", "valid", "healthy", "authenticated"].includes(state.toLowerCase())) return { label: "正常", tone: "ok" };
  if (["degraded", "anonymous", "no_cookie", "missing"].includes(state.toLowerCase())) return { label: "受限", tone: "warn" };
  if (["expired", "invalid", "risk_control", "blocked"].includes(state.toLowerCase())) return { label: "异常", tone: "danger" };
  return { label: state, tone: "neutral" };
}
export function getUnresolvedWorkReasonLabel(reason: string | null): string | null {
  return reason === null ? null : ({ no_external_match: "外部库未命中", low_confidence: "置信度不足", ambiguous: "候选歧义", auto_create_disabled: "未启用自动建档" } as Record<string, string>)[reason] ?? reason;
}
