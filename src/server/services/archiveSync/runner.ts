import { and, count, desc, eq, gte } from "drizzle-orm";
import { CLIPS_ENABLED } from "../../../shared/features";
import { parseStreamAiDraft } from "../../../shared/ingest";
import type { IngestJobStatus } from "../../../shared/types";
import type { DbClient } from "../../db";
import { clips, liveSessions } from "../../db/schema";
import { applyAvailabilityUpdates, getAvailabilityTargets, getIngestContext, resolveIngestWorks } from "../ingestReadResolve";
import { applyIngestSync, type IngestSyncClipInput, type IngestSyncStreamInput } from "../ingestSync";
import { BiliGatewayClient, BiliGatewayRiskControlError } from "./biliGatewayClient";
import { hardFilterClip, mergeClipFilterConfig, scoreClipRules, selectClipsToPublish } from "./clipScorer";
import type { ArchiveSyncConfig } from "./config";
import {
  createDiscoveryGatewayCache,
  deriveStreamerAliases,
  discoverArchiveCandidates,
  discoverClipCandidates,
  saveWorkBackfillState,
  type DiscoveredArchive,
} from "./discovery";
import { CLIP_JUDGE_BATCH_SIZE, LlmBudgetExceededError, OpenAiLlmClient, type ClipBatchJudgeItem, type StreamAnalysisResult } from "./llm";
import { matchArchiveToSessions, parseTitleHistory, selectEligibleSessions } from "./matcher";
import type { ClipScoreSample, CookieState, LlmUsageStats, UnmatchedArchiveRecord } from "./types";

export interface ArchiveSyncRunOptions {
  dryRun?: boolean;
  lookbackDays?: number;
  clipLookbackDays?: number;
  jobType?: string;
  skipClips?: boolean;
  skipAvailability?: boolean;
}

export interface ArchiveSyncDependencies {
  db: DbClient;
  config: ArchiveSyncConfig;
  gateway?: BiliGatewayClient;
  llmClient?: OpenAiLlmClient;
  nowImpl?: () => number;
}

export interface AvailabilityCheckSummary {
  totalTargets: number;
  checked: number;
  active: number;
  broken: number;
  riskControlTriggered: boolean;
  reported: boolean;
  warnings: string[];
}

export interface ArchiveSyncRunReport {
  idempotencyKey: string;
  dryRun: boolean;
  status: Exclude<IngestJobStatus, "running">;
  cookieState: CookieState;
  streamsPrepared: IngestSyncStreamInput[];
  clipsPrepared: IngestSyncClipInput[];
  unmatchedArchives: UnmatchedArchiveRecord[];
  clipScoreSamples: ClipScoreSample[];
  availability: AvailabilityCheckSummary | null;
  llmUsage: LlmUsageStats;
  riskControlTriggered: boolean;
  warnings: string[];
  errorMessage: string | null;
}

export interface ArchiveSyncRuntimeStatus {
  enabled: boolean;
  schedulerRunning: boolean;
  inFlight: boolean;
  gatewayConfigured: boolean;
  llmConfigured: boolean;
  lastRunAt: string | null;
  lastStatus: Exclude<IngestJobStatus, "running"> | null;
}

const normalizeResolveTitle = (raw: string) => raw.normalize("NFKC").trim();

export interface AutoPublishEligibilityInput {
  config: Pick<ArchiveSyncConfig, "autoPublishEnabled" | "autoPublishDelayHours" | "autoPublishAllowNewWorks">;
  dryRun?: boolean;
  totalVideoCount: number;
  sessionEndMs: number;
  nowMs: number;
  llmConfigured: boolean;
  hasAnalysis: boolean;
  unresolvedNewWorksCount: number;
  autoCreatedWorkIdsCount: number;
}

export interface AutoPublishEligibilityResult {
  eligible: boolean;
  reason?: string;
}

export function evaluateAutoPublishEligibility(input: AutoPublishEligibilityInput): AutoPublishEligibilityResult {
  if (!input.config.autoPublishEnabled) {
    return { eligible: false, reason: "disabled" };
  }
  if (input.dryRun) {
    return { eligible: false, reason: "dry_run" };
  }
  if (input.totalVideoCount <= 0) {
    return { eligible: false, reason: "no_videos" };
  }
  const delayMs = input.config.autoPublishDelayHours * 3_600_000;
  if (input.nowMs - input.sessionEndMs < delayMs) {
    return { eligible: false, reason: "cooldown_not_elapsed" };
  }
  if (input.llmConfigured && !input.hasAnalysis) {
    return { eligible: false, reason: "llm_analysis_missing" };
  }
  if (input.unresolvedNewWorksCount > 0) {
    return { eligible: false, reason: "unresolved_new_works" };
  }
  if (!input.config.autoPublishAllowNewWorks && input.autoCreatedWorkIdsCount > 0) {
    return { eligible: false, reason: "new_works_not_allowed" };
  }
  return { eligible: true };
}

async function runAvailabilityViaGateway(
  db: DbClient,
  gateway: BiliGatewayClient,
  options: { batchSize: number; idempotencyKey: string; dryRun: boolean },
): Promise<AvailabilityCheckSummary> {
  const summary: AvailabilityCheckSummary = {
    totalTargets: 0,
    checked: 0,
    active: 0,
    broken: 0,
    riskControlTriggered: false,
    reported: false,
    warnings: [],
  };
  if (gateway.isGlobalCircuitOpen()) {
    summary.riskControlTriggered = true;
    return summary;
  }
  // The shared selector limits mixed targets before filtering by kind here.
  // Allow room for historical clips so they cannot crowd recordings out of a batch.
  const skippedClipCount = CLIPS_ENABLED ? 0 : db.select({ total: count() }).from(clips).get()!.total;
  const targets = await getAvailabilityTargets(db, { limit: options.batchSize + skippedClipCount });
  const items = CLIPS_ENABLED ? targets.items : targets.items.filter(item => item.kind === "video").slice(0, options.batchSize);
  summary.totalTargets = items.length;
  if (!items.length) return summary;

  const targetByBvid = new Map<string, Array<{ kind: "video" | "clip"; bvid: string }>>();
  for (const item of items) {
    const list = targetByBvid.get(item.bvid) ?? [];
    list.push({ kind: item.kind, bvid: item.bvid });
    targetByBvid.set(item.bvid, list);
  }

  const updates: Array<{ kind: "video" | "clip"; bvid: string; availability: "active" | "broken"; checkedAt: string }> = [];
  const uniqueBvids = [...targetByBvid.keys()];
  for (let i = 0; i < uniqueBvids.length; i += 50) {
    const chunk = uniqueBvids.slice(i, i + 50);
    try {
      const response = await gateway.checkVideosAvailability(chunk);
      for (const result of response.items) {
        const targets = targetByBvid.get(result.bvid) ?? [];
        for (const target of targets) {
          updates.push({
            kind: target.kind,
            bvid: target.bvid,
            availability: result.availability,
            checkedAt: result.checkedAt,
          });
          summary.checked++;
          summary[result.availability]++;
        }
      }
      if (response.riskControlTriggered) {
        summary.riskControlTriggered = true;
        break;
      }
    } catch (error) {
      if (error instanceof BiliGatewayRiskControlError) {
        summary.warnings.push(`availability: ${error.message}`);
        summary.riskControlTriggered = true;
        break;
      }
      summary.warnings.push(`availability: ${String(error)}`);
    }
  }

  if (updates.length && !options.dryRun) {
    await applyAvailabilityUpdates(db, { idempotencyKey: options.idempotencyKey, updates });
    summary.reported = true;
  }
  return summary;
}

export async function runArchiveSyncOnce(
  deps: ArchiveSyncDependencies,
  options: ArchiveSyncRunOptions = {},
): Promise<ArchiveSyncRunReport> {
  const { db, config } = deps;
  const now = deps.nowImpl ?? Date.now;
  const nowMs = now();
  const dryRun = options.dryRun ?? false;
  const lookbackDays = options.lookbackDays ?? config.archiveLookbackDays;
  const lookbackStartMs = nowMs - lookbackDays * 86_400_000;
  const jobType = options.jobType ?? "cron_sync";

  const report: ArchiveSyncRunReport = {
    idempotencyKey: `archive-sync:${new Date(nowMs).toISOString()}`,
    dryRun,
    status: "succeeded",
    cookieState: "none",
    streamsPrepared: [],
    clipsPrepared: [],
    unmatchedArchives: [],
    clipScoreSamples: [],
    availability: null,
    llmUsage: { requests: 0, promptTokens: 0, completionTokens: 0 },
    riskControlTriggered: false,
    warnings: [],
    errorMessage: null,
  };

  const gateway = deps.gateway ?? new BiliGatewayClient({ baseUrl: config.gatewayUrl, token: config.gatewayToken });
  const llm =
    deps.llmClient ??
    new OpenAiLlmClient({
      baseUrl: config.llmBaseUrl,
      apiKey: config.llmApiKey,
      model: config.llmModel,
      timeoutMs: config.llmTimeoutMs,
      maxTokensPerRun: config.llmMaxTokensPerRun,
    });

  let llmBlocked = false;
  let syncCalled = false;
  let scannedBackfillWorks: Array<{ workId: string; clipsFound: number }> = [];

  const llmError = (error: unknown) => {
    if (error instanceof LlmBudgetExceededError) llmBlocked = true;
    report.warnings.push(`LLM: ${String(error)}`);
  };
  const canLlm = () => !llmBlocked && llm.isConfigured() && !llm.isBudgetExceeded();

  try {
    if (!gateway.isConfigured()) {
      throw new Error("BILI_GATEWAY_URL and BILI_GATEWAY_TOKEN are not configured");
    }

    const gatewayStatus = await gateway.getStatus({ refreshAuth: true });
    report.cookieState = gatewayStatus.cookieState;
    if (gatewayStatus.globalCircuitOpen) {
      throw new BiliGatewayRiskControlError("/api/bili/status", gatewayStatus.cooldownRemainingSec, gatewayStatus.cookieState);
    }

    const context = await getIngestContext(db, { recentDays: Math.max(30, lookbackDays), nowMs });
    const rawSessions = await db
      .select()
      .from(liveSessions)
      .where(
        and(
          eq(liveSessions.streamerUid, context.streamer.uid),
          eq(liveSessions.isFinish, 1),
          gte(liveSessions.startMs, lookbackStartMs - 3 * 86_400_000),
        ),
      )
      .orderBy(desc(liveSessions.startMs));

    const sessions = selectEligibleSessions(rawSessions, { nowMs, liveSettleDelayMs: config.liveSettleDelayMs });
    const existingByLive = new Map(context.recentStreams.map(s => [s.externalLiveId, s]));
    const workMap = new Map(context.works.map(w => [w.id, w]));
    const lockedPublishedBvids = new Set(
      context.recentStreams.filter(s => s.status === "published" && !s.autoPublished).flatMap(s => s.videoBvids),
    );

    const discoveryCache = createDiscoveryGatewayCache();
    const discovery = await discoverArchiveCandidates(gateway, context, {
      nowMs,
      lookbackDays,
      hasValidCookie: gatewayStatus.cookieState === "valid",
      skipDetailBvids: lockedPublishedBvids,
      cache: discoveryCache,
    });
    report.warnings.push(...discovery.warnings);

    const grouped = new Map<string, Array<{ archive: DiscoveredArchive; partIndex: number; partLabel: string }>>();
    for (const archive of discovery.archives) {
      const match = matchArchiveToSessions({ ...archive.candidate, ...archive.detail }, sessions);
      if (match.matched) {
        const id = match.matched.session.liveId;
        const list = grouped.get(id) ?? [];
        list.push({ archive, partIndex: match.matched.partIndex, partLabel: match.matched.partLabel });
        grouped.set(id, list);
      } else if (match.unmatched) {
        report.unmatchedArchives.push(match.unmatched);
      }
    }

    for (const session of sessions) {
      const existing = existingByLive.get(session.liveId);
      const matched = grouped.get(session.liveId) ?? [];
      if (session.startMs < lookbackStartMs && matched.length === 0) continue;
      const durationSec = session.durationSec ?? Math.round(((session.stopMs ?? session.startMs) - session.startMs) / 1000);
      const sessionEndMs = session.stopMs ?? (session.startMs + durationSec * 1000);
      const newVideos = matched.filter(v => !existing?.videoBvids.includes(v.archive.detail.bvid));
      const isLockedPublished = existing?.status === "published" && !existing.autoPublished;
      const isAutoPublished = existing?.status === "published" && existing.autoPublished;
      if (existing && !newVideos.length) {
        if (isLockedPublished || isAutoPublished) continue;
        if (existing.hasAiDraft) {
          if (config.autoPublishEnabled && !dryRun) {
            const parsedDraft = parseStreamAiDraft(existing.aiDraftJson);
            const eligibility = evaluateAutoPublishEligibility({
              config,
              dryRun,
              totalVideoCount: existing.activeVideoCount,
              sessionEndMs,
              nowMs,
              llmConfigured: llm.isConfigured(),
              hasAnalysis: parsedDraft !== null,
              unresolvedNewWorksCount: parsedDraft?.unresolvedNewWorks.length ?? 0,
              autoCreatedWorkIdsCount: parsedDraft?.autoCreatedWorkIds.length ?? 0,
            });
            if (eligibility.eligible) {
              report.streamsPrepared.push({
                externalLiveId: session.liveId,
                streamDate: session.streamDate,
                startTime: session.startTime,
                durationSec,
                title: session.title,
                quickTags: [],
                works: [],
                videos: [],
                autoPublish: true,
                promoteDraftOnly: true,
                autoPublishMeta: { delayHours: config.autoPublishDelayHours },
              });
            }
          }
          continue;
        }
      }
      const videos = isLockedPublished ? newVideos : matched;
      let analysis: StreamAnalysisResult | undefined;
      if (canLlm()) {
        try {
          analysis = await llm.analyzeStream({
            session: {
              externalLiveId: session.liveId,
              streamDate: session.streamDate,
              startTime: session.startTime,
              durationSec,
              title: session.title,
              titleHistory: parseTitleHistory(session.titleHistoryJson),
            },
            videos: videos.map(({ archive: a }) => ({
              bvid: a.detail.bvid,
              title: a.detail.title,
              desc: a.detail.desc,
              pages: a.detail.pages,
              chapterNotesRaw: a.chapterNotes?.rawText ?? null,
            })),
            works: context.works,
            quickTagVocab: context.settings.streamQuickTags,
            ...(isLockedPublished ? { publishedAnchorsOnly: { existingWorkIds: existing.workIds } } : {}),
          });
        } catch (e) {
          llmError(e);
        }
      }

      const works: IngestSyncStreamInput["works"] = [];
      const created: string[] = [];
      const unresolved: unknown[] = [];
      const remap = new Map<string, string>();
      if (!isLockedPublished && analysis) {
        for (const w of analysis.matchedWorks) {
          if (workMap.has(w.workId) && !works.some(x => x.workId === w.workId)) {
            works.push({
              workId: w.workId,
              episodeEnd: workMap.get(w.workId)!.category === "game" ? null : w.episodeEnd,
              progressNote: w.progressNote,
              sortOrder: works.length,
            });
          }
        }
        if (analysis.newWorks.length) {
          const resolved = await resolveIngestWorks(db, {
            candidates: analysis.newWorks.map(w => ({
              queryTitle: w.candidateTitle,
              category: w.category,
              seasonHint: w.seasonHint,
              autoCreate: !dryRun,
              isCommentary: w.category !== "game" && w.isCommentary,
            })),
            tmdbToken: config.tmdbToken,
            igdbClientId: config.igdbClientId,
            igdbClientSecret: config.igdbClientSecret,
            steamGridDbApiKey: config.steamGridDbApiKey,
          });
          unresolved.push(...resolved.unresolved);
          for (const w of resolved.resolved) {
            const source = analysis.newWorks.find(x => normalizeResolveTitle(x.candidateTitle) === normalizeResolveTitle(w.queryTitle));
            const sourceTitle = source?.candidateTitle ?? w.queryTitle;
            remap.set(`new:${sourceTitle}`, w.workId);
            remap.set(sourceTitle, w.workId);
            if (!works.some(x => x.workId === w.workId)) {
              works.push({
                workId: w.workId,
                episodeEnd: w.category === "game" ? null : (source?.episodeEnd ?? null),
                progressNote: source?.progressNote ?? null,
                sortOrder: works.length,
              });
            }
            if (w.created && !created.includes(w.workId)) created.push(w.workId);
          }
        }
      }

      const totalVideoCount = (existing?.activeVideoCount ?? 0) + newVideos.length;
      const shouldAutoPublish =
        !isLockedPublished &&
        existing?.status !== "published" &&
        evaluateAutoPublishEligibility({
          config,
          dryRun,
          totalVideoCount,
          sessionEndMs,
          nowMs,
          llmConfigured: llm.isConfigured(),
          hasAnalysis: Boolean(analysis),
          unresolvedNewWorksCount: unresolved.length,
          autoCreatedWorkIdsCount: created.length,
        }).eligible;

      report.streamsPrepared.push({
        externalLiveId: session.liveId,
        streamDate: session.streamDate,
        startTime: session.startTime,
        durationSec,
        title: session.title,
        quickTags: isLockedPublished ? [] : (analysis?.quickTags ?? []),
        works,
        videos: videos.map(({ archive: a, partIndex, partLabel }) => {
          const anchors: IngestSyncStreamInput["videos"][number]["workAnchors"] = {};
          for (const [id, anchor] of Object.entries(analysis?.videoAnchors[a.detail.bvid] ?? {})) {
            const mapped = remap.get(id) ?? id;
            if (isLockedPublished ? existing.workIds.includes(mapped) : works.some(w => w.workId === mapped)) {
              anchors[mapped] = anchor;
            }
          }
          return {
            bvid: a.detail.bvid,
            title: a.detail.title,
            uploaderUid: a.detail.uploaderUid,
            uploaderName: a.detail.uploaderName,
            coverUrl: a.detail.coverUrl,
            partIndex,
            partLabel,
            pages: a.detail.pages,
            workAnchors: anchors,
            chapterNotes: a.chapterNotes,
          };
        }),
        ...(!isLockedPublished && analysis ? { aiDraft: { summary: analysis.summary, autoCreatedWorkIds: created, unresolvedNewWorks: unresolved } } : {}),
        ...(shouldAutoPublish ? { autoPublish: true, autoPublishMeta: { delayHours: config.autoPublishDelayHours } } : {}),
      });
    }

    const shouldSkipClips = !CLIPS_ENABLED || (options.skipClips ?? config.disableClips);
    if (!shouldSkipClips && !gateway.isGlobalCircuitOpen()) {
      const found = await discoverClipCandidates(gateway, context, db, {
        nowMs,
        clipLookbackDays: options.clipLookbackDays ?? config.clipLookbackDays,
        hasValidCookie: gatewayStatus.cookieState === "valid",
        skipDetailBvids: new Set([
          ...[...grouped.values()].flatMap(matches => matches.map(({ archive }) => archive.detail.bvid)),
          ...(context.existingVideoBvids ?? []),
          ...lockedPublishedBvids,
        ]),
        cache: discoveryCache,
      });
      scannedBackfillWorks = found.scannedBackfillWorks;
      report.warnings.push(...found.warnings);
      const clipConfig = mergeClipFilterConfig(context.settings.clipFilterConfig);
      const candidates = found.clips.map(({ candidate, detail }) => ({
        ...detail,
        isOfficial: candidate.isOfficial,
        isTrackedClipper: candidate.isTrackedClipper,
      }));
      const streamerAliases = deriveStreamerAliases(context.streamer.name);
      const eligible = candidates
        .filter(
          clip =>
            hardFilterClip(clip, {
              streamerName: context.streamer.name,
              streamerAliases,
              blocklist: { uids: new Set(context.blocklist.uids), bvids: new Set(context.blocklist.bvids) },
              existingClipBvids: new Set(context.existingClipBvids),
              config: clipConfig,
            }).pass,
        )
        .map(clip => ({
          clip,
          ruleBreakdown: scoreClipRules(clip, {
            nowMs,
            streamerName: context.streamer.name,
            streamerAliases,
            works: context.works,
            clipperHistoryCounts: context.clipperHistoryCounts,
            config: clipConfig,
          }),
        }))
        .filter(x => x.ruleBreakdown.qualifiesForAi);

      if (eligible.length && canLlm()) {
        const judged: ClipBatchJudgeItem[] = [];
        for (let i = 0; i < eligible.length; i += CLIP_JUDGE_BATCH_SIZE) {
          if (!canLlm()) break;
          try {
            judged.push(
              ...(await llm.judgeClipsBatch({
                streamerName: context.streamer.name,
                clips: eligible.slice(i, i + CLIP_JUDGE_BATCH_SIZE).map(({ clip }) => ({
                  bvid: clip.bvid,
                  title: clip.title,
                  desc: clip.desc,
                  tags: clip.tags,
                  durationSec: clip.durationSec,
                  pubDate: new Date(clip.pubdate * 1000).toISOString(),
                  uploaderName: clip.uploaderName,
                  isTrackedClipper: Boolean(clip.isTrackedClipper),
                })),
                works: context.works,
                recentStreams: context.recentStreams,
              })),
            );
          } catch (e) {
            llmError(e);
            break;
          }
        }
        const judgedById = new Map(judged.map(j => [j.bvid, j]));
        const selection = selectClipsToPublish(
          eligible.flatMap(item => {
            const aiResult = judgedById.get(item.clip.bvid);
            return aiResult ? [{ ...item, aiResult }] : [];
          }),
          clipConfig,
        );
        report.clipScoreSamples.push(...[...selection.accepted, ...selection.rejected].map(x => ({ bvid: x.clip.bvid, scoreBreakdown: x.scoreBreakdown })));
        report.clipsPrepared.push(
          ...selection.accepted.map(({ clip, aiResult }) => ({
            bvid: clip.bvid,
            workId: aiResult.workId,
            streamId: aiResult.streamId,
            externalLiveId: context.recentStreams.find(s => s.id === aiResult.streamId)?.externalLiveId ?? null,
            title: clip.title,
            uploaderUid: clip.uploaderUid,
            uploaderName: clip.uploaderName,
            coverUrl: found.clips.find(c => c.detail.bvid === clip.bvid)?.detail.coverUrl ?? "",
            durationSec: clip.durationSec,
            pubDate: new Date(clip.pubdate * 1000).toISOString(),
          })),
        );
      }
    }

    if (report.riskControlTriggered || gateway.isGlobalCircuitOpen()) {
      throw new BiliGatewayRiskControlError("circuit");
    }
    if (report.warnings.length) report.status = "partial";

    if (!dryRun) {
      syncCalled = true;
      await applyIngestSync(db, {
        idempotencyKey: report.idempotencyKey,
        jobType,
        streams: report.streamsPrepared,
        clips: report.clipsPrepared,
        summary: {
          status: report.status,
          cookieState: report.cookieState,
          llmUsage: llm.getUsage(),
          unmatchedArchives: report.unmatchedArchives,
          clipScoreSamples: report.clipScoreSamples,
          warnings: report.warnings,
        },
      });
      await saveWorkBackfillState(db, scannedBackfillWorks, new Date(nowMs).toISOString());
    }

    if (!options.skipAvailability && !gateway.isGlobalCircuitOpen()) {
      report.availability = await runAvailabilityViaGateway(db, gateway, {
        batchSize: config.availabilityBatchSize,
        idempotencyKey: report.idempotencyKey,
        dryRun,
      });
      report.warnings.push(...report.availability.warnings);
      if (report.availability.riskControlTriggered) {
        throw new BiliGatewayRiskControlError("availability");
      }
      if (report.availability.warnings.length) report.status = "partial";
    }
  } catch (error) {
    report.errorMessage = error instanceof Error ? error.message : String(error);
    if (error instanceof BiliGatewayRiskControlError || report.riskControlTriggered) {
      report.riskControlTriggered = true;
      report.status = "aborted_risk_control";
    } else {
      report.status = "failed";
    }
    if (!dryRun && !syncCalled) {
      try {
        await applyIngestSync(db, {
          idempotencyKey: report.idempotencyKey,
          jobType,
          streams: [],
          clips: [],
          summary: {
            status: report.status,
            cookieState: report.cookieState,
            llmUsage: llm.getUsage(),
            unmatchedArchives: report.unmatchedArchives,
            clipScoreSamples: report.clipScoreSamples,
            warnings: [...report.warnings, report.errorMessage],
          },
        });
      } catch (syncError) {
        report.warnings.push(`Record failed job: ${String(syncError)}`);
      }
    }
  } finally {
    report.llmUsage = llm.getUsage();
  }

  return report;
}

export class ArchiveSyncScheduler {
  private timer: ReturnType<typeof setInterval> | undefined;
  private pending: Promise<ArchiveSyncRunReport> | null = null;
  private lastRunAt: string | null = null;
  private lastStatus: Exclude<IngestJobStatus, "running"> | null = null;
  private config: ArchiveSyncConfig;

  constructor(private readonly deps: ArchiveSyncDependencies) {
    this.config = deps.config;
  }

  getConfig(): ArchiveSyncConfig {
    return this.config;
  }

  reload(nextConfig: ArchiveSyncConfig): void {
    const wasRunning = Boolean(this.timer);
    const intervalChanged = this.config.intervalMs !== nextConfig.intervalMs;
    this.config = nextConfig;
    if (!nextConfig.enabled) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
      return;
    }
    if (!wasRunning || intervalChanged) {
      if (this.timer) clearInterval(this.timer);
      const trigger = () => {
        void this.runOnce({ jobType: "cron_sync" }).catch(error => console.error("Archive sync failed:", error));
      };
      this.timer = setInterval(trigger, this.config.intervalMs);
    }
  }

  getStatus(): ArchiveSyncRuntimeStatus {
    return {
      enabled: this.config.enabled,
      schedulerRunning: Boolean(this.timer),
      inFlight: Boolean(this.pending),
      gatewayConfigured: Boolean(this.config.gatewayUrl && this.config.gatewayToken),
      llmConfigured: Boolean(this.config.llmBaseUrl && this.config.llmApiKey),
      lastRunAt: this.lastRunAt,
      lastStatus: this.lastStatus,
    };
  }

  async runOnce(options: ArchiveSyncRunOptions = {}, overrideConfig?: ArchiveSyncConfig): Promise<ArchiveSyncRunReport | null> {
    if (this.pending) return null;
    const effectiveConfig = overrideConfig ?? this.config;
    const pending = runArchiveSyncOnce({ ...this.deps, config: effectiveConfig }, options);
    this.pending = pending;
    try {
      const report = await pending;
      this.lastRunAt = new Date((this.deps.nowImpl ?? Date.now)()).toISOString();
      this.lastStatus = report.status;
      return report;
    } finally {
      if (this.pending === pending) this.pending = null;
    }
  }

  start(): void {
    if (this.timer || !this.config.enabled) return;
    const trigger = () => {
      void this.runOnce({ jobType: "cron_sync" }).catch(error => console.error("Archive sync failed:", error));
    };
    this.timer = setInterval(trigger, this.config.intervalMs);
    trigger();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (this.pending) {
      try {
        await this.pending;
      } catch (error) {
        console.error("Archive sync failed during shutdown:", error);
      }
    }
  }
}
