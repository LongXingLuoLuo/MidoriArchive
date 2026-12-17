import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { getSiteProfileConfig } from "./systemSettings";
import { normalizeBvid } from "../../shared/bilibili";
import { stripBilibiliImageParams } from "../../shared/bilibiliImage";
import { buildWorkSearchText } from "../../shared/searchText";
import { getWorkDomain, type WorkCategory, type WorkLookupCandidate } from "../../shared/types";
import type { DbClient } from "../db";
import { blocklist, clips, ingestJobs, streams, streamVideos, streamWorks, trackedUps, works } from "../db/schema";
import { attachWorkStats, ensureUniqueSlug, isUniqueConstraintError, parseTrackedUpRoles } from "./admin";
import { getClipFilterConfig, getStreamQuickTags, getWorkLookupConfig, resolveEffectiveClipFilterConfig } from "./siteSettings";
import { lookupExternalWorks } from "./workLookup";

export function isValidAiDraftObject(draft: unknown): boolean {
  if (draft === null || typeof draft !== "object" || Array.isArray(draft) ||
    (Object.getPrototypeOf(draft) !== Object.prototype && Object.getPrototypeOf(draft) !== null)) return false;
  const value = draft as Record<string, unknown>;
  return (typeof value.summary === "string" && value.summary.trim().length > 0) ||
    (Array.isArray(value.autoCreatedWorkIds) && value.autoCreatedWorkIds.length > 0) ||
    (Array.isArray(value.unresolvedNewWorks) && value.unresolvedNewWorks.length > 0);
}

export function hasValidAiDraft(rawJson: string | null | undefined): boolean {
  if (!rawJson) return false;
  try { return isValidAiDraftObject(JSON.parse(rawJson)); } catch { return false; }
}

export function normalizeIngestCoverUrl(raw: string | null | undefined): string | null {
  const url = raw?.trim().replace(/^http:\/\//i, "https://");
  return url ? stripBilibiliImageParams(url) || null : null;
}

async function getBlocked(db: DbClient) {
  const rows = await db.select().from(blocklist);
  const uids = rows.filter(row => row.targetType === "uid").map(row => row.targetValue);
  const bvids = rows.filter(row => row.targetType === "bvid").map(row => row.targetValue);
  return { uids, bvids, blockedUids: new Set(uids), blockedBvids: new Set(bvids) };
}

export async function getIngestContext(db: DbClient, options: { recentDays: number; nowMs?: number }) {
  const { config: profile } = getSiteProfileConfig(db);
  const cutoffDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date((options.nowMs ?? Date.now()) - options.recentDays * 86_400_000));
  const { uids, bvids, blockedUids } = await getBlocked(db);
  const ups = (await db.select().from(trackedUps))
    .filter(row => row.isActive === 1 && !blockedUids.has(row.uid))
    .map(row => ({ uid: row.uid, name: row.name, roles: parseTrackedUpRoles(row.rolesJson) }))
    .filter(row => row.roles.length > 0);
  const workSummaries = (await attachWorkStats(db, await db.select().from(works))).map(({ id, title, aliases, category, isCommentary, status, currentEpisode, totalEpisodes, externalRef, activeVideoStreamCount }) =>
    ({ id, title, aliases, category, isCommentary, status, currentEpisode, totalEpisodes, externalRef, activeVideoStreamCount }));
  const recentCondition = and(gte(streams.streamDate, cutoffDate), isNotNull(streams.externalLiveId), or(eq(streams.status, "draft"), eq(streams.status, "published")));
  const recent = await db.select().from(streams).where(recentCondition)
    .orderBy(desc(streams.streamDate), desc(streams.startTime));
  const links = await db.select({ streamId: streamWorks.streamId, workId: streamWorks.workId }).from(streamWorks)
    .innerJoin(streams, eq(streamWorks.streamId, streams.id)).where(recentCondition).orderBy(asc(streamWorks.sortOrder), asc(streamWorks.createdAt));
  const videos = await db.select({ streamId: streamVideos.streamId, bvid: streamVideos.bvid, availability: streamVideos.availability }).from(streamVideos)
    .innerJoin(streams, eq(streamVideos.streamId, streams.id)).where(recentCondition);
  const workIdsByStream = new Map<string, string[]>();
  for (const link of links) {
    const ids = workIdsByStream.get(link.streamId) ?? [];
    ids.push(link.workId);
    workIdsByStream.set(link.streamId, ids);
  }
  const videoBvidsByStream = new Map<string, string[]>();
  const activeVideoCountByStream = new Map<string, number>();
  for (const video of videos) {
    const bvids = videoBvidsByStream.get(video.streamId) ?? [];
    bvids.push(video.bvid);
    videoBvidsByStream.set(video.streamId, bvids);
    if (video.availability === "active") {
      activeVideoCountByStream.set(video.streamId, (activeVideoCountByStream.get(video.streamId) ?? 0) + 1);
    }
  }
  const recentStreams = recent.map(row => ({
    id: row.id, externalLiveId: row.externalLiveId!, streamDate: row.streamDate, startTime: row.startTime ?? "00:00",
    durationSec: row.durationSec ?? 0, title: row.title, status: row.status as "draft" | "published",
    autoPublished: Boolean(row.autoPublished),
    hasAiDraft: hasValidAiDraft(row.aiDraftJson),
    aiDraftJson: row.aiDraftJson,
    workIds: workIdsByStream.get(row.id) ?? [],
    videoBvids: videoBvidsByStream.get(row.id) ?? [],
    activeVideoCount: activeVideoCountByStream.get(row.id) ?? 0,
  }));
  const clipRows = await db.select().from(clips);
  const existingVideos = await db.selectDistinct({ bvid: streamVideos.bvid }).from(streamVideos);
  const clipperHistoryCounts: Record<string, number> = {};
  for (const row of clipRows) if (row.availability === "active" && row.uploaderUid && !blockedUids.has(row.uploaderUid))
    clipperHistoryCounts[row.uploaderUid] = (clipperHistoryCounts[row.uploaderUid] ?? 0) + 1;
  return {
    streamer: { uid: profile.streamerUid, roomId: profile.streamerRoomId, name: profile.streamerName },
    trackedUps: ups, blocklist: { uids, bvids }, works: workSummaries, recentStreams,
    existingVideoBvids: existingVideos.map(row => row.bvid),
    existingClipBvids: clipRows.map(row => row.bvid), clipperHistoryCounts,
    settings: { streamQuickTags: (await getStreamQuickTags(db)).config, clipFilterConfig: resolveEffectiveClipFilterConfig((await getClipFilterConfig(db)).config) },
  };
}

type CandidateInput = { queryTitle: string; category: WorkCategory; seasonHint?: string | null };
const normalizeTitle = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]/gu, "");

export function selectHighConfidenceWorkCandidate(items: WorkLookupCandidate[], input: CandidateInput) {
  const domainItems = items.filter(item => item.externalRef?.trim() && getWorkDomain(item.category) === getWorkDomain(input.category));
  const qBase = normalizeTitle(input.queryTitle);
  const qWithSeason = input.seasonHint?.trim() ? normalizeTitle(`${input.queryTitle} ${input.seasonHint.trim()}`) : "";
  const scored = domainItems.map(item => {
    const names = [item.title, item.originalTitle ?? "", ...item.aliases].map(normalizeTitle).filter(Boolean);
    const similar = (n: string, q: string) => Math.min(n.length, q.length) / Math.max(n.length, q.length) >= 0.6;
    let tier = 0;
    if (qWithSeason && names.some(n => n === qWithSeason)) tier = 4;
    else if (qBase && names.some(n => n === qBase)) tier = 3;
    else if (qWithSeason && qWithSeason.length >= 4 && names.some(n => (n.startsWith(qWithSeason) || qWithSeason.startsWith(n) || n.includes(qWithSeason)) && similar(n, qWithSeason))) tier = 2;
    else if (!qWithSeason && qBase.length >= 4 && names.some(n => (n.startsWith(qBase) || qBase.startsWith(n)) && similar(n, qBase))) tier = 2;
    return { item, tier };
  });
  const topTier = Math.max(0, ...scored.map(row => row.tier));
  if (!topTier) return { match: null, reason: domainItems.length ? "low_confidence" : "no_external_match", topCandidates: domainItems.slice(0, 5) };
  const winners = scored.filter(row => row.tier === topTier);
  if (new Set(winners.map(row => normalizeTitle(row.item.title))).size > 1)
    return { match: null, reason: "ambiguous", topCandidates: winners.slice(0, 5).map(row => row.item) };
  return { match: winners[0].item, reason: null, topCandidates: domainItems.slice(0, 5) };
}

export async function resolveIngestWorks(db: DbClient, input: { candidates: Array<CandidateInput & { autoCreate?: boolean; isCommentary?: boolean }>; tmdbToken?: string | null; igdbClientId?: string | null; igdbClientSecret?: string | null; steamGridDbApiKey?: string | null }) {
  const config = (await getWorkLookupConfig(db)).config;
  const resolved: Array<{ queryTitle: string; workId: string; created: boolean; title: string; category: WorkCategory; isCommentary: boolean; externalRef: string }> = [];
  const unresolved: Array<{ queryTitle: string; reason: string; topCandidates: WorkLookupCandidate[] }> = [];
  for (const candidate of input.candidates) {
    const hint = candidate.seasonHint?.trim();
    const trimmedQuery = candidate.queryTitle.trim();
    const lookup = async (query: string) => selectHighConfidenceWorkCandidate((await lookupExternalWorks({ query, category: candidate.category, tmdbToken: input.tmdbToken, igdbClientId: input.igdbClientId, igdbClientSecret: input.igdbClientSecret, steamGridDbApiKey: input.steamGridDbApiKey, config })).items, { ...candidate, queryTitle: trimmedQuery });
    let selection = await lookup(hint && !trimmedQuery.includes(hint) ? `${trimmedQuery} ${hint}` : trimmedQuery);
    if (!selection.match && hint && !trimmedQuery.includes(hint)) selection = await lookup(trimmedQuery);
    const match = selection.match;
    if (!match) { unresolved.push({ queryTitle: candidate.queryTitle, reason: selection.reason ?? "no_external_match", topCandidates: selection.topCandidates }); continue; }
    const findExisting = async () => (await db.select().from(works).where(inArray(works.externalRef, [match.externalRef, ...(match.alternateRefs ?? [])])))[0];
    const addExisting = (existing: typeof works.$inferSelect) => resolved.push({
      queryTitle: candidate.queryTitle, workId: existing.id, created: false, title: existing.title,
      category: existing.category as WorkCategory, isCommentary: existing.category !== "game" && existing.isCommentary === 1,
      externalRef: existing.externalRef!,
    });
    const existing = await findExisting();
    if (existing) { addExisting(existing); continue; }
    if (candidate.autoCreate === false) {
      unresolved.push({ queryTitle: candidate.queryTitle, reason: "auto_create_disabled", topCandidates: [match, ...selection.topCandidates.filter(c => c.externalRef !== match.externalRef)].slice(0, 5) });
      continue;
    }
    const category: WorkCategory = match.category === "other" && candidate.category !== "game" ? candidate.category : match.category;
    const isCommentary = category !== "game" && candidate.isCommentary === true;
    const aliases = [...new Set([...match.aliases, ...(match.originalTitle ? [match.originalTitle] : [])].filter(alias => alias.trim() && alias !== match.title))];
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await db.insert(works).values({ id, slug: await ensureUniqueSlug(db, works, match.title), title: match.title, category, status: "in_progress",
        isCommentary: Number(isCommentary),
        currentEpisode: null, totalEpisodes: category === "game" ? null : match.totalEpisodes ?? null, progressSummary: null,
        externalRef: match.externalRef, aliasesJson: JSON.stringify(aliases), coverUrl: normalizeIngestCoverUrl(match.coverUrl),
        posterUrl: normalizeIngestCoverUrl(match.posterUrl), searchText: buildWorkSearchText({ title: match.title, aliases }), createdAt: now, updatedAt: now });
    } catch (err) {
      if (isUniqueConstraintError(err)) { const raced = await findExisting(); if (raced) { addExisting(raced); continue; } }
      throw err;
    }
    resolved.push({ queryTitle: candidate.queryTitle, workId: id, created: true, title: match.title, category, isCommentary, externalRef: match.externalRef });
  }
  return { resolved, unresolved };
}

export async function getAvailabilityTargets(db: DbClient, options: { limit: number }) {
  const { blockedUids, blockedBvids } = await getBlocked(db);
  const videos = (await db.select().from(streamVideos)).map(row => ({ ...row, kind: "video" as const }));
  const clipRows = (await db.select().from(clips)).map(row => ({ ...row, kind: "clip" as const }));
  const seen = new Set<string>();
  const items = [...videos, ...clipRows].filter(row => !blockedBvids.has(row.bvid) && !(row.uploaderUid && blockedUids.has(row.uploaderUid)))
    .sort((a, b) => Number(a.lastCheckedAt !== null) - Number(b.lastCheckedAt !== null) ||
      (a.lastCheckedAt ?? "").localeCompare(b.lastCheckedAt ?? "") || a.createdAt.localeCompare(b.createdAt) || a.bvid.localeCompare(b.bvid))
    .filter(row => { const key = `${row.kind}:${row.bvid}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .slice(0, options.limit).map(row => ({ kind: row.kind, bvid: row.bvid, currentAvailability: row.availability as "active" | "broken" }));
  return { items };
}

export async function applyAvailabilityUpdates(db: DbClient, input: { idempotencyKey: string; updates: Array<{ kind: "video" | "clip"; bvid: string; availability: "active" | "broken"; checkedAt: string }> }) {
  const now = new Date().toISOString();
  const validUpdates = input.updates.flatMap(update => {
    const bvid = normalizeBvid(update.bvid);
    const parsedMs = Date.parse(update.checkedAt);
    return bvid && Number.isFinite(parsedMs) ? [{ ...update, bvid, checkedAt: new Date(parsedMs).toISOString() }] : [];
  });
  const updatedVideos = validUpdates.filter(update => update.kind === "video").length;
  const updatedClips = validUpdates.filter(update => update.kind === "clip").length;
  const brokenCount = validUpdates.filter(update => update.availability === "broken").length;
  const activeCount = validUpdates.filter(update => update.availability === "active").length;
  const summaryJson = JSON.stringify({ totalUpdates: validUpdates.length, updatedVideos, updatedClips, brokenCount, activeCount });
  db.transaction((tx) => {
    tx.insert(ingestJobs).values({ id: crypto.randomUUID(), idempotencyKey: `availability:${input.idempotencyKey}`, jobType: "availability_check", status: "succeeded", summaryJson, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: ingestJobs.idempotencyKey, set: { jobType: "availability_check", status: "succeeded", summaryJson, updatedAt: now } }).run();
    for (const update of validUpdates) {
      if (update.kind === "video") {
        tx.update(streamVideos).set({ availability: update.availability, lastCheckedAt: update.checkedAt, updatedAt: now }).where(and(eq(streamVideos.bvid, update.bvid), or(isNull(streamVideos.lastCheckedAt), lte(streamVideos.lastCheckedAt, update.checkedAt)))).run();
      } else {
        tx.update(clips).set({ availability: update.availability, lastCheckedAt: update.checkedAt, updatedAt: now }).where(and(eq(clips.bvid, update.bvid), or(isNull(clips.lastCheckedAt), lte(clips.lastCheckedAt, update.checkedAt)))).run();
      }
    }
  });
  return { updatedVideos, updatedClips };
}
