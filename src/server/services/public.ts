import { eq } from "drizzle-orm";
import { stripBilibiliImageParams } from "../../shared/bilibiliImage";
import { groupStreamVideos, isVideoIncludedForWork, selectPrimaryWorkVideo } from "../../shared/videoSources";
import { normalizeSearchText } from "../../shared/searchText";
import { WORK_CATEGORY_VALUES, WORK_STATUS_VALUES, type WorkStatus } from "../../shared/types";
import type { ClipDto, PublicCalendarDayDto, PublicStreamActivityDayDto, PublicStreamDetailDto, PublicStreamSummaryDto, PublicWorkDetailDto, PublicWorkSummaryDto, WorkCategory } from "../../shared/types";
import type { DbClient } from "../db";
import { blocklist, clips, liveSessions, streams, streamVideos, streamWorks, works } from "../db/schema";
import { getVideoSourcePriorityOrder, toStreamSummaryDto, toStreamVideoDto, toWorkDto } from "./admin";
import { getStreamQuickTags } from "./siteSettings";
import { getAboutPageConfig, mergeAboutPageConfig } from "./siteSettings";
import { siteConfig } from "../../config/site.config";
import type { PublicAboutDto } from "../../shared/types";
import { contributors, trackedUps } from "../db/schema";
import { toContributorDto, toTrackedUpDto } from "./admin";

export async function getPublicAbout(db?: DbClient): Promise<PublicAboutDto> {
  const config = db ? (await getAboutPageConfig(db)).config : mergeAboutPageConfig(null);
  const result: PublicAboutDto = {
    config, site: { name: config.pageTitle, subtitle: config.pageSubtitle, streamerName: config.streamerName,
      disclaimer: config.disclaimer, license: config.license, timezone: siteConfig.timezone,
      purpose: config.introBody, principles: config.principles },
    trackedUps: [], contributors: [],
    stats: { watchWorkCount: 0, gameWorkCount: 0, completedWorkCount: 0, publishedStreamCount: 0,
      activeVideoCount: 0, activeClipCount: 0, earliestStreamDate: null, latestStreamDate: null },
  };
  if (!db) return result;
  const [data, blocked, ups, people] = await Promise.all([
    snapshot(db), db.select().from(blocklist), db.select().from(trackedUps),
    db.select().from(contributors).orderBy(contributors.createdAt, contributors.id),
  ]);
  const uids = new Set(blocked.filter(x => x.targetType === "uid").map(x => x.targetValue));
  result.trackedUps = ups.filter(x => x.showInThanks === 1 && !uids.has(x.uid)).map(toTrackedUpDto);
  result.contributors = people.filter(x => !x.uid || !uids.has(x.uid)).map(toContributorDto);
  const dates = data.streamRows.map(x => x.streamDate).sort();
  result.stats = {
    watchWorkCount: data.workRows.filter(x => x.category !== "game").length,
    gameWorkCount: data.workRows.filter(x => x.category === "game").length,
    completedWorkCount: data.workRows.filter(x => x.status === "completed").length,
    publishedStreamCount: data.streamRows.length,
    activeVideoCount: data.videos.filter(x => x.availability === "active").length,
    activeClipCount: data.publicClips.filter(x => x.availability === "active").length,
    earliestStreamDate: dates[0] ?? null, latestStreamDate: dates[dates.length - 1] ?? null,
  };
  return result;
}

// Build every public projection from the same published-only, blocklist-filtered snapshot.
async function snapshot(db: DbClient) {
  const [workRows, streamRows, links, videoRows, clipRows, blockedRows, priorityOrder, liveCoverRows] = await Promise.all([
    db.select().from(works), db.select().from(streams).where(eq(streams.status, "published")),
    db.select().from(streamWorks), db.select().from(streamVideos), db.select().from(clips), db.select().from(blocklist),
    getVideoSourcePriorityOrder(db),
    db.select({ liveId: liveSessions.liveId, coverUrl: liveSessions.coverUrl }).from(liveSessions),
  ]);
  const liveCoverByExternalId = new Map<string, string>();
  for (const { liveId, coverUrl } of liveCoverRows) {
    const trimmedUrl = coverUrl?.trim();
    if (trimmedUrl) {
      liveCoverByExternalId.set(liveId, stripBilibiliImageParams(trimmedUrl.replace(/^http:\/\//i, "https://")));
    }
  }
  const ids = new Set(streamRows.map(x => x.id));
  const uids = new Set(blockedRows.filter(x => x.targetType === "uid").map(x => x.targetValue));
  const bvids = new Set(blockedRows.filter(x => x.targetType === "bvid").map(x => x.targetValue));
  const allowed = (x: { bvid: string; uploaderUid: string | null }) => !bvids.has(x.bvid) && (!x.uploaderUid || !uids.has(x.uploaderUid));
  const videos = videoRows.filter(x => ids.has(x.streamId) && allowed(x)).map(row => {
    const video = toStreamVideoDto(row);
    if (video.chapterNotes?.authorUid && uids.has(video.chapterNotes.authorUid)) video.chapterNotes = null;
    return video;
  }).sort((a, b) => Number(a.availability !== "active") - Number(b.availability !== "active") || a.createdAt.localeCompare(b.createdAt));
  const publicClips: ClipDto[] = clipRows.filter(x => (!x.streamId || ids.has(x.streamId)) && allowed(x))
    .map(x => ({ ...x, availability: x.availability as ClipDto["availability"] }))
    .sort((a, b) => (b.pubDate ?? "").localeCompare(a.pubDate ?? "") || b.createdAt.localeCompare(a.createdAt));
  const gameIds = new Set(workRows.filter(x => x.category === "game").map(x => x.id));
  const publicLinks = links.filter(x => ids.has(x.streamId)).map(x => gameIds.has(x.workId) ? { ...x, episodeEnd: null } : x);
  const workSummary = (row: typeof works.$inferSelect): PublicWorkSummaryDto => {
    const linked = publicLinks.filter(x => x.workId === row.id);
    const dates = linked.map(x => streamRows.find(s => s.id === x.streamId)!.streamDate).sort().reverse();
    return { ...toWorkDto(row), streamCount: linked.length,
      activeVideoStreamCount: linked.filter(x => videos.some(v => v.streamId === x.streamId && v.availability === "active" && isVideoIncludedForWork(v, row.id))).length,
      firstStreamDate: dates[dates.length - 1] ?? null, latestStreamDate: dates[0] ?? null, clipCount: publicClips.filter(x => x.workId === row.id && x.availability === "active").length };
  };
  const summary = (row: typeof streams.$inferSelect): PublicStreamSummaryDto => {
    const vs = videos.filter(x => x.streamId === row.id);
    const activeGroups = groupStreamVideos(vs, { priorityOrder }).filter(group => group.hasActive);
    return { ...toStreamSummaryDto(row), works: publicLinks.filter(x => x.streamId === row.id)
      .sort ( (a,b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
      .flatMap(link => { const w = workRows.find(x => x.id === link.workId); return w ? [{ id: w.id, slug: w.slug, title: w.title, category: w.category as WorkCategory, isCommentary: w.category !== "game" && w.isCommentary === 1, coverUrl: w.coverUrl, posterUrl: w.posterUrl, episodeEnd: link.episodeEnd, progressNote: link.progressNote }] : []; }),
      activeVideoCount: vs.filter(x => x.availability === "active").length, totalVideoCount: vs.length,
      clipCount: publicClips.filter(x => x.streamId === row.id && x.availability === "active").length,
      liveCoverUrl: (row.externalLiveId ? liveCoverByExternalId.get(row.externalLiveId) : null) ?? null,
      firstVideoCoverUrl: activeGroups.flatMap(group => group.activeVideos).find(video => video.coverUrl)?.coverUrl ?? vs[0]?.coverUrl ?? null,
      allActiveVideosIncomplete: activeGroups.length > 0 && activeGroups.every(group => group.isIncomplete) };
  };
  return { workRows, streamRows, publicLinks, videos, publicClips, workSummary, summary, priorityOrder };
}

export async function listPublicWorks(db: DbClient, params: URLSearchParams) {
  const data = await snapshot(db);
  const group = params.get("group");
  const scopedRows = data.workRows.filter(row => group === "watch" ? row.category !== "game" : group === "game" ? row.category === "game" : true);
  const counts: Record<WorkCategory | "all", number> = {
    all: scopedRows.length, game: 0, movie: 0, series: 0, anime: 0, video_series: 0, other: 0,
  };
  const statusCounts: Record<WorkStatus | "all", number> = { all: scopedRows.length, in_progress: 0, completed: 0, recurring: 0, paused: 0 };
  for (const row of scopedRows) {
    if ((WORK_CATEGORY_VALUES as readonly string[]).includes(row.category)) counts[row.category as WorkCategory]++;
    if ((WORK_STATUS_VALUES as readonly string[]).includes(row.status)) statusCounts[row.status as WorkStatus]++;
  }
  const q = normalizeSearchText([params.get("q")]);
  const sortDir = params.get("sort") === "asc" ? "asc" : "desc";
  const category = params.get("category"), status = params.get("status");
  const includeCommentary = !["0", "false"].includes(params.get("includeCommentary") ?? "");
  const items = scopedRows.filter(x => (includeCommentary || x.isCommentary !== 1) &&
    (!category || category === "all" || x.category === category) &&
    (!status || status === "all" || x.status === status) && (!q || x.searchText.includes(q)))
    .map(data.workSummary).filter(x => !["1", "true"].includes(params.get("hasActiveVideo") ?? "") || x.activeVideoStreamCount > 0)
    .sort((a, b) => {
      if (a.firstStreamDate === null) return b.firstStreamDate === null ? b.updatedAt.localeCompare(a.updatedAt) : 1;
      if (b.firstStreamDate === null) return -1;
      const compare = (left: string, right: string) => sortDir === "asc" ? left.localeCompare(right) : right.localeCompare(left);
      return compare(a.firstStreamDate, b.firstStreamDate) ||
        compare(a.latestStreamDate ?? "", b.latestStreamDate ?? "") ||
        compare(a.updatedAt, b.updatedAt);
    });
  return { ok: true as const, items, counts, statusCounts };
}

export async function getPublicWork(db: DbClient, slug: string): Promise<PublicWorkDetailDto | null> {
  const data = await snapshot(db); const work = data.workRows.find(x => x.slug === slug);
  if (!work) return null;
  const { priorityOrder } = data;
  const entries = data.publicLinks.filter(x => x.workId === work.id).map(link => {
    const row = data.streamRows.find(x => x.id === link.streamId)!;
    const videos = groupStreamVideos(data.videos.filter(x => x.streamId === row.id), { priorityOrder }).flatMap(group => group.videos);
    const { primaryVideo, primaryAnchor } = selectPrimaryWorkVideo(videos, work.id, { priorityOrder });
    return { row, entry: { streamId: row.id, streamDate: row.streamDate, startTime: row.startTime, durationSec: row.durationSec,
      title: row.title, quickTags: toStreamSummaryDto(row).quickTags, episodeEnd: link.episodeEnd, progressNote: link.progressNote,
      videos, primaryVideo, primaryAnchor, hasActiveVideo: !!primaryVideo } };
  }).sort((a,b) => a.row.streamDate.localeCompare(b.row.streamDate) || (a.row.startTime ?? "").localeCompare(b.row.startTime ?? "") || a.row.createdAt.localeCompare(b.row.createdAt));
  return { work: data.workSummary(work), streams: entries.map(x => x.entry), clips: data.publicClips.filter(x => x.workId === work.id && x.availability === "active"), videoSourcePriority: priorityOrder };
}

export async function listPublicStreams(db: DbClient, params: URLSearchParams) {
  const [data, tags] = await Promise.all([snapshot(db), getStreamQuickTags(db)]);
  const q = normalizeSearchText([params.get("q")]), tag = params.get("quickTag"), rawMonth = params.get("month");
  const month = rawMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : null;
  const rawDate = params.get("date");
  const date = rawDate && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(rawDate) ? rawDate : null;
  const hasActiveVideo = ["1", "true"].includes(params.get("hasActiveVideo") ?? "");
  const rows = data.streamRows.filter(x => (!q || x.searchText.includes(q)) &&
    (!tag || toStreamSummaryDto(x).quickTags.includes(tag)))
    .sort((a,b) => b.streamDate.localeCompare(a.streamDate) || (b.startTime ?? "").localeCompare(a.startTime ?? "") || b.createdAt.localeCompare(a.createdAt));
  const baseSummaries = rows.map(data.summary).filter(s => !hasActiveVideo || s.activeVideoCount > 0);
  const activity = new Map<string, PublicStreamActivityDayDto>();
  for (const s of baseSummaries) {
    const day = activity.get(s.streamDate) ?? { date: s.streamDate, streamCount: 0, totalDurationSec: 0, hasActiveVideo: false, topTitle: s.title, streamIds: [] };
    day.streamCount++; day.totalDurationSec += s.durationSec ?? 0; day.hasActiveVideo ||= s.activeVideoCount > 0; day.streamIds.push(s.id);
    activity.set(day.date, day);
  }
  const summaries = baseSummaries.filter(s => (!month || s.streamDate.startsWith(month + "-")) && (!date || s.streamDate === date));
  const days = new Map<string, PublicCalendarDayDto>();
  if (month) for (const s of summaries) {
    const day = days.get(s.streamDate) ?? { date: s.streamDate, streamCount: 0, hasActiveVideo: false, quickTags: [], workTitles: [], streamIds: [] };
    day.streamCount++; day.hasActiveVideo ||= s.activeVideoCount > 0; day.streamIds.push(s.id);
    day.quickTags = [...new Set([...day.quickTags, ...s.quickTags])]; day.workTitles = [...new Set([...day.workTitles, ...s.works.map(x => x.title)])]; days.set(day.date, day);
  }
  const numberParam = (key: string, fallback: number) => { const v = params.get(key); return v && /^\d+$/.test(v) ? Number(v) : fallback; };
  const limit = Math.min(100, numberParam("limit", 50)), offset = numberParam("offset", 0);
  return { ok: true as const, items: summaries.slice(offset, offset + limit), total: summaries.length, availableQuickTags: tags.config,
    calendarMonth: month, calendarDays: [...days.values()].sort((a,b) => a.date.localeCompare(b.date)),
    activityDays: [...activity.values()].sort((a,b) => a.date.localeCompare(b.date)) };
}

export async function getPublicStream(db: DbClient, id: string): Promise<PublicStreamDetailDto | null> {
  const data = await snapshot(db); const row = data.streamRows.find(x => x.id === id); if (!row) return null;
  const linked = data.publicLinks.filter(x => x.streamId === id).sort((a,b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  return { ...toStreamSummaryDto(row), works: linked.flatMap(link => { const work = data.workRows.find(x => x.id === link.workId); return work ? [{ ...link, work: data.workSummary(work) }] : []; }),
    videos: groupStreamVideos(data.videos.filter(x => x.streamId === id), { priorityOrder: data.priorityOrder }).flatMap(group => group.videos),
    clips: data.publicClips.filter(x => x.streamId === id), videoSourcePriority: data.priorityOrder };
}
