import { Hono, type Context } from "hono";
import { z } from "zod";
import { siteConfig } from "../../config/site.config";
import { WORK_CATEGORY_VALUES } from "../../shared/types";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { isUniqueConstraintError } from "../services/admin";
import { applyAvailabilityUpdates, getAvailabilityTargets, getIngestContext, resolveIngestWorks } from "../services/ingestReadResolve";
import { applyIngestSync } from "../services/ingestSync";
import { reconcileRoomSnapshot } from "../services/liveSessions";

export const ingestRoutes = new Hono<AppEnv>();
class ApiError extends Error {
  constructor(public status: 400 | 404 | 409, message: string, public details?: unknown) { super(message); }
}

async function body<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  let json: unknown;
  try { json = await c.req.json(); } catch { throw new ApiError(400, "Invalid JSON body"); }
  const result = schema.safeParse(json);
  if (!result.success) throw new ApiError(400, "Invalid request body", result.error.issues);
  return result.data;
}

ingestRoutes.onError((err, c) => {
  if (err instanceof ApiError) return c.json({ ok: false, error: err.message, ...(err.details ? { details: err.details } : {}) }, err.status);
  if (isUniqueConstraintError(err)) return c.json({ ok: false, error: "Unique constraint conflict" }, 409);
  return c.json({ ok: false, error: "Internal Server Error" }, 500);
});

ingestRoutes.use("*", async (c, next) => {
  const token = getRuntimeEnv(c).LIVE_INGEST_TOKEN;
  if (!token) return c.json({ ok: false, error: "Webhook token is not configured" }, 503);
  if (c.req.header("Authorization") !== `Bearer ${token}`) return c.json({ ok: false, error: "Unauthorized" }, 401);
  if (!getRequestDb(c)) return c.json({ ok: false, error: "Database is not configured" }, 503);
  await next();
});

const resolveSchema = z.object({
  candidates: z.array(z.object({
    isCommentary: z.boolean().optional(),
    queryTitle: z.string().max(240).refine(v => v.trim().length > 0 && v.trim().length <= 200, "Invalid queryTitle"),
    category: z.enum(WORK_CATEGORY_VALUES),
    seasonHint: z.string().trim().max(100).nullable().optional(),
    autoCreate: z.boolean().optional(),
  })).max(30),
});

const chapterAuthor = { authorName: z.string(), authorUid: z.string().nullable().optional() };
const chapterNotesSchema = z.union([
  z.object({ ...chapterAuthor, items: z.array(z.object({ page: z.number().int().positive(), startSec: z.number().int().nonnegative(), title: z.string() })) }),
  z.object({ ...chapterAuthor, rawText: z.string() }),
]);
const videoSchema = z.object({
  bvid: z.string().trim().min(1), title: z.string().trim().min(1).max(300),
  uploaderUid: z.string().max(32).nullable().optional(), uploaderName: z.string().trim().min(1).max(120),
  coverUrl: z.string().max(2000).nullable().optional(), partIndex: z.number().int().min(1).max(99).nullable().optional(),
  partLabel: z.string().max(100).nullable().optional(),
  pages: z.array(z.object({ page: z.number().int().positive(), part: z.string(), durationSec: z.number().nonnegative() })).default([]),
  workAnchors: z.record(z.string(), z.object({
    level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    page: z.number().int().positive().optional(), startSec: z.number().finite().nonnegative().transform(v => Math.round(v)).optional(),
  })).default({}),
  chapterNotes: chapterNotesSchema.nullable().optional(),
});
const streamSchema = z.object({
  externalLiveId: z.string().trim().min(1).max(200), streamDate: z.iso.date(),
  startTime: z.string().max(20).nullable().optional(), durationSec: z.number().int().nonnegative().nullable().optional(),
  title: z.string().trim().min(1).max(300),
  quickTags: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  works: z.array(z.object({
    workId: z.string().trim().min(1), episodeEnd: z.number().int().positive().nullable().optional(),
    progressNote: z.string().max(300).nullable().optional(), sortOrder: z.number().int().optional(),
  })).max(100).default([]),
  videos: z.array(videoSchema).max(100).default([]),
  aiDraft: z.object({
    summary: z.string().optional(), autoCreatedWorkIds: z.array(z.string()).optional(),
    unresolvedNewWorks: z.array(z.unknown()).optional(),
  }).passthrough().nullable().optional(),
});
const syncSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(200),
  jobType: z.string().trim().min(1).max(100).default("cron_sync"),
  streams: z.array(streamSchema).max(200).default([]),
  clips: z.array(z.object({
    bvid: z.string().trim().min(1), workId: z.string().trim().min(1).nullable().optional(),
    streamId: z.string().trim().min(1).nullable().optional(), externalLiveId: z.string().trim().min(1).nullable().optional(),
    title: z.string().trim().min(1).max(300), uploaderUid: z.string().max(32).nullable().optional(),
    uploaderName: z.string().trim().min(1).max(120), coverUrl: z.string().max(2000).nullable().optional(),
    durationSec: z.number().nonnegative().nullable().optional(), pubDate: z.string().max(64).nullable().optional(),
  })).max(500).default([]),
  summary: z.object({
    status: z.enum(["running", "succeeded", "partial", "failed", "aborted_risk_control"]),
    cookieState: z.string().optional(), llmUsage: z.unknown().optional(), unmatchedArchives: z.array(z.unknown()).optional(),
    clipScoreSamples: z.array(z.unknown()).optional(), warnings: z.array(z.string()).optional(),
  }).passthrough(),
});
const availabilitySchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(200),
  updates: z.array(z.object({
    kind: z.enum(["video", "clip"]), bvid: z.string().trim().min(1),
    availability: z.enum(["active", "broken"]), checkedAt: z.string().trim().min(1).max(64).refine(v => Number.isFinite(Date.parse(v))),
  })).max(500),
});

ingestRoutes.get("/context", async c => {
  const value = c.req.query("recentDays");
  if (value !== undefined && (!/^[1-9]\d*$/.test(value) || Number(value) > 365)) return c.json({ ok: false, error: "Invalid recentDays" }, 400);
  const result = await getIngestContext(getRequestDb(c)!, { recentDays: value === undefined ? 30 : Number(value) });
  return c.json({ ok: true, ...result });
});
ingestRoutes.post("/works/resolve", async c => {
  const data = await body(c, resolveSchema);
  const env = getRuntimeEnv(c);
  const result = await resolveIngestWorks(getRequestDb(c)!, { candidates: data.candidates, tmdbToken: env.TMDB_API_TOKEN, igdbClientId: env.IGDB_CLIENT_ID ?? process.env.IGDB_CLIENT_ID, igdbClientSecret: env.IGDB_CLIENT_SECRET ?? process.env.IGDB_CLIENT_SECRET });
  return c.json({ ok: true, ...result });
});
ingestRoutes.post("/sync", async c => {
  const data = await body(c, syncSchema);
  const result = await applyIngestSync(getRequestDb(c)!, data);
  return c.json({ ok: true, ...result });
});
ingestRoutes.get("/availability-targets", async c => {
  const value = c.req.query("limit");
  if (value !== undefined && (!/^[1-9]\d*$/.test(value) || Number(value) > 200)) return c.json({ ok: false, error: "Invalid limit" }, 400);
  const result = await getAvailabilityTargets(getRequestDb(c)!, { limit: value === undefined ? 40 : Number(value) });
  return c.json({ ok: true, ...result });
});
ingestRoutes.post("/availability", async c => {
  const data = await body(c, availabilitySchema);
  const result = await applyAvailabilityUpdates(getRequestDb(c)!, data);
  return c.json({ ok: true, ...result });
});

ingestRoutes.post("/live-webhook", async c => {
  let p: any; try { p = await c.req.json(); } catch { return c.json({ ok: false, error: "Invalid JSON" }, 400); }
  if (!p || typeof p !== "object") return c.json({ ok: false, error: "Invalid payload" }, 400);
  const recorder = p.EventType === "SessionStarted" || p.EventType === "SessionEnded";
  const event = recorder ? (p.EventType === "SessionStarted" ? "live_start" : "live_end") : p.event;
  if (!["live_start", "live_update", "live_end"].includes(event)) return c.json({ ok: false, error: "Invalid event" }, 400);
  const d = recorder ? p.EventData : p;
  if (!d || typeof d !== "object") return c.json({ ok: false, error: "Invalid event data" }, 400);
  const timestamp = recorder && p.EventTimestamp ? Date.parse(p.EventTimestamp) : event === "live_end" && typeof d.stopMs === "number" ? d.stopMs : Date.now();
  if (!Number.isFinite(timestamp)) return c.json({ ok: false, error: "Invalid timestamp" }, 400);
  const text = (v: unknown) => typeof v === "string" && v ? v : null;
  const result = await reconcileRoomSnapshot(getRequestDb(c)!, { liveStatus: event === "live_end" ? 0 : 1, streamerUid: String(d.streamerUid ?? siteConfig.streamerUid), roomId: String(d.RoomId ?? d.roomId ?? siteConfig.streamerRoomId), title: text(d.Title ?? d.title) ?? "", area: text(d.AreaNameChild ?? d.area), parentArea: text(d.AreaNameParent ?? d.parentArea), coverUrl: text(d.coverUrl), liveTimeMs: typeof d.startMs === "number" && Number.isFinite(d.startMs) ? d.startMs : recorder && event === "live_start" ? timestamp : null, source: "webhook" }, timestamp);
  return c.json({ ok: true, ...result });
});
