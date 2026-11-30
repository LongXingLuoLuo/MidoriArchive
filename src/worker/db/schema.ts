import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const siteSettings = sqliteTable("site_settings", {
  key: text("key").primaryKey(), valueJson: text("value_json").notNull(), updatedAt: text("updated_at").notNull(),
});
export const streams = sqliteTable("streams", {
  id: text("id").primaryKey(), streamDate: text("stream_date").notNull(), startTime: text("start_time"),
  title: text("title").notNull(), status: text("status").notNull().default("draft"),
  searchText: text("search_text").notNull().default(""), aiRawMeta: text("ai_raw_meta"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("idx_streams_status_date_time").on(t.status, t.streamDate, t.startTime)]);

export const streamCategories = sqliteTable("stream_categories", {
  streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
}, (t) => [
  primaryKey({ columns: [t.streamId, t.category] }),
  index("idx_stream_categories_category").on(t.category, t.streamId),
]);

export const uploaders = sqliteTable("uploaders", {
  id: text("id").primaryKey(), uid: text("uid").notNull().unique(), name: text("name").notNull(), avatarUrl: text("avatar_url"),
  defaultSourceType: text("default_source_type").notNull().default("archive_group"), isTracked: integer("is_tracked").notNull().default(1),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("idx_uploaders_status").on(t.status), index("idx_uploaders_tracked").on(t.isTracked)]);

export const contributors = sqliteTable("contributors", {
  id: text("id").primaryKey(), uid: text("uid").unique(), name: text("name").notNull(), avatarUrl: text("avatar_url"),
  role: text("role").notNull().default("特别鸣谢"), contributionNote: text("contribution_note"), linkUrl: text("link_url"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("idx_contributors_created").on(t.createdAt)]);

export const videoSources = sqliteTable("video_sources", {
  id: text("id").primaryKey(), streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }),
  bvid: text("bvid").notNull(), title: text("title").notNull(), uploaderName: text("uploader_name").notNull(),
  uploaderUid: text("uploader_uid"), uploaderId: text("uploader_id").references(() => uploaders.id, { onDelete: "set null" }), sourceType: text("source_type").notNull(),
  availability: text("availability").notNull().default("active"),
  pagesJson: text("pages_json"), lastCheckedAt: text("last_checked_at"), coverUrl: text("cover_url"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [
  index("idx_video_sources_stream_avail_type").on(t.streamId, t.availability, t.sourceType),
  index("idx_video_sources_bvid").on(t.bvid), uniqueIndex("uq_video_sources_stream_bvid").on(t.streamId, t.bvid),
  index("idx_video_sources_uploader_id").on(t.uploaderId),
]);

export const works = sqliteTable("works", {
  id: text("id").primaryKey(), slug: text("slug").notNull().unique(), category: text("category").notNull(),
  title: text("title").notNull(), aliasesJson: text("aliases_json").notNull().default("[]"),
  progressStatus: text("progress_status").notNull().default("in_progress"), totalEpisodes: integer("total_episodes"),
  externalRef: text("external_ref").unique(), coverUrl: text("cover_url"), posterUrl: text("poster_url"), searchText: text("search_text").notNull().default(""),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("idx_works_category_progress").on(t.category, t.progressStatus)]);

export const segments = sqliteTable("segments", {
  id: text("id").primaryKey(), streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }),
  sourceId: text("source_id").notNull().references(() => videoSources.id, { onDelete: "cascade" }),
  workId: text("work_id").references(() => works.id, { onDelete: "set null" }),
  segmentType: text("segment_type"), title: text("title").notNull(),
  pageNum: integer("page_num").notNull().default(1), startSec: integer("start_sec").notNull().default(0),
  endSec: integer("end_sec"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("idx_segments_source_pos").on(t.sourceId, t.pageNum, t.startSec),
  index("idx_segments_stream_source_pos").on(t.streamId, t.sourceId, t.pageNum, t.startSec), index("idx_segments_work_id").on(t.workId)]);

export const tags = sqliteTable("tags", {
  id: text("id").primaryKey(), slug: text("slug").notNull().unique(), name: text("name").notNull().unique(),
});

export const streamWorks = sqliteTable("stream_works", {
  streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }),
  workId: text("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  episodeEnd: integer("episode_end"), progressNote: text("progress_note"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [primaryKey({ columns: [t.streamId, t.workId] }), index("idx_stream_works_work_id").on(t.workId)]);

export const streamTags = sqliteTable("stream_tags", {
  streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }),
  tagId: text("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.streamId, t.tagId] })]);

export const submissions = sqliteTable("submissions", {
  id: text("id").primaryKey(), type: text("type").notNull(),
  targetStreamId: text("target_stream_id").references(() => streams.id, { onDelete: "set null" }),
  targetSourceId: text("target_source_id").references(() => videoSources.id, { onDelete: "set null" }),
  payloadJson: text("payload_json").notNull(), submitterNote: text("submitter_note"),
  status: text("status").notNull().default("pending"), ipHash: text("ip_hash").notNull(), reviewNote: text("review_note"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (t) => [index("idx_submissions_status_created").on(t.status, t.createdAt), index("idx_submissions_ip_created").on(t.ipHash, t.createdAt)]);

export const ingestJobs = sqliteTable("ingest_jobs", {
  id: text("id").primaryKey(), jobType: text("job_type").notNull(), idempotencyKey: text("idempotency_key").notNull().unique(),
  targetStreamId: text("target_stream_id").references(() => streams.id, { onDelete: "set null" }),
  status: text("status").notNull(), detailJson: text("detail_json"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});
