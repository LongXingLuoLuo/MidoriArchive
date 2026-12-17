import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { normalizeBvid } from "../../shared/bilibili";
import { formatMissingPartsSummary, getVideoUploaderGroupKey, groupStreamVideos } from "../../shared/videoSources";
import { buildSlugBase, buildStreamSearchText } from "../../shared/searchText";
import { normalizeTrackedUpRoles } from "../../shared/types";
import type { BlocklistEntryDto, BlocklistTargetType, ChapterNotes, ClipDto, ContributorDto, IncompleteVideoScanResponse, StreamDetailDto, StreamSummaryDto, StreamVideoDto, TrackedUpDto, VideoSourcePriorityItem, WorkAnchor, WorkDto } from "../../shared/types";
import type { DbClient, DbTransaction } from "../db";
import { blocklist, clips, contributors, streams, streamVideos, streamWorks, trackedUps, works } from "../db/schema";
import type { AdminUser } from "../../shared/types";
import { recordAdminAudit } from "./adminAudit";
import { getSiteProfileConfig } from "./systemSettings";

function parse<T>(value: string | null, fallback: T): T {
  try { return value == null ? fallback : JSON.parse(value) as T; } catch { return fallback; }
}
function strings(value: string | null): string[] {
  const result = parse<unknown>(value, []);
  return Array.isArray(result) ? result.filter((x): x is string => typeof x === "string") : [];
}
export function toWorkDto(row: typeof works.$inferSelect): WorkDto {
  const { aliasesJson, searchText: _, ...rest } = row;
  return { ...rest, isCommentary: row.category !== "game" && row.isCommentary === 1, currentEpisode: row.category === "game" ? null : row.currentEpisode, totalEpisodes: row.category === "game" ? null : row.totalEpisodes, progressSummary: row.progressSummary ?? null, aliases: strings(aliasesJson), category: row.category as WorkDto["category"], status: row.status as WorkDto["status"], streamCount: 0, activeVideoStreamCount: 0 };
}
export async function attachWorkStats(db: DbClient, rows: (typeof works.$inferSelect)[]): Promise<WorkDto[]> {
  if (!rows.length) return [];
  const [links, videos, streamRows, activeClips, blockedRows] = await Promise.all([
    db.select({ workId: streamWorks.workId, streamId: streamWorks.streamId }).from(streamWorks),
    db.select({ streamId: streamVideos.streamId }).from(streamVideos).where(eq(streamVideos.availability, "active")),
    db.select({ id: streams.id, streamDate: streams.streamDate, status: streams.status }).from(streams),
    db.select({ workId: clips.workId, streamId: clips.streamId, bvid: clips.bvid, uploaderUid: clips.uploaderUid })
      .from(clips).where(eq(clips.availability, "active")),
    db.select().from(blocklist),
  ]);
  const active = new Set(videos.map(v => v.streamId));
  const streamsById = new Map(streamRows.map(stream => [stream.id, stream]));
  const items = new Map(rows.map(row => [row.id, {
    ...toWorkDto(row), firstStreamDate: null as string | null, latestStreamDate: null as string | null, clipCount: 0,
  }]));
  for (const link of links) {
    const item = items.get(link.workId);
    if (!item) continue;
    item.streamCount++;
    if (active.has(link.streamId)) item.activeVideoStreamCount++;
    const date = streamsById.get(link.streamId)?.streamDate;
    if (date !== undefined) {
      if (item.firstStreamDate === null || date < item.firstStreamDate) item.firstStreamDate = date;
      if (item.latestStreamDate === null || date > item.latestStreamDate) item.latestStreamDate = date;
    }
  }
  const blockedUids = new Set(blockedRows.filter(row => row.targetType === "uid").map(row => row.targetValue));
  const blockedBvids = new Set(blockedRows.filter(row => row.targetType === "bvid").map(row => row.targetValue));
  for (const clip of activeClips) {
    if (!clip.workId || (clip.streamId && streamsById.get(clip.streamId)?.status !== "published")) continue;
    if (blockedBvids.has(clip.bvid) || (clip.uploaderUid && blockedUids.has(clip.uploaderUid))) continue;
    const item = items.get(clip.workId);
    if (item) item.clipCount++;
  }
  return rows.map(row => items.get(row.id)!);
}
export async function getWorkDto(db: DbClient, id: string): Promise<WorkDto | null> {
  const [row] = await db.select().from(works).where(eq(works.id, id));
  return row ? (await attachWorkStats(db, [row]))[0] : null;
}
export async function ensureUniqueSlug(db: DbClient, table: typeof works, value: string, excludeId?: string): Promise<string> {
  const base = buildSlugBase([value], "work"); let slug = base;
  for (;;) {
    const [row] = await db.select({ id: table.id }).from(table).where(eq(table.slug, slug));
    if (!row || row.id === excludeId) return slug;
    slug = `${base}-${crypto.randomUUID().slice(0, 8)}`;
  }
}
export function isUniqueConstraintError(error: unknown): boolean {
  const seen = new Set<unknown>();
  while (error && !seen.has(error)) {
    seen.add(error);
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) return true;
    error = error instanceof Error ? error.cause : undefined;
  }
  return false;
}
export function parseTrackedUpRoles(rolesJson: string): TrackedUpDto["roles"] {
  const roles = parse<unknown>(rolesJson, []);
  return Array.isArray(roles) ? normalizeTrackedUpRoles(roles) : [];
}
export const toTrackedUpDto = ({ rolesJson, ...row }: typeof trackedUps.$inferSelect): TrackedUpDto =>
  ({ ...row, sourcePriority: row.sourcePriority ?? null, roles: parseTrackedUpRoles(rolesJson), isActive: !!row.isActive, showInThanks: !!row.showInThanks });
export const trackedUpPrioritySort = [sql`${trackedUps.sourcePriority} ASC NULLS LAST`, trackedUps.createdAt, trackedUps.uid];

export async function getVideoSourcePriorityOrder(db: DbClient): Promise<VideoSourcePriorityItem[]> {
  const { config: profile } = getSiteProfileConfig(db);
  const rows = await db.select({ uid: trackedUps.uid, name: trackedUps.name, rolesJson: trackedUps.rolesJson })
    .from(trackedUps)
    .leftJoin(blocklist, and(eq(blocklist.targetType, "uid"), eq(blocklist.targetValue, trackedUps.uid)))
    .where(sql`${blocklist.targetValue} IS NULL`)
    .orderBy(...trackedUpPrioritySort);
  return [
    { uid: profile.streamerUid, name: profile.streamerName },
    ...rows.filter(row => row.uid !== profile.streamerUid && parseTrackedUpRoles(row.rolesJson).includes("archiver"))
      .map(({ uid, name }) => ({ uid, name })),
  ];
}

export const toContributorDto = (row: typeof contributors.$inferSelect): ContributorDto => ({ ...row });
export const toBlocklistEntryDto = (row: typeof blocklist.$inferSelect): BlocklistEntryDto =>
  ({ ...row, targetName: row.targetName ?? null, targetType: row.targetType as BlocklistTargetType });
export const toStreamSummaryDto = (row: typeof streams.$inferSelect): StreamSummaryDto => ({
  id: row.id, streamDate: row.streamDate, startTime: row.startTime, durationSec: row.durationSec,
  title: row.title, quickTags: strings(row.quickTagsJson), externalLiveId: row.externalLiveId,
  status: row.status as StreamSummaryDto["status"], autoPublished: Boolean(row.autoPublished), createdAt: row.createdAt, updatedAt: row.updatedAt,
});
export function toStreamVideoDto(row: typeof streamVideos.$inferSelect): StreamVideoDto {
  const { pagesJson, workAnchorsJson, chapterNotesJson, ...rest } = row;
  const pages = parse<unknown>(pagesJson, []);
  return { ...rest, partIndex: row.partIndex ?? null, partLabel: row.partLabel ?? null, availability: row.availability as StreamVideoDto["availability"],
    sortOrder: row.sortOrder ?? null, isIncomplete: Boolean(row.isIncomplete), incompleteNote: row.incompleteNote ?? null,
    pages: Array.isArray(pages) ? pages : [], workAnchors: parse<Record<string, WorkAnchor>>(workAnchorsJson, {}),
    chapterNotes: parse<ChapterNotes | null>(chapterNotesJson, null) };
}
export async function getStreamDetail(db: DbClient, id: string): Promise<StreamDetailDto | null> {
  const [stream] = await db.select().from(streams).where(eq(streams.id, id));
  if (!stream) return null;
  const linked = await db.select({ link: streamWorks, work: works }).from(streamWorks).innerJoin(works, eq(streamWorks.workId, works.id))
    .where(eq(streamWorks.streamId, id)).orderBy(streamWorks.sortOrder, streamWorks.createdAt);
  const workDtos = await attachWorkStats(db, linked.map(x => x.work));
  const videoRows = await db.select().from(streamVideos).where(eq(streamVideos.streamId, id));
  const clipRows = await db.select().from(clips).where(eq(clips.streamId, id));
  const priorityOrder = await getVideoSourcePriorityOrder(db);
  const priority = (a: string, b: string) => Number(a !== "active") - Number(b !== "active");
  return { ...toStreamSummaryDto(stream), aiDraftJson: stream.aiDraftJson,
    works: linked.map(({ link, work }, i) => ({ ...link, episodeEnd: work.category === "game" ? null : link.episodeEnd, work: workDtos[i] })),
    videoSourcePriority: priorityOrder,
    videos: groupStreamVideos(videoRows.map(toStreamVideoDto), { priorityOrder }).flatMap(group => group.videos),
    clips: clipRows.map(row => ({ ...row, availability: row.availability as ClipDto["availability"] }))
      .sort((a, b) => priority(a.availability, b.availability) || (b.pubDate ?? "").localeCompare(a.pubDate ?? "")) };
}
export async function listStreamDetails(db: DbClient, rows: (typeof streams.$inferSelect)[]): Promise<StreamDetailDto[]> {
  if (!rows.length) return [];
  const priorityOrder = await getVideoSourcePriorityOrder(db);
  const ids = [...new Set(rows.map(row => row.id))];
  const linked: Array<{ link: typeof streamWorks.$inferSelect; work: typeof works.$inferSelect }> = [];
  const videoRows: (typeof streamVideos.$inferSelect)[] = [];
  const clipRows: (typeof clips.$inferSelect)[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    linked.push(...await db.select({ link: streamWorks, work: works }).from(streamWorks)
      .innerJoin(works, eq(streamWorks.workId, works.id)).where(inArray(streamWorks.streamId, chunk))
      .orderBy(streamWorks.sortOrder, streamWorks.createdAt));
    videoRows.push(...await db.select().from(streamVideos).where(inArray(streamVideos.streamId, chunk)));
    clipRows.push(...await db.select().from(clips).where(inArray(clips.streamId, chunk)));
  }
  const uniqueWorks = [...new Map(linked.map(({ work }) => [work.id, work])).values()];
  const workDtos = new Map((await attachWorkStats(db, uniqueWorks)).map(work => [work.id, work]));
  const linksByStream = new Map<string, typeof linked>();
  const videosByStream = new Map<string, typeof videoRows>();
  const clipsByStream = new Map<string, typeof clipRows>();
  for (const item of linked) {
    const group = linksByStream.get(item.link.streamId) ?? []; group.push(item); linksByStream.set(item.link.streamId, group);
  }
  for (const item of videoRows) {
    const group = videosByStream.get(item.streamId) ?? []; group.push(item); videosByStream.set(item.streamId, group);
  }
  for (const item of clipRows) {
    if (item.streamId) { const group = clipsByStream.get(item.streamId) ?? []; group.push(item); clipsByStream.set(item.streamId, group); }
  }
  return rows.map(row => ({
    ...toStreamSummaryDto(row), aiDraftJson: row.aiDraftJson,
    works: (linksByStream.get(row.id) ?? []).map(({ link, work }) => ({
      ...link, episodeEnd: work.category === "game" ? null : link.episodeEnd, work: workDtos.get(work.id)!,
    })),
    videoSourcePriority: priorityOrder,
    videos: groupStreamVideos((videosByStream.get(row.id) ?? []).map(toStreamVideoDto), { priorityOrder }).flatMap(group => group.videos),
    clips: (clipsByStream.get(row.id) ?? []).map(clip => ({ ...clip, availability: clip.availability as ClipDto["availability"] }))
      .sort((a, b) => Number(a.availability !== "active") - Number(b.availability !== "active") || (b.pubDate ?? "").localeCompare(a.pubDate ?? "")),
  }));
}

const incompleteVideoKeyword = /残缺|不全|片段|节选|缺前|缺后|缺头|缺尾|断录|录晚|只录|仅录|后半段|前半段|部分录播/g;

export async function scanIncompleteVideos(db: DbClient, options: {
  minRatio: number;
  minGapSec: number;
  maxStreamDurationSec: number;
  includeAlreadyMarked: boolean;
}): Promise<IncompleteVideoScanResponse> {
  const rows = await db.select({ stream: streams, video: streamVideos }).from(streams)
    .innerJoin(streamVideos, eq(streams.id, streamVideos.streamId))
    .orderBy(desc(streams.streamDate), streams.id, streamVideos.createdAt, streamVideos.id);
  const byStream = new Map<string, { stream: typeof streams.$inferSelect; uploaders: Map<string, StreamVideoDto[]> }>();
  for (const { stream, video } of rows) {
    let entry = byStream.get(stream.id);
    if (!entry) {
      entry = { stream, uploaders: new Map() };
      byStream.set(stream.id, entry);
    }
    const dto = toStreamVideoDto(video);
    const uploaderKey = getVideoUploaderGroupKey(dto);
    const videos = entry.uploaders.get(uploaderKey) ?? [];
    videos.push(dto);
    entry.uploaders.set(uploaderKey, videos);
  }

  const candidates: IncompleteVideoScanResponse["candidates"] = [];
  let scannedStreams = 0, scannedGroups = 0;
  for (const { stream, uploaders } of byStream.values()) {
    let scannedStream = false;
    for (const videos of uploaders.values()) {
      const activeVideos = videos.filter(video => video.availability === "active");
      if (!activeVideos.length) continue;
      scannedStream = true;
      scannedGroups++;
      const alreadyMarkedIncomplete = activeVideos.some(video => video.isIncomplete);
      if (alreadyMarkedIncomplete && !options.includeAlreadyMarked) continue;

      const totalDuration = activeVideos.reduce((sum, video) => sum + video.pages.reduce((duration, page) =>
        Number.isFinite(page?.durationSec) && page.durationSec > 0 ? duration + page.durationSec : duration, 0), 0);
      const streamDuration = stream.durationSec ?? 0;
      const coverageRatio = streamDuration > 0 && totalDuration > 0 ? totalDuration / streamDuration : null;
      const reasons: string[] = [];
      if (coverageRatio !== null && (!options.maxStreamDurationSec || streamDuration <= options.maxStreamDurationSec)
        && coverageRatio < options.minRatio && streamDuration - totalDuration >= options.minGapSec) {
        reasons.push(`录播 ${Math.round(totalDuration / 60)}分 / 直播 ${Math.round(streamDuration / 60)}分 (${Math.round(coverageRatio * 100)}%)`);
      }
      const keywords = new Set(activeVideos.flatMap(video => [video.title, video.partLabel, ...video.pages.map(page => page?.part)]
        .flatMap(label => typeof label === "string" ? label.match(incompleteVideoKeyword) ?? [] : [])));
      if (keywords.size) reasons.push(`标题或分段标签含“${[...keywords].join("、")}”`);
      for (const group of groupStreamVideos(videos)) {
        if (group.kind !== "multipart" || !group.hasGaps) continue;
        const missingParts = formatMissingPartsSummary(group.missingPartIndexes);
        if (missingParts) reasons.push(missingParts);
        if (group.brokenVideos.length) reasons.push(`有 ${group.brokenVideos.length} 段录播已失效`);
      }
      if (!reasons.length) continue;
      const { uploaderUid, uploaderName } = activeVideos[0];
      candidates.push({
        streamId: stream.id, streamDate: stream.streamDate, streamTitle: stream.title, streamDurationSec: stream.durationSec,
        videoIds: videos.map(video => video.id), bvids: videos.map(video => video.bvid), uploaderUid, uploaderName,
        totalVideoDurationSec: totalDuration || null, coverageRatio, reasons, suggestedNote: reasons.join("；"), alreadyMarkedIncomplete,
      });
    }
    if (scannedStream) scannedStreams++;
  }
  return { ok: true, candidates, scannedStreams, scannedGroups };
}
export async function rebuildStreamSearchText(db: DbClient, id: string): Promise<void> {
  const [stream] = await db.select().from(streams).where(eq(streams.id, id)); if (!stream) return;
  const linked = await db.select({ title: works.title, aliases: works.aliasesJson }).from(streamWorks)
    .innerJoin(works, eq(streamWorks.workId, works.id)).where(eq(streamWorks.streamId, id));
  await db.update(streams).set({ searchText: buildStreamSearchText({ title: stream.title, quickTags: strings(stream.quickTagsJson),
    workTitles: linked.map(x => x.title), workAliases: linked.flatMap(x => strings(x.aliases)) }) }).where(eq(streams.id, id));
}
export async function rebuildStreamsForWork(db: DbClient, id: string): Promise<void> {
  const links = await db.select().from(streamWorks).where(eq(streamWorks.workId, id));
  for (const link of links) await rebuildStreamSearchText(db, link.streamId);
}
export function normalizeBlockTarget(type: BlocklistTargetType, value: string): string | null {
  if (type === "bvid") return normalizeBvid(value);
  const uid = value.trim(); return /^\d+$/.test(uid) ? uid : null;
}
export function isBlocked(db: DbClient | DbTransaction, input: { uid?: string | null; bvid?: string | null }): boolean {
  for (const type of ["uid", "bvid"] as const) {
    const raw = input[type]; if (!raw) continue;
    const value = normalizeBlockTarget(type, raw); if (!value) continue;
    const row = db.select().from(blocklist).where(and(eq(blocklist.targetType, type), eq(blocklist.targetValue, value))).get();
    if (row) return true;
  }
  return false;
}
export async function addBlocklistEntry(db: DbClient, input: { targetType: BlocklistTargetType; targetValue: string; targetName?: string | null; reason?: string | null }, actor?: AdminUser) {
  const value = normalizeBlockTarget(input.targetType, input.targetValue);
  if (!value) throw new Error("Invalid blocklist target");
  const timestamp = new Date().toISOString();
  return db.transaction((tx) => {
  const matchingVideos = tx.select().from(streamVideos).all();
  const matchingClips = tx.select().from(clips).all();
  const tracked = input.targetType === "uid" ? tx.select().from(trackedUps).where(eq(trackedUps.uid, value)).all() : [];
  const people = input.targetType === "uid" ? tx.select().from(contributors).where(eq(contributors.uid, value)).all() : [];
  const videos = matchingVideos.filter(v => input.targetType === "uid" ? v.uploaderUid === value : v.bvid === value);
  const clipMatches = matchingClips.filter(v => input.targetType === "uid" ? v.uploaderUid === value : v.bvid === value);
  const notes = input.targetType === "uid" ? matchingVideos.filter(v => v.uploaderUid !== value && parse<ChapterNotes | null>(v.chapterNotesJson, null)?.authorUid === value) : [];
  const existing = tx.select().from(blocklist).where(and(eq(blocklist.targetType, input.targetType), eq(blocklist.targetValue, value))).get();
  const localName = input.targetType === "uid"
    ? [tracked[0]?.name, people[0]?.name, videos[0]?.uploaderName, clipMatches[0]?.uploaderName, ...notes.map(v => parse<ChapterNotes | null>(v.chapterNotesJson, null)?.authorName)]
    : [videos[0]?.title, clipMatches[0]?.title];
  const targetName = input.targetName?.trim() || localName.find(name => name?.trim())?.trim() || existing?.targetName || null;
  tx.insert(blocklist).values({ targetType: input.targetType, targetValue: value, targetName, reason: input.reason ?? null, createdAt: timestamp })
    .onConflictDoUpdate({ target: [blocklist.targetType, blocklist.targetValue], set: { targetName, reason: input.reason ?? null } }).run();
  if (input.targetType === "uid") {
    tx.update(trackedUps).set({ isActive: 0, showInThanks: 0, updatedAt: timestamp }).where(eq(trackedUps.uid, value)).run();
    tx.delete(contributors).where(eq(contributors.uid, value)).run();
    tx.delete(streamVideos).where(eq(streamVideos.uploaderUid, value)).run();
    tx.delete(clips).where(eq(clips.uploaderUid, value)).run();
    for (const v of notes) tx.update(streamVideos).set({ chapterNotesJson: null, updatedAt: timestamp }).where(eq(streamVideos.id, v.id)).run();
  } else {
    tx.delete(streamVideos).where(eq(streamVideos.bvid, value)).run();
    tx.delete(clips).where(eq(clips.bvid, value)).run();
  }
  const entry = tx.select().from(blocklist).where(and(eq(blocklist.targetType, input.targetType), eq(blocklist.targetValue, value))).get()!;
  if (actor) recordAdminAudit(tx, { actor, action: "blocklist.add", targetType: "blocklist", targetId: value, targetLabel: targetName || value, detail: { targetType: input.targetType, reason: input.reason ?? null } });
  return { entry: toBlocklistEntryDto(entry), cleaned: { trackedUpsDisabled: tracked.filter(x => x.isActive || x.showInThanks).length,
    contributorsRemoved: people.length, videosRemoved: videos.length, clipsRemoved: clipMatches.length, chapterNotesCleared: notes.length } };
  });
}
