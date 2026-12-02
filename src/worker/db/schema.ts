import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const liveSessions = sqliteTable("live_sessions", {
  liveId: text("live_id").primaryKey(), source: text("source").notNull(), streamerUid: text("streamer_uid").notNull(),
  roomId: text("room_id"), title: text("title").notNull(), titleHistoryJson: text("title_history_json").notNull().default("[]"),
  parentArea: text("parent_area"), area: text("area"), coverUrl: text("cover_url"),
  startMs: integer("start_ms").notNull(), stopMs: integer("stop_ms"), lastSeenMs: integer("last_seen_ms"),
  durationSec: integer("duration_sec"), streamDate: text("stream_date").notNull(), startTime: text("start_time").notNull(),
  isFinish: integer("is_finish").notNull().default(0), danmakusCount: integer("danmakus_count"), totalIncome: real("total_income"),
  watchCount: integer("watch_count"), rawJson: text("raw_json"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_live_sessions_uid_finish_start").on(t.streamerUid, t.isFinish, t.startMs), index("idx_live_sessions_date_start").on(t.streamDate, t.startMs)]);

export const works = sqliteTable("works", {
  id: text("id").primaryKey(), slug: text("slug").notNull().unique(), category: text("category").notNull(), title: text("title").notNull(),
  aliasesJson: text("aliases_json").notNull().default("[]"), status: text("status").notNull().default("in_progress"), currentEpisode: integer("current_episode"), totalEpisodes: integer("total_episodes"), progressSummary: text("progress_summary"),
  externalRef: text("external_ref").unique(), coverUrl: text("cover_url"), posterUrl: text("poster_url"), searchText: text("search_text").notNull().default(""),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_works_category_status").on(t.category, t.status)]);
export const streams = sqliteTable("streams", {
  id: text("id").primaryKey(), streamDate: text("stream_date").notNull(), startTime: text("start_time"), durationSec: integer("duration_sec"), title: text("title").notNull(),
  quickTagsJson: text("quick_tags_json").notNull().default("[]"), externalLiveId: text("external_live_id").unique(), status: text("status").notNull().default("draft"), aiDraftJson: text("ai_draft_json"),
  searchText: text("search_text").notNull().default(""), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_streams_status_date_time").on(t.status, t.streamDate, t.startTime)]);
export const streamWorks = sqliteTable("stream_works", {
  streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }), workId: text("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  episodeEnd: integer("episode_end"), progressNote: text("progress_note"), sortOrder: integer("sort_order").notNull().default(0), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [primaryKey({ columns: [t.streamId, t.workId] }), index("idx_stream_works_work_stream").on(t.workId, t.streamId)]);
export const streamVideos = sqliteTable("stream_videos", {
  id: text("id").primaryKey(), streamId: text("stream_id").notNull().references(() => streams.id, { onDelete: "cascade" }), bvid: text("bvid").notNull(), title: text("title").notNull(),
  uploaderUid: text("uploader_uid"), uploaderName: text("uploader_name").notNull(), coverUrl: text("cover_url"), availability: text("availability").notNull().default("active"),
  partIndex: integer("part_index"), partLabel: text("part_label"),
  pagesJson: text("pages_json"), workAnchorsJson: text("work_anchors_json").notNull().default("{}"), chapterNotesJson: text("chapter_notes_json"), lastCheckedAt: text("last_checked_at"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [uniqueIndex("uq_stream_videos_stream_bvid").on(t.streamId, t.bvid), index("idx_stream_videos_stream_availability_created").on(t.streamId, t.availability, t.createdAt), index("idx_stream_videos_bvid").on(t.bvid), index("idx_stream_videos_uploader_uid").on(t.uploaderUid)]);
export const clips = sqliteTable("clips", {
  id: text("id").primaryKey(), bvid: text("bvid").notNull().unique(), workId: text("work_id").references(() => works.id, { onDelete: "set null" }), streamId: text("stream_id").references(() => streams.id, { onDelete: "set null" }),
  title: text("title").notNull(), uploaderUid: text("uploader_uid"), uploaderName: text("uploader_name").notNull(), coverUrl: text("cover_url"), durationSec: integer("duration_sec"), pubDate: text("pub_date"),
  availability: text("availability").notNull().default("active"), lastCheckedAt: text("last_checked_at"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_clips_work_availability_pubdate").on(t.workId, t.availability, t.pubDate), index("idx_clips_stream").on(t.streamId), index("idx_clips_uploader_uid").on(t.uploaderUid)]);
export const trackedUps = sqliteTable("tracked_ups", {
  uid: text("uid").primaryKey(), name: text("name").notNull(), avatarUrl: text("avatar_url"), role: text("role").notNull(), isActive: integer("is_active").notNull().default(1), showInThanks: integer("show_in_thanks").notNull().default(1), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});
export const contributors = sqliteTable("contributors", {
  id: text("id").primaryKey(), uid: text("uid").unique(), name: text("name").notNull(), avatarUrl: text("avatar_url"), role: text("role").notNull().default("特别鸣谢"), contributionNote: text("contribution_note"), linkUrl: text("link_url"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_contributors_created").on(t.createdAt)]);
export const blocklist = sqliteTable("blocklist", { targetType: text("target_type").notNull(), targetValue: text("target_value").notNull(), targetName: text("target_name"), reason: text("reason"), createdAt: text("created_at").notNull() }, t => [primaryKey({ columns: [t.targetType, t.targetValue] })]);
export const siteSettings = sqliteTable("site_settings", { key: text("key").primaryKey(), valueJson: text("value_json").notNull(), updatedAt: text("updated_at").notNull() });
export const suggestions = sqliteTable("suggestions", {
  id: text("id").primaryKey(), type: text("type").notNull(), targetWorkId: text("target_work_id").references(() => works.id, { onDelete: "set null" }), targetStreamId: text("target_stream_id").references(() => streams.id, { onDelete: "set null" }),
  payloadJson: text("payload_json").notNull(), status: text("status").notNull().default("pending"), ipHash: text("ip_hash").notNull(), reviewNote: text("review_note"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_suggestions_status_created").on(t.status, t.createdAt), index("idx_suggestions_ip_created").on(t.ipHash, t.createdAt)]);
export const ingestJobs = sqliteTable("ingest_jobs", { id: text("id").primaryKey(), jobType: text("job_type").notNull(), idempotencyKey: text("idempotency_key").notNull().unique(), status: text("status").notNull(), summaryJson: text("summary_json"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull() });
