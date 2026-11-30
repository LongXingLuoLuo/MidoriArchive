import { Hono, type Context } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { normalizeBvid, normalizeBilibiliUid } from "../../shared/bilibili";
import { buildSlugBase, buildWorkSearchText, normalizeSearchText } from "../../shared/searchText";
import { parseTimelineText } from "../../shared/timelineParser";
import { SEGMENT_TYPE_VALUES, STREAM_CATEGORY_VALUES, WORK_CATEGORY_VALUES } from "../../shared/types";
import { createDb } from "../db";
import { contributors, segments, streams, streamCategories, streamTags, streamWorks, tags, videoSources, works, uploaders } from "../db/schema";
import type { AppEnv } from "../env";
import { attachWorksProgress, ensureUniqueSlug, getWorkDto, getStreamDetail, isUniqueConstraintError, rebuildStreamSearchText, rebuildStreamsForTag, rebuildStreamsForWork, toContributorDto, toSegmentDto, toStreamSummaryDto, toTagDto, toVideoSourceDto, toWorkDto, toUploaderDto, sortUploaders, matchUploaderByUid } from "../services/admin";
import { lookupExternalWorks } from "../services/workLookup";
import { lookupWorkArtwork } from "../services/workArtwork";
import { getWorkLookupConfig, saveWorkLookupConfig, resetWorkLookupConfig, workLookupConfigPatchSchema } from "../services/siteSettings";
import { BilibiliLookupError, fetchBilibiliVideoMetadata, fetchBilibiliUserProfile } from "../services/bilibili";

export const adminRoutes = new Hono<AppEnv>();
const db = (c: Context<AppEnv>) => createDb(c.env.DB!);
const now = () => new Date().toISOString();
const nonempty = z.string().trim().min(1);
const nullable = z.string().nullable().optional();
const optionalUrl = z.string().trim().refine((s) => {
  if (!s) return true;
  try { return /^https?:\/\//i.test(s) && ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; }
}).transform((s) => s || null).nullable().optional();
const nullableId = nonempty.nullable().optional();
const workSchema = z.object({
  slug: nonempty.optional(), category: z.enum(WORK_CATEGORY_VALUES), title: nonempty,
  aliases: z.array(z.string()).optional(), progressStatus: z.enum(["planned", "in_progress", "completed", "paused", "dropped"]).optional(),
  totalEpisodes: z.number().int().positive().nullable().optional(), externalRef: nullable, coverUrl: nullable, posterUrl: nullable,
}).strict();
const tagSchema = z.object({ name: nonempty }).strict();
const uploaderSchema = z.object({
  uid: z.string().trim().refine((s) => normalizeBilibiliUid(s) !== null).transform((s) => normalizeBilibiliUid(s)!),
  name: z.string().trim().optional(),
  defaultSourceType: z.enum(["official", "archive_group", "wild_backup", "clip"]).optional(),
  isTracked: z.boolean().optional(),
  status: z.enum(["active", "retired"]).optional(),
}).strict();
const contributorSchema = z.object({
  uid: z.string().trim().refine((s) => !s || normalizeBilibiliUid(s) !== null).transform((s) => s ? normalizeBilibiliUid(s) : null).nullable().optional(),
  name: z.string().trim().optional(), role: nonempty.optional(), contributionNote: nullable,
  linkUrl: z.string().trim().refine((s) => { if (!s) return true; try { return /^https?:\/\//i.test(s) && ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } }).transform((s) => s || null).nullable().optional(),
}).strict();
const status = z.enum(["draft", "published", "archived"]);
const streamCategoryEnum = z.enum(STREAM_CATEGORY_VALUES);
const workProgressSchema = z.object({ episodeEnd: z.number().int().positive().nullable().optional(), progressNote: nullable }).strict();
const streamWorkSchema = workProgressSchema.extend({ workId: nonempty }).strict();
const streamSchema = z.object({
  title: nonempty, streamDate: z.iso.date(), startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  status: status.optional(), tagIds: z.array(nonempty).refine((ids) => new Set(ids).size === ids.length, "Duplicate tag IDs").optional(),
  categories: z.array(streamCategoryEnum).refine((list) => new Set(list).size === list.length, "Duplicate stream categories").optional(),
  works: z.array(streamWorkSchema).refine((list) => new Set(list.map((x) => x.workId)).size === list.length).optional(),
}).strict();
const sourceSchema = z.object({
  bvid: nonempty.refine((s) => normalizeBvid(s) !== null, "Invalid Bilibili BV ID"),
  title: nonempty, uploaderName: nonempty, uploaderUid: nullable, uploaderId: nullableId,
  sourceType: z.enum(["official", "archive_group", "wild_backup", "clip"]),
  availability: z.enum(["active", "reported", "broken"]).optional(),
  pages: z.array(z.object({ page: z.number().int().positive(), part: z.string(), durationSec: z.number().nonnegative() }).strict()).optional(),
  lastCheckedAt: nullable, coverUrl: optionalUrl,
}).strict();
const segmentType = z.enum(SEGMENT_TYPE_VALUES);
const segmentSchema = z.object({
  sourceId: nonempty, workId: nullableId, segmentType: segmentType.nullable().optional(), title: nonempty,
  pageNum: z.number().int().positive().optional(), startSec: z.number().int().nonnegative().optional(),
  endSec: z.number().int().nonnegative().nullable().optional(),
}).strict();
const parseSchema = z.object({ rawText: z.string(), defaultPageNum: z.number().int().positive().optional(), defaultSegmentType: segmentType.nullable().optional() }).strict();
const importSchema = parseSchema.extend({ sourceId: nonempty, mode: z.enum(["append", "replace"]) }).strict();
class ApiError extends Error { constructor(public status: 400 | 404 | 409, message: string, public details?: unknown) { super(message); } }
async function body<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  let json: unknown;
  try { json = await c.req.json(); } catch { throw new ApiError(400, "Invalid JSON body", []); }
  const result = schema.safeParse(json);
  if (!result.success) throw new ApiError(400, "Invalid request body", result.error.issues);
  return result.data;
}
function missing(): never { throw new ApiError(404, "Not Found"); }
function invalid(message: string): never { throw new ApiError(400, message, []); }
adminRoutes.onError((error, c) => {
  if (error instanceof ApiError) return c.json({ ok: false, error: error.message, ...(error.status === 400 ? { details: error.details ?? [] } : {}) }, error.status);
  if (error instanceof BilibiliLookupError) return c.json({ ok: false, error: error.message }, error.status);
  if (isUniqueConstraintError(error)) return c.json({ ok: false, error: "Unique constraint conflict" }, 409);
  return c.json({ ok: false, error: "Internal Server Error" }, 500);
});
adminRoutes.use("*", async (c, next) => {
  if (!c.env?.DB) return c.json({ ok: false, error: "D1 database binding is not configured" }, 503);
  await next();
});
adminRoutes.get("/settings/work-lookup", async (c) => c.json({ ok: true, ...await getWorkLookupConfig(db(c)) }));
adminRoutes.put("/settings/work-lookup", async (c) => {
  const data = await body(c, workLookupConfigPatchSchema);
  return c.json({ ok: true, ...await saveWorkLookupConfig(db(c), data) });
});
adminRoutes.delete("/settings/work-lookup", async (c) => c.json({ ok: true, ...await resetWorkLookupConfig(db(c)) }));

adminRoutes.get("/uploaders", async (c) => {
  const { status, q } = c.req.query(); const query = q?.trim().toLowerCase();
  const items = (await db(c).select().from(uploaders)).map(toUploaderDto).filter((x) =>
    (!status || x.status === status) && (!query || [x.name, x.uid].some((v) => v.toLowerCase().includes(query))));
  return c.json({ ok: true, items: sortUploaders(items) });
});
adminRoutes.post("/uploaders", async (c) => {
  const data = await body(c, uploaderSchema); const { uid, isTracked, name: inputName, ...rest } = data;
  const profile = inputName ? { name: inputName, avatarUrl: null } : await fetchBilibiliUserProfile(uid);
  const id = crypto.randomUUID(); const timestamp = now();
  await db(c).insert(uploaders).values({ ...rest, ...profile, uid,
    ...(isTracked === undefined ? {} : { isTracked: Number(isTracked) }), id, createdAt: timestamp, updatedAt: timestamp });
  const [row] = await db(c).select().from(uploaders).where(eq(uploaders.id, id));
  return c.json({ ok: true, item: toUploaderDto(row) }, 201);
});
adminRoutes.post("/uploaders/:id/sync", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [row] = await database.select().from(uploaders).where(eq(uploaders.id, id)); if (!row) missing();
  const profile = await fetchBilibiliUserProfile(row.uid);
  await database.update(uploaders).set({ ...profile, updatedAt: now() }).where(eq(uploaders.id, id));
  const [updated] = await database.select().from(uploaders).where(eq(uploaders.id, id)); return c.json({ ok: true, item: toUploaderDto(updated) });
});
adminRoutes.get("/uploaders/:id", async (c) => {
  const [row] = await db(c).select().from(uploaders).where(eq(uploaders.id, c.req.param("id")));
  if (!row) missing(); return c.json({ ok: true, item: toUploaderDto(row) });
});
adminRoutes.patch("/uploaders/:id", async (c) => {
  const data = await body(c, uploaderSchema.partial()); const database = db(c); const id = c.req.param("id");
  const [old] = await database.select().from(uploaders).where(eq(uploaders.id, id)); if (!old) missing();
  if (data.name === "") invalid("Uploader name cannot be empty");
  const { isTracked, ...rest } = data;
  await database.update(uploaders).set({ ...rest,
    ...(isTracked === undefined ? {} : { isTracked: Number(isTracked) }), updatedAt: now() }).where(eq(uploaders.id, id));
  const [row] = await database.select().from(uploaders).where(eq(uploaders.id, id)); return c.json({ ok: true, item: toUploaderDto(row) });
});
adminRoutes.delete("/uploaders/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [old] = await database.select().from(uploaders).where(eq(uploaders.id, id));
  if (!old) missing(); await database.delete(uploaders).where(eq(uploaders.id, id)); return c.json({ ok: true, id });
});
adminRoutes.get("/bilibili/video", async (c) => {
  const bvid = normalizeBvid(c.req.query("bvid") ?? ""); if (!bvid) invalid("Invalid Bilibili BV ID");
  const metadata = await fetchBilibiliVideoMetadata(bvid);
  let matchedUploader = matchUploaderByUid((await db(c).select().from(uploaders)).map(toUploaderDto), metadata.uploaderUid);
  const newName = metadata.uploaderName.trim();
  if (matchedUploader && ((newName && newName !== matchedUploader.name.trim()) || metadata.uploaderAvatarUrl !== matchedUploader.avatarUrl)) {
    await db(c).update(uploaders).set({ name: newName || matchedUploader.name, avatarUrl: metadata.uploaderAvatarUrl, updatedAt: now() }).where(eq(uploaders.id, matchedUploader.id));
    const [updated] = await db(c).select().from(uploaders).where(eq(uploaders.id, matchedUploader.id));
    matchedUploader = toUploaderDto(updated);
  }
  return c.json({ ok: true, item: { ...metadata, matchedUploader, suggestedSourceType: matchedUploader?.defaultSourceType ?? "wild_backup" } });
});

adminRoutes.get("/contributors", async (c) => {
  const q = c.req.query("q")?.trim().toLowerCase();
  const rows = await db(c).select().from(contributors).orderBy(contributors.createdAt, contributors.id);
  return c.json({ ok: true, items: rows.filter((row) => !q || [row.name, row.uid, row.role, row.contributionNote].some((value) => value?.toLowerCase().includes(q))).map(toContributorDto) });
});
adminRoutes.post("/contributors", async (c) => {
  const data = await body(c, contributorSchema); if (!data.uid && !data.name) invalid("请至少填写 B 站 UID 或贡献者名称");
  const profile = data.name ? { name: data.name, avatarUrl: null } : await fetchBilibiliUserProfile(data.uid!);
  const id = crypto.randomUUID(); const timestamp = now();
  await db(c).insert(contributors).values({ ...data, ...profile, uid: data.uid ?? null, id, createdAt: timestamp, updatedAt: timestamp });
  const [row] = await db(c).select().from(contributors).where(eq(contributors.id, id)); return c.json({ ok: true, item: toContributorDto(row) }, 201);
});
adminRoutes.patch("/contributors/:id", async (c) => {
  const data = await body(c, contributorSchema); if (data.name === "") invalid("贡献者名称不能为空");
  const database = db(c); const id = c.req.param("id"); const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); if (!row) missing();
  await database.update(contributors).set({ ...data, updatedAt: now() }).where(eq(contributors.id, id));
  const [updated] = await database.select().from(contributors).where(eq(contributors.id, id)); return c.json({ ok: true, item: toContributorDto(updated) });
});
adminRoutes.post("/contributors/:id/sync", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); if (!row) missing();
  if (!row.uid) invalid("该贡献者未绑定 B 站 UID，无法自动同步");
  const profile = await fetchBilibiliUserProfile(row.uid);
  await database.update(contributors).set({ ...profile, updatedAt: now() }).where(eq(contributors.id, id));
  const [updated] = await database.select().from(contributors).where(eq(contributors.id, id)); return c.json({ ok: true, item: toContributorDto(updated) });
});
adminRoutes.delete("/contributors/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [row] = await database.select().from(contributors).where(eq(contributors.id, id)); if (!row) missing();
  await database.delete(contributors).where(eq(contributors.id, id)); return c.json({ ok: true, id });
});

adminRoutes.get("/works", async (c) => {
  let rows = await db(c).select().from(works);
  const { category, progressStatus, q } = c.req.query();
  rows = rows.filter((x) => (!category || x.category === category) && (!progressStatus || x.progressStatus === progressStatus) && (!q || x.searchText.includes(normalizeSearchText([q]))));
  return c.json({ ok: true, items: await attachWorksProgress(db(c), rows) });
});
adminRoutes.get("/works/lookup", async (c) => {
  const query = c.req.query("q")?.trim(); if (!query) invalid("Query is required");
  const parsed = z.enum([...WORK_CATEGORY_VALUES, "all"]).safeParse(c.req.query("category")?.trim() || "all");
  if (!parsed.success) invalid("Invalid work category");
  const config = (await getWorkLookupConfig(db(c))).config;
  const result = await lookupExternalWorks({ query, category: parsed.data, tmdbToken: c.env.TMDB_API_TOKEN, config });
  const rows = await db(c).select({ id: works.id, externalRef: works.externalRef }).from(works);
  return c.json({ ok: true, items: result.items.map((item) => ({ ...item, existingWorkId: rows.find((row) => row.externalRef === item.externalRef)?.id ?? null })),
    tmdbConfigured: Boolean(c.env.TMDB_API_TOKEN?.trim()), warnings: result.warnings });
});
adminRoutes.post("/works/batch", async (c) => {
  const { items } = await body(c, z.object({ items: z.array(workSchema).min(1).max(30) }).strict());
  const database = db(c);
  const created: NonNullable<Awaited<ReturnType<typeof getWorkDto>>>[] = [];
  const existing: NonNullable<Awaited<ReturnType<typeof getWorkDto>>>[] = [];
  for (const item of items) {
    const externalRef = item.externalRef?.trim() || null;
    if (externalRef) {
      const [row] = await database.select().from(works).where(eq(works.externalRef, externalRef));
      if (row) { existing.push((await getWorkDto(database, row.id))!); continue; }
    }
    const { aliases = [], slug, ...rest } = item;
    const id = crypto.randomUUID(); const timestamp = now();
    const finalSlug = slug ?? await ensureUniqueSlug(database, works, buildSlugBase([item.title, ...aliases], "work"));
    try {
      await database.insert(works).values({ ...rest, externalRef, slug: finalSlug, id, aliasesJson: JSON.stringify(aliases),
        searchText: buildWorkSearchText({ title: item.title, aliases }), createdAt: timestamp, updatedAt: timestamp });
    } catch (error) {
      if (externalRef && isUniqueConstraintError(error)) {
        const [row] = await database.select().from(works).where(eq(works.externalRef, externalRef));
        if (row) { existing.push((await getWorkDto(database, row.id))!); continue; }
      }
      throw error;
    }
    created.push((await getWorkDto(database, id))!);
  }
  return c.json({ ok: true, created, existing }, 201);
});
adminRoutes.post("/works", async (c) => {
  const data = await body(c, workSchema); const timestamp = now(); const id = crypto.randomUUID();
  const { aliases = [], slug, ...rest } = data;
  const finalSlug = slug ?? await ensureUniqueSlug(db(c), works, buildSlugBase([data.title, ...aliases], "work"));
  await db(c).insert(works).values({ ...rest, slug: finalSlug, id, aliasesJson: JSON.stringify(aliases), searchText: buildWorkSearchText({ title: data.title, aliases }), createdAt: timestamp, updatedAt: timestamp });
  return c.json({ ok: true, item: await getWorkDto(db(c), id) }, 201);
});
adminRoutes.get("/works/:id", async (c) => {
  const item = await getWorkDto(db(c), c.req.param("id"));
  if (!item) missing(); return c.json({ ok: true, item });
});
adminRoutes.get("/works/:id/artwork", async (c) => {
  const work = await getWorkDto(db(c), c.req.param("id")); if (!work) missing();
  const item = await lookupWorkArtwork({ title: work.title, aliases: work.aliases, category: work.category,
    externalRef: work.externalRef, query: c.req.query("q")?.trim() || undefined, tmdbToken: c.env.TMDB_API_TOKEN,
    config: (await getWorkLookupConfig(db(c))).config });
  return c.json({ ok: true, item });
});
adminRoutes.patch("/works/:id", async (c) => {
  const data = await body(c, workSchema.partial()); const database = db(c); const id = c.req.param("id");
  const [old] = await database.select().from(works).where(eq(works.id, id)); if (!old) missing();
  const aliases = data.aliases ?? toWorkDto(old).aliases; const { aliases: _aliases, ...rest } = data;
  await database.update(works).set({ ...rest, aliasesJson: JSON.stringify(aliases), searchText: buildWorkSearchText({ title: data.title ?? old.title, aliases }), updatedAt: now() }).where(eq(works.id, id));
  await rebuildStreamsForWork(database, id);
  return c.json({ ok: true, item: await getWorkDto(database, id) });
});
adminRoutes.delete("/works/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [old] = await database.select().from(works).where(eq(works.id, id)); if (!old) missing();
  const affected = await database.selectDistinct({ id: segments.streamId }).from(segments).where(eq(segments.workId, id));
  const linked = await database.selectDistinct({ id: streamWorks.streamId }).from(streamWorks).where(eq(streamWorks.workId, id));
  await database.delete(works).where(eq(works.id, id)); for (const streamId of new Set([...affected, ...linked].map((row) => row.id))) await rebuildStreamSearchText(database, streamId);
  return c.json({ ok: true, id });
});
adminRoutes.get("/tags", async (c) => {
  const { q } = c.req.query(); const rows = await db(c).select().from(tags);
  return c.json({ ok: true, items: rows.filter((x) => !q || normalizeSearchText([x.name, x.slug]).includes(normalizeSearchText([q]))).map(toTagDto) });
});
adminRoutes.post("/tags", async (c) => {
  const data = await body(c, tagSchema); const id = crypto.randomUUID(); const slug = await ensureUniqueSlug(db(c), tags, data.name); await db(c).insert(tags).values({ ...data, id, slug });
  const [row] = await db(c).select().from(tags).where(eq(tags.id, id)); return c.json({ ok: true, item: toTagDto(row) }, 201);
});
adminRoutes.patch("/tags/:id", async (c) => {
  const data = await body(c, tagSchema); const database = db(c); const id = c.req.param("id");
  const [old] = await database.select().from(tags).where(eq(tags.id, id)); if (!old) missing();
  if (Object.keys(data).length) await database.update(tags).set(data).where(eq(tags.id, id));
  await rebuildStreamsForTag(database, id); const [row] = await database.select().from(tags).where(eq(tags.id, id));
  return c.json({ ok: true, item: toTagDto(row) });
});
adminRoutes.delete("/tags/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [old] = await database.select().from(tags).where(eq(tags.id, id)); if (!old) missing();
  const affected = await database.select({ id: streamTags.streamId }).from(streamTags).where(eq(streamTags.tagId, id));
  await database.delete(tags).where(eq(tags.id, id)); for (const row of affected) await rebuildStreamSearchText(database, row.id);
  return c.json({ ok: true, id });
});

async function validateTags(database: ReturnType<typeof createDb>, ids: string[]) {
  for (const id of ids) { const [tag] = await database.select().from(tags).where(eq(tags.id, id)); if (!tag) invalid("Unknown tag ID"); }
}
async function validateUploader(database: ReturnType<typeof createDb>, id?: string | null) {
  if (id) { const [row] = await database.select().from(uploaders).where(eq(uploaders.id, id)); if (!row) invalid("Unknown uploader ID"); }
}
async function validateLinks(database: ReturnType<typeof createDb>, streamId: string, sourceId?: string | null, workId?: string | null) {
  if (sourceId) { const [source] = await database.select().from(videoSources).where(and(eq(videoSources.id, sourceId), eq(videoSources.streamId, streamId))); if (!source) invalid("Source does not belong to stream"); }
  if (workId) { const [work] = await database.select().from(works).where(eq(works.id, workId)); if (!work) invalid("Unknown work ID"); }
}
adminRoutes.get("/streams", async (c) => {
  const database = db(c); const { status: filter, category, q } = c.req.query();
  const rows = await database.select().from(streams).orderBy(desc(streams.streamDate), desc(streams.startTime), desc(streams.createdAt));
  const items = await Promise.all(rows.filter((x) => (!filter || x.status === filter) && (!q || x.searchText.includes(normalizeSearchText([q])))).map(async (row) => {
    const detail = (await getStreamDetail(database, row.id))!;
    return { ...toStreamSummaryDto(row, detail.categories), sourceCount: detail.sources.length, segmentCount: detail.segments.length, tags: detail.tags, works: detail.works,
      coverUrl: detail.sources.find((source) => source.coverUrl)?.coverUrl ?? null };
  }));
  const filtered = items.filter((item) => !category || item.categories.some((value) => value === category));
  return c.json({ ok: true, items: filtered });
});
adminRoutes.post("/streams", async (c) => {
  const data = await body(c, streamSchema); const database = db(c); const { tagIds = [], categories = [], works: workLinks = [], ...rest } = data;
  await validateTags(database, tagIds); for (const link of workLinks) await validateLinks(database, "", undefined, link.workId); const id = crypto.randomUUID(); const timestamp = now();
  await database.insert(streams).values({ ...rest, id, createdAt: timestamp, updatedAt: timestamp });
  if (tagIds.length) await database.insert(streamTags).values(tagIds.map((tagId) => ({ streamId: id, tagId })));
  if (categories.length) await database.insert(streamCategories).values(categories.map((category) => ({ streamId: id, category })));
  if (workLinks.length) await database.insert(streamWorks).values(workLinks.map((link) => ({ ...link, streamId: id, createdAt: timestamp, updatedAt: timestamp })));
  await rebuildStreamSearchText(database, id); return c.json({ ok: true, item: await getStreamDetail(database, id) }, 201);
});
adminRoutes.get("/streams/:id", async (c) => {
  const item = await getStreamDetail(db(c), c.req.param("id")); if (!item) missing(); return c.json({ ok: true, item });
});
adminRoutes.patch("/streams/:id", async (c) => {
  const data = await body(c, streamSchema.partial()); const database = db(c); const id = c.req.param("id");
  if (!await getStreamDetail(database, id)) missing();
  const { tagIds, categories, works: workLinks, ...rest } = data; if (tagIds) await validateTags(database, tagIds);
  if (workLinks) for (const link of workLinks) await validateLinks(database, id, undefined, link.workId);
  await database.update(streams).set({ ...rest, updatedAt: now() }).where(eq(streams.id, id));
  if (tagIds) { await database.delete(streamTags).where(eq(streamTags.streamId, id)); if (tagIds.length) await database.insert(streamTags).values(tagIds.map((tagId) => ({ streamId: id, tagId }))); }
  if (categories) { await database.delete(streamCategories).where(eq(streamCategories.streamId, id)); if (categories.length) await database.insert(streamCategories).values(categories.map((category) => ({ streamId: id, category }))); }
  if (workLinks) { await database.delete(streamWorks).where(eq(streamWorks.streamId, id)); if (workLinks.length) { const timestamp = now(); await database.insert(streamWorks).values(workLinks.map((link) => ({ ...link, streamId: id, createdAt: timestamp, updatedAt: timestamp }))); } }
  await rebuildStreamSearchText(database, id); return c.json({ ok: true, item: await getStreamDetail(database, id) });
});
adminRoutes.patch("/streams/:id/status", async (c) => {
  const data = await body(c, z.object({ status }).strict()); const database = db(c); const id = c.req.param("id");
  if (!await getStreamDetail(database, id)) missing(); await database.update(streams).set({ status: data.status, updatedAt: now() }).where(eq(streams.id, id));
  return c.json({ ok: true, item: await getStreamDetail(database, id) });
});
adminRoutes.delete("/streams/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); if (!await getStreamDetail(database, id)) missing();
  await database.delete(streams).where(eq(streams.id, id)); return c.json({ ok: true, id });
});
adminRoutes.put("/streams/:streamId/works/:workId", async (c) => {
  const data = await body(c, workProgressSchema); const database = db(c); const streamId = c.req.param("streamId"); const workId = c.req.param("workId");
  if (!await getStreamDetail(database, streamId)) missing();
  const [work] = await database.select().from(works).where(eq(works.id, workId)); if (!work) missing();
  const timestamp = now();
  await database.insert(streamWorks).values({ ...data, streamId, workId, createdAt: timestamp, updatedAt: timestamp })
    .onConflictDoUpdate({ target: [streamWorks.streamId, streamWorks.workId], set: { ...data, updatedAt: timestamp } });
  await rebuildStreamSearchText(database, streamId);
  const item = (await getStreamDetail(database, streamId))!.works.find((link) => link.workId === workId)!;
  const suggestComplete = work.totalEpisodes != null && item.episodeEnd != null && item.episodeEnd >= work.totalEpisodes && work.progressStatus !== "completed";
  return c.json({ ok: true, item, suggestComplete });
});
adminRoutes.delete("/streams/:streamId/works/:workId", async (c) => {
  const database = db(c); const streamId = c.req.param("streamId"); const workId = c.req.param("workId");
  const [link] = await database.select().from(streamWorks).where(and(eq(streamWorks.streamId, streamId), eq(streamWorks.workId, workId)));
  if (!link) missing(); await database.delete(streamWorks).where(and(eq(streamWorks.streamId, streamId), eq(streamWorks.workId, workId)));
  await rebuildStreamSearchText(database, streamId); return c.json({ ok: true, workId });
});
adminRoutes.post("/streams/:streamId/sources", async (c) => {
  const data = await body(c, sourceSchema); const database = db(c); const streamId = c.req.param("streamId");
  await validateUploader(database, data.uploaderId);
  if (!await getStreamDetail(database, streamId)) missing(); const id = crypto.randomUUID(); const timestamp = now(); const { pages, ...rest } = data;
  await database.insert(videoSources).values({ ...rest, bvid: normalizeBvid(data.bvid)!, pagesJson: pages ? JSON.stringify(pages) : null, id, streamId, createdAt: timestamp, updatedAt: timestamp });
  const [row] = await database.select().from(videoSources).where(eq(videoSources.id, id)); return c.json({ ok: true, item: toVideoSourceDto(row) }, 201);
});
adminRoutes.patch("/sources/:id", async (c) => {
  const data = await body(c, sourceSchema.partial()); const database = db(c); const id = c.req.param("id");
  await validateUploader(database, data.uploaderId);
  const [old] = await database.select().from(videoSources).where(eq(videoSources.id, id)); if (!old) missing();
  const { pages, bvid, ...rest } = data;
  await database.update(videoSources).set({ ...rest, ...(bvid === undefined ? {} : { bvid: normalizeBvid(bvid)! }), ...(pages === undefined ? {} : { pagesJson: JSON.stringify(pages) }), updatedAt: now() }).where(eq(videoSources.id, id));
  const [row] = await database.select().from(videoSources).where(eq(videoSources.id, id)); return c.json({ ok: true, item: toVideoSourceDto(row) });
});
adminRoutes.post("/sources/:id/sync", async (c) => {
  const database = db(c); const id = c.req.param("id");
  const [old] = await database.select().from(videoSources).where(eq(videoSources.id, id)); if (!old) missing();
  const metadata = await fetchBilibiliVideoMetadata(old.bvid); const timestamp = now();
  await database.update(videoSources).set({ title: metadata.title, coverUrl: metadata.coverUrl,
    pagesJson: JSON.stringify(metadata.pages), uploaderName: metadata.uploaderName,
    uploaderUid: metadata.uploaderUid || null, lastCheckedAt: timestamp, updatedAt: timestamp }).where(eq(videoSources.id, id));
  const [linked] = old.uploaderId ? await database.select().from(uploaders).where(eq(uploaders.id, old.uploaderId)) : [];
  const [matched] = !linked && metadata.uploaderUid ? await database.select().from(uploaders).where(eq(uploaders.uid, metadata.uploaderUid)) : [];
  const uploader = linked ?? matched;
  if (uploader) await database.update(uploaders).set({ name: metadata.uploaderName.trim() || uploader.name,
    avatarUrl: metadata.uploaderAvatarUrl, updatedAt: timestamp }).where(eq(uploaders.id, uploader.id));
  const [row] = await database.select().from(videoSources).where(eq(videoSources.id, id));
  return c.json({ ok: true, item: toVideoSourceDto(row, linked ? metadata.uploaderAvatarUrl : null) });
});
adminRoutes.delete("/sources/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [old] = await database.select().from(videoSources).where(eq(videoSources.id, id)); if (!old) missing();
  await database.delete(videoSources).where(eq(videoSources.id, id)); await rebuildStreamSearchText(database, old.streamId); return c.json({ ok: true, id });
});
adminRoutes.post("/segments/parse", async (c) => {
  const data = await body(c, parseSchema); return c.json({ ok: true, ...parseTimelineText(data.rawText, data) });
});
adminRoutes.post("/streams/:streamId/segments", async (c) => {
  const data = await body(c, segmentSchema); const database = db(c); const streamId = c.req.param("streamId");
  if (!await getStreamDetail(database, streamId)) missing(); await validateLinks(database, streamId, data.sourceId, data.workId);
  if (data.endSec != null && data.endSec <= (data.startSec ?? 0)) invalid("endSec must be greater than startSec");
  const id = crypto.randomUUID(); const timestamp = now(); await database.insert(segments).values({ ...data, id, streamId, createdAt: timestamp, updatedAt: timestamp });
  if (data.workId) await database.insert(streamWorks).values({ streamId, workId: data.workId, createdAt: timestamp, updatedAt: timestamp }).onConflictDoNothing();
  await rebuildStreamSearchText(database, streamId); const [row] = await database.select().from(segments).where(eq(segments.id, id)); return c.json({ ok: true, item: toSegmentDto(row) }, 201);
});
adminRoutes.patch("/segments/:id", async (c) => {
  const data = await body(c, segmentSchema.partial()); const database = db(c); const id = c.req.param("id");
  const [old] = await database.select().from(segments).where(eq(segments.id, id)); if (!old) missing();
  const nextStart = data.startSec ?? old.startSec;
  const nextEnd = data.endSec === undefined ? old.endSec : data.endSec;
  if (nextEnd != null && nextEnd <= nextStart) invalid("endSec must be greater than startSec");
  await validateLinks(database, old.streamId, data.sourceId, data.workId); const timestamp = now();
  await database.update(segments).set({ ...data, updatedAt: timestamp }).where(eq(segments.id, id));
  if (data.workId) await database.insert(streamWorks).values({ streamId: old.streamId, workId: data.workId, createdAt: timestamp, updatedAt: timestamp }).onConflictDoNothing();
  await rebuildStreamSearchText(database, old.streamId); const [row] = await database.select().from(segments).where(eq(segments.id, id)); return c.json({ ok: true, item: toSegmentDto(row) });
});
adminRoutes.delete("/segments/:id", async (c) => {
  const database = db(c); const id = c.req.param("id"); const [old] = await database.select().from(segments).where(eq(segments.id, id)); if (!old) missing();
  await database.delete(segments).where(eq(segments.id, id)); await rebuildStreamSearchText(database, old.streamId); return c.json({ ok: true, id });
});
adminRoutes.post("/streams/:streamId/segments/import", async (c) => {
  const data = await body(c, importSchema); const database = db(c); const streamId = c.req.param("streamId");
  if (!await getStreamDetail(database, streamId)) missing(); await validateLinks(database, streamId, data.sourceId);
  const parsed = parseTimelineText(data.rawText, data); const timestamp = now();
  if (data.mode === "replace" && parsed.segments.length === 0) throw new ApiError(400, "No valid timeline segments parsed; replace aborted", parsed.warnings);
  const values = parsed.segments.map((node) => ({ ...node, id: crypto.randomUUID(), streamId, sourceId: data.sourceId, createdAt: timestamp, updatedAt: timestamp }));
  if (data.mode === "replace") await database.delete(segments).where(and(eq(segments.streamId, streamId), eq(segments.sourceId, data.sourceId)));
  if (values.length) await database.insert(segments).values(values);
  await database.update(streams).set({ aiRawMeta: JSON.stringify({ source: "rule_import", importedAt: timestamp, rawText: data.rawText }), updatedAt: timestamp }).where(eq(streams.id, streamId));
  await rebuildStreamSearchText(database, streamId);
  const items = values.map((row) => toSegmentDto({ ...row, workId: null, endSec: row.endSec ?? null }));
  return c.json({ ok: true, importedCount: items.length, items, warnings: parsed.warnings }, 201);
});
