CREATE TABLE `ingest_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`job_type` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`target_stream_id` text,
	`status` text NOT NULL,
	`detail_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`target_stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ingest_jobs_idempotency_key_unique` ON `ingest_jobs` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `segments` (
	`id` text PRIMARY KEY NOT NULL,
	`stream_id` text NOT NULL,
	`source_id` text,
	`work_id` text,
	`segment_type` text NOT NULL,
	`title` text NOT NULL,
	`page_num` integer DEFAULT 1 NOT NULL,
	`start_sec` integer DEFAULT 0 NOT NULL,
	`end_sec` integer,
	`is_highlight` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `video_sources`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_segments_stream_sort` ON `segments` (`stream_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_segments_work_id` ON `segments` (`work_id`);--> statement-breakpoint
CREATE INDEX `idx_segments_source_id` ON `segments` (`source_id`);--> statement-breakpoint
CREATE TABLE `stream_tags` (
	`stream_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`stream_id`, `tag_id`),
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `streams` (
	`id` text PRIMARY KEY NOT NULL,
	`stream_date` text NOT NULL,
	`start_time` text,
	`title` text NOT NULL,
	`summary` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`search_text` text DEFAULT '' NOT NULL,
	`ai_raw_meta` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_streams_status_date_time` ON `streams` (`status`,`stream_date`,`start_time`);--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`target_stream_id` text,
	`target_source_id` text,
	`payload_json` text NOT NULL,
	`submitter_note` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`ip_hash` text NOT NULL,
	`review_note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`target_stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`target_source_id`) REFERENCES `video_sources`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_submissions_status_created` ON `submissions` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_submissions_ip_created` ON `submissions` (`ip_hash`,`created_at`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`group` text DEFAULT 'general' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_slug_unique` ON `tags` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_tags_group` ON `tags` (`group`);--> statement-breakpoint
CREATE TABLE `video_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`stream_id` text NOT NULL,
	`bvid` text NOT NULL,
	`title` text NOT NULL,
	`uploader_name` text NOT NULL,
	`uploader_uid` text,
	`source_type` text NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`availability` text DEFAULT 'active' NOT NULL,
	`pages_json` text,
	`last_checked_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_video_sources_stream_avail_prio` ON `video_sources` (`stream_id`,`availability`,`priority`);--> statement-breakpoint
CREATE INDEX `idx_video_sources_bvid` ON `video_sources` (`bvid`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_video_sources_stream_bvid` ON `video_sources` (`stream_id`,`bvid`);--> statement-breakpoint
CREATE TABLE `works` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`aliases_json` text DEFAULT '[]' NOT NULL,
	`progress_status` text DEFAULT 'in_progress' NOT NULL,
	`progress_note` text,
	`cover_url` text,
	`notes` text,
	`search_text` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `works_slug_unique` ON `works` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_works_category_progress` ON `works` (`category`,`progress_status`);