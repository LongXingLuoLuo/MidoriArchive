PRAGMA foreign_keys=OFF;--> statement-breakpoint
PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_uploaders` (
	`id` text PRIMARY KEY NOT NULL,
	`uid` text NOT NULL,
	`name` text NOT NULL,
	`default_source_type` text DEFAULT 'archive_group' NOT NULL,
	`is_tracked` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_uploaders`("id", "uid", "name", "default_source_type", "is_tracked", "status", "created_at", "updated_at") SELECT "id", "uid", "name", "default_source_type", "is_tracked", "status", "created_at", "updated_at" FROM `uploaders`;--> statement-breakpoint
CREATE TABLE `__backup_video_sources` AS SELECT * FROM `video_sources`;--> statement-breakpoint
CREATE TABLE `__backup_segment_sources` AS SELECT id, source_id FROM `segments` WHERE source_id IS NOT NULL;--> statement-breakpoint
CREATE TABLE `__backup_submission_sources` AS SELECT id, target_source_id FROM `submissions` WHERE target_source_id IS NOT NULL;--> statement-breakpoint
UPDATE `video_sources` SET `uploader_id` = NULL WHERE `uploader_id` IS NOT NULL;--> statement-breakpoint
DROP TABLE `uploaders`;--> statement-breakpoint
ALTER TABLE `__new_uploaders` RENAME TO `uploaders`;--> statement-breakpoint
CREATE UNIQUE INDEX `uploaders_uid_unique` ON `uploaders` (`uid`);--> statement-breakpoint
CREATE INDEX `idx_uploaders_status` ON `uploaders` (`status`);--> statement-breakpoint
CREATE INDEX `idx_uploaders_tracked` ON `uploaders` (`is_tracked`);--> statement-breakpoint
CREATE TABLE `__new_video_sources` (
  `id` text PRIMARY KEY NOT NULL,
  `stream_id` text NOT NULL REFERENCES `streams`(`id`) ON DELETE CASCADE,
  `bvid` text NOT NULL,
  `title` text NOT NULL,
  `uploader_name` text NOT NULL,
  `uploader_uid` text,
  `uploader_id` text REFERENCES `uploaders`(`id`) ON DELETE SET NULL,
  `source_type` text NOT NULL,
  `availability` text DEFAULT 'active' NOT NULL,
  `pages_json` text,
  `last_checked_at` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);--> statement-breakpoint
INSERT INTO `__new_video_sources` (`id`, `stream_id`, `bvid`, `title`, `uploader_name`, `uploader_uid`, `uploader_id`, `source_type`, `availability`, `pages_json`, `last_checked_at`, `created_at`, `updated_at`)
SELECT `id`, `stream_id`, `bvid`, `title`, `uploader_name`, `uploader_uid`, `uploader_id`, `source_type`, `availability`, `pages_json`, `last_checked_at`, `created_at`, `updated_at` FROM `__backup_video_sources`;--> statement-breakpoint
UPDATE `segments` SET `source_id` = NULL WHERE `source_id` IS NOT NULL;--> statement-breakpoint
UPDATE `submissions` SET `target_source_id` = NULL WHERE `target_source_id` IS NOT NULL;--> statement-breakpoint
DROP TABLE `video_sources`;--> statement-breakpoint
ALTER TABLE `__new_video_sources` RENAME TO `video_sources`;--> statement-breakpoint
UPDATE `segments` SET `source_id` = (SELECT source_id FROM `__backup_segment_sources` WHERE id = `segments`.id) WHERE id IN (SELECT id FROM `__backup_segment_sources`);--> statement-breakpoint
UPDATE `submissions` SET `target_source_id` = (SELECT target_source_id FROM `__backup_submission_sources` WHERE id = `submissions`.id) WHERE id IN (SELECT id FROM `__backup_submission_sources`);--> statement-breakpoint
DROP TABLE `__backup_video_sources`;--> statement-breakpoint
DROP TABLE `__backup_segment_sources`;--> statement-breakpoint
DROP TABLE `__backup_submission_sources`;--> statement-breakpoint
CREATE INDEX `idx_video_sources_stream_avail_type` ON `video_sources` (`stream_id`,`availability`,`source_type`);--> statement-breakpoint
CREATE INDEX `idx_video_sources_bvid` ON `video_sources` (`bvid`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_video_sources_stream_bvid` ON `video_sources` (`stream_id`,`bvid`);--> statement-breakpoint
CREATE INDEX `idx_video_sources_uploader_id` ON `video_sources` (`uploader_id`);--> statement-breakpoint
PRAGMA foreign_keys=ON;
