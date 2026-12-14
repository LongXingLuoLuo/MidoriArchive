import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { and, eq } from "drizzle-orm";
import { createDb, createSqliteConnection, runMigrations } from "../../src/server/db";
import { blocklist, contributors, liveSessions, streams, streamVideos, trackedUps, works } from "../../src/server/db/schema";
import { ensureUniqueSlug } from "../../src/server/services/admin";
import { upsertLiveSessions } from "../../src/server/services/liveSessions";
import { applyAvailabilityUpdates, normalizeIngestCoverUrl } from "../../src/server/services/ingestReadResolve";
import { applyIngestSync, type IngestSyncPayload } from "../../src/server/services/ingestSync";
import { buildWorkSearchText, normalizeSearchText } from "../../src/shared/searchText";
import { normalizeBvid } from "../../src/shared/bilibili";
import type { WorkCategory } from "../../src/shared/types";
import type { BackfillManifest, BackfillStreamSpec, UkammnadsLive } from "./types";
import type { WorkOverride, WorkResolution } from "./resolve-works";

interface Options { dir?: string; dbPath?: string; dryRun?: boolean; apply?: boolean; publishMatched?: boolean; withCredits?: boolean; idempotencyPrefix?: string }
interface RemoteOptions extends Options { baseUrl: string; token: string; cookie?: string; skipContext?: boolean }
type ExistingWork = { id: string; title: string; category: string; externalRef: string | null };
type Resolved = { key: string; title: string; category: WorkCategory; status: WorkResolution["work"]["status"]; aliases: string[]; externalRef: string | null; totalEpisodes: number | null; coverUrl: string | null; posterUrl: string | null; resolution: WorkResolution };
const key = (category: string, title: string) => `${category}:${title}`;
const norm = (title: string) => normalizeSearchText([title]);
const dry = (o: Options) => o.apply === true ? false : o.dryRun !== false;
const chunks = <T>(items: T[], n: number) => Array.from({ length: Math.ceil(items.length / n) }, (_, i) => items.slice(i * n, (i + 1) * n));
async function optional<T>(path: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback; throw e; }
}
async function input(dir: string) {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as BackfillManifest;
  const defaults: WorkResolution[] = manifest.works.map(work => ({ workKey: key(work.category, work.title), work, match: null, reason: null, candidates: [] }));
  const resolutions = await optional(join(dir, "work-resolutions.json"), defaults);
  const overrides = await optional<Record<string, WorkOverride>>(join(dir, "work-overrides.json"), {});
  const resolved: Resolved[] = resolutions.map(r => {
    const override = overrides[r.workKey] ?? overrides[r.work.title] ?? {};
    const w = { ...r.work, ...override };
    const m = r.match;
    return { key: r.workKey, title: w.title, category: w.category, status: w.status,
      aliases: [...new Set([...(r.work.aliases ?? []), ...(override.aliases ?? []), ...(m?.aliases ?? [])])],
      externalRef: w.externalRef ?? m?.externalRef ?? null,
      totalEpisodes: w.category === "game" ? null : w.totalEpisodes ?? m?.totalEpisodes ?? null,
      coverUrl: normalizeIngestCoverUrl(w.coverUrl ?? m?.coverUrl), posterUrl: normalizeIngestCoverUrl(w.posterUrl ?? m?.posterUrl), resolution: r };
  });
  const channel = await optional<{ lives?: UkammnadsLive[] } | null>(join(dir, "cache", "ukamnads-channel.json"), null);
  return { manifest, resolved, lives: channel?.lives ?? [] };
}
function findWork(w: Resolved, rows: ExistingWork[]) {
  return (w.externalRef ? rows.find(r => r.externalRef === w.externalRef) : undefined)
    ?? rows.find(r => r.category === w.category && norm(r.title) === norm(w.title));
}
function eligible(s: BackfillStreamSpec, manifest: BackfillManifest, ids: Map<string, string>) {
  return s.videos.length > 0 && !manifest.anomalies.some(a => a.streamId === s.id && (a.type === "missing_bvid" || a.type === "invalid_bvid"))
    && s.videos.every(v => v.works.every(w => ids.has(key(w.category, w.title))));
}
function batches(manifest: BackfillManifest, ids: Map<string, string>, resolved: Resolved[], prefix: string): IngestSyncPayload[] {
  const categoryByKey = new Map(resolved.map(w => [w.key, w.category]));
  return chunks(manifest.streams, 150).map((items, i) => ({
    idempotencyKey: `${prefix}:sync:${i}`, jobType: "backfill", summary: { status: "succeeded" }, clips: [],
    streams: items.map(s => {
      const date = new Date(s.startDate);
      const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
      const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
      const links = new Map<string, { workId: string; episodeEnd: number | null; progressNote: string | null }>();
      for (const video of s.videos) for (const ref of video.works) {
        const k = key(ref.category, ref.title), id = ids.get(k);
        if (!id) throw new Error(`Unresolved work: ${k}`);
        const old = links.get(id);
        const notes = [...new Set([old?.progressNote, ref.progressNote].filter((n): n is string => !!n))];
        links.set(id, { workId: id, episodeEnd: categoryByKey.get(k) === "game" ? null : Math.max(old?.episodeEnd ?? 0, ref.episodeEnd ?? 0) || null, progressNote: notes.join("；") || null });
      }
      return { externalLiveId: s.id, streamDate: dateParts, startTime: time, durationSec: Math.round((s.stopDate - s.startDate) / 1000), title: s.title, quickTags: s.quickTags,
        works: [...links.values()], videos: s.videos.map(v => ({ bvid: v.bvid, title: v.title, uploaderUid: v.uploaderUid, uploaderName: v.uploaderName || "未知", coverUrl: v.coverUrl, partIndex: v.partIndex ?? null, partLabel: (v as typeof v & { partLabel?: string }).partLabel, pages: v.pages.map(p => ({ page: p.page, part: p.part, durationSec: p.duration })),
          workAnchors: Object.fromEntries(v.works.map(w => [ids.get(key(w.category, w.title))!, w.anchor])) })) };
    }),
  }));
}
function broken(manifest: BackfillManifest) {
  return [...new Set([...manifest.streams.flatMap(s => s.videos.filter(v => v.availability === "broken" || (v as typeof v & { broken?: boolean }).broken).map(v => v.bvid)),
    ...manifest.anomalies.filter(a => a.type === "broken_bvid").flatMap(a => (a.raw.match(/BV[0-9A-Za-z]{10}/g) ?? []))])];
}
const summary = (dryRun: boolean) => ({ dryRun, liveSessions: 0, worksCreated: 0, worksReused: 0, streamsCreated: 0, streamsUpdated: 0, streamsProtected: 0, streamsPublished: 0, videosInserted: 0, videosMarkedBroken: 0, trackedUpsInserted: 0, contributorsInserted: 0 });

export async function applyBackfillLocal(options: Options = {}) {
  const isDry = dry(options), path = options.dbPath ?? "data/midori.sqlite";
  const data = await input(options.dir ?? "data/backfill");
  const out = summary(isDry);
  const connection = isDry
    ? path !== ":memory:" && existsSync(path) ? (() => { const sqlite = new Database(path, { readonly: true }); return { db: createDb(sqlite), close: () => sqlite.close() }; })() : null
    : createSqliteConnection(path);
  try {
    if (!isDry) runMigrations(connection!.db);
    const db = connection?.db;
    async function rows<T>(query: () => Promise<T[]>): Promise<T[]> {
      if (!db) return [];
      try { return await query(); } catch (e) { if (isDry && (String(e).includes("no such table") || String((e as Error).cause).includes("no such table"))) return []; throw e; }
    }
    const existing = await rows(() => db!.select().from(works));
    const ids = new Map<string, string>();
    for (const w of data.resolved) {
      let match: ExistingWork | undefined = findWork(w, existing);
      if (match) out.worksReused++;
      else {
        const id = crypto.randomUUID();
        if (!isDry) {
          const now = new Date().toISOString();
          await db!.insert(works).values({ id, slug: await ensureUniqueSlug(db!, works, w.title), title: w.title, category: w.category, status: w.status, aliasesJson: JSON.stringify(w.aliases), externalRef: w.externalRef, totalEpisodes: w.totalEpisodes, currentEpisode: null, progressSummary: null, coverUrl: w.coverUrl, posterUrl: w.posterUrl, searchText: buildWorkSearchText(w), createdAt: now, updatedAt: now });
        }
        match = { id, ...w };
        existing.push(match as typeof existing[number]); out.worksCreated++;
      }
      ids.set(w.key, match.id);
    }
    const payloads = batches(data.manifest, ids, data.resolved, options.idempotencyPrefix ?? "opus-backfill-v1");
    const previousStreams = await rows(() => db!.select().from(streams));
    const previousVideos = await rows(() => db!.select().from(streamVideos));
    if (isDry) {
      const oldLives = await rows(() => db!.select().from(liveSessions));
      const blocked = await rows(() => db!.select().from(blocklist));
      out.liveSessions = data.lives.filter(l => !oldLives.some(old => old.liveId === l.liveId)).length;
      const prepared = payloads.flatMap(p => p.streams);
      for (const s of data.manifest.streams) {
        const old = previousStreams.find(x => x.externalLiveId === s.id);
        const planned = prepared.find(p => p.externalLiveId === s.id)!;
        if (!old) out.streamsCreated++;
        else if (old.status !== "draft") out.streamsProtected++;
        else if (old.title !== planned.title || old.streamDate !== planned.streamDate || old.startTime !== planned.startTime || old.durationSec !== planned.durationSec || (planned.quickTags.length > 0 && old.quickTagsJson !== JSON.stringify(planned.quickTags))) out.streamsUpdated++;
        const seen = new Set<string>();
        out.videosInserted += s.videos.filter(v => {
          const bvid = normalizeBvid(v.bvid);
          if (!bvid || seen.has(bvid) || blocked.some(x => (x.targetType === "bvid" && x.targetValue === bvid) || (x.targetType === "uid" && x.targetValue === v.uploaderUid))) return false;
          seen.add(bvid);
          return !old || !previousVideos.some(p => p.streamId === old.id && p.bvid === bvid);
        }).length;
        if (options.publishMatched && (!old || old.status === "draft") && eligible(s, data.manifest, ids)) out.streamsPublished++;
      }
      out.videosMarkedBroken = broken(data.manifest).length;
    } else {
      out.liveSessions = (await upsertLiveSessions(db!, data.lives)).imported;
      for (const payload of payloads) {
        const result = await applyIngestSync(db!, payload);
        out.streamsCreated += result.stats.streamsCreated; out.streamsUpdated += result.stats.streamsUpdated;
        out.streamsProtected += result.stats.streamsProtected; out.videosInserted += result.stats.videosInserted;
      }
      const bvids = broken(data.manifest);
      if (bvids.length) out.videosMarkedBroken = (await applyAvailabilityUpdates(db!, { idempotencyKey: `${options.idempotencyPrefix ?? "opus-backfill-v1"}:availability`, updates: bvids.map(bvid => ({ kind: "video", bvid, availability: "broken", checkedAt: new Date().toISOString() })) })).updatedVideos;
      if (options.publishMatched) for (const s of data.manifest.streams.filter(s => eligible(s, data.manifest, ids))) {
        const updated = await db!.update(streams).set({ status: "published", updatedAt: new Date().toISOString() }).where(and(eq(streams.externalLiveId, s.id), eq(streams.status, "draft"))).returning({ id: streams.id });
        out.streamsPublished += updated.length;
      }
    }
    if (options.withCredits) {
      const ups = await rows(() => db!.select().from(trackedUps)), people = await rows(() => db!.select().from(contributors)), blocked = await rows(() => db!.select().from(blocklist));
      for (const u of data.manifest.trackedUps) {
        if (ups.some(x => x.uid === u.uid) || blocked.some(x => x.targetType === "uid" && x.targetValue === u.uid)) continue;
        if (!isDry) { const now = new Date().toISOString(); await db!.insert(trackedUps).values({ ...u, rolesJson: JSON.stringify(["archiver"]), isActive: 1, showInThanks: 1, createdAt: now, updatedAt: now }).onConflictDoNothing(); }
        out.trackedUpsInserted++; ups.push({ uid: u.uid } as typeof ups[number]);
      }
      for (const u of data.manifest.contributors) {
        if (people.some(x => x.uid === u.uid)) continue;
        if (!isDry) { const now = new Date().toISOString(); await db!.insert(contributors).values({ id: crypto.randomUUID(), ...u, role: "专栏整理", createdAt: now, updatedAt: now }).onConflictDoNothing(); }
        out.contributorsInserted++; people.push({ uid: u.uid } as typeof people[number]);
      }
    }
    return out;
  } finally { connection?.close(); }
}

export async function pushBackfillRemote(options: RemoteOptions) {
  if (!options.baseUrl || !options.token) throw new Error("Remote mode requires --base-url and --token (or LIVE_INGEST_TOKEN)");
  if (!dry(options) && (options.publishMatched || options.withCredits) && !options.cookie) throw new Error("--cookie is required for --publish-matched and --with-credits in remote mode");
  const data = await input(options.dir ?? "data/backfill"), out = summary(dry(options));
  const request = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const response = await fetch(new URL(path, options.baseUrl), { method, headers: { Authorization: `Bearer ${options.token}`, ...(options.cookie ? { Cookie: options.cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return await response.json() as T;
  };
  if (out.dryRun) {
    out.worksCreated = data.resolved.length; out.streamsCreated = data.manifest.streams.length;
    out.videosInserted = data.manifest.streams.reduce((n, s) => n + s.videos.length, 0); out.videosMarkedBroken = broken(data.manifest).length;
    out.liveSessions = data.lives.length;
    const ids = new Map(data.resolved.map(w => [w.key, w.key]));
    batches(data.manifest, ids, data.resolved, options.idempotencyPrefix ?? "opus-backfill-v1");
    if (options.publishMatched) out.streamsPublished = data.manifest.streams.filter(s => eligible(s, data.manifest, ids)).length;
    if (options.withCredits) { out.trackedUpsInserted = data.manifest.trackedUps.length; out.contributorsInserted = data.manifest.contributors.length; }
    return out;
  }
  const context = await request<{ works: ExistingWork[]; blocklist: { uids: string[] } }>("/api/ingest/context?recentDays=365");
  const ids = new Map<string, string>(), missing: Resolved[] = [];
  for (const w of data.resolved) { const found = findWork(w, context.works); if (found) { ids.set(w.key, found.id); out.worksReused++; } else missing.push(w); }
  if (options.cookie) {
    for (const group of chunks(missing, 30)) {
      const items = group.map(({ title, category, status, aliases, externalRef, totalEpisodes, coverUrl, posterUrl }) => ({ title, category, status, aliases, externalRef, totalEpisodes, coverUrl, posterUrl }));
      const result = await request<{ created: ExistingWork[]; existing: ExistingWork[] }>("/api/admin/works/batch", "POST", { items });
      out.worksCreated += result.created.length; out.worksReused += result.existing.length;
      for (const w of group) { const found = findWork(w, [...result.created, ...result.existing]); if (found) ids.set(w.key, found.id); }
    }
  } else {
    const custom = missing.filter(w => !w.externalRef);
    if (custom.length) throw new Error(`--cookie required for unresolved works: ${custom.map(w => w.key).join(", ")}`);
    for (const group of chunks(missing, 30)) {
      const candidates = group.map(w => ({ queryTitle: w.resolution.match?.title ?? w.title, category: w.category, seasonHint: w.resolution.work.seasonHint, autoCreate: true }));
      const result = await request<{ resolved: Array<ExistingWork & { queryTitle: string; workId: string; created: boolean }> }>("/api/ingest/works/resolve", "POST", { candidates });
      for (const w of group) {
        const found = result.resolved.find(r => r.queryTitle === (w.resolution.match?.title ?? w.title) && r.externalRef === w.externalRef);
        if (found) { ids.set(w.key, found.workId); if (found.created) out.worksCreated++; else out.worksReused++; }
      }
    }
  }
  const unresolved = data.resolved.filter(w => !ids.has(w.key));
  if (unresolved.length) throw new Error(`Unresolved works; --cookie required for exact creation: ${unresolved.map(w => w.key).join(", ")}`);
  if (options.cookie) for (const group of chunks(data.lives, 1000)) {
    const result = await request<{ imported: number }>("/api/admin/live-sessions/import", "POST", { lives: group }); out.liveSessions += result.imported ?? 0;
  }
  for (const payload of batches(data.manifest, ids, data.resolved, options.idempotencyPrefix ?? "opus-backfill-v1")) {
    const { stats } = await request<{ stats: { streamsCreated: number; streamsUpdated: number; streamsProtected: number; videosInserted: number } }>("/api/ingest/sync", "POST", payload);
    out.streamsCreated += stats.streamsCreated; out.streamsUpdated += stats.streamsUpdated; out.streamsProtected += stats.streamsProtected; out.videosInserted += stats.videosInserted;
  }
  const bvids = broken(data.manifest);
  for (const [index, group] of chunks(bvids, 500).entries()) { const result = await request<{ updatedVideos: number }>("/api/ingest/availability", "POST", { idempotencyKey: `${options.idempotencyPrefix ?? "opus-backfill-v1"}:availability:${index}`, updates: group.map(bvid => ({ kind: "video", bvid, availability: "broken", checkedAt: new Date().toISOString() })) }); out.videosMarkedBroken += result.updatedVideos; }
  if (options.publishMatched && options.cookie) {
    const result = await request<{ items: Array<{ id: string; externalLiveId: string | null }> }>("/api/admin/streams?status=draft");
    for (const s of data.manifest.streams.filter(s => eligible(s, data.manifest, ids))) {
      const row = result.items.find(x => x.externalLiveId === s.id);
      if (row) { await request(`/api/admin/streams/${encodeURIComponent(row.id)}`, "PATCH", { status: "published" }); out.streamsPublished++; }
    }
  }
  if (options.withCredits && options.cookie) {
    const ups = await request<{ items: Array<{ uid: string }> }>("/api/admin/tracked-ups");
    const people = await request<{ items: Array<{ uid: string | null }> }>("/api/admin/contributors");
    const blocked = new Set(context.blocklist.uids);
    for (const person of data.manifest.trackedUps) if (!blocked.has(person.uid) && !ups.items.some(x => x.uid === person.uid)) {
      await request("/api/admin/tracked-ups", "POST", { ...person, roles: ["archiver"], isActive: true, showInThanks: true }); ups.items.push(person); out.trackedUpsInserted++;
    }
    for (const person of data.manifest.contributors) if (!blocked.has(person.uid) && !people.items.some(x => x.uid === person.uid)) {
      await request("/api/admin/contributors", "POST", { ...person, role: "专栏整理" }); people.items.push(person); out.contributorsInserted++;
    }
  }
  return out;
}
