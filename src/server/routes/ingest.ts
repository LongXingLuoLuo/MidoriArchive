import { Hono } from "hono";
import { siteConfig } from "../../config/site.config";
import { getRequestDb, getRuntimeEnv, type AppEnv } from "../env";
import { reconcileRoomSnapshot } from "../services/liveSessions";

export const ingestRoutes = new Hono<AppEnv>();

ingestRoutes.use("*", async (c, next) => {
  const token = getRuntimeEnv(c).LIVE_INGEST_TOKEN;
  if (!token) return c.json({ ok: false, error: "Webhook token is not configured" }, 503);
  if (c.req.header("Authorization") !== `Bearer ${token}`) return c.json({ ok: false, error: "Unauthorized" }, 401);
  if (!getRequestDb(c)) return c.json({ ok: false, error: "Database is not configured" }, 503);
  await next();
});

ingestRoutes.post("/live-webhook", async c => {
  let p: any;
  try { p = await c.req.json(); } catch { return c.json({ ok: false, error: "Invalid JSON" }, 400); }
  if (!p || typeof p !== "object") return c.json({ ok: false, error: "Invalid payload" }, 400);
  const recorder = p.EventType === "SessionStarted" || p.EventType === "SessionEnded";
  const event = recorder ? (p.EventType === "SessionStarted" ? "live_start" : "live_end") : p.event;
  if (!["live_start", "live_update", "live_end"].includes(event)) return c.json({ ok: false, error: "Invalid event" }, 400);
  const d = recorder ? p.EventData : p;
  if (!d || typeof d !== "object") return c.json({ ok: false, error: "Invalid event data" }, 400);
  const timestamp = recorder && p.EventTimestamp
    ? Date.parse(p.EventTimestamp)
    : event === "live_end" && typeof d.stopMs === "number"
      ? d.stopMs
      : typeof d.eventMs === "number"
        ? d.eventMs
        : Date.now();
  if (!Number.isFinite(timestamp)) return c.json({ ok: false, error: "Invalid timestamp" }, 400);
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  const result = await reconcileRoomSnapshot(getRequestDb(c)!, {
    liveStatus: event === "live_end" ? 0 : 1,
    streamerUid: String(d.streamerUid ?? siteConfig.streamerUid),
    roomId: String(d.RoomId ?? d.roomId ?? siteConfig.streamerRoomId),
    title: text(d.Title ?? d.title) ?? "",
    area: text(d.AreaNameChild ?? d.area),
    parentArea: text(d.AreaNameParent ?? d.parentArea),
    coverUrl: text(d.coverUrl),
    liveTimeMs: typeof d.startMs === "number" && Number.isFinite(d.startMs) ? d.startMs : recorder && event === "live_start" ? timestamp : null,
    source: "webhook",
  }, timestamp);
  return c.json({ ok: true, ...result });
});
