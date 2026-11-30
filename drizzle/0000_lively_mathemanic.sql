CREATE TABLE `blocklist` (
	`target_type` text NOT NULL,
	`target_value` text NOT NULL,
	`reason` text,
	`created_at` text NOT NULL,
	PRIMARY KEY(`target_type`, `target_value`)
);
--> statement-breakpoint
CREATE TABLE `clips` (
	`id` text PRIMARY KEY NOT NULL,
	`bvid` text NOT NULL,
	`work_id` text,
	`stream_id` text,
	`title` text NOT NULL,
	`uploader_uid` text,
	`uploader_name` text NOT NULL,
	`cover_url` text,
	`duration_sec` integer,
	`pub_date` text,
	`availability` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clips_bvid_unique` ON `clips` (`bvid`);--> statement-breakpoint
CREATE INDEX `idx_clips_work_availability_pubdate` ON `clips` (`work_id`,`availability`,`pub_date`);--> statement-breakpoint
CREATE INDEX `idx_clips_stream` ON `clips` (`stream_id`);--> statement-breakpoint
CREATE INDEX `idx_clips_uploader_uid` ON `clips` (`uploader_uid`);--> statement-breakpoint
CREATE TABLE `contributors` (
	`id` text PRIMARY KEY NOT NULL,
	`uid` text,
	`name` text NOT NULL,
	`avatar_url` text,
	`role` text DEFAULT '特别鸣谢' NOT NULL,
	`contribution_note` text,
	`link_url` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contributors_uid_unique` ON `contributors` (`uid`);--> statement-breakpoint
CREATE INDEX `idx_contributors_created` ON `contributors` (`created_at`);--> statement-breakpoint
CREATE TABLE `ingest_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`job_type` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`status` text NOT NULL,
	`summary_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ingest_jobs_idempotency_key_unique` ON `ingest_jobs` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `site_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stream_videos` (
	`id` text PRIMARY KEY NOT NULL,
	`stream_id` text NOT NULL,
	`bvid` text NOT NULL,
	`title` text NOT NULL,
	`uploader_uid` text,
	`uploader_name` text NOT NULL,
	`cover_url` text,
	`availability` text DEFAULT 'active' NOT NULL,
	`pages_json` text,
	`work_anchors_json` text DEFAULT '{}' NOT NULL,
	`chapter_notes_json` text,
	`last_checked_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_stream_videos_stream_bvid` ON `stream_videos` (`stream_id`,`bvid`);--> statement-breakpoint
CREATE INDEX `idx_stream_videos_stream_availability_created` ON `stream_videos` (`stream_id`,`availability`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_stream_videos_bvid` ON `stream_videos` (`bvid`);--> statement-breakpoint
CREATE INDEX `idx_stream_videos_uploader_uid` ON `stream_videos` (`uploader_uid`);--> statement-breakpoint
CREATE TABLE `stream_works` (
	`stream_id` text NOT NULL,
	`work_id` text NOT NULL,
	`episode_end` integer,
	`progress_note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`stream_id`, `work_id`),
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_stream_works_work_stream` ON `stream_works` (`work_id`,`stream_id`);--> statement-breakpoint
CREATE TABLE `streams` (
	`id` text PRIMARY KEY NOT NULL,
	`stream_date` text NOT NULL,
	`start_time` text,
	`duration_sec` integer,
	`title` text NOT NULL,
	`quick_tags_json` text DEFAULT '[]' NOT NULL,
	`external_live_id` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`ai_draft_json` text,
	`search_text` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `streams_external_live_id_unique` ON `streams` (`external_live_id`);--> statement-breakpoint
CREATE INDEX `idx_streams_status_date_time` ON `streams` (`status`,`stream_date`,`start_time`);--> statement-breakpoint
CREATE TABLE `suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`target_work_id` text,
	`target_stream_id` text,
	`payload_json` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`ip_hash` text NOT NULL,
	`review_note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`target_work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`target_stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_suggestions_status_created` ON `suggestions` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_suggestions_ip_created` ON `suggestions` (`ip_hash`,`created_at`);--> statement-breakpoint
CREATE TABLE `tracked_ups` (
	`uid` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`avatar_url` text,
	`role` text NOT NULL,
	`is_active` integer DEFAULT 1 NOT NULL,
	`show_in_thanks` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `works` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`aliases_json` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`current_episode` integer,
	`total_episodes` integer,
	`external_ref` text,
	`cover_url` text,
	`poster_url` text,
	`search_text` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `works_slug_unique` ON `works` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `works_external_ref_unique` ON `works` (`external_ref`);--> statement-breakpoint
CREATE INDEX `idx_works_category_status` ON `works` (`category`,`status`);