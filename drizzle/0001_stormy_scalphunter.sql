CREATE TABLE `uploaders` (
	`id` text PRIMARY KEY NOT NULL,
	`uid` text,
	`name` text NOT NULL,
	`aliases_json` text DEFAULT '[]' NOT NULL,
	`default_source_type` text DEFAULT 'archive_group' NOT NULL,
	`default_priority` integer DEFAULT 100 NOT NULL,
	`is_tracked` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uploaders_uid_unique` ON `uploaders` (`uid`);--> statement-breakpoint
CREATE INDEX `idx_uploaders_status_priority` ON `uploaders` (`status`,`default_priority`);--> statement-breakpoint
CREATE INDEX `idx_uploaders_tracked` ON `uploaders` (`is_tracked`);--> statement-breakpoint
ALTER TABLE `video_sources` ADD `uploader_id` text REFERENCES uploaders(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `idx_video_sources_uploader_id` ON `video_sources` (`uploader_id`);
