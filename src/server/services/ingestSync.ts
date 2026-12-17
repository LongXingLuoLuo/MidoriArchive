import { and, eq, ne, or, isNull, lt, sql } from "drizzle-orm";
import { normalizeBvid } from "../../shared/bilibili";
import { stripBilibiliImageParams } from "../../shared/bilibiliImage";
import { buildStreamSearchText } from "../../shared/searchText";
import { parseTimelineText } from "../../shared/timelineParser";
import type { AdminUser, ChapterNotes, IngestJobStatus, VideoSourcePage, WorkAnchor } from "../../shared/types";
import type { DbClient } from "../db";
import { blocklist, clips, ingestJobs, streams, streamVideos, streamWorks, works } from "../db/schema";
import { rebuildStreamSearchText } from "./admin";
import { recordAdminAudit } from "./adminAudit";
import { getClipFilterConfig, resolveEffectiveClipFilterConfig } from "./siteSettings";

const SYSTEM_AUTO_PUBLISH_ACTOR: AdminUser = {
  uid: "system:archive-sync",
  name: "自动采集",
  avatarUrl: null,
  role: "owner",
  authMode: "system",
};

export type IngestChapterNotesInput =
  | { authorName: string; authorUid?: string | null; rawText: string }
  | { authorName: string; authorUid?: string | null; items: Array<{ page: number; startSec: number; title: string }> };
export interface IngestSyncVideoInput {
  bvid: string; title: string; uploaderUid?: string | null; uploaderName: string; coverUrl?: string | null;
  partIndex?: number | null; partLabel?: string | null; pages: VideoSourcePage[];
  workAnchors: Record<string, WorkAnchor>; chapterNotes?: IngestChapterNotesInput | null;
}
export interface IngestSyncStreamInput {
  externalLiveId: string; streamDate: string; startTime?: string | null; durationSec?: number | null;
  title: string; quickTags: string[];
  works: Array<{ workId: string; episodeEnd?: number | null; progressNote?: string | null; sortOrder?: number }>;
  videos: IngestSyncVideoInput[];
  aiDraft?: { summary?: string; autoCreatedWorkIds?: string[]; unresolvedNewWorks?: unknown[]; [key: string]: unknown } | null;
  autoPublish?: boolean;
  promoteDraftOnly?: boolean;
  autoPublishMeta?: { delayHours?: number };
}
export interface IngestSyncClipInput {
  bvid: string; workId?: string | null; streamId?: string | null; externalLiveId?: string | null;
  title: string; uploaderUid?: string | null; uploaderName: string; coverUrl?: string | null;
  durationSec?: number | null; pubDate?: string | null;
}
export interface IngestSyncPayload {
  idempotencyKey: string; jobType: string; streams: IngestSyncStreamInput[]; clips: IngestSyncClipInput[];
  summary: { status: IngestJobStatus; [key: string]: unknown };
}

function normalizeUid(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  return value && /^\d+$/.test(value) ? value : null;
}
function normalizeCoverUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  return value ? stripBilibiliImageParams(value.replace(/^http:\/\//i, "https://")) : null;
}
function isValidAiDraft(draft: unknown): boolean {
  if (!draft || typeof draft !== "object" || Array.isArray(draft) || Object.getPrototypeOf(draft) !== Object.prototype) return false;
  const value = draft as Record<string, unknown>;
  return (typeof value.summary === "string" && value.summary.trim().length > 0)
    || (Array.isArray(value.autoCreatedWorkIds) && value.autoCreatedWorkIds.length > 0)
    || (Array.isArray(value.unresolvedNewWorks) && value.unresolvedNewWorks.length > 0);
}
function resolveChapterNotes(input: IngestChapterNotesInput | null | undefined, blocked: Set<string>): ChapterNotes | null {
  if (!input) return null;
  const authorName = input.authorName?.trim();
  const authorUid = normalizeUid(input.authorUid);
  if (!authorName || (authorUid && blocked.has(authorUid))) return null;
  let items: ChapterNotes["items"];
  if ("items" in input && Array.isArray(input.items)) {
    items = input.items.filter(item => Number.isInteger(item.page) && item.page >= 1 && Number.isInteger(item.startSec)
      && item.startSec >= 0 && typeof item.title === "string" && !!item.title.trim());
    if (!items.length) return null;
  } else if ("rawText" in input && typeof input.rawText === "string") {
    items = parseTimelineText(input.rawText.slice(0, 16000)).items;
    if (items.length < 2) return null;
  } else return null;
  return { authorName, ...(authorUid ? { authorUid } : {}), items };
}
function parseJsonObject<T>(raw: string | null | undefined, fallback: T): T {
  try {
    const value: unknown = JSON.parse(raw ?? "");
    return value && typeof value === "object" && !Array.isArray(value) ? value as T : fallback;
  } catch { return fallback; }
}
const uploaderKey = (uid: string | null | undefined, name: string) => {
  const normalized = normalizeUid(uid);
  return normalized ? `uid:${normalized}` : `name:${name.trim()}`;
};

export async function applyIngestSync(db: DbClient, payload: IngestSyncPayload) {
  const now = new Date().toISOString();
  const stats = {
    streamsCreated: 0, streamsUpdated: 0, streamsProtected: 0, streamsAutoPublished: 0,
    videosInserted: 0, videosUpdated: 0, videosSkippedBlocked: 0,
    clipsInserted: 0, clipsMerged: 0, clipsSkippedBlocked: 0, clipsCapped: 0, clipsSkippedInvalid: 0,
  };
  const blocked = await db.select().from(blocklist);
  const blockedUids = new Set(blocked.filter(x => x.targetType === "uid").map(x => x.targetValue));
  const blockedBvids = new Set(blocked.filter(x => x.targetType === "bvid").map(x => x.targetValue));
  const allWorks = await db.select({ id: works.id, category: works.category, currentEpisode: works.currentEpisode }).from(works);
  const workById = new Map(allWorks.map(work => [work.id, work]));
  const config = resolveEffectiveClipFilterConfig((await getClipFilterConfig(db)).config);
  const streamIdByExternalLiveId = new Map<string, string>();

  for (const s of payload.streams) {
    let [existing] = await db.select().from(streams).where(eq(streams.externalLiveId, s.externalLiveId));
    const startTime = s.startTime?.trim() || null;
    const durationSec = s.durationSec ?? null;
    const validAiDraft = isValidAiDraft(s.aiDraft) ? s.aiDraft : null;
    let streamId = existing?.id ?? crypto.randomUUID();
    let isProtected = false;
    let streamMutated = false;
    if (!existing) {
      if (s.promoteDraftOnly) continue;
      const inserted = await db.insert(streams).values({
        id: streamId, externalLiveId: s.externalLiveId, streamDate: s.streamDate, startTime, durationSec,
        title: s.title, status: "draft", quickTagsJson: JSON.stringify(s.quickTags),
        aiDraftJson: validAiDraft ? JSON.stringify(validAiDraft) : null,
        searchText: buildStreamSearchText({ title: s.title, quickTags: s.quickTags }), createdAt: now, updatedAt: now,
      }).onConflictDoNothing({ target: streams.externalLiveId }).returning({ id: streams.id });
      if (inserted.length) { stats.streamsCreated++; streamMutated = true; }
      else {
        [existing] = await db.select().from(streams).where(eq(streams.externalLiveId, s.externalLiveId));
        if (!existing) throw new Error("Conflicting stream could not be resolved");
      }
    }
    if (existing) {
      streamId = existing.id;
      const mutable = existing.status === "draft" || (existing.status === "published" && existing.autoPublished === 1);
      if (!mutable) {
        isProtected = true;
        stats.streamsProtected++;
      } else if (!s.promoteDraftOnly) {
        const next = {
          title: s.title, streamDate: s.streamDate, startTime: startTime ?? existing.startTime,
          durationSec: durationSec ?? existing.durationSec,
          quickTagsJson: s.quickTags.length > 0 || validAiDraft ? JSON.stringify(s.quickTags) : existing.quickTagsJson,
          aiDraftJson: validAiDraft ? JSON.stringify(validAiDraft) : existing.aiDraftJson,
        };
        if (Object.entries(next).some(([key, value]) => existing[key as keyof typeof next] !== value)) {
          const updated = await db.update(streams).set({ ...next, updatedAt: now })
            .where(and(
              eq(streams.id, existing.id),
              or(eq(streams.status, "draft"), and(eq(streams.status, "published"), eq(streams.autoPublished, 1))),
            )).returning({ id: streams.id });
          if (updated.length) { stats.streamsUpdated++; streamMutated = true; }
          else { isProtected = true; stats.streamsProtected++; }
        }
      }
    }
    streamIdByExternalLiveId.set(s.externalLiveId, streamId);
    if (!isProtected && !s.promoteDraftOnly) {
      const links = await db.select().from(streamWorks).where(eq(streamWorks.streamId, streamId));
      const existingLinksByWorkId = new Map(links.map(link => [link.workId, link]));
      for (const link of s.works) {
        const work = workById.get(link.workId);
        if (!work) continue;
        const episodeEnd = work.category === "game" ? null : link.episodeEnd ?? null;
        const progressNote = link.progressNote?.trim() || null;
        const sortOrder = link.sortOrder ?? 0;
        const oldLink = existingLinksByWorkId.get(work.id);
        let returnedEpisode = episodeEnd;
        if (!oldLink || oldLink.episodeEnd !== episodeEnd || oldLink.progressNote !== progressNote || oldLink.sortOrder !== sortOrder) {
        const rows = await db.all<{ stream_id: string; episode_end: number | null }>(sql`
          INSERT INTO stream_works (stream_id, work_id, episode_end, progress_note, sort_order, created_at, updated_at)
          SELECT ${streamId}, w.id, CASE WHEN w.category = 'game' THEN NULL ELSE ${link.episodeEnd ?? null} END, ${progressNote}, ${sortOrder}, ${now}, ${now}
          FROM works w WHERE w.id = ${work.id} AND EXISTS (SELECT 1 FROM streams WHERE id = ${streamId} AND (status = 'draft' OR (status = 'published' AND auto_published = 1)))
          ON CONFLICT(stream_id, work_id) DO UPDATE SET
            episode_end = excluded.episode_end, progress_note = excluded.progress_note,
            sort_order = excluded.sort_order, updated_at = excluded.updated_at
          WHERE EXISTS (SELECT 1 FROM streams WHERE id = stream_works.stream_id AND (status = 'draft' OR (status = 'published' AND auto_published = 1)))
          RETURNING stream_id, episode_end
        `);
        if (!rows.length) {
          const [cur] = await db.select({ status: streams.status, autoPublished: streams.autoPublished }).from(streams).where(eq(streams.id, streamId));
          if (cur && cur.status !== "draft" && !(cur.status === "published" && cur.autoPublished === 1)) { isProtected = true; stats.streamsProtected++; break; }
          continue;
        }
        returnedEpisode = rows[0].episode_end;
        streamMutated = true;
        existingLinksByWorkId.set(work.id, { streamId, workId: work.id, episodeEnd: returnedEpisode, progressNote, sortOrder, createdAt: oldLink?.createdAt ?? now, updatedAt: now });
        }
        if (returnedEpisode != null && returnedEpisode > (work.currentEpisode ?? 0)) {
          const updated = await db.update(works).set({ currentEpisode: returnedEpisode, updatedAt: now })
            .where(and(eq(works.id, work.id), ne(works.category, "game"),
              or(isNull(works.currentEpisode), lt(works.currentEpisode, returnedEpisode)),
              sql`exists (select 1 from streams where id = ${streamId} and (status = 'draft' or (status = 'published' and auto_published = 1)))`))
            .returning({ id: works.id });
          if (updated.length) work.currentEpisode = returnedEpisode;
        }
      }
    }
    const existingVideos = await db.select().from(streamVideos).where(eq(streamVideos.streamId, streamId));
    const existingVideosByBvid = new Map(existingVideos.map(video => [video.bvid, video]));
    const incoming = s.videos.flatMap(video => {
      const bvid = normalizeBvid(video.bvid);
      if (!bvid) return [];
      const uploaderUid = normalizeUid(video.uploaderUid);
      if (blockedBvids.has(bvid) || (uploaderUid && blockedUids.has(uploaderUid))) {
        stats.videosSkippedBlocked++;
        return [];
      }
      return [{ video, bvid, uploaderUid }];
    });
    const groups = new Map<string, { bvids: Set<string>; multipart: boolean }>();
    const group = (key: string) => {
      let value = groups.get(key);
      if (!value) { value = { bvids: new Set(), multipart: false }; groups.set(key, value); }
      return value;
    };
    for (const video of existingVideos) {
      const g = group(uploaderKey(video.uploaderUid, video.uploaderName));
      g.bvids.add(video.bvid);
      if (video.partIndex != null) g.multipart = true;
    }
    for (const { video, bvid, uploaderUid } of incoming) {
      const g = group(uploaderKey(uploaderUid, video.uploaderName));
      g.bvids.add(bvid);
      if (video.partLabel?.trim() || (video.partIndex != null && video.partIndex > 1)) g.multipart = true;
    }
    const linkedWorkIds = isProtected
      ? new Set((await db.select({ workId: streamWorks.workId }).from(streamWorks).where(eq(streamWorks.streamId, streamId))).map(x => x.workId))
      : null;
    for (const { video, bvid, uploaderUid } of incoming) {
      const g = group(uploaderKey(uploaderUid, video.uploaderName));
      const multipart = g.multipart || g.bvids.size > 1;
      const partIndex = multipart ? video.partIndex ?? null : null;
      const partLabel = video.partLabel?.trim().slice(0, 40) || null;
      const chapterNotes = resolveChapterNotes(video.chapterNotes, blockedUids);
      const coverUrl = normalizeCoverUrl(video.coverUrl);
      const normalizeAnchor = (anchor: WorkAnchor): WorkAnchor => ({
        ...anchor,
        ...(anchor.startSec !== undefined && Number.isFinite(anchor.startSec) ? { startSec: Math.max(0, Math.round(anchor.startSec)) } : {}),
      });
      const cleanWorkAnchors = Object.fromEntries(
        Object.entries(video.workAnchors)
          .filter(([id]) => workById.has(id) && (!linkedWorkIds || linkedWorkIds.has(id)))
          .map(([id, anchor]) => [id, normalizeAnchor(anchor)]),
      );
      const previous = existingVideosByBvid.get(bvid);
      if (!previous) {
        const id = crypto.randomUUID();
        const authorUid = chapterNotes?.authorUid ?? null;
        const inserted = await db.all<{ id: string }>(sql`
          INSERT INTO stream_videos (id, stream_id, bvid, title, uploader_uid, uploader_name, cover_url,
            part_index, part_label, pages_json, work_anchors_json, chapter_notes_json, availability, last_checked_at, created_at, updated_at)
          SELECT ${id}, ${streamId}, ${bvid}, ${video.title}, ${uploaderUid}, ${video.uploaderName}, ${coverUrl},
            ${partIndex}, ${partLabel}, ${JSON.stringify(video.pages)}, ${JSON.stringify(cleanWorkAnchors)},
            CASE WHEN ${authorUid} IS NOT NULL AND EXISTS (SELECT 1 FROM blocklist WHERE target_type = 'uid' AND target_value = ${authorUid})
              THEN NULL ELSE ${chapterNotes ? JSON.stringify(chapterNotes) : null} END,
            'active', ${now}, ${now}, ${now}
          WHERE NOT EXISTS (SELECT 1 FROM blocklist WHERE (target_type = 'bvid' AND target_value = ${bvid})
            OR (${uploaderUid} IS NOT NULL AND target_type = 'uid' AND target_value = ${uploaderUid}))
          ON CONFLICT(stream_id, bvid) DO NOTHING RETURNING id
        `);
        if (inserted.length) {
          stats.videosInserted++;
          const [row] = await db.select().from(streamVideos).where(eq(streamVideos.id, id));
          if (row) existingVideosByBvid.set(bvid, row);
        } else {
          const [row] = await db.select().from(streamVideos).where(and(eq(streamVideos.streamId, streamId), eq(streamVideos.bvid, bvid)));
          if (row) existingVideosByBvid.set(bvid, row);
          else stats.videosSkippedBlocked++;
        }
      } else {
        const patch: Partial<typeof streamVideos.$inferInsert> = {};
        const anchors = parseJsonObject<Record<string, WorkAnchor>>(previous.workAnchorsJson, {});
        if (!isProtected && Object.keys(cleanWorkAnchors).length) {
          const next = JSON.stringify({ ...anchors, ...cleanWorkAnchors });
          if (next !== JSON.stringify(anchors)) patch.workAnchorsJson = next;
        }
        if (!isProtected) {
          if (!previous.coverUrl && coverUrl) patch.coverUrl = coverUrl;
          if ((!previous.pagesJson || previous.pagesJson === "[]") && video.pages.length) patch.pagesJson = JSON.stringify(video.pages);
          if (multipart && previous.partIndex == null && partIndex != null) patch.partIndex = partIndex;
          if (multipart && previous.partLabel == null && partLabel) patch.partLabel = partLabel;
        }
        let changed = false;
        let protectedPath = isProtected;
        if (!isProtected && Object.keys(patch).length) {
          const updated = await db.update(streamVideos).set({ ...patch, updatedAt: now }).where(and(
            eq(streamVideos.id, previous.id), eq(streamVideos.workAnchorsJson, previous.workAnchorsJson),
            sql`exists (select 1 from streams where id = ${streamId} and (status = 'draft' or (status = 'published' and auto_published = 1)))`,
          )).returning({ id: streamVideos.id });
          if (updated.length) { Object.assign(previous, patch); changed = true; }
          else protectedPath = true;
        }
        if (protectedPath) {
          const links = await db.select({ workId: streamWorks.workId }).from(streamWorks).where(eq(streamWorks.streamId, streamId));
          const ids = new Set(links.map(link => link.workId));
          const protectedAnchors = Object.fromEntries(
            Object.entries(video.workAnchors)
              .filter(([id]) => ids.has(id) && workById.has(id))
              .map(([id, anchor]) => [id, normalizeAnchor(anchor)]),
          );
          if (Object.keys(protectedAnchors).length) {
            const updated = await db.all<{ id: string }>(sql`
              UPDATE stream_videos SET work_anchors_json = ${JSON.stringify(protectedAnchors)}, updated_at = ${now}
              WHERE id = ${previous.id} AND (work_anchors_json IS NULL OR work_anchors_json = '' OR work_anchors_json = '{}')
              RETURNING id
            `);
            if (updated.length) { previous.workAnchorsJson = JSON.stringify(protectedAnchors); changed = true; }
          }
        }
        if (previous.chapterNotesJson == null && chapterNotes) {
          const authorUid = chapterNotes.authorUid ?? null;
          const updated = await db.all<{ id: string }>(sql`
            UPDATE stream_videos SET chapter_notes_json = ${JSON.stringify(chapterNotes)}, updated_at = ${now}
            WHERE id = ${previous.id} AND chapter_notes_json IS NULL
              AND (${authorUid} IS NULL OR NOT EXISTS (SELECT 1 FROM blocklist WHERE target_type = 'uid' AND target_value = ${authorUid}))
            RETURNING id
          `);
          if (updated.length) { previous.chapterNotesJson = JSON.stringify(chapterNotes); changed = true; }
        }
        if (changed) stats.videosUpdated++;
      }
    }
    if (streamMutated && !isProtected) await rebuildStreamSearchText(db, streamId);
    if (!isProtected && s.autoPublish) {
      const activeVideoCount = [...existingVideosByBvid.values()].filter(v => v.availability === "active").length;
      if (activeVideoCount > 0) {
        const promoted = await db.update(streams)
          .set({ status: "published", autoPublished: 1, updatedAt: now })
          .where(and(eq(streams.id, streamId), eq(streams.status, "draft")))
          .returning({ id: streams.id, title: streams.title, streamDate: streams.streamDate });
        if (promoted.length) {
          stats.streamsAutoPublished++;
          recordAdminAudit(db, {
            actor: SYSTEM_AUTO_PUBLISH_ACTOR,
            action: "stream.auto_publish",
            targetType: "stream",
            targetId: streamId,
            targetLabel: promoted[0].title.trim() || promoted[0].streamDate || streamId,
            detail: {
              externalLiveId: s.externalLiveId,
              streamDate: s.streamDate,
              activeVideoCount,
              ...(s.autoPublishMeta ?? {}),
            },
          });
        }
      }
    }
  }

  const allStreams = await db.select({ id: streams.id, externalLiveId: streams.externalLiveId }).from(streams);
  const validStreamIds = new Set(allStreams.map(stream => stream.id));
  for (const stream of allStreams) if (stream.externalLiveId) streamIdByExternalLiveId.set(stream.externalLiveId, stream.id);
  const existingClips = await db.select().from(clips);
  const existingClipByBvid = new Map(existingClips.map(clip => [clip.bvid, clip]));
  const activeCountByWork = new Map<string, number>();
  const activeCountByStream = new Map<string, number>();
  const increment = (map: Map<string, number>, id: string) => map.set(id, (map.get(id) ?? 0) + 1);
  for (const clip of existingClips) if (clip.availability === "active") {
    if (clip.workId) increment(activeCountByWork, clip.workId);
    if (clip.streamId) increment(activeCountByStream, clip.streamId);
  }
  for (const c of payload.clips) {
    const bvid = normalizeBvid(c.bvid);
    if (!bvid) { stats.clipsSkippedInvalid++; continue; }
    const uploaderUid = normalizeUid(c.uploaderUid);
    if (blockedBvids.has(bvid) || (uploaderUid && blockedUids.has(uploaderUid))) { stats.clipsSkippedBlocked++; continue; }
    const workId = c.workId && workById.has(c.workId) ? c.workId : null;
    const streamId = c.streamId && validStreamIds.has(c.streamId) ? c.streamId
      : c.externalLiveId ? streamIdByExternalLiveId.get(c.externalLiveId) ?? null : null;
    if (!workId && !streamId) { stats.clipsSkippedInvalid++; continue; }
    const coverUrl = normalizeCoverUrl(c.coverUrl);
    const durationSec = typeof c.durationSec === "number" && Number.isFinite(c.durationSec) && c.durationSec >= 0 ? Math.round(c.durationSec) : null;
    const pubDate = c.pubDate?.trim() || null;
    const previous = existingClipByBvid.get(bvid);
    const workCapped = !!workId && config.maxPerWork != null && (activeCountByWork.get(workId) ?? 0) >= config.maxPerWork;
    const streamCapped = !!streamId && config.maxPerStream != null && (activeCountByStream.get(streamId) ?? 0) >= config.maxPerStream;
    const workGuard = workId && config.maxPerWork != null
      ? sql`(SELECT COUNT(*) FROM clips WHERE work_id = ${workId} AND availability = 'active') < ${config.maxPerWork}` : sql`1`;
    const streamGuard = streamId && config.maxPerStream != null
      ? sql`(SELECT COUNT(*) FROM clips WHERE stream_id = ${streamId} AND availability = 'active') < ${config.maxPerStream}` : sql`1`;
    const blockGuard = sql`NOT EXISTS (SELECT 1 FROM blocklist WHERE (target_type = 'bvid' AND target_value = ${bvid})
      OR (${uploaderUid} IS NOT NULL AND target_type = 'uid' AND target_value = ${uploaderUid}))`;
    if (previous) {
      let changed = false;
      if (!previous.workId && workId) {
        const rows = await db.all<{ availability: string }>(sql`UPDATE clips SET work_id = ${workId}, updated_at = ${now}
          WHERE id = ${previous.id} AND work_id IS NULL AND (availability != 'active' OR ${workGuard}) AND ${blockGuard} RETURNING availability`);
        if (rows.length) { previous.workId = workId; if (rows[0].availability === "active") increment(activeCountByWork, workId); changed = true; }
      }
      if (!previous.streamId && streamId) {
        const rows = await db.all<{ availability: string }>(sql`UPDATE clips SET stream_id = ${streamId}, updated_at = ${now}
          WHERE id = ${previous.id} AND stream_id IS NULL AND (availability != 'active' OR ${streamGuard}) AND ${blockGuard} RETURNING availability`);
        if (rows.length) { previous.streamId = streamId; if (rows[0].availability === "active") increment(activeCountByStream, streamId); changed = true; }
      }
      if ((previous.coverUrl == null && coverUrl != null) || (previous.durationSec == null && durationSec != null) || (previous.pubDate == null && pubDate != null)) {
        const rows = await db.all<{ cover_url: string | null; duration_sec: number | null; pub_date: string | null }>(sql`
          UPDATE clips SET cover_url = COALESCE(cover_url, ${coverUrl}), duration_sec = COALESCE(duration_sec, ${durationSec}),
            pub_date = COALESCE(pub_date, ${pubDate}), updated_at = ${now}
          WHERE id = ${previous.id} AND ${blockGuard} AND ((cover_url IS NULL AND ${coverUrl} IS NOT NULL)
            OR (duration_sec IS NULL AND ${durationSec} IS NOT NULL) OR (pub_date IS NULL AND ${pubDate} IS NOT NULL))
          RETURNING cover_url, duration_sec, pub_date
        `);
        if (rows.length) { previous.coverUrl = rows[0].cover_url; previous.durationSec = rows[0].duration_sec; previous.pubDate = rows[0].pub_date; changed = true; }
      }
      if (changed) stats.clipsMerged++;
    } else {
      if (workCapped || streamCapped) { stats.clipsCapped++; continue; }
      const id = crypto.randomUUID();
      const archiveGuard = sql`NOT EXISTS (SELECT 1 FROM stream_videos WHERE bvid = ${bvid})`;
      const inserted = await db.all<{ id: string }>(sql`
        INSERT INTO clips (id, bvid, work_id, stream_id, title, uploader_uid, uploader_name, cover_url,
          duration_sec, pub_date, availability, last_checked_at, created_at, updated_at)
        SELECT ${id}, ${bvid}, ${workId}, ${streamId}, ${c.title.trim()}, ${uploaderUid}, ${c.uploaderName.trim()},
          ${coverUrl}, ${durationSec}, ${pubDate}, 'active', ${now}, ${now}, ${now}
        WHERE ${workGuard} AND ${streamGuard} AND ${blockGuard} AND ${archiveGuard}
        ON CONFLICT(bvid) DO NOTHING RETURNING id
      `);
      if (inserted.length) {
        stats.clipsInserted++;
        if (workId) increment(activeCountByWork, workId);
        if (streamId) increment(activeCountByStream, streamId);
        const [insertedClip] = await db.select().from(clips).where(eq(clips.id, id));
        if (insertedClip) existingClipByBvid.set(bvid, insertedClip);
      } else {
        const [conflict] = await db.select().from(clips).where(eq(clips.bvid, bvid));
        if (conflict) existingClipByBvid.set(bvid, conflict);
        else {
          const blockedNow = await db.all<{ blocked: number }>(sql`SELECT 1 AS blocked WHERE NOT ${blockGuard}`);
          if (blockedNow.length) stats.clipsSkippedBlocked++;
          else if ((await db.all(sql`SELECT 1 WHERE ${archiveGuard}`)).length) stats.clipsCapped++;
        }
      }
    }
  }
  const [existingJob] = await db.select().from(ingestJobs).where(eq(ingestJobs.idempotencyKey, payload.idempotencyKey));
  const anyMutation = stats.streamsCreated + stats.streamsUpdated + stats.videosInserted + stats.videosUpdated + stats.clipsInserted + stats.clipsMerged > 0;
  if (existingJob && existingJob.status === payload.summary.status && !anyMutation) {
    return { idempotencyKey: payload.idempotencyKey, jobId: existingJob.id, stats };
  }
  const newJobId = crypto.randomUUID();
  const summaryJson = JSON.stringify({ ...payload.summary, serverStats: stats });
  await db.insert(ingestJobs).values({
    id: newJobId, jobType: payload.jobType, idempotencyKey: payload.idempotencyKey,
    status: payload.summary.status, summaryJson, createdAt: now, updatedAt: now,
  }).onConflictDoUpdate({
    target: ingestJobs.idempotencyKey, set: { jobType: payload.jobType, status: payload.summary.status, summaryJson, updatedAt: now },
  });
  const [jobRow] = await db.select({ id: ingestJobs.id }).from(ingestJobs).where(eq(ingestJobs.idempotencyKey, payload.idempotencyKey));
  return { idempotencyKey: payload.idempotencyKey, jobId: jobRow?.id ?? newJobId, stats };
}
