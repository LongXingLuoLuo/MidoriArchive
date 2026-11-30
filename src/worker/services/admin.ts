import { desc, eq } from "drizzle-orm";
import { buildSlugBase, buildStreamSearchText } from "../../shared/searchText";
import { siteConfig } from "../../config/site.config";
import { STREAM_CATEGORY_VALUES } from "../../shared/types";
import type { DbClient } from "../db";
import { contributors, segments, streams, streamCategories, streamTags, streamWorks, tags, works, videoSources, uploaders } from "../db/schema";
import type { ContributorDto, WorkDto, TagDto, SegmentDto, VideoSourceDto, StreamDetailDto, StreamSummaryDto, VideoSourcePage, UploaderDto } from "../../shared/types";

function array(value: string | null): unknown[] {
  try { const parsed: unknown = JSON.parse(value ?? "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}
export function toWorkDto(row: typeof works.$inferSelect): WorkDto {
  const { aliasesJson, searchText: _searchText, ...rest } = row;
  return { ...rest, posterUrl: row.posterUrl ?? null, aliases: array(aliasesJson).filter((x): x is string => typeof x === "string"), category: row.category as WorkDto["category"], progressStatus: row.progressStatus as WorkDto["progressStatus"], latestEpisode: null, latestProgressNote: null, streamCount: 0 };
}
export async function ensureUniqueSlug(db: DbClient, table: typeof works | typeof tags, value: string, excludeId?: string): Promise<string> {
  const base = buildSlugBase([value], table === works ? "work" : "tag");
  let slug = base;
  for (;;) {
    const [row] = await db.select({ id: table.id }).from(table).where(eq(table.slug, slug));
    if (!row || row.id === excludeId) return slug;
    slug = `${base}-${crypto.randomUUID().slice(0, 8)}`;
  }
}
export async function attachWorksProgress(db: DbClient, rows: (typeof works.$inferSelect)[]): Promise<WorkDto[]> {
  const links = await db.select({ link: streamWorks }).from(streamWorks).innerJoin(streams, eq(streams.id, streamWorks.streamId))
    .orderBy(desc(streams.streamDate), desc(streams.startTime), desc(streams.createdAt));
  return rows.map((row) => {
    const matched = links.filter(({ link }) => link.workId === row.id).map(({ link }) => link);
    const episodes = matched.flatMap((link) => link.episodeEnd == null ? [] : [link.episodeEnd]);
    const latest = matched.find((link) => !!link.progressNote?.trim() || link.episodeEnd != null);
    return { ...toWorkDto(row), streamCount: matched.length, latestEpisode: episodes.length ? Math.max(...episodes) : null,
      latestProgressNote: latest ? latest.progressNote?.trim() || (latest.episodeEnd != null ? `看到第 ${latest.episodeEnd} 集` : null) : null };
  });
}
export async function getWorkDto(db: DbClient, id: string): Promise<WorkDto | null> {
  const [row] = await db.select().from(works).where(eq(works.id, id));
  return row ? (await attachWorksProgress(db, [row]))[0] : null;
}
export const toTagDto = (row: typeof tags.$inferSelect): TagDto => ({ id: row.id, slug: row.slug, name: row.name });
export function toUploaderDto(row: typeof uploaders.$inferSelect): UploaderDto {
  return { ...row,
    avatarUrl: row.avatarUrl ?? null, isTracked: Boolean(row.isTracked), defaultSourceType: row.defaultSourceType as UploaderDto["defaultSourceType"], status: row.status as UploaderDto["status"] };
}
export const toContributorDto = (row: typeof contributors.$inferSelect): ContributorDto => ({ ...row, avatarUrl: row.avatarUrl ?? null });
const sourceTypeOrder: Record<string, number> = { official: 0, archive_group: 1, wild_backup: 2, clip: 3 };
export function sortUploaders(list: UploaderDto[]): UploaderDto[] {
  return [...list].sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") ||
    (sourceTypeOrder[a.defaultSourceType] ?? 99) - (sourceTypeOrder[b.defaultSourceType] ?? 99) ||
    a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name));
}
export function matchUploaderByUid(list: UploaderDto[], uid: string): UploaderDto | null {
  const normalized = uid.trim();
  return normalized ? list.find((x) => x.uid.trim() === normalized) ?? null : null;
}
export function toVideoSourceDto(row: typeof videoSources.$inferSelect, uploaderAvatarUrl: string | null = null): VideoSourceDto {
  const pages = array(row.pagesJson).filter((x): x is VideoSourcePage => {
    if (!x || typeof x !== "object") return false;
    const page = x as Record<string, unknown>;
    return Number.isInteger(page.page) && typeof page.part === "string" && typeof page.durationSec === "number" && Number.isFinite(page.durationSec);
  });
  const { pagesJson: _pagesJson, ...rest } = row;
  return { ...rest, coverUrl: row.coverUrl ?? null, uploaderId: row.uploaderId ?? null, uploaderAvatarUrl, pages, sourceType: row.sourceType as VideoSourceDto["sourceType"], availability: row.availability as VideoSourceDto["availability"] };
}
export const toSegmentDto = (row: typeof segments.$inferSelect): SegmentDto =>
  ({ ...row, segmentType: (row.segmentType as SegmentDto["segmentType"]) ?? null });
export const toStreamSummaryDto = (row: typeof streams.$inferSelect, categories: string[] = []): StreamSummaryDto => ({
  id: row.id, streamDate: row.streamDate, startTime: row.startTime, title: row.title,
  status: row.status as StreamSummaryDto["status"], categories: STREAM_CATEGORY_VALUES.filter((category) => categories.includes(category)), createdAt: row.createdAt, updatedAt: row.updatedAt,
});
export function sortVideoSources<T extends { id: string; availability: string; sourceType: string; createdAt: string }>(list: T[]): T[] {
  const availability: Record<string, number> = { active: 0, reported: 1, broken: 2 };
  return [...list].sort((a, b) => (availability[a.availability] ?? 99) - (availability[b.availability] ?? 99) ||
    (sourceTypeOrder[a.sourceType] ?? 99) - (sourceTypeOrder[b.sourceType] ?? 99) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
export async function getStreamDetail(db: DbClient, streamId: string): Promise<StreamDetailDto | null> {
  const [stream] = await db.select().from(streams).where(eq(streams.id, streamId));
  if (!stream) return null;
  const sources = await db.select({ source: videoSources, avatar: uploaders.avatarUrl }).from(videoSources).leftJoin(uploaders, eq(videoSources.uploaderId, uploaders.id)).where(eq(videoSources.streamId, streamId));
  const nodes = await db.select().from(segments).where(eq(segments.streamId, streamId)).orderBy(segments.pageNum, segments.startSec, segments.createdAt);
  const tagRows = await db.select({ tag: tags }).from(streamTags).innerJoin(tags, eq(tags.id, streamTags.tagId)).where(eq(streamTags.streamId, streamId)).orderBy(tags.name);
  const categoryRows = await db.select().from(streamCategories).where(eq(streamCategories.streamId, streamId));
  const linked = await db.select({ link: streamWorks, work: works }).from(streamWorks).innerJoin(works, eq(works.id, streamWorks.workId)).where(eq(streamWorks.streamId, streamId));
  const derived = await attachWorksProgress(db, linked.map((row) => row.work));
  return { ...toStreamSummaryDto(stream, categoryRows.map((row) => row.category)), sources: sortVideoSources(sources.map(({ source, avatar }) => toVideoSourceDto(source, avatar))), segments: nodes.map(toSegmentDto), tags: tagRows.map((row) => toTagDto(row.tag)),
    works: linked.map(({ link }, i) => ({ streamId: link.streamId, workId: link.workId, episodeEnd: link.episodeEnd, progressNote: link.progressNote, work: derived[i] })) };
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

export async function rebuildStreamSearchText(db: DbClient, streamId: string): Promise<void> {
  const [stream] = await db.select().from(streams).where(eq(streams.id, streamId));
  if (!stream) return;
  const tagRows = await db.select({ name: tags.name }).from(streamTags)
    .innerJoin(tags, eq(streamTags.tagId, tags.id)).where(eq(streamTags.streamId, streamId));
  const segmentRows = await db.select({ title: segments.title, workTitle: works.title, aliases: works.aliasesJson })
    .from(segments).leftJoin(works, eq(segments.workId, works.id)).where(eq(segments.streamId, streamId));
  const linkedRows = await db.select({ workTitle: works.title, aliases: works.aliasesJson }).from(streamWorks)
    .innerJoin(works, eq(streamWorks.workId, works.id)).where(eq(streamWorks.streamId, streamId));
  const categoryRows = await db.select().from(streamCategories).where(eq(streamCategories.streamId, streamId));
  const aliases = [...segmentRows, ...linkedRows].flatMap((row) => {
    try {
      const value: unknown = JSON.parse(row.aliases ?? "[]");
      return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
    } catch { return []; }
  });
  const searchText = buildStreamSearchText({
    title: stream.title, tagNames: tagRows.map((row) => row.name),
    segmentTitles: segmentRows.map((row) => row.title),
    workTitles: [...segmentRows, ...linkedRows].flatMap((row) => row.workTitle ? [row.workTitle] : []), workAliases: aliases,
    categoryNames: STREAM_CATEGORY_VALUES.filter((category) => categoryRows.some((row) => row.category === category)).map((category) => siteConfig.streamCategories[category].label),
  });
  await db.update(streams).set({ searchText }).where(eq(streams.id, streamId));
}

export async function rebuildStreamsForWork(db: DbClient, workId: string): Promise<void> {
  const rows = await db.selectDistinct({ id: segments.streamId }).from(segments).where(eq(segments.workId, workId));
  const linked = await db.selectDistinct({ id: streamWorks.streamId }).from(streamWorks).where(eq(streamWorks.workId, workId));
  for (const id of new Set([...rows, ...linked].map((row) => row.id))) await rebuildStreamSearchText(db, id);
}

export async function rebuildStreamsForTag(db: DbClient, tagId: string): Promise<void> {
  const rows = await db.selectDistinct({ id: streamTags.streamId }).from(streamTags).where(eq(streamTags.tagId, tagId));
  for (const row of rows) await rebuildStreamSearchText(db, row.id);
}
