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
  isCommentary: integer("is_commentary").notNull().default(0),
  aliasesJson: text("aliases_json").notNull().default("[]"), status: text("status").notNull().default("in_progress"), currentEpisode: integer("current_episode"), totalEpisodes: integer("total_episodes"), progressSummary: text("progress_summary"),
  externalRef: text("external_ref").unique(), coverUrl: text("cover_url"), posterUrl: text("poster_url"), searchText: text("search_text").notNull().default(""),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_works_category_status").on(t.category, t.status)]);
export const streams = sqliteTable("streams", {
  id: text("id").primaryKey(), streamDate: text("stream_date").notNull(), startTime: text("start_time"), durationSec: integer("duration_sec"), title: text("title").notNull(),
  quickTagsJson: text("quick_tags_json").notNull().default("[]"), externalLiveId: text("external_live_id").unique(), status: text("status").notNull().default("draft"), autoPublished: integer("auto_published").notNull().default(0), aiDraftJson: text("ai_draft_json"),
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
  sortOrder: integer("sort_order"), isIncomplete: integer("is_incomplete").notNull().default(0), incompleteNote: text("incomplete_note"),
  pagesJson: text("pages_json"), workAnchorsJson: text("work_anchors_json").notNull().default("{}"), chapterNotesJson: text("chapter_notes_json"), lastCheckedAt: text("last_checked_at"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [uniqueIndex("uq_stream_videos_stream_bvid").on(t.streamId, t.bvid), index("idx_stream_videos_stream_availability_created").on(t.streamId, t.availability, t.createdAt), index("idx_stream_videos_bvid").on(t.bvid), index("idx_stream_videos_uploader_uid").on(t.uploaderUid)]);
export const clips = sqliteTable("clips", {
  id: text("id").primaryKey(), bvid: text("bvid").notNull().unique(), workId: text("work_id").references(() => works.id, { onDelete: "set null" }), streamId: text("stream_id").references(() => streams.id, { onDelete: "set null" }),
  title: text("title").notNull(), uploaderUid: text("uploader_uid"), uploaderName: text("uploader_name").notNull(), coverUrl: text("cover_url"), durationSec: integer("duration_sec"), pubDate: text("pub_date"),
  availability: text("availability").notNull().default("active"), lastCheckedAt: text("last_checked_at"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_clips_work_availability_pubdate").on(t.workId, t.availability, t.pubDate), index("idx_clips_stream").on(t.streamId), index("idx_clips_uploader_uid").on(t.uploaderUid)]);
export const trackedUps = sqliteTable("tracked_ups", {
  uid: text("uid").primaryKey(), name: text("name").notNull(), avatarUrl: text("avatar_url"), rolesJson: text("roles_json").notNull(), sourcePriority: integer("source_priority"), isActive: integer("is_active").notNull().default(1), showInThanks: integer("show_in_thanks").notNull().default(1), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});
export const contributors = sqliteTable("contributors", {
  id: text("id").primaryKey(), uid: text("uid").unique(), name: text("name").notNull(), avatarUrl: text("avatar_url"), role: text("role").notNull().default("特别鸣谢"), contributionNote: text("contribution_note"), linkUrl: text("link_url"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_contributors_created").on(t.createdAt)]);
export const blocklist = sqliteTable("blocklist", { targetType: text("target_type").notNull(), targetValue: text("target_value").notNull(), targetName: text("target_name"), reason: text("reason"), createdAt: text("created_at").notNull() }, t => [primaryKey({ columns: [t.targetType, t.targetValue] })]);
export const siteSettings = sqliteTable("site_settings", { key: text("key").primaryKey(), valueJson: text("value_json").notNull(), updatedAt: text("updated_at").notNull() });
export const suggestions = sqliteTable("suggestions", {
  id: text("id").primaryKey(), type: text("type").notNull(), targetWorkId: text("target_work_id").references(() => works.id, { onDelete: "set null" }), targetStreamId: text("target_stream_id").references(() => streams.id, { onDelete: "set null" }),
  payloadJson: text("payload_json").notNull(), status: text("status").notNull().default("pending"), ipHash: text("ip_hash").notNull(), dedupeKey: text("dedupe_key"), reportCount: integer("report_count").notNull().default(1), reviewNote: text("review_note"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, t => [index("idx_suggestions_status_created").on(t.status, t.createdAt), index("idx_suggestions_ip_created").on(t.ipHash, t.createdAt), index("idx_suggestions_dedupe_status").on(t.dedupeKey, t.status)]);
export const ingestJobs = sqliteTable("ingest_jobs", { id: text("id").primaryKey(), jobType: text("job_type").notNull(), idempotencyKey: text("idempotency_key").notNull().unique(), status: text("status").notNull(), summaryJson: text("summary_json"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull() });

export const adminUsers = sqliteTable("admin_users", {
  uid: text("uid").primaryKey(), name: text("name").notNull(), avatarUrl: text("avatar_url"),
  role: text("role").notNull().default("editor"), isActive: integer("is_active").notNull().default(1),
  note: text("note"), lastLoginAt: text("last_login_at"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});
export const adminLoginCodes = sqliteTable("admin_login_codes", {
  id: text("id").primaryKey(), targetUid: text("target_uid").notNull().references(() => adminUsers.uid, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull().unique(), issuedByUid: text("issued_by_uid"), issuedByName: text("issued_by_name").notNull(),
  expiresAt: text("expires_at").notNull(), usedAt: text("used_at"), revokedAt: text("revoked_at"), createdAt: text("created_at").notNull(),
}, t => [index("idx_admin_login_codes_target_created").on(t.targetUid, t.createdAt)]);
export const adminAuditLogs = sqliteTable("admin_audit_logs", {
  id: text("id").primaryKey(), actorUid: text("actor_uid"), actorName: text("actor_name").notNull(),
  actorRole: text("actor_role").notNull(), actorAuthMode: text("actor_auth_mode").notNull(), action: text("action").notNull(),
  targetType: text("target_type").notNull(), targetId: text("target_id"), targetLabel: text("target_label"),
  detailJson: text("detail_json"), createdAt: text("created_at").notNull(),
}, t => [index("idx_admin_audit_logs_created").on(t.createdAt), index("idx_admin_audit_logs_actor_created").on(t.actorUid, t.createdAt), index("idx_admin_audit_logs_target").on(t.targetType, t.targetId, t.createdAt)]);
