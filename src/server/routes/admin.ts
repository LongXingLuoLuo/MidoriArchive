import { join } from "node:path";
import { Hono, type Context } from "hono";
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { normalizeBvid } from "../../shared/bilibili";
import { parseIngestJobSummary } from "../../shared/ingest";
import { buildStreamSearchText, buildWorkSearchText, normalizeSearchText } from "../../shared/searchText";
import { TRACKED_UP_ROLE_VALUES, WORK_CATEGORY_VALUES, WORK_STATUS_VALUES, isWorkStatusAllowed, normalizeTrackedUpRoles, type TrackedUpRole, type WorkCategory } from "../../shared/types";
import type { DbClient, DbTransaction } from "../db";
import { blocklist, clips, contributors, ingestJobs, streams, streamVideos, streamWorks, trackedUps, works } from "../db/schema";
import type { ClaimedIngestVideoDto, ClipDto, IngestJobStatus, WorkDto } from "../../shared/types";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { addBlocklistEntry, attachWorkStats, ensureUniqueSlug, getStreamDetail, getWorkDto, isBlocked, isUniqueConstraintError, listStreamDetails, normalizeBlockTarget, parseTrackedUpRoles, rebuildStreamSearchText, rebuildStreamsForWork, scanIncompleteVideos, toBlocklistEntryDto, toContributorDto, toStreamSummaryDto, toStreamVideoDto, toTrackedUpDto, toWorkDto, trackedUpPrioritySort } from "../services/admin";
import { lookupExternalWorks } from "../services/workLookup";
import { lookupWorkArtwork } from "../services/workArtwork";
import { getWorkLookupConfig, saveWorkLookupConfig, resetWorkLookupConfig, workLookupConfigPatchSchema, getStreamQuickTags, saveStreamQuickTags, resetStreamQuickTags, streamQuickTagsSchema, getClipFilterConfig, saveClipFilterConfig, resetClipFilterConfig, clipFilterConfigSchema } from "../services/siteSettings";
import { BilibiliLookupError, fetchBilibiliVideoMetadata, fetchBilibiliUserProfile } from "../services/bilibili";
import { pollBilibiliLiveStatus, queryAdminLiveSessions, upsertLiveSessions } from "../services/liveSessions";
import { requireOwner } from "../middleware/auth";
import { recordAdminAudit } from "../services/adminAudit";
import { adminSuggestionQuerySchema, adminSuggestionReviewSchema } from "../services/suggestionInput";
import { deleteAdminSuggestion, getAdminSuggestionCounts, listAdminSuggestions, reviewAdminSuggestion, SuggestionError } from "../services/suggestions";
import {
  BiliGatewayClient,
  archiveSyncSettingsPatchSchema,
  computeArchiveSyncLlmMetrics,
  resolveEffectiveArchiveSyncSettings,
  runArchiveSyncOnce,
  saveArchiveSyncSettings,
} from "../services/archiveSync";
import type { AdminAuditTargetType } from "../../shared/types";
import { aboutPageConfigSchema, getAboutPageConfig, saveAboutPageConfig, resetAboutPageConfig } from "../services/siteSettings";
import { AboutAssetError, parseAboutAssetForm, saveAboutAsset } from "../services/aboutAssets";
import { clearImageCache, getImageCacheStats } from "../services/mediaProxy";
import {
  getEffectiveImageCacheMaxBytes, getSiteProfileConfig, invalidateImageCacheLimit, resetSiteProfileConfig,
  getRecapEntryConfigResponse, recapEntryConfigSchema, resetRecapEntryConfig, saveRecapEntryConfig,
  getRecapRecordsConfigResponse, recapRecordsConfigSchema, resetRecapRecordsConfig, saveRecapRecordsConfig,
  resolveEffectiveRuntimeOpsConfig, resolveEffectiveWorkLookupSecrets, runtimeOpsConfigPatchSchema,
  saveRuntimeOpsConfig, saveSiteProfileConfig, saveWorkLookupSecrets, siteProfileConfigSchema, workLookupSecretsPatchSchema,
} from "../services/systemSettings";

export const adminRoutes = new Hono<AppEnv>();
const db = (c: Context<AppEnv>) => getRequestDb(c)!;
function audit(c: Context<AppEnv>, action: string, targetType: AdminAuditTargetType, targetId: string | null | undefined, targetLabel: string, detail?: Record<string, unknown>, database: DbClient | DbTransaction = db(c)) {
  const actor = c.get("adminUser");
  if (actor) recordAdminAudit(database, { actor, action, targetType, targetId: targetId ?? null, targetLabel, detail });
}
const statusAction = (status?: string) => status === "published" ? "stream.publish" : status === "archived" ? "stream.archive" : "stream.update";
const now = () => new Date().toISOString();
const nonempty = z.string().trim().min(1);
const uid = nonempty.regex(/^\d+$/);
const nullable = z.string().nullable().optional();
const streamStatus = z.enum(["draft", "published", "archived"]);
const workSchema = z.object({ slug: nonempty.optional(), category: z.enum(WORK_CATEGORY_VALUES), title: nonempty,
  aliases: z.array(z.string()).optional(), status: z.enum(WORK_STATUS_VALUES).optional(),
  isCommentary: z.boolean().optional(),
  currentEpisode: z.number().int().nonnegative().nullable().optional(), totalEpisodes: z.number().int().positive().nullable().optional(),
  progressSummary: z.string().trim().max(120).nullable().optional().transform(value => value || null),
  externalRef: nullable, coverUrl: nullable, posterUrl: nullable }).strict();
const linkSchema = z.object({ episodeEnd: z.number().int().positive().nullable().optional(), progressNote: nullable,
  sortOrder: z.number().int().optional(), syncCurrentEpisode: z.boolean().optional() }).strict();
const streamSchema = z.object({ title: nonempty, streamDate: z.iso.date(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(), durationSec: z.number().int().nonnegative().nullable().optional(),
  quickTags: z.array(nonempty).optional(), status: streamStatus.optional(), externalLiveId: nullable,
  works: z.array(linkSchema.extend({ workId: nonempty })).optional(), bvid: nonempty.optional() }).strict();
const anchor = z.object({ level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  page: z.number().int().positive().optional(), startSec: z.number().int().nonnegative().optional() }).strict();
const notes = z.object({ authorName: nonempty, authorUid: uid.nullable().optional(),
  items: z.array(z.object({ page: z.number().int().positive(), startSec: z.number().int().nonnegative(), title: nonempty }).strict()) }).strict();
const partIndexSchema = z.number().int().min(1).max(99).nullable().optional();
const partLabelSchema = z.string().trim().max(40).nullable().optional();
const videoSortOrder = z.number().int().nullable();
const incompleteNote = z.string().trim().nullable().optional();
const videoFields = {
  partIndex: partIndexSchema, partLabel: partLabelSchema, workAnchors: z.record(z.string(), anchor).optional(),
  chapterNotes: notes.nullable().optional(), sortOrder: videoSortOrder.optional(), isIncomplete: z.boolean().optional(), incompleteNote,
};
const videoSchema = z.object({ bvid: nonempty, ...videoFields }).strict();
const videoPatch = z.object({ availability: z.enum(["active", "broken"]).optional(), ...videoFields }).strict();
const videoIds = z.array(nonempty).min(1);
const distinctVideoIds = (items: { videoIds: string[] }[]) => {
  const ids = items.flatMap(item => item.videoIds);
  return new Set(ids).size === ids.length;
};
const videoOrderSchema = z.union([
  z.object({ reset: z.literal(true) }).strict(),
  z.object({ groupOrders: z.array(z.object({ videoIds, sortOrder: videoSortOrder }).strict()).min(1)
    .refine(distinctVideoIds, "录播 ID 不能重复") }).strict(),
]);
const batchIncompleteSchema = z.object({
  items: z.array(z.object({ videoIds, isIncomplete: z.boolean(), incompleteNote }).strict()).min(1)
    .refine(distinctVideoIds, "录播 ID 不能重复"),
}).strict();
const incompleteScanQuery = z.object({
  minRatio: nonempty.pipe(z.coerce.number<string>().min(0.1).max(0.99)).default(0.85),
  minGapSec: nonempty.pipe(z.coerce.number<string>().int().min(60).max(7200)).default(900),
  maxStreamDurationSec: nonempty.pipe(z.coerce.number<string>().int().nonnegative()).default(43200),
  includeAlreadyMarked: z.enum(["true", "false", "1", "0"]).optional().transform(value => value === "true" || value === "1"),
});
const clipLinks = { workId: nonempty.nullable().optional(), streamId: nonempty.nullable().optional() };
const clipSchema = z.object({ bvid: nonempty, ...clipLinks, title: nonempty.optional(), uploaderName: nonempty.optional(),
  uploaderUid: uid.nullable().optional(), coverUrl: nullable, durationSec: z.number().int().nonnegative().nullable().optional(), pubDate: nullable }).strict();
const clipPatch = z.object({ ...clipLinks, availability: z.enum(["active", "broken"]).optional(), title: nonempty.optional() }).strict();
const contributorSchema = z.object({ uid: uid.nullable().optional(), name: nonempty.optional(), role: nonempty.optional(), contributionNote: nullable, linkUrl: nullable }).strict();
class ApiError extends Error { constructor(public status: 400 | 404 | 409, message: string, public details?: unknown) { super(message); } }
async function body<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  let json: unknown; try { json = await c.req.json(); } catch { throw new ApiError(400, "Invalid JSON body"); }
  const result = schema.safeParse(json); if (!result.success) throw new ApiError(400, "Invalid request body", result.error.issues);
  return result.data;
}
function missing(): never { throw new ApiError(404, "Not Found"); }
function invalid(message: string): never { throw new ApiError(400, message); }
const archiveSyncRunSchema = z.object({
  dryRun: z.boolean().optional(),
  lookbackDays: z.number().int().min(1).max(90).optional(),
  clipLookbackDays: z.number().int().min(1).max(30).optional(),
  skipClips: z.boolean().optional(),
  skipAvailability: z.boolean().optional(),
}).strict();
let manualArchiveSyncInFlight = false;

adminRoutes.get("/archive-sync/status", requireOwner, async c => {
  const env = getRuntimeEnv(c);
  const database = db(c);
  const { runtime } = await resolveEffectiveArchiveSyncSettings(database, env);
  const scheduler = env.archiveSyncScheduler;
  if (scheduler) {
    const status = scheduler.getStatus();
    return c.json({
      ok: true,
      ...status,
      enabled: runtime.enabled,
      gatewayConfigured: Boolean(runtime.gatewayUrl && runtime.gatewayToken),
      llmConfigured: Boolean(runtime.llmBaseUrl && runtime.llmApiKey),
      inFlight: status.inFlight || manualArchiveSyncInFlight,
    });
  }
  return c.json({
    ok: true,
    enabled: runtime.enabled,
    schedulerRunning: false,
    inFlight: manualArchiveSyncInFlight,
    gatewayConfigured: Boolean(runtime.gatewayUrl && runtime.gatewayToken),
    llmConfigured: Boolean(runtime.llmBaseUrl && runtime.llmApiKey),
    lastRunAt: null,
    lastStatus: null,
  });
});

adminRoutes.get("/archive-sync/overview", requireOwner, async c => {
  const env = getRuntimeEnv(c);
  const database = db(c);
  const { runtime, view } = await resolveEffectiveArchiveSyncSettings(database, env);
  const scheduler = env.archiveSyncScheduler;
  const schedulerStatus = scheduler?.getStatus();
  const status = {
    enabled: runtime.enabled,
    schedulerRunning: schedulerStatus?.schedulerRunning ?? false,
    inFlight: (schedulerStatus?.inFlight ?? false) || manualArchiveSyncInFlight,
    gatewayConfigured: Boolean(runtime.gatewayUrl && runtime.gatewayToken),
    llmConfigured: Boolean(runtime.llmBaseUrl && runtime.llmApiKey),
    lastRunAt: schedulerStatus?.lastRunAt ?? null,
    lastStatus: schedulerStatus?.lastStatus ?? null,
  };
  const metrics = await computeArchiveSyncLlmMetrics(database, view.pricing);
  const rows = await database
    .select()
    .from(ingestJobs)
    .orderBy(desc(ingestJobs.updatedAt), desc(ingestJobs.createdAt))
    .limit(30);
  return c.json({
    ok: true,
    status,
    settings: view,
    metrics,
    recentJobs: rows.map(row => ({
      id: row.id,
      jobType: row.jobType,
      idempotencyKey: row.idempotencyKey,
      status: row.status as IngestJobStatus,
      summaryJson: row.summaryJson,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  });
});

adminRoutes.put("/archive-sync/settings", requireOwner, async c => {
  const patch = await body(c, archiveSyncSettingsPatchSchema);
  const env = getRuntimeEnv(c);
  const database = db(c);
  const { runtime, view } = await saveArchiveSyncSettings(database, patch, env);
  env.archiveSyncScheduler?.reload(runtime);
  audit(c, "archive_sync.settings.update", "settings", "archive_sync_config", "更新自动采集配置", {
    enabled: runtime.enabled,
    disableClips: runtime.disableClips,
    intervalMs: runtime.intervalMs,
    gatewayUrl: runtime.gatewayUrl,
    gatewayTokenUpdated: Boolean(patch.gatewayToken || patch.clearGatewayToken),
    llmBaseUrl: runtime.llmBaseUrl,
    llmModel: runtime.llmModel,
    llmApiKeyUpdated: Boolean(patch.llmApiKey || patch.clearLlmApiKey),
  }, database);
  const metrics = await computeArchiveSyncLlmMetrics(database, view.pricing);
  return c.json({ ok: true, settings: view, metrics });
});

adminRoutes.post("/archive-sync/test-gateway", requireOwner, async c => {
  const env = getRuntimeEnv(c);
  const database = db(c);
  const { runtime } = await resolveEffectiveArchiveSyncSettings(database, env);
  let overrideUrl: string | undefined;
  let overrideToken: string | undefined;
  const rawText = await c.req.text();
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as { gatewayUrl?: unknown; gatewayToken?: unknown };
      if (typeof parsed.gatewayUrl === "string" && parsed.gatewayUrl.trim()) overrideUrl = parsed.gatewayUrl.trim();
      if (typeof parsed.gatewayToken === "string" && parsed.gatewayToken.trim()) overrideToken = parsed.gatewayToken.trim();
    } catch {
      invalid("Invalid JSON body");
    }
  }
  const url = overrideUrl ?? runtime.gatewayUrl;
  const token = overrideToken ?? runtime.gatewayToken;
  if (!url || !token) {
    return c.json({ ok: true, reachable: false, error: "尚未配置国内 B 站网关地址或共享 Token" });
  }
  const started = Date.now();
  try {
    const client = new BiliGatewayClient({ baseUrl: url, token, timeoutMs: 15_000 });
    const gatewayStatus = await client.getStatus({ refreshAuth: true });
    return c.json({ ok: true, reachable: true, latencyMs: Date.now() - started, gatewayStatus });
  } catch (error) {
    return c.json({
      ok: true,
      reachable: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

adminRoutes.post("/archive-sync/test-llm", requireOwner, async c => {
  const env = getRuntimeEnv(c);
  const database = db(c);
  const { runtime } = await resolveEffectiveArchiveSyncSettings(database, env);
  let overrideUrl: string | undefined;
  let overrideKey: string | undefined;
  let overrideModel: string | undefined;
  const rawText = await c.req.text();
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as { llmBaseUrl?: unknown; llmApiKey?: unknown; llmModel?: unknown };
      if (typeof parsed.llmBaseUrl === "string" && parsed.llmBaseUrl.trim()) overrideUrl = parsed.llmBaseUrl.trim().replace(/\/+$/, "");
      if (typeof parsed.llmApiKey === "string" && parsed.llmApiKey.trim()) overrideKey = parsed.llmApiKey.trim();
      if (typeof parsed.llmModel === "string" && parsed.llmModel.trim()) overrideModel = parsed.llmModel.trim();
    } catch {
      invalid("Invalid JSON body");
    }
  }
  const baseUrl = overrideUrl ?? runtime.llmBaseUrl;
  const apiKey = overrideKey ?? runtime.llmApiKey;
  const model = overrideModel ?? runtime.llmModel;
  if (!baseUrl || !apiKey) {
    return c.json({ ok: true, reachable: false, error: "尚未配置 LLM Base URL 或 API Key" });
  }
  const started = Date.now();
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 16,
        temperature: 0,
        messages: [{ role: "user", content: "Reply with OK" }],
      }),
      signal: AbortSignal.timeout(Math.min(runtime.llmTimeoutMs, 20_000)),
    });
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      const errText = (await response.text()).slice(0, 300);
      return c.json({ ok: true, reachable: false, latencyMs, error: `HTTP ${response.status}: ${errText}` });
    }
    const data = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return c.json({
      ok: true,
      reachable: true,
      latencyMs,
      model: data.model ?? model,
      reply: data.choices?.[0]?.message?.content?.trim().slice(0, 80) ?? "",
      usage: data.usage
        ? { promptTokens: data.usage.prompt_tokens ?? 0, completionTokens: data.usage.completion_tokens ?? 0 }
        : null,
    });
  } catch (error) {
    return c.json({
      ok: true,
      reachable: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

adminRoutes.post("/archive-sync/llm-models", requireOwner, async c => {
  const env = getRuntimeEnv(c);
  const database = db(c);
  const { runtime } = await resolveEffectiveArchiveSyncSettings(database, env);
  let overrideUrl: string | undefined;
  let overrideKey: string | undefined;
  const rawText = await c.req.text();
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as { llmBaseUrl?: unknown; llmApiKey?: unknown };
      if (typeof parsed.llmBaseUrl === "string" && parsed.llmBaseUrl.trim()) overrideUrl = parsed.llmBaseUrl.trim().replace(/\/+$/, "");
      if (typeof parsed.llmApiKey === "string" && parsed.llmApiKey.trim()) overrideKey = parsed.llmApiKey.trim();
    } catch {
      invalid("Invalid JSON body");
    }
  }
  const baseUrl = overrideUrl ?? runtime.llmBaseUrl;
  const apiKey = overrideKey ?? runtime.llmApiKey;
  if (!baseUrl || !apiKey) {
    return c.json({ ok: true, reachable: false, models: [] as string[], error: "尚未配置 LLM Base URL 或 API Key" });
  }
  const started = Date.now();
  try {
    const response = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(Math.min(runtime.llmTimeoutMs, 15_000)),
    });
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      const errText = (await response.text()).slice(0, 300);
      return c.json({ ok: true, reachable: false, latencyMs, models: [] as string[], error: `HTTP ${response.status}: ${errText}` });
    }
    const payload = (await response.json()) as { data?: unknown; models?: unknown };
    const rawList = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.models)
        ? payload.models
        : [];
    const seen = new Set<string>();
    for (const item of rawList) {
      let id = "";
      if (typeof item === "string") id = item.trim();
      else if (item && typeof item === "object") {
        const rec = item as { id?: unknown; name?: unknown };
        if (typeof rec.id === "string") id = rec.id.trim();
        else if (typeof rec.name === "string") id = rec.name.trim();
      }
      if (id) seen.add(id);
    }
    const models = [...seen].sort((a, b) => a.localeCompare(b));
    return c.json({ ok: true, reachable: true, latencyMs, models });
  } catch (error) {
    return c.json({
      ok: true,
      reachable: false,
      latencyMs: Date.now() - started,
      models: [] as string[],
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

adminRoutes.post("/archive-sync/run", requireOwner, async c => {
  let rawBody: unknown = {};
  const text = await c.req.text();
  if (text.trim()) {
    try { rawBody = JSON.parse(text); } catch { invalid("Invalid JSON body"); }
  }
  const parsed = archiveSyncRunSchema.safeParse(rawBody);
  if (!parsed.success) throw new ApiError(400, "Invalid request body", parsed.error.issues);
  const database = db(c);
  const env = getRuntimeEnv(c);
  const { runtime } = await resolveEffectiveArchiveSyncSettings(database, env);
  const scheduler = env.archiveSyncScheduler;
  const runOptions = { ...parsed.data, jobType: "manual_sync" };
  if (scheduler) {
    const report = await scheduler.runOnce(runOptions, runtime);
    if (!report) throw new ApiError(409, "Archive sync is already running");
    audit(c, "archive_sync.run", "settings", report.idempotencyKey, parsed.data.dryRun ? "手动干跑自动采集" : "手动触发自动采集", {
      status: report.status,
      dryRun: report.dryRun,
      streamsPrepared: report.streamsPrepared.length,
      clipsPrepared: report.clipsPrepared.length,
    }, database);
    return c.json({ ok: true, report });
  }
  if (manualArchiveSyncInFlight) throw new ApiError(409, "Archive sync is already running");
  if (!runtime.gatewayUrl || !runtime.gatewayToken) {
    return c.json({ ok: false, error: "BILI_GATEWAY_URL and BILI_GATEWAY_TOKEN are not configured" }, 503);
  }
  manualArchiveSyncInFlight = true;
  try {
    const report = await runArchiveSyncOnce({ db: database, config: runtime }, runOptions);
    audit(c, "archive_sync.run", "settings", report.idempotencyKey, parsed.data.dryRun ? "手动干跑自动采集" : "手动触发自动采集", {
      status: report.status,
      dryRun: report.dryRun,
      streamsPrepared: report.streamsPrepared.length,
      clipsPrepared: report.clipsPrepared.length,
    }, database);
    return c.json({ ok: true, report });
  } finally {
    manualArchiveSyncInFlight = false;
  }
});

adminRoutes.get("/ingest-jobs", async c => {
  const raw = c.req.query("limit");
  if (raw !== undefined && (!/^[1-9]\d*$/.test(raw) || Number(raw) > 100)) invalid("Invalid limit");
  const rows = await db(c).select().from(ingestJobs)
    .orderBy(desc(ingestJobs.updatedAt), desc(ingestJobs.createdAt)).limit(raw === undefined ? 20 : Number(raw));
  const bvids = [...new Set(rows.flatMap(row => parseIngestJobSummary(row.summaryJson).unmatchedArchives.map(item => item.bvid)))];
  const claimedVideos: Record<string, ClaimedIngestVideoDto> = {};
  if (bvids.length) {
    const claimed = await db(c).select({ bvid: streamVideos.bvid, streamId: streams.id, streamTitle: streams.title, streamDate: streams.streamDate })
      .from(streamVideos).innerJoin(streams, eq(streamVideos.streamId, streams.id))
      .where(inArray(streamVideos.bvid, bvids)).orderBy(desc(streamVideos.updatedAt));
    for (const { bvid, ...stream } of claimed) {
      if (!Object.prototype.hasOwnProperty.call(claimedVideos, bvid)) claimedVideos[bvid] = stream;
    }
  }
  return c.json({ ok: true, items: rows.map(row => ({
    id: row.id, jobType: row.jobType, idempotencyKey: row.idempotencyKey,
    status: row.status as IngestJobStatus, summaryJson: row.summaryJson,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  })), claimedVideos });
});
async function checkBlocked(database: DbClient, data: { uid?: string | null; bvid?: string | null }) {
  if (await isBlocked(database, data)) throw new ApiError(409, "Target is blocked");
}
adminRoutes.onError((error, c) => {
  if (error instanceof AboutAssetError) return c.json({ ok: false, error: error.message }, error.status);
  if (error instanceof ApiError) return c.json({ ok: false, error: error.message, ...(error.details ? { details: error.details } : {}) }, error.status);
  if (error instanceof SuggestionError) return c.json({
    ok: false, error: error.message,
    ...(error.code ? { code: error.code } : {}),
    ...(error.details ? { details: error.details } : {}),
  }, error.status);
  if (error instanceof BilibiliLookupError) return c.json({ ok: false, error: error.message }, error.status);
  if (isUniqueConstraintError(error)) return c.json({ ok: false, error: "Unique constraint conflict" }, 409);
  return c.json({ ok: false, error: "Internal Server Error" }, 500);
});
adminRoutes.use("*", async (c, next) => { if (!getRequestDb(c)) return c.json({ ok: false, error: "Database is not configured" }, 503); await next(); });
adminRoutes.use("/settings", requireOwner);
adminRoutes.use("/settings/*", requireOwner);

adminRoutes.get("/settings/work-lookup/secrets", c => {
  return c.json({ ok: true, ...resolveEffectiveWorkLookupSecrets(db(c), getRuntimeEnv(c)).view });
});
adminRoutes.put("/settings/work-lookup/secrets", async c => {
  const patch = await body(c, workLookupSecretsPatchSchema);
  const database = db(c), env = getRuntimeEnv(c);
  const { runtime, view } = database.transaction(tx => {
    const result = saveWorkLookupSecrets(tx, env, patch);
    audit(c, "settings.update", "settings", "work-lookup/secrets", "作品检索凭据", undefined, tx);
    return result;
  });
  const scheduler = env.archiveSyncScheduler;
  if (scheduler) {
    const { tmdbApiToken: tmdbToken, ...credentials } = runtime;
    scheduler.reload({ ...scheduler.getConfig(), ...credentials, tmdbToken });
  }
  return c.json({ ok: true, ...view });
});
adminRoutes.get("/settings/runtime-ops", c => {
  return c.json({ ok: true, ...resolveEffectiveRuntimeOpsConfig(db(c), getRuntimeEnv(c)).view });
});
adminRoutes.put("/settings/runtime-ops", async c => {
  const patch = await body(c, runtimeOpsConfigPatchSchema);
  const database = db(c), env = getRuntimeEnv(c);
  const { runtime, view } = database.transaction(tx => {
    let result: ReturnType<typeof saveRuntimeOpsConfig>;
    try {
      result = saveRuntimeOpsConfig(tx, env, patch);
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new ApiError(400, error.issues[0]?.message ?? "Invalid request body", error.issues);
      }
      throw error;
    }
    audit(c, "settings.update", "settings", "runtime-ops", "运行配置", undefined, tx);
    return result;
  });
  invalidateImageCacheLimit(database);
  env.livePollScheduler?.reload({ enabled: runtime.livePollEnabled, intervalMs: runtime.livePollIntervalMs });
  return c.json({ ok: true, ...view });
});

const imageCachePruneSchema = z.object({ mode: z.enum(["limit", "all"]).default("limit") }).strict();
function imageCacheOptions(c: Context<AppEnv>) {
  const env = getRuntimeEnv(c);
  return {
    dir: join(env.DATA_DIR ?? process.env.DATA_DIR ?? "./data", "image-cache"),
    maxBytes: getEffectiveImageCacheMaxBytes(db(c), env),
  };
}
adminRoutes.get("/settings/image-cache/stats", async c => {
  const { dir, maxBytes } = imageCacheOptions(c);
  return c.json({ ok: true, ...await getImageCacheStats(dir, maxBytes) });
});
adminRoutes.post("/settings/image-cache/prune", async c => {
  const { mode } = await body(c, imageCachePruneSchema);
  const { dir, maxBytes } = imageCacheOptions(c);
  let result: Awaited<ReturnType<typeof clearImageCache>> | undefined;
  try {
    result = await clearImageCache(dir, maxBytes, mode);
    return c.json({ ok: true, ...result });
  } finally {
    audit(c, "settings.prune", "settings", "image-cache", "海外图片缓存", result
      ? { mode, status: "success", removedFiles: result.removedFiles, freedBytes: result.freedBytes }
      : { mode, status: "failed" });
  }
});

adminRoutes.get("/settings/site-profile", c => c.json({ ok: true, ...getSiteProfileConfig(db(c)) }));
adminRoutes.put("/settings/site-profile", async c => {
  const patch = await body(c, siteProfileConfigSchema);
  const result = db(c).transaction(tx => {
    const saved = saveSiteProfileConfig(tx, patch);
    audit(c, "settings.update", "settings", "site-profile", "站点基础身份", undefined, tx);
    return saved;
  });
  return c.json({ ok: true, ...result });
});
adminRoutes.delete("/settings/site-profile", c => {
  const result = db(c).transaction(tx => {
    const reset = resetSiteProfileConfig(tx);
    audit(c, "settings.reset", "settings", "site-profile", "站点基础身份", undefined, tx);
    return reset;
  });
  return c.json({ ok: true, ...result });
});

adminRoutes.get("/settings/recap-entry", c => c.json({ ok: true, ...getRecapEntryConfigResponse(db(c)) }));
adminRoutes.put("/settings/recap-entry", async c => {
  const config = await body(c, recapEntryConfigSchema);
  const result = db(c).transaction(tx => {
    const saved = saveRecapEntryConfig(tx, config);
    audit(c, "settings.update", "settings", "recap-entry", "年度回顾显示设置", undefined, tx);
    return saved;
  });
  return c.json({ ok: true, ...result });
});
adminRoutes.delete("/settings/recap-entry", c => {
  const result = db(c).transaction(tx => {
    const reset = resetRecapEntryConfig(tx);
    audit(c, "settings.reset", "settings", "recap-entry", "年度回顾显示设置", undefined, tx);
    return reset;
  });
  return c.json({ ok: true, ...result });
});

adminRoutes.get("/settings/recap-records", c => c.json({ ok: true, ...getRecapRecordsConfigResponse(db(c)) }));
adminRoutes.put("/settings/recap-records", async c => {
  const config = await body(c, recapRecordsConfigSchema);
  const result = db(c).transaction(tx => {
    const saved = saveRecapRecordsConfig(tx, config);
    audit(c, "settings.update", "settings", "recap-records", "年度回顾统计口径设置", undefined, tx);
    return saved;
  });
  return c.json({ ok: true, ...result });
});
adminRoutes.delete("/settings/recap-records", c => {
  const result = db(c).transaction(tx => {
    const reset = resetRecapRecordsConfig(tx);
    audit(c, "settings.reset", "settings", "recap-records", "年度回顾统计口径设置", undefined, tx);
    return reset;
  });
  return c.json({ ok: true, ...result });
});

adminRoutes.get("/settings/about-page", async c => c.json({ ok: true, ...await getAboutPageConfig(db(c)) }));
adminRoutes.put("/settings/about-page", async c => {
  const result = await saveAboutPageConfig(db(c), await body(c, aboutPageConfigSchema));
  audit(c, "settings.update", "settings", "about-page", "关于页面配置");
  return c.json({ ok: true, ...result });
});
adminRoutes.delete("/settings/about-page", async c => {
  const result = await resetAboutPageConfig(db(c));
  audit(c, "settings.reset", "settings", "about-page", "关于页面配置");
  return c.json({ ok: true, ...result });
});
adminRoutes.post("/settings/about-assets", async c => {
  const form = await parseAboutAssetForm(c.req.raw);
  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ ok: false, error: "缺少图片文件" }, 400);
  const url = await saveAboutAsset(file, getRuntimeEnv(c).DATA_DIR);
  audit(c, "settings.update", "settings", "about-assets", "关于页面图片");
  return c.json({ ok: true, url });
});
adminRoutes.get("/bilibili/user", async c => {
  const input = (c.req.query("uid") ?? c.req.query("input") ?? "").trim();
  let userId = /^\d+$/.test(input) ? input : "";
  if (!userId) {
    try {
      const url = new URL(input.includes("://") ? input : `https://${input}`);
      const match = url.hostname.toLowerCase() === "space.bilibili.com" && /^\/(\d+)\/?$/.exec(url.pathname);
      if (match && (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && !url.port) userId = match[1];
    } catch { /* invalid input */ }
  }
  if (!userId) invalid("Invalid Bilibili UID");
  const profile = await fetchBilibiliUserProfile(userId);
  return c.json({ ok: true, item: { uid: userId, ...profile }, blocked: await isBlocked(db(c), { uid: userId }) });
});

adminRoutes.get("/suggestions", c => {
  const query = adminSuggestionQuerySchema.safeParse(c.req.query());
  if (!query.success) invalid("反馈查询参数无效");
  return c.json(listAdminSuggestions(db(c), query.data));
});
adminRoutes.get("/suggestions/counts", c => c.json({ ok: true, statusCounts: getAdminSuggestionCounts(db(c)) }));
adminRoutes.post("/suggestions/:id/review", async c => c.json(await reviewAdminSuggestion(
  db(c), c.get("adminUser")!, c.req.param("id"), await body(c, adminSuggestionReviewSchema),
)));
adminRoutes.delete("/suggestions/:id", c => c.json(deleteAdminSuggestion(db(c), c.get("adminUser")!, c.req.param("id"))));

adminRoutes.get("/settings/work-lookup", async c => c.json({ ok: true, ...await getWorkLookupConfig(db(c)) }));
adminRoutes.put("/settings/work-lookup", async c => { const result = await saveWorkLookupConfig(db(c), await body(c, workLookupConfigPatchSchema)); audit(c, "settings.update", "settings", "work-lookup", "作品检索配置"); return c.json({ ok: true, ...result }); });
adminRoutes.delete("/settings/work-lookup", async c => { const result = await resetWorkLookupConfig(db(c)); audit(c, "settings.reset", "settings", "work-lookup", "作品检索配置"); return c.json({ ok: true, ...result }); });
adminRoutes.get("/settings/stream-quick-tags", async c => c.json({ ok: true, ...await getStreamQuickTags(db(c)) }));
adminRoutes.put("/settings/stream-quick-tags", async c => { const result = await saveStreamQuickTags(db(c), await body(c, streamQuickTagsSchema)); audit(c, "settings.update", "settings", "stream-quick-tags", "场次快捷标签"); return c.json({ ok: true, ...result }); });
adminRoutes.delete("/settings/stream-quick-tags", async c => { const result = await resetStreamQuickTags(db(c)); audit(c, "settings.reset", "settings", "stream-quick-tags", "场次快捷标签"); return c.json({ ok: true, ...result }); });
adminRoutes.get("/settings/clip-filter", async c => c.json({ ok: true, ...await getClipFilterConfig(db(c)) }));
adminRoutes.put("/settings/clip-filter", async c => { const result = await saveClipFilterConfig(db(c), await body(c, clipFilterConfigSchema)); audit(c, "settings.update", "settings", "clip-filter", "切片过滤配置"); return c.json({ ok: true, ...result }); });
adminRoutes.delete("/settings/clip-filter", async c => { const result = await resetClipFilterConfig(db(c)); audit(c, "settings.reset", "settings", "clip-filter", "切片过滤配置"); return c.json({ ok: true, ...result }); });
adminRoutes.get("/bilibili/video", async c => {
  const bvid = normalizeBvid(c.req.query("bvid") ?? ""); if (!bvid) invalid("Invalid Bilibili BV ID");
  const item = await fetchBilibiliVideoMetadata(bvid);
  return c.json({ ok: true, item, blocked: { bvid: await isBlocked(db(c), { bvid }), uid: await isBlocked(db(c), { uid: item.uploaderUid }) } });
});

const workTitleCollator = new Intl.Collator("zh-CN");
const compareWorkUpdatedAt = (a: WorkDto, b: WorkDto) => b.updatedAt.localeCompare(a.updatedAt);
const compareWorkLatestStream = (a: WorkDto, b: WorkDto) =>
  (b.latestStreamDate ?? "").localeCompare(a.latestStreamDate ?? "") || compareWorkUpdatedAt(a, b);
const workNeedsAttention = (work: WorkDto) =>
  work.activeVideoStreamCount === 0 || (work.category === "game" ? !work.coverUrl : !work.posterUrl);

adminRoutes.get("/works", async c => {
  const { category, status, q, hasActiveVideo, group, sort } = c.req.query();
  const rows = (await db(c).select().from(works)).filter(x => (group !== "watch" || x.category !== "game") && (group !== "game" || x.category === "game") && (!category || x.category === category) && (!status || x.status === status) && (!q || x.searchText.includes(normalizeSearchText([q]))));
  const items = (await attachWorkStats(db(c), rows)).filter(x => hasActiveVideo !== "1" || x.activeVideoStreamCount > 0);
  switch (sort) {
    case "updated_at":
      items.sort(compareWorkUpdatedAt);
      break;
    case "needs_attention":
      items.sort((a, b) => Number(workNeedsAttention(b)) - Number(workNeedsAttention(a)) || compareWorkLatestStream(a, b));
      break;
    case "title":
      items.sort((a, b) => workTitleCollator.compare(a.title, b.title));
      break;
    default:
      items.sort(compareWorkLatestStream);
  }
  return c.json({ ok: true, items });
});
adminRoutes.get("/works/lookup", async c => {
  const query = c.req.query("q")?.trim(); if (!query) invalid("Query is required");
  const parsed = z.enum([...WORK_CATEGORY_VALUES, "all"]).safeParse(c.req.query("category")?.trim() || "all"); if (!parsed.success) invalid("Invalid work category");
  const { runtime: { tmdbApiToken: tmdbToken, ...credentials } } = resolveEffectiveWorkLookupSecrets(db(c), getRuntimeEnv(c));
  const result = await lookupExternalWorks({ query, category: parsed.data, tmdbToken, ...credentials, config: (await getWorkLookupConfig(db(c))).config });
  const rows = await db(c).select({ id: works.id, externalRef: works.externalRef }).from(works);
  return c.json({ ok: true, items: result.items.map(item => ({ ...item, existingWorkId: rows.find(row => row.externalRef && [item.externalRef, ...(item.alternateRefs ?? [])].includes(row.externalRef))?.id ?? null })), tmdbConfigured: Boolean(tmdbToken), warnings: result.warnings });
});
async function createWork(database: DbClient, data: z.infer<typeof workSchema>) {
  if (!isWorkStatusAllowed(data.category, data.status ?? "in_progress")) invalid("该分类不支持当前状态，请同时调整状态");
  const { aliases = [], slug, isCommentary, ...rest } = data; const id = crypto.randomUUID(); const timestamp = now();
  await database.insert(works).values({ ...rest, isCommentary: Number(data.category !== "game" && isCommentary === true), ...(data.category === "game" ? { currentEpisode: null, totalEpisodes: null } : { progressSummary: null }), externalRef: rest.externalRef?.trim() || null, slug: slug ?? await ensureUniqueSlug(database, works, data.title),
    id, aliasesJson: JSON.stringify(aliases), searchText: buildWorkSearchText({ title: data.title, aliases }), createdAt: timestamp, updatedAt: timestamp });
  return (await getWorkDto(database, id))!;
}
adminRoutes.post("/works/batch", async c => {
  const { items } = await body(c, z.object({ items: z.array(workSchema).min(1).max(30) }).strict());
  for (const item of items) if (!isWorkStatusAllowed(item.category, item.status ?? "in_progress")) invalid("该分类不支持当前状态，请同时调整状态");
  const created = [], existing = []; const database = db(c);
  for (const item of items) {
    const [old] = item.externalRef?.trim() ? await database.select().from(works).where(eq(works.externalRef, item.externalRef.trim())) : [];
    if (old) existing.push((await getWorkDto(database, old.id))!); else created.push(await createWork(database, item));
  }
  audit(c, "work.batch_create", "work", null, created.length ? created.map(item => item.title).join("、") : "未创建作品", {
    createdIds: created.map(item => item.id),
    createdWorks: created.map(item => ({ id: item.id, title: item.title })),
    existingCount: existing.length,
  });
  return c.json({ ok: true, created, existing }, 201);
});
adminRoutes.post("/works", async c => { const item = await createWork(db(c), await body(c, workSchema)); audit(c, "work.create", "work", item.id, item.title, { category: item.category }); return c.json({ ok: true, item }, 201); });
adminRoutes.get("/works/:id/artwork", async c => {
  const work = await getWorkDto(db(c), c.req.param("id")); if (!work) missing();
  const { runtime: { tmdbApiToken: tmdbToken, ...credentials } } = resolveEffectiveWorkLookupSecrets(db(c), getRuntimeEnv(c));
  return c.json({ ok: true, item: await lookupWorkArtwork({ title: work.title, aliases: work.aliases, category: work.category, externalRef: work.externalRef,
    query: c.req.query("q")?.trim() || undefined, tmdbToken, ...credentials, config: (await getWorkLookupConfig(db(c))).config }) });
});
adminRoutes.get("/works/:id", async c => { const item = await getWorkDto(db(c), c.req.param("id")); if (!item) missing(); return c.json({ ok: true, item }); });
adminRoutes.patch("/works/:id", async c => {
  const data = await body(c, workSchema.partial()); const database = db(c); const id = c.req.param("id");
  const [old] = await database.select().from(works).where(eq(works.id, id)); if (!old) missing();
  const category = data.category ?? old.category as WorkCategory;
  if (!isWorkStatusAllowed(category, data.status ?? old.status)) invalid("该分类不支持当前状态，请同时调整状态");
  const aliases = data.aliases ?? toWorkDto(old).aliases; const { aliases: _, isCommentary, ...rest } = data;
  const updated = await database.update(works).set({ ...rest, isCommentary: category === "game" ? 0 : isCommentary === undefined ? undefined : Number(isCommentary), ...(category === "game" ? { currentEpisode: null, totalEpisodes: null } : { progressSummary: null }), aliasesJson: JSON.stringify(aliases), searchText: buildWorkSearchText({ title: data.title ?? old.title, aliases }), updatedAt: now() }).where(and(eq(works.id, id), eq(works.category, old.category), eq(works.status, old.status))).returning({ id: works.id });
  if (!updated.length) throw new ApiError(409, "作品分类或状态已被并发修改，请刷新后重试");
  if (category === "game") await database.update(streamWorks).set({ episodeEnd: null }).where(and(eq(streamWorks.workId, id), isNotNull(streamWorks.episodeEnd)));
  await rebuildStreamsForWork(database, id); audit(c, "work.update", "work", id, data.title ?? old.title, { category, status: data.status ?? old.status }); return c.json({ ok: true, item: await getWorkDto(database, id) });
});
adminRoutes.delete("/works/:id", async c => {
  const database = db(c); const id = c.req.param("id"); const old = await getWorkDto(database, id); if (!old) missing();
  const links = await database.select().from(streamWorks).where(eq(streamWorks.workId, id));
  await database.delete(works).where(eq(works.id, id)); for (const link of links) await rebuildStreamSearchText(database, link.streamId);
  audit(c, "work.delete", "work", id, old.title); return c.json({ ok: true, id });
});

async function linkWork(database: DbClient, streamId: string, workId: string, data: z.infer<typeof linkSchema>) {
  const [work] = await database.select().from(works).where(eq(works.id, workId)); if (!work) invalid("Unknown work ID");
  const { syncCurrentEpisode, ...link } = data; const timestamp = now();
  if (work.category === "game") link.episodeEnd = null;
  await database.insert(streamWorks).values({ ...link, streamId, workId, createdAt: timestamp, updatedAt: timestamp })
    .onConflictDoUpdate({ target: [streamWorks.streamId, streamWorks.workId], set: { ...link, updatedAt: timestamp } });
  if (link.episodeEnd != null) await database.update(streamWorks).set({ episodeEnd: null }).where(and(
    eq(streamWorks.streamId, streamId), eq(streamWorks.workId, workId),
    inArray(streamWorks.workId, database.select({ id: works.id }).from(works).where(eq(works.category, "game"))),
  ));
  if (work.category !== "game" && syncCurrentEpisode !== false && link.episodeEnd != null && link.episodeEnd > (work.currentEpisode ?? 0))
    await database.update(works).set({ currentEpisode: link.episodeEnd, updatedAt: timestamp }).where(and(eq(works.id, workId), ne(works.category, "game")));
  await rebuildStreamSearchText(database, streamId);
}
async function videoMetadata(database: DbClient, bvidInput: string) {
  const bvid = normalizeBvid(bvidInput); if (!bvid) invalid("Invalid Bilibili BV ID");
  await checkBlocked(database, { bvid }); const metadata = await fetchBilibiliVideoMetadata(bvid);
  await checkBlocked(database, { bvid, uid: metadata.uploaderUid }); return { ...metadata, bvid };
}
const toClipDto = (row: typeof clips.$inferSelect): ClipDto => ({ ...row, availability: row.availability as ClipDto["availability"] });
async function validateClipLinks(database: DbClient, data: { workId?: string | null; streamId?: string | null }) {
  if (data.workId && !(await database.select({ id: works.id }).from(works).where(eq(works.id, data.workId)))[0]) invalid("Unknown work ID");
  if (data.streamId && !(await database.select({ id: streams.id }).from(streams).where(eq(streams.id, data.streamId)))[0]) invalid("Unknown stream ID");
}
async function getClip(database: DbClient, id: string) {
  const [row] = await database.select().from(clips).where(eq(clips.id, id)); if (!row) missing(); return row;
}
adminRoutes.get("/clips", async c => {
  const { workId, streamId } = c.req.query();
  const rows = await db(c).select().from(clips).where(and(workId ? eq(clips.workId, workId) : undefined, streamId ? eq(clips.streamId, streamId) : undefined))
    .orderBy(desc(clips.pubDate), desc(clips.createdAt));
  return c.json({ ok: true, items: rows.map(toClipDto) });
});
adminRoutes.post("/clips", async c => {
  const data = await body(c, clipSchema), database = db(c);
  if (!data.workId && !data.streamId) invalid("请至少关联一部作品或一场直播");
  const bvid = normalizeBvid(data.bvid); if (!bvid) invalid("请输入有效的 B 站视频链接或 BV 号");
  await validateClipLinks(database, data);
  await checkBlocked(database, { bvid, uid: data.uploaderUid });
  const metadata = data.title && data.uploaderName ? null : await videoMetadata(database, bvid);
  const duration = metadata?.pages.reduce((sum, page) => sum + (page.durationSec ?? 0), 0) ?? 0;
  const values = { title: data.title ?? metadata!.title, uploaderName: data.uploaderName ?? metadata!.uploaderName,
    uploaderUid: data.uploaderUid !== undefined ? data.uploaderUid : metadata?.uploaderUid || null,
    coverUrl: data.coverUrl !== undefined ? data.coverUrl : metadata?.coverUrl ?? null,
    durationSec: data.durationSec !== undefined ? data.durationSec : duration > 0 ? Math.round(duration) : null,
    pubDate: data.pubDate !== undefined ? data.pubDate : metadata?.pubDate ?? null, availability: "active", updatedAt: now() };
  const [old] = await database.select().from(clips).where(eq(clips.bvid, bvid));
  if (old) {
    await database.update(clips).set({ ...values, ...(data.workId !== undefined ? { workId: data.workId } : {}), ...(data.streamId !== undefined ? { streamId: data.streamId } : {}) }).where(eq(clips.id, old.id));
    audit(c, "clip.update", "clip", old.id, values.title || bvid, { bvid }); return c.json({ ok: true, item: toClipDto(await getClip(database, old.id)), merged: true });
  }
  const id = crypto.randomUUID();
  await database.insert(clips).values({ ...values, id, bvid, workId: data.workId ?? null, streamId: data.streamId ?? null, createdAt: values.updatedAt });
  audit(c, "clip.create", "clip", id, values.title || bvid, { bvid }); return c.json({ ok: true, item: toClipDto(await getClip(database, id)), merged: false }, 201);
});
adminRoutes.patch("/clips/:id", async c => {
  const data = await body(c, clipPatch), database = db(c), id = c.req.param("id");
  const old = await getClip(database, id); await validateClipLinks(database, data);
  await database.update(clips).set({ ...data, updatedAt: now() }).where(eq(clips.id, id));
  const updated = await getClip(database, id);
  audit(c, "clip.update", "clip", id, updated.title || old.title || updated.bvid, { ...data }); return c.json({ ok: true, item: toClipDto(updated) });
});
adminRoutes.delete("/clips/:id", async c => {
  const database = db(c), id = c.req.param("id"); const old = await getClip(database, id);
  await database.delete(clips).where(eq(clips.id, id)); audit(c, "clip.delete", "clip", id, old.title || old.bvid, { bvid: old.bvid }); return c.json({ ok: true, id });
});
async function insertVideo(database: DbClient, streamId: string, data: z.infer<typeof videoSchema>, metadata: Awaited<ReturnType<typeof videoMetadata>>) {
  await checkBlocked(database, { uid: data.chapterNotes?.authorUid });
  const id = crypto.randomUUID(), timestamp = now();
  await database.insert(streamVideos).values({ id, streamId, bvid: metadata.bvid, title: metadata.title, uploaderName: metadata.uploaderName,
    uploaderUid: metadata.uploaderUid || null, coverUrl: metadata.coverUrl, partIndex: data.partIndex ?? null, partLabel: data.partLabel || null, pagesJson: JSON.stringify(metadata.pages),
    sortOrder: data.sortOrder ?? null, isIncomplete: Number(data.isIncomplete ?? false), incompleteNote: data.incompleteNote || null,
    workAnchorsJson: JSON.stringify(data.workAnchors ?? {}), chapterNotesJson: data.chapterNotes ? JSON.stringify(data.chapterNotes) : null,
    lastCheckedAt: timestamp, createdAt: timestamp, updatedAt: timestamp });
  const [row] = await database.select().from(streamVideos).where(eq(streamVideos.id, id)); return toStreamVideoDto(row);
}
const listLiveSessions = async (c: Context<AppEnv>) => {
  const date = c.req.query("date")?.trim();
  const dateFrom = c.req.query("dateFrom")?.trim();
  const dateTo = c.req.query("dateTo")?.trim();
  if (date && !z.iso.date().safeParse(date).success) invalid("Invalid date");
  if (dateFrom && !z.iso.date().safeParse(dateFrom).success) invalid("Invalid dateFrom");
  if (dateTo && !z.iso.date().safeParse(dateTo).success) invalid("Invalid dateTo");
  if (dateFrom && dateTo && dateFrom > dateTo) invalid("Invalid date range");
  const rawLimit = c.req.query("limit");
  if (rawLimit !== undefined && !/^[1-9]\d*$/.test(rawLimit)) invalid("Invalid limit");
  const limit = rawLimit ? Math.min(Number(rawLimit), 100) : 50;
  const database = db(c);
  const result = c.req.query("refresh") === "1" ? await pollBilibiliLiveStatus(database) : undefined;
  return c.json({ ok: true, items: await queryAdminLiveSessions(database, { date, dateFrom, dateTo, q: c.req.query("q")?.trim(), limit }), ...(result && !result.ok ? { warning: result.error ?? "直播状态刷新失败" } : {}) });
};
adminRoutes.get("/danmakus/lives", listLiveSessions);
adminRoutes.get("/live-sessions", listLiveSessions);
adminRoutes.post("/live-sessions/poll", async c => { const result = await pollBilibiliLiveStatus(db(c)); audit(c, "stream.import", "stream", null, "轮询 B 站直播状态", { ok: result.ok }); return c.json(result); });
adminRoutes.post("/live-sessions/import", async c => {
  let payload: any; try { payload = await c.req.json(); } catch { invalid("Invalid JSON body"); }
  const items = payload?.items ?? payload?.data?.lives ?? payload?.lives;
  if (!Array.isArray(items) || items.length > 2000) invalid("Invalid items");
  const result = await upsertLiveSessions(db(c), items); audit(c, "stream.import", "stream", null, `导入直播台账（共 ${items.length} 条）`, { count: items.length }); return c.json({ ok: true, ...result });
});
adminRoutes.get("/streams", async c => {
  const database = db(c); const { status, q, quickTag, includeDetail, dateFrom, dateTo, page, pageSize, autoPublished } = c.req.query();
  if ((dateFrom !== undefined && !z.iso.date().safeParse(dateFrom).success) ||
      (dateTo !== undefined && !z.iso.date().safeParse(dateTo).success) ||
      (dateFrom !== undefined && dateTo !== undefined && dateFrom > dateTo)) invalid("Invalid date range");
  const validInteger = (value: string) => /^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= 1;
  if ((page !== undefined && !validInteger(page)) ||
      (pageSize !== undefined && (!validInteger(pageSize) || Number(pageSize) > 100))) invalid("Invalid pagination");
  const allRows = await database.select().from(streams).orderBy(desc(streams.streamDate), desc(streams.startTime), desc(streams.createdAt));
  const years = new Set<number>();
  for (const row of allRows) {
    const year = row.streamDate.slice(0, 4);
    if (/^\d{4}$/.test(year) && Number(year) > 0) years.add(Number(year));
  }
  const availableYears = [...years].sort((a, b) => a - b);
  const statusCounts = { draft: 0, published: 0, archived: 0 };
  for (const row of allRows) if (row.status === "draft" || row.status === "published" || row.status === "archived") statusCounts[row.status]++;
  const rows = allRows.filter(row => (!status || row.status === status) && (autoPublished !== "1" || row.autoPublished === 1) && (!q || row.searchText.includes(normalizeSearchText([q]))) && (!quickTag || toStreamSummaryDto(row).quickTags.includes(quickTag)) && (!dateFrom || row.streamDate >= dateFrom) && (!dateTo || row.streamDate <= dateTo));
  const total = rows.length;
  const paginated = page !== undefined || pageSize !== undefined;
  const resolvedPageSize = pageSize === undefined ? 25 : Number(pageSize);
  const resolvedPage = Math.min(page === undefined ? 1 : Number(page), Math.max(1, Math.ceil(total / resolvedPageSize)));
  const pagedRows = paginated ? rows.slice((resolvedPage - 1) * resolvedPageSize, resolvedPage * resolvedPageSize) : rows;
  return c.json({ ok: true, items: includeDetail === "1" ? await listStreamDetails(database, pagedRows) : pagedRows.map(toStreamSummaryDto), statusCounts, availableYears, total, ...(paginated ? { page: resolvedPage, pageSize: resolvedPageSize } : {}) });
});
adminRoutes.post("/streams/batch-status", async c => {
  const data = await body(c, z.object({ ids: z.array(nonempty).min(1), status: streamStatus }).strict()); const database = db(c);
  const targets: Array<typeof streams.$inferSelect> = [];
  for (const id of new Set(data.ids)) { const [row] = await database.select().from(streams).where(eq(streams.id, id)); if (!row) missing(); targets.push(row); }
  for (const row of targets) { await database.update(streams).set({ status: data.status, autoPublished: 0, updatedAt: now() }).where(eq(streams.id, row.id)); audit(c, statusAction(data.status), "stream", row.id, row.title || row.streamDate, { status: data.status }); }
  return c.json({ ok: true, ids: data.ids });
});
adminRoutes.post("/streams/batch-danmakus", async c => {
  const itemSchema = streamSchema.pick({ title: true, streamDate: true, startTime: true, durationSec: true })
    .extend({ externalLiveId: nonempty }).strict();
  const { items } = await body(c, z.object({ items: z.array(itemSchema).min(1).max(50) }).strict());
  const database = db(c);
  const rows = await database.select({ externalLiveId: streams.externalLiveId }).from(streams);
  const existing = new Set(rows.map(row => row.externalLiveId).filter((id): id is string => id !== null));
  const created: NonNullable<Awaited<ReturnType<typeof getStreamDetail>>>[] = [];
  const skippedLiveIds: string[] = [];
  for (const item of items) {
    if (existing.has(item.externalLiveId)) { skippedLiveIds.push(item.externalLiveId); continue; }
    const id = crypto.randomUUID(), timestamp = now();
    try {
      await database.insert(streams).values({ ...item, id, status: "draft", quickTagsJson: "[]",
        searchText: buildStreamSearchText({ title: item.title }), createdAt: timestamp, updatedAt: timestamp });
    } catch (error) {
      if (!isUniqueConstraintError(error) || !(await database.select({ id: streams.id }).from(streams).where(eq(streams.externalLiveId, item.externalLiveId)))[0]) throw error;
      existing.add(item.externalLiveId); skippedLiveIds.push(item.externalLiveId); continue;
    }
    existing.add(item.externalLiveId);
    audit(c, "stream.import", "stream", id, item.title || item.streamDate, { externalLiveId: item.externalLiveId });
    created.push((await getStreamDetail(database, id))!);
  }
  if (!created.length) audit(c, "stream.import", "stream", null, "未导入新场次", { createdCount: 0, skippedCount: skippedLiveIds.length });
  return c.json({ ok: true, created, skippedLiveIds }, created.length ? 201 : 200);
});
adminRoutes.post("/streams", async c => {
  const data = await body(c, streamSchema.partial({ title: true, streamDate: true })); const database = db(c); const { works: links = [], quickTags = [], bvid, ...rest } = data;
  const findExisting = async () => rest.externalLiveId ? (await database.select({ id: streams.id }).from(streams).where(eq(streams.externalLiveId, rest.externalLiveId)))[0] : undefined;
  const existing = await findExisting();
  if (existing) return c.json({ ok: false, error: "该 Danmakus 直播场次已存在于档案库中", existingStreamId: existing.id }, 409);
  for (const link of links) { const [work] = await database.select().from(works).where(eq(works.id, link.workId)); if (!work) invalid("Unknown work ID"); }
  const metadata = bvid ? await videoMetadata(database, bvid) : null;
  if (!rest.title && !metadata) invalid("Title is required");
  if (!rest.streamDate && !metadata?.pubDate) invalid("Stream date is required");
  const id = crypto.randomUUID(), timestamp = now();
  // A publication date is only a draft placeholder; administrators can correct it.
  const streamDate = rest.streamDate ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(metadata!.pubDate!));
  try { await database.insert(streams).values({ ...rest, title: rest.title ?? metadata!.title, streamDate, id, quickTagsJson: JSON.stringify(quickTags), createdAt: timestamp, updatedAt: timestamp }); }
  catch (error) {
    if (isUniqueConstraintError(error)) {
      const duplicate = await findExisting();
      if (duplicate) return c.json({ ok: false, error: "该 Danmakus 直播场次已存在于档案库中", existingStreamId: duplicate.id }, 409);
    }
    throw error;
  }
  for (const { workId, ...link } of links) await linkWork(database, id, workId, link);
  if (metadata && bvid) await insertVideo(database, id, { bvid }, metadata);
  await rebuildStreamSearchText(database, id); audit(c, "stream.create", "stream", id, rest.title || metadata?.title || streamDate, { streamDate }); return c.json({ ok: true, item: await getStreamDetail(database, id) }, 201);
});
adminRoutes.get("/streams/:id", async c => { const item = await getStreamDetail(db(c), c.req.param("id")); if (!item) missing(); return c.json({ ok: true, item }); });
adminRoutes.patch("/streams/:id", async c => {
  const data = await body(c, streamSchema.omit({ works: true, bvid: true }).partial()); const database = db(c), id = c.req.param("id");
  const old = await getStreamDetail(database, id); if (!old) missing(); const { quickTags, ...rest } = data;
  await database.update(streams).set({ ...rest, ...(quickTags ? { quickTagsJson: JSON.stringify(quickTags) } : {}), autoPublished: 0, updatedAt: now() }).where(eq(streams.id, id));
  await rebuildStreamSearchText(database, id);
  const updated = (await getStreamDetail(database, id))!;
  audit(c, statusAction(data.status), "stream", id, updated.title || old.title || updated.streamDate, { status: data.status }); return c.json({ ok: true, item: updated });
});
adminRoutes.patch("/streams/:id/status", async c => {
  const data = await body(c, z.object({ status: streamStatus }).strict()); const database = db(c), id = c.req.param("id"); const old = await getStreamDetail(database, id); if (!old) missing();
  await database.update(streams).set({ ...data, autoPublished: 0, updatedAt: now() }).where(eq(streams.id, id));
  const updated = (await getStreamDetail(database, id))!;
  audit(c, statusAction(data.status), "stream", id, updated.title || old.title || updated.streamDate, { status: data.status }); return c.json({ ok: true, item: updated });
});
adminRoutes.delete("/streams/:id", async c => {
  const database = db(c), id = c.req.param("id"); const old = await getStreamDetail(database, id); if (!old) missing();
  await database.delete(streams).where(eq(streams.id, id)); audit(c, "stream.delete", "stream", id, old.title || old.streamDate); return c.json({ ok: true, id });
});
adminRoutes.put("/streams/:streamId/works/:workId", async c => {
  const data = await body(c, linkSchema); const database = db(c), streamId = c.req.param("streamId"), workId = c.req.param("workId");
  const stream = await getStreamDetail(database, streamId); if (!stream) missing(); await linkWork(database, streamId, workId, data);
  if (stream.autoPublished) {
    await database.update(streams).set({ autoPublished: 0, updatedAt: now() }).where(and(eq(streams.id, streamId), eq(streams.autoPublished, 1)));
  }
  const updated = (await getStreamDetail(database, streamId))!;
  const linkedWork = updated.works.find(x => x.workId === workId);
  const label = [stream.title || stream.streamDate, linkedWork?.work.title].filter(Boolean).join(" · ") || streamId;
  audit(c, "stream.work_upsert", "stream", streamId, label, { workId }); return c.json({ ok: true, item: linkedWork });
});
adminRoutes.delete("/streams/:streamId/works/:workId", async c => {
  const database = db(c), streamId = c.req.param("streamId"), workId = c.req.param("workId");
  const condition = and(eq(streamWorks.streamId, streamId), eq(streamWorks.workId, workId));
  const [row] = await database.select().from(streamWorks).where(condition); if (!row) missing();
  const [stream] = await database.select({ title: streams.title, streamDate: streams.streamDate, autoPublished: streams.autoPublished }).from(streams).where(eq(streams.id, streamId));
  const [work] = await database.select({ title: works.title }).from(works).where(eq(works.id, workId));
  await database.delete(streamWorks).where(condition);
  if (stream?.autoPublished === 1) {
    await database.update(streams).set({ autoPublished: 0, updatedAt: now() }).where(and(eq(streams.id, streamId), eq(streams.autoPublished, 1)));
  }
  await rebuildStreamSearchText(database, streamId);
  const label = [stream?.title || stream?.streamDate, work?.title].filter(Boolean).join(" · ") || streamId;
  audit(c, "stream.work_delete", "stream", streamId, label, { workId }); return c.json({ ok: true, workId });
});
adminRoutes.post("/streams/:streamId/videos", async c => {
  const data = await body(c, videoSchema); const database = db(c), id = c.req.param("streamId"); if (!await getStreamDetail(database, id)) missing();
  const item = await insertVideo(database, id, data, await videoMetadata(database, data.bvid));
  audit(c, "video.upsert", "video", item.id, item.title || item.bvid, { streamId: id, bvid: item.bvid, sortOrder: data.sortOrder, isIncomplete: data.isIncomplete, incompleteNote: data.incompleteNote });
  return c.json({ ok: true, item }, 201);
});
adminRoutes.put("/streams/:streamId/videos/order", async c => {
  const data = await body(c, videoOrderSchema);
  const streamId = c.req.param("streamId");
  const timestamp = now();
  const updatedCount = db(c).transaction(tx => {
    const stream = tx.select({ title: streams.title, streamDate: streams.streamDate }).from(streams).where(eq(streams.id, streamId)).get();
    if (!stream) missing();
    const belongsToStream = eq(streamVideos.streamId, streamId);
    let count = 0;
    if ("reset" in data) {
      count = tx.update(streamVideos).set({ sortOrder: null, updatedAt: timestamp })
        .where(and(belongsToStream, isNotNull(streamVideos.sortOrder))).returning({ id: streamVideos.id }).all().length;
    } else {
      for (const { videoIds, sortOrder } of data.groupOrders) {
        const changed = tx.update(streamVideos).set({ sortOrder, updatedAt: timestamp })
          .where(and(belongsToStream, inArray(streamVideos.id, videoIds))).returning({ id: streamVideos.id }).all().length;
        if (changed !== videoIds.length) missing();
        count += changed;
      }
    }
    audit(c, "stream.video_order", "stream", streamId, stream.title.trim() || stream.streamDate,
      { ...data, updatedCount: count }, tx);
    return count;
  });
  return c.json({ ok: true, updatedCount });
});
adminRoutes.get("/videos/incomplete-scan", async c => {
  const query = incompleteScanQuery.safeParse(c.req.query());
  if (!query.success) throw new ApiError(400, "Invalid scan options", query.error.issues);
  return c.json(await scanIncompleteVideos(db(c), query.data));
});
adminRoutes.post("/videos/batch-incomplete", async c => {
  const { items } = await body(c, batchIncompleteSchema);
  const timestamp = now();
  const updatedCount = db(c).transaction(tx => {
    let count = 0;
    for (const item of items) {
      const changed = tx.update(streamVideos).set({
        isIncomplete: Number(item.isIncomplete),
        incompleteNote: item.incompleteNote === undefined && item.isIncomplete ? undefined : item.incompleteNote || null,
        updatedAt: timestamp,
      }).where(inArray(streamVideos.id, item.videoIds)).returning({ id: streamVideos.id }).all().length;
      if (changed !== item.videoIds.length) missing();
      count += changed;
    }
    audit(c, "video.batch_incomplete", "video", null, `批量更新 ${count} 条录播完整性标记`, { items }, tx);
    return count;
  });
  return c.json({ ok: true, updatedCount });
});
async function getVideo(database: DbClient, streamId: string, id: string) {
  const [row] = await database.select().from(streamVideos).where(and(eq(streamVideos.streamId, streamId), eq(streamVideos.id, id)));
  if (!row) missing(); return row;
}
adminRoutes.patch("/streams/:streamId/videos/:videoId", async c => {
  const data = await body(c, videoPatch); const database = db(c), streamId = c.req.param("streamId"), id = c.req.param("videoId");
  const old = await getVideo(database, streamId, id); await checkBlocked(database, { uid: data.chapterNotes?.authorUid });
  await database.update(streamVideos).set({ ...(data.availability ? { availability: data.availability } : {}),
    ...(data.partIndex !== undefined ? { partIndex: data.partIndex } : {}),
    ...(data.partLabel !== undefined ? { partLabel: data.partLabel || null } : {}),
    sortOrder: data.sortOrder,
    isIncomplete: data.isIncomplete === undefined ? undefined : Number(data.isIncomplete),
    incompleteNote: data.incompleteNote === undefined ? undefined : data.incompleteNote || null,
    ...(data.workAnchors !== undefined ? { workAnchorsJson: JSON.stringify(data.workAnchors) } : {}),
    ...(data.chapterNotes !== undefined ? { chapterNotesJson: data.chapterNotes ? JSON.stringify(data.chapterNotes) : null } : {}), updatedAt: now() }).where(eq(streamVideos.id, id));
  const updated = await getVideo(database, streamId, id);
  audit(c, "video.update", "video", id, updated.title || old.title || updated.bvid,
    { streamId, availability: data.availability, sortOrder: data.sortOrder, isIncomplete: data.isIncomplete, incompleteNote: data.incompleteNote });
  return c.json({ ok: true, item: toStreamVideoDto(updated) });
});
adminRoutes.post("/streams/:streamId/videos/:videoId/sync", async c => {
  const database = db(c), streamId = c.req.param("streamId"), id = c.req.param("videoId"); const old = await getVideo(database, streamId, id);
  try {
    const metadata = await videoMetadata(database, old.bvid), timestamp = now();
    await database.update(streamVideos).set({ title: metadata.title, uploaderUid: metadata.uploaderUid || null, uploaderName: metadata.uploaderName,
      coverUrl: metadata.coverUrl, pagesJson: JSON.stringify(metadata.pages), availability: "active", lastCheckedAt: timestamp, updatedAt: timestamp }).where(eq(streamVideos.id, id));
  } catch (error) {
    if (!(error instanceof BilibiliLookupError) || error.status !== 404) throw error;
    const timestamp = now(); await database.update(streamVideos).set({ availability: "broken", lastCheckedAt: timestamp, updatedAt: timestamp }).where(eq(streamVideos.id, id));
  }
  const updated = await getVideo(database, streamId, id);
  audit(c, "video.update", "video", id, updated.title || old.title || updated.bvid, { streamId, sync: true }); return c.json({ ok: true, item: toStreamVideoDto(updated) });
});
adminRoutes.delete("/streams/:streamId/videos/:videoId", async c => {
  const database = db(c), id = c.req.param("videoId"); const old = await getVideo(database, c.req.param("streamId"), id);
  await database.delete(streamVideos).where(eq(streamVideos.id, id)); audit(c, "video.delete", "video", id, old.title || old.bvid, { bvid: old.bvid }); return c.json({ ok: true, id });
});

const trackedSchema = z.object({
  uid,
  roles: z.array(z.enum(TRACKED_UP_ROLE_VALUES)).min(1, "至少选择一个角色").transform(normalizeTrackedUpRoles),
  name: nonempty.optional(),
  isActive: z.boolean().optional(),
  showInThanks: z.boolean().optional(),
}).strict();
const nextSourcePriority = sql<number>`(SELECT COALESCE(MAX(${trackedUps.sourcePriority}), 0) + 1 FROM ${trackedUps})`;
const trackedUpPrioritySchema = z.object({
  uids: z.array(nonempty).max(200).refine(uids => new Set(uids).size === uids.length, "UP 主 UID 不能重复"),
});

adminRoutes.put("/tracked-ups/priority", requireOwner, async c => {
  const { uids } = await body(c, trackedUpPrioritySchema);
  const items = db(c).transaction(tx => {
    const rows = tx.select().from(trackedUps).orderBy(...trackedUpPrioritySort).all();
    const archivers = rows.filter(row => parseTrackedUpRoles(row.rolesJson).includes("archiver"));
    const remaining = new Set(archivers.map(row => row.uid));
    for (const id of uids) {
      if (!remaining.delete(id)) invalid("只能调整已跟踪的录播 UP 主优先级");
    }

    const order = [...uids, ...remaining];
    const timestamp = now();
    for (const [index, id] of order.entries()) {
      tx.update(trackedUps).set({ sourcePriority: index + 1, updatedAt: timestamp })
        .where(eq(trackedUps.uid, id)).run();
    }
    audit(c, "tracked_up.reorder", "tracked_up", "priority", "录播源优先级", { uids }, tx);
    return tx.select().from(trackedUps).orderBy(...trackedUpPrioritySort).all().map(toTrackedUpDto);
  }, { behavior: "immediate" });
  return c.json({ ok: true, items });
});

adminRoutes.get("/tracked-ups", async c => {
  const { role, isActive } = c.req.query(); const rows = await db(c).select().from(trackedUps).orderBy(...trackedUpPrioritySort);
  return c.json({ ok: true, items: rows.map(toTrackedUpDto).filter(x => (!role || x.roles.includes(role as TrackedUpRole)) && (isActive === undefined || String(Number(x.isActive)) === isActive)) });
});
adminRoutes.post("/tracked-ups", async c => {
  const data = await body(c, trackedSchema); const database = db(c); await checkBlocked(database, { uid: data.uid });
  let profile; try { profile = await fetchBilibiliUserProfile(data.uid); } catch (error) { if (!data.name) throw error; profile = { name: data.name, avatarUrl: null }; }
  const timestamp = now(); await database.insert(trackedUps).values({ ...profile, uid: data.uid, rolesJson: JSON.stringify(data.roles), sourcePriority: data.roles.includes("archiver") ? nextSourcePriority : null, isActive: Number(data.isActive ?? true), showInThanks: Number(data.showInThanks ?? true), createdAt: timestamp, updatedAt: timestamp });
  const [row] = await database.select().from(trackedUps).where(eq(trackedUps.uid, data.uid)); audit(c, "tracked_up.create", "tracked_up", data.uid, row.name, { roles: data.roles }); return c.json({ ok: true, item: toTrackedUpDto(row) }, 201);
});
adminRoutes.patch("/tracked-ups/:uid", async c => {
  const data = await body(c, trackedSchema.omit({ uid: true }).partial()); const database = db(c), id = c.req.param("uid");
  const [old] = await database.select().from(trackedUps).where(eq(trackedUps.uid, id)); if (!old) missing();
  if (data.isActive || data.showInThanks) await checkBlocked(database, { uid: id });
  const { isActive, showInThanks, roles, name } = data;
  await database.update(trackedUps).set({
    name,
    rolesJson: roles === undefined ? undefined : JSON.stringify(roles),
    sourcePriority: roles === undefined ? undefined : roles.includes("archiver")
      ? sql`COALESCE(${trackedUps.sourcePriority}, ${nextSourcePriority})`
      : null,
    isActive: isActive === undefined ? undefined : Number(isActive),
    showInThanks: showInThanks === undefined ? undefined : Number(showInThanks),
    updatedAt: now(),
  }).where(eq(trackedUps.uid, id));
  const [row] = await database.select().from(trackedUps).where(eq(trackedUps.uid, id)); audit(c, "tracked_up.update", "tracked_up", id, row.name, { ...data }); return c.json({ ok: true, item: toTrackedUpDto(row) });
});
adminRoutes.post("/tracked-ups/:uid/sync", async c => {
  const database = db(c), id = c.req.param("uid"); const [old] = await database.select().from(trackedUps).where(eq(trackedUps.uid, id)); if (!old) missing();
  await checkBlocked(database, { uid: id }); await database.update(trackedUps).set({ ...await fetchBilibiliUserProfile(id), updatedAt: now() }).where(eq(trackedUps.uid, id));
  const [row] = await database.select().from(trackedUps).where(eq(trackedUps.uid, id)); audit(c, "tracked_up.update", "tracked_up", id, row.name, { sync: true }); return c.json({ ok: true, item: toTrackedUpDto(row) });
});
adminRoutes.delete("/tracked-ups/:uid", async c => {
  const database = db(c), id = c.req.param("uid"); const [row] = await database.select().from(trackedUps).where(eq(trackedUps.uid, id)); if (!row) missing();
  await database.delete(trackedUps).where(eq(trackedUps.uid, id)); audit(c, "tracked_up.delete", "tracked_up", id, row.name); return c.json({ ok: true, uid: id });
});
adminRoutes.get("/contributors", async c => {
  const q = c.req.query("q")?.trim().toLowerCase(); const rows = await db(c).select().from(contributors).orderBy(contributors.createdAt, contributors.id);
  return c.json({ ok: true, items: rows.filter(row => !q || [row.name, row.uid, row.role, row.contributionNote].some(x => x?.toLowerCase().includes(q))).map(toContributorDto) });
});
adminRoutes.post("/contributors", async c => {
  const data = await body(c, contributorSchema); if (!data.uid && !data.name) invalid("Name or UID is required");
  const database = db(c); await checkBlocked(database, { uid: data.uid });
  let profile = { name: data.name ?? "", avatarUrl: null as string | null };
  if (data.uid) { try { profile = await fetchBilibiliUserProfile(data.uid); } catch (error) { if (!data.name) throw error; } }
  const id = crypto.randomUUID(), timestamp = now(); await database.insert(contributors).values({ ...data, ...profile, id, createdAt: timestamp, updatedAt: timestamp });
  const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); audit(c, "contributor.create", "contributor", id, row.name, { uid: row.uid }); return c.json({ ok: true, item: toContributorDto(row) }, 201);
});
adminRoutes.patch("/contributors/:id", async c => {
  const data = await body(c, contributorSchema); const database = db(c), id = c.req.param("id"); const [old] = await database.select().from(contributors).where(eq(contributors.id, id)); if (!old) missing();
  await checkBlocked(database, { uid: data.uid }); await database.update(contributors).set({ ...data, updatedAt: now() }).where(eq(contributors.id, id));
  const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); audit(c, "contributor.update", "contributor", id, row.name, { uid: row.uid }); return c.json({ ok: true, item: toContributorDto(row) });
});
adminRoutes.post("/contributors/:id/sync", async c => {
  const database = db(c), id = c.req.param("id"); const [old] = await database.select().from(contributors).where(eq(contributors.id, id)); if (!old) missing(); if (!old.uid) invalid("Contributor has no UID");
  await checkBlocked(database, { uid: old.uid }); await database.update(contributors).set({ ...await fetchBilibiliUserProfile(old.uid), updatedAt: now() }).where(eq(contributors.id, id));
  const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); audit(c, "contributor.update", "contributor", id, row.name, { sync: true }); return c.json({ ok: true, item: toContributorDto(row) });
});
adminRoutes.delete("/contributors/:id", async c => {
  const database = db(c), id = c.req.param("id"); const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); if (!row) missing();
  await database.delete(contributors).where(eq(contributors.id, id)); audit(c, "contributor.delete", "contributor", id, row.name); return c.json({ ok: true, id });
});
adminRoutes.get("/blocklist", async c => {
  const type = c.req.query("targetType"); const rows = await db(c).select().from(blocklist).orderBy(desc(blocklist.createdAt));
  return c.json({ ok: true, items: rows.filter(row => !type || row.targetType === type).map(toBlocklistEntryDto) });
});
adminRoutes.post("/blocklist", async c => {
  const data = await body(c, z.object({ targetType: z.enum(["uid", "bvid"]), targetValue: nonempty, targetName: nullable, reason: nullable }).strict());
  if (!normalizeBlockTarget(data.targetType, data.targetValue)) invalid("Invalid blocklist target");
  const database = db(c);
  const { entry, cleaned } = await addBlocklistEntry(database, data, c.get("adminUser"));
  if (!entry.targetName) {
    try {
      const targetName = (entry.targetType === "uid" ? (await fetchBilibiliUserProfile(entry.targetValue)).name : (await fetchBilibiliVideoMetadata(entry.targetValue)).title).trim();
      if (targetName) {
        await database.update(blocklist).set({ targetName }).where(and(eq(blocklist.targetType, entry.targetType), eq(blocklist.targetValue, entry.targetValue)));
        entry.targetName = targetName;
      }
    } catch { /* Best effort after cleanup. */ }
  }
  return c.json({ ok: true, item: entry, cleaned });
});
adminRoutes.post("/blocklist/:targetType/:targetValue/sync", async c => {
  const parsed = z.enum(["uid", "bvid"]).safeParse(c.req.param("targetType")); if (!parsed.success) invalid("Invalid target type");
  const value = normalizeBlockTarget(parsed.data, c.req.param("targetValue")); if (!value) invalid("Invalid blocklist target");
  const database = db(c), condition = and(eq(blocklist.targetType, parsed.data), eq(blocklist.targetValue, value));
  const [row] = await database.select().from(blocklist).where(condition); if (!row) missing();
  const targetName = parsed.data === "uid" ? (await fetchBilibiliUserProfile(value)).name : (await fetchBilibiliVideoMetadata(value)).title;
  await database.update(blocklist).set({ targetName }).where(condition);
  const [updated] = await database.select().from(blocklist).where(condition);
  audit(c, "blocklist.sync", "blocklist", value, targetName?.trim() || updated.targetName || value, { targetType: parsed.data }); return c.json({ ok: true, item: toBlocklistEntryDto(updated) });
});
adminRoutes.patch("/blocklist/:targetType/:targetValue", async c => {
  const parsed = z.enum(["uid", "bvid"]).safeParse(c.req.param("targetType")); if (!parsed.success) invalid("Invalid target type");
  const value = normalizeBlockTarget(parsed.data, c.req.param("targetValue")); if (!value) invalid("Invalid blocklist target");
  const data = await body(c, z.object({ reason: nullable }).strict());
  const database = db(c), condition = and(eq(blocklist.targetType, parsed.data), eq(blocklist.targetValue, value));
  const [row] = await database.select().from(blocklist).where(condition); if (!row) missing();
  await database.update(blocklist).set({ reason: data.reason?.trim() || null }).where(condition);
  const [updated] = await database.select().from(blocklist).where(condition);
  audit(c, "blocklist.update", "blocklist", value, updated.targetName || value, { targetType: parsed.data, reason: updated.reason }); return c.json({ ok: true, item: toBlocklistEntryDto(updated) });
});
adminRoutes.delete("/blocklist/:targetType/:targetValue", async c => {
  const parsed = z.enum(["uid", "bvid"]).safeParse(c.req.param("targetType")); if (!parsed.success) invalid("Invalid target type");
  const value = normalizeBlockTarget(parsed.data, c.req.param("targetValue")); if (!value) invalid("Invalid blocklist target");
  const database = db(c), condition = and(eq(blocklist.targetType, parsed.data), eq(blocklist.targetValue, value));
  const [row] = await database.select().from(blocklist).where(condition); if (!row) missing(); await database.delete(blocklist).where(condition);
  audit(c, "blocklist.remove", "blocklist", value, row.targetName || value, { targetType: parsed.data }); return c.json({ ok: true, targetType: parsed.data, targetValue: value });
});
