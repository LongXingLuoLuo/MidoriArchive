import { eq } from "drizzle-orm";
import type { DbClient } from "../../db";
import { siteSettings } from "../../db/schema";
import type { getIngestContext } from "../ingestReadResolve";
import { BiliGatewayRiskControlError, type BiliGatewayClient } from "./biliGatewayClient";
import { mergeClipFilterConfig } from "./clipScorer";
import { extractArchiveClues } from "./matcher";
import { extractChapterNotesCandidate } from "./timeline";
import type { BiliSeasonSeriesItem, BiliVideoCandidate, BiliVideoDetail, ChapterNotesRawPayload } from "./types";

export type IngestContextData = Awaited<ReturnType<typeof getIngestContext>>;

export interface DiscoveryGatewayCache {
  upCollections: Map<string, BiliSeasonSeriesItem[]>;
  collectionVideos: Map<string, BiliVideoCandidate[]>;
  upVideos: Map<string, BiliVideoCandidate[]>;
}

export function createDiscoveryGatewayCache(): DiscoveryGatewayCache {
  return { upCollections: new Map(), collectionVideos: new Map(), upVideos: new Map() };
}

async function fetchCached<T>(cache: Map<string, T[]> | undefined, key: string, fetch: () => Promise<T[]>): Promise<T[]> {
  const cached = cache?.get(key);
  if (cached) return cached;
  const items = await fetch();
  cache?.set(key, items);
  return items;
}

const archiveCollectionPattern = /录播|回放|一起看/i;
const clipCollectionPattern = /切片|精华|名场面|歌切|clip/i;

export interface DiscoveredArchive {
  candidate: BiliVideoCandidate;
  detail: BiliVideoDetail;
  chapterNotes: ChapterNotesRawPayload | null;
}
export interface DiscoveredClip {
  candidate: BiliVideoCandidate;
  detail: BiliVideoDetail;
}

const WORK_BACKFILL_SETTING_KEY = "archive_sync_work_backfill";
type WorkBackfillState = Record<string, { lastScannedAt: string; clipsFound: number }>;

export async function loadWorkBackfillState(db: DbClient): Promise<WorkBackfillState> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, WORK_BACKFILL_SETTING_KEY));
  if (!row) return {};
  try {
    const parsed: unknown = JSON.parse(row.valueJson);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as WorkBackfillState) : {};
  } catch {
    return {};
  }
}

export async function saveWorkBackfillState(
  db: DbClient,
  updates: Array<{ workId: string; clipsFound: number }>,
  scannedAtIso: string,
): Promise<void> {
  if (!updates.length) return;
  const current = await loadWorkBackfillState(db);
  for (const item of updates) {
    current[item.workId] = { lastScannedAt: scannedAtIso, clipsFound: item.clipsFound };
  }
  const valueJson = JSON.stringify(current);
  await db
    .insert(siteSettings)
    .values({ key: WORK_BACKFILL_SETTING_KEY, valueJson, updatedAt: scannedAtIso })
    .onConflictDoUpdate({ target: siteSettings.key, set: { valueJson, updatedAt: scannedAtIso } });
}

export function deriveStreamerAliases(streamerName: string, extra: string[] = []): string[] {
  return [...new Set([streamerName, ...extra, ...(streamerName.includes("明前奶绿") ? ["奶绿"] : [])].filter(Boolean))];
}

const cutoff = (now: number, days: number) => Math.floor((now - days * 86_400_000) / 1000);
const warning = (warnings: string[], label: string, error: unknown) => {
  if (error instanceof BiliGatewayRiskControlError) throw error;
  warnings.push(`${label}: ${String(error)}`);
};
const merge = (map: Map<string, BiliVideoCandidate>, candidate: BiliVideoCandidate) => {
  if (!candidate.bvid) return;
  const old = map.get(candidate.bvid);
  map.set(
    candidate.bvid,
    old
      ? {
          ...old,
          isOfficial: old.isOfficial || candidate.isOfficial,
          isTrackedArchiver: old.isTrackedArchiver || candidate.isTrackedArchiver,
          isTrackedClipper: old.isTrackedClipper || candidate.isTrackedClipper,
          matchedBackfillWorkId: old.matchedBackfillWorkId ?? candidate.matchedBackfillWorkId,
        }
      : candidate,
  );
};

async function pages(
  fetchPage: (page: number) => Promise<BiliVideoCandidate[]>,
  max: number,
  since: number,
  stopOnAnyOld: boolean,
): Promise<BiliVideoCandidate[]> {
  const result: BiliVideoCandidate[] = [];
  for (let page = 1; page <= max; page++) {
    const items = await fetchPage(page);
    result.push(...items.filter(item => item.pubdate >= since));
    if (!items.length || (stopOnAnyOld ? items.some(item => item.pubdate < since) : items.every(item => item.pubdate < since))) break;
  }
  return result;
}

async function collections(
  gateway: BiliGatewayClient,
  uid: string,
  filter: (item: BiliSeasonSeriesItem) => boolean,
  since: number,
  cache?: DiscoveryGatewayCache,
): Promise<{ relevant: number; items: BiliVideoCandidate[] }> {
  const list = (await fetchCached(cache?.upCollections, uid, () => gateway.getUpCollections(uid))).filter(filter);
  const items: BiliVideoCandidate[] = [];
  for (const item of list) {
    const videos = await pages(
      page => fetchCached(cache?.collectionVideos, `${uid}:${item.kind}:${item.id}:${page}`, () => gateway.getCollectionVideos(uid, item.kind, item.id, page)),
      2,
      since,
      false,
    );
    items.push(...videos);
  }
  return { relevant: list.length, items };
}

async function space(gateway: BiliGatewayClient, uid: string, since: number, cache?: DiscoveryGatewayCache) {
  return pages(page => fetchCached(cache?.upVideos, `${uid}:${page}`, () => gateway.getUpVideos(uid, page)), 2, since, false);
}

export async function discoverArchiveCandidates(
  gateway: BiliGatewayClient,
  context: IngestContextData,
  options: {
    nowMs: number;
    lookbackDays: number;
    hasValidCookie: boolean;
    streamerAliases?: string[];
    skipDetailBvids?: Set<string>;
    cache?: DiscoveryGatewayCache;
  },
): Promise<{ archives: DiscoveredArchive[]; warnings: string[] }> {
  const warnings: string[] = [];
  const candidates = new Map<string, BiliVideoCandidate>();
  const blockUids = new Set(context.blocklist.uids);
  const blockBvids = new Set(context.blocklist.bvids);
  const since = cutoff(options.nowMs, options.lookbackDays);
  const names = [...new Set([...deriveStreamerAliases(context.streamer.name), ...(options.streamerAliases ?? [])].filter(Boolean))].map(n =>
    n.toLowerCase(),
  );
  const hasName = (title: string) => names.some(name => title.toLowerCase().includes(name));

  for (const up of context.trackedUps.filter(up => up.roles.includes("archiver") && !blockUids.has(up.uid))) {
    try {
      const found = await collections(
        gateway,
        up.uid,
        item => /录播|回放|直播|一起看/i.test(item.name) || (hasName(item.name) && !clipCollectionPattern.test(item.name)),
        since,
        options.cache,
      );
      const items = found.items.filter(item => item.durationSec === 0 || item.durationSec >= 600);
      if (!found.relevant || (options.hasValidCookie && !items.length)) {
        const fallback = await space(gateway, up.uid, since, options.cache);
        items.push(
          ...fallback.filter(
            item =>
              hasName(item.title) &&
              (item.durationSec >= 1200 ||
                (item.durationSec >= 600 &&
                  (Boolean(extractArchiveClues(item.title, item.desc, item.pubdate).explicitDate) ||
                    /录播|回放|直播|完整版/i.test(item.title)))),
          ),
        );
      }
      for (const item of items) merge(candidates, { ...item, isTrackedArchiver: true });
    } catch (error) {
      warning(warnings, `archiver ${up.uid}`, error);
    }
  }

  for (const keyword of [`${context.streamer.name} 录播`, `${context.streamer.name} 回放`]) {
    try {
      const items = await pages(page => gateway.searchVideos(keyword, page, "pubdate"), 3, since, false);
      for (const item of items) {
        const name = hasName(item.title);
        if (/^\s*【[^】]+】/.test(item.title) && !name) continue;
        if (
          (item.durationSec >= 1200 && name) ||
          (item.durationSec >= 600 &&
            extractArchiveClues(item.title, item.desc, item.pubdate).explicitDate &&
            /录播|回放|完整版|上|中|下|part|p\d/i.test(item.title))
        ) {
          merge(candidates, item);
        }
      }
    } catch (error) {
      warning(warnings, `search ${keyword}`, error);
    }
  }

  const archives: DiscoveredArchive[] = [];
  for (const candidate of candidates.values()) {
    if (blockUids.has(candidate.uploaderUid) || blockBvids.has(candidate.bvid) || options.skipDetailBvids?.has(candidate.bvid)) continue;
    try {
      const view = await gateway.getVideoView(candidate.bvid, { includeTags: false, includeReplies: true, replyPageSize: 10 });
      if (view.status !== "ok" || blockUids.has(view.detail.uploaderUid)) continue;
      const detail = view.detail;
      let chapterNotes = extractChapterNotesCandidate(detail.desc, { authorName: detail.uploaderName, authorUid: detail.uploaderUid });
      if (!chapterNotes && view.replies) {
        for (const reply of [...(view.replies.topReplies ?? []), ...(view.replies.hotReplies ?? [])]) {
          if (blockUids.has(reply.uid)) continue;
          chapterNotes = extractChapterNotesCandidate(reply.message, { authorName: reply.uname, authorUid: reply.uid });
          if (chapterNotes) break;
        }
      }
      archives.push({ candidate, detail, chapterNotes });
    } catch (error) {
      warning(warnings, `view ${candidate.bvid}`, error);
    }
  }
  return { archives, warnings };
}

export async function discoverClipCandidates(
  gateway: BiliGatewayClient,
  context: IngestContextData,
  db: DbClient,
  options: {
    nowMs: number;
    clipLookbackDays: number;
    hasValidCookie: boolean;
    streamerAliases?: string[];
    maxBackfillWorks?: number;
    skipDetailBvids?: Set<string>;
    cache?: DiscoveryGatewayCache;
  },
): Promise<{ clips: DiscoveredClip[]; scannedBackfillWorks: Array<{ workId: string; clipsFound: number }>; warnings: string[] }> {
  const warnings: string[] = [];
  const candidates = new Map<string, BiliVideoCandidate>();
  const scannedBackfillWorks: Array<{ workId: string; clipsFound: number }> = [];
  const blockUids = new Set(context.blocklist.uids);
  const blockBvids = new Set(context.blocklist.bvids);
  const existing = new Set(context.existingClipBvids);
  const config = mergeClipFilterConfig(context.settings.clipFilterConfig);
  const since = cutoff(options.nowMs, options.clipLookbackDays);
  const add = (items: BiliVideoCandidate[]) => items.forEach(item => merge(candidates, item));

  if (!blockUids.has(context.streamer.uid)) {
    try {
      const found = await collections(gateway, context.streamer.uid, item => clipCollectionPattern.test(item.name), since, options.cache);
      add(found.items.map(item => ({ ...item, isOfficial: true })));
    } catch (error) {
      warning(warnings, "official collections", error);
    }
  }

  for (const up of context.trackedUps.filter(up => up.roles.includes("clipper") && !blockUids.has(up.uid))) {
    try {
      const found = await collections(
        gateway,
        up.uid,
        item => !archiveCollectionPattern.test(item.name) || clipCollectionPattern.test(item.name),
        since,
        options.cache,
      );
      const items = [...found.items];
      if (!found.relevant || options.hasValidCookie) items.push(...(await space(gateway, up.uid, since, options.cache)));
      add(items.map(item => ({ ...item, isTrackedClipper: true })));
    } catch (error) {
      warning(warnings, `clipper ${up.uid}`, error);
    }
  }

  try {
    add(await pages(page => gateway.searchVideos(context.streamer.name, page, "pubdate"), 5, since, false));
  } catch (error) {
    warning(warnings, "clip search", error);
  }

  const states = await loadWorkBackfillState(db);
  if (!Object.values(states).some(state => options.nowMs - Date.parse(state.lastScannedAt) < 86_400_000)) {
    const works = [...context.works].sort(
      (a, b) =>
        Number(Boolean(states[a.id])) - Number(Boolean(states[b.id])) ||
        Number(a.activeVideoStreamCount !== 0) - Number(b.activeVideoStreamCount !== 0) ||
        (Date.parse(states[a.id]?.lastScannedAt ?? "") || 0) - (Date.parse(states[b.id]?.lastScannedAt ?? "") || 0),
    );
    for (const work of works.slice(0, Math.max(0, options.maxBackfillWorks ?? 4))) {
      try {
        const items = await gateway.searchVideos(`${context.streamer.name} ${work.title}`, 1, "click");
        add(items.map(item => ({ ...item, matchedBackfillWorkId: work.id })));
        scannedBackfillWorks.push({ workId: work.id, clipsFound: items.length });
      } catch (error) {
        warning(warnings, `backfill ${work.id}`, error);
      }
    }
  }

  const clips: DiscoveredClip[] = [];
  for (const candidate of candidates.values()) {
    if (
      blockUids.has(candidate.uploaderUid) ||
      blockBvids.has(candidate.bvid) ||
      existing.has(candidate.bvid) ||
      options.skipDetailBvids?.has(candidate.bvid) ||
      (candidate.durationSec > 0 && (candidate.durationSec < config.minDurationSec || candidate.durationSec > config.maxDurationSec))
    ) {
      continue;
    }
    try {
      const view = await gateway.getVideoView(candidate.bvid, { includeTags: true });
      if (view.status === "ok" && !blockUids.has(view.detail.uploaderUid)) clips.push({ candidate, detail: view.detail });
    } catch (error) {
      warning(warnings, `view ${candidate.bvid}`, error);
    }
  }
  return { clips, scannedBackfillWorks, warnings };
}
