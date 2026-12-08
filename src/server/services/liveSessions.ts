import { and, desc, eq, gte } from "drizzle-orm";
import { getSiteProfileConfig } from "./systemSettings";
import { siteConfig } from "../../config/site.config";
import type { LiveSessionDto } from "../../shared/types";
import type { DbClient } from "../db";
import { liveSessions, streams } from "../db/schema";

type History = NonNullable<LiveSessionDto["titleHistory"]>;
export type RoomSnapshot = { liveStatus: number; streamerUid: string; roomId: string; title: string; area: string | null; parentArea: string | null; coverUrl: string | null; liveTimeMs: number | null; source?: string };
let testFetcher: typeof fetch | undefined;
export function setBilibiliLiveFetcherForTest(fetcher?: typeof fetch) { testFetcher = fetcher; }
function localParts(ms: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map(x => [x.type, x.value]));
  return { streamDate: `${p.year}-${p.month}-${p.day}`, startTime: `${p.hour}:${p.minute}` };
}
function history(json: string): History { try { const value = JSON.parse(json); return Array.isArray(value) ? value : []; } catch { return []; } }
function biliTime(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) || value.startsWith("0000")) return null;
  const ms = Date.parse(value.replace(" ", "T") + "+08:00");
  if (!Number.isFinite(ms)) return null;
  const iso = new Date(ms + 8 * 3600000).toISOString().slice(0, 19).replace("T", " ");
  return iso === value ? ms : null;
}
export async function fetchBilibiliRoomStatus(roomId: string = siteConfig.streamerRoomId): Promise<RoomSnapshot> {
  const response = await (testFetcher ?? fetch)(`https://api.live.bilibili.com/room/v1/Room/get_info?room_id=${encodeURIComponent(roomId)}`, { headers: { "User-Agent": "Mozilla/5.0", Referer: "https://live.bilibili.com/" }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Bilibili HTTP ${response.status}`);
  const body = await response.json() as { code?: number; data?: Record<string, unknown> };
  const d = body.data;
  if (body.code !== 0 || !d || ![0, 1, 2].includes(Number(d.live_status)) || !d.uid || !d.room_id) throw new Error("Invalid Bilibili room response");
  const str = (x: unknown) => typeof x === "string" && x ? x : null;
  return { liveStatus: Number(d.live_status), streamerUid: String(d.uid), roomId: String(d.room_id), title: str(d.title) ?? "", area: str(d.area_name), parentArea: str(d.parent_area_name), coverUrl: str(d.user_cover) ?? str(d.keyframe), liveTimeMs: biliTime(d.live_time) };
}
export async function reconcileRoomSnapshot(database: DbClient, snapshot: RoomSnapshot, nowMs = Date.now()) {
  const stamp = new Date(nowMs).toISOString();
  if (snapshot.liveStatus === 1) {
    const startMs = snapshot.liveTimeMs ?? nowMs;
    const id = `bili:${snapshot.roomId}:${Math.floor(startMs / 1000)}`;
    const [exact] = await database.select().from(liveSessions).where(eq(liveSessions.liveId, id));
    const rows = await database.select().from(liveSessions).where(eq(liveSessions.streamerUid, snapshot.streamerUid)).orderBy(desc(liveSessions.startMs));
    const old = exact ?? rows.find(r => r.isFinish === 0) ?? rows.find(r => r.isFinish === 1 && r.stopMs !== null && nowMs >= r.stopMs && nowMs - r.stopMs <= 600000);
    if (old) {
      const nextTitle = snapshot.title || old.title, nextArea = snapshot.area ?? old.area;
      const h = history(old.titleHistoryJson), last = h.at(-1);
      if (!last || last.title !== nextTitle || (last.area ?? null) !== nextArea) h.push({ title: nextTitle, area: nextArea, at: nowMs });
      await database.update(liveSessions).set({ title: nextTitle, parentArea: snapshot.parentArea ?? old.parentArea, area: nextArea, coverUrl: snapshot.coverUrl ?? old.coverUrl, titleHistoryJson: JSON.stringify(h), lastSeenMs: nowMs, isFinish: 0, stopMs: null, durationSec: null, updatedAt: stamp }).where(eq(liveSessions.liveId, old.liveId));
      return { action: "updated", liveId: old.liveId };
    }
    await database.insert(liveSessions).values({ liveId: id, source: snapshot.source ?? "bili_poll", streamerUid: snapshot.streamerUid, roomId: snapshot.roomId, title: snapshot.title, parentArea: snapshot.parentArea, area: snapshot.area, coverUrl: snapshot.coverUrl, startMs, ...localParts(startMs), titleHistoryJson: JSON.stringify([{ title: snapshot.title, area: snapshot.area, at: nowMs }]), lastSeenMs: nowMs, createdAt: stamp, updatedAt: stamp });
    return { action: "created", liveId: id };
  }
  const rows = await database.select().from(liveSessions).where(and(eq(liveSessions.streamerUid, snapshot.streamerUid), eq(liveSessions.isFinish, 0)));
  for (const row of rows) {
    if (snapshot.source === "webhook") {
      const stopMs = Math.max(nowMs, row.startMs);
      const nextTitle = snapshot.title || row.title, nextArea = snapshot.area ?? row.area;
      const h = history(row.titleHistoryJson), last = h.at(-1);
      if (!last || last.title !== nextTitle || (last.area ?? null) !== nextArea) h.push({ title: nextTitle, area: nextArea, at: stopMs });
      await database.update(liveSessions).set({ title: nextTitle, area: nextArea, parentArea: snapshot.parentArea ?? row.parentArea, coverUrl: snapshot.coverUrl ?? row.coverUrl, titleHistoryJson: JSON.stringify(h), lastSeenMs: Math.max(row.lastSeenMs ?? 0, stopMs), stopMs, durationSec: Math.max(0, Math.round((stopMs - row.startMs) / 1000)), isFinish: 1, updatedAt: stamp }).where(eq(liveSessions.liveId, row.liveId));
      continue;
    }
    const stopMs = row.lastSeenMs !== null && nowMs - row.lastSeenMs <= 300000 ? Math.max(nowMs, row.startMs) : Math.max(row.lastSeenMs ?? nowMs, row.startMs);
    await database.update(liveSessions).set({ stopMs, durationSec: Math.max(0, Math.round((stopMs - row.startMs) / 1000)), isFinish: 1, updatedAt: stamp }).where(eq(liveSessions.liveId, row.liveId));
  }
  return { action: rows.length ? "finished" : "none", ...(rows[0] ? { liveId: rows[0].liveId } : {}) };
}
export async function pollBilibiliLiveStatus(database: DbClient, options?: { roomId?: string; streamerUid?: string; nowMs?: number }): Promise<{ ok: boolean; liveStatus?: number; action: string; liveId?: string; error?: string }> {
  try {
    const { config: profile } = getSiteProfileConfig(database);
    const snapshot = await fetchBilibiliRoomStatus(options?.roomId ?? profile.streamerRoomId);
    if (snapshot.streamerUid !== (options?.streamerUid ?? profile.streamerUid)) throw new Error("Bilibili room UID mismatch");
    return { ok: true, liveStatus: snapshot.liveStatus, ...await reconcileRoomSnapshot(database, snapshot, options?.nowMs) };
  } catch (error) { return { ok: false, action: "error", error: error instanceof Error ? error.message : String(error) }; }
}
function timestamp(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Date.parse(value) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= 8640000000000000 ? n : null;
}
export async function upsertLiveSessions(database: DbClient, records: unknown) {
  const input = records as { items?: unknown; lives?: unknown; data?: { lives?: unknown } };
  const list = Array.isArray(records) ? records : input?.items ?? input?.data?.lives ?? input?.lives;
  let imported = 0, updated = 0, skipped = 0;
  if (!Array.isArray(list)) return { imported, updated, skipped };
  const { config: profile } = getSiteProfileConfig(database);
  for (const value of list) {
    if (!value || typeof value !== "object") { skipped++; continue; }
    const r = value as Record<string, unknown>;
    const startMs = timestamp(r.startMs ?? r.startDate), stopMs = timestamp(r.stopMs ?? r.stopDate);
    if (typeof r.liveId !== "string" || !r.liveId.trim() || startMs === null || (stopMs !== null && stopMs < startMs)) { skipped++; continue; }
    const isFinish = r.isFinish === true || r.isFinish === 1 || (r.isFinish === undefined && stopMs !== null);
    if (isFinish && stopMs === null) { skipped++; continue; }
    const [old] = await database.select().from(liveSessions).where(eq(liveSessions.liveId, r.liveId));
    const now = new Date().toISOString(), str = (v: unknown) => typeof v === "string" ? v : null;
    const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
    const title = str(r.title)?.trim() ?? "", area = str(r.area);
    const { versions: _ignored, ...compactRaw } = r;
    const row = { liveId: r.liveId, source: str(r.source) ?? "danmakus", streamerUid: str(r.streamerUid) ?? profile.streamerUid, roomId: str(r.roomId) ?? profile.streamerRoomId, title, titleHistoryJson: Array.isArray(r.titleHistory) ? JSON.stringify(r.titleHistory) : old?.titleHistoryJson ?? JSON.stringify(title ? [{ title, area, at: startMs }] : []), parentArea: str(r.parentArea), area, coverUrl: str(r.coverUrl), startMs, stopMs, lastSeenMs: num(r.lastSeenMs), durationSec: isFinish && stopMs !== null ? Math.round((stopMs - startMs) / 1000) : null, ...localParts(startMs), isFinish: Number(isFinish), danmakusCount: num(r.danmakusCount), totalIncome: num(r.totalIncome), watchCount: num(r.watchCount), rawJson: JSON.stringify(compactRaw), createdAt: old?.createdAt ?? now, updatedAt: now };
    await database.insert(liveSessions).values(row).onConflictDoUpdate({ target: liveSessions.liveId, set: row });
    if (old) updated++; else imported++;
  }
  return { imported, updated, skipped };
}
export async function queryAdminLiveSessions(database: DbClient, params: { date?: string; dateFrom?: string; dateTo?: string; q?: string; limit?: number; streamerUid?: string; includeShort?: boolean } = {}): Promise<LiveSessionDto[]> {
  const conditions = [eq(liveSessions.isFinish, 1), eq(liveSessions.streamerUid, params.streamerUid ?? getSiteProfileConfig(database).config.streamerUid)];
  if (!params.includeShort) conditions.push(gte(liveSessions.durationSec, 300));
  const rows = await database.select().from(liveSessions).where(and(...conditions)).orderBy(desc(liveSessions.startMs));
  const existing = new Map((await database.select({ id: streams.id, liveId: streams.externalLiveId }).from(streams)).map(r => [r.liveId, r.id]));
  const q = params.q?.toLowerCase(), day = params.date ? Date.parse(params.date + "T00:00:00Z") : 0;
  return rows.filter(r => r.stopMs !== null && r.durationSec !== null && (!params.dateFrom || r.streamDate >= params.dateFrom) && (!params.dateTo || r.streamDate <= params.dateTo) && (!params.date || Math.abs(Date.parse(r.streamDate + "T00:00:00Z") - day) <= 86400000) && (!q || r.title.toLowerCase().includes(q) || r.streamDate.toLowerCase().includes(q) || history(r.titleHistoryJson).some(h => h.title?.toLowerCase().includes(q))))
    .sort((a, b) => Number(b.streamDate === params.date) - Number(a.streamDate === params.date) || b.startMs - a.startMs)
    .slice(0, params.limit ?? 50).map(r => ({ liveId: r.liveId, title: r.title, streamDate: r.streamDate, startTime: r.startTime, durationSec: r.durationSec!, startMs: r.startMs, stopMs: r.stopMs!, existingStreamId: existing.get(r.liveId) ?? null, source: r.source, area: r.area, coverUrl: r.coverUrl, titleHistory: history(r.titleHistoryJson) }));
}
