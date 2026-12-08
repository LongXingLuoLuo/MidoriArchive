ALTER TABLE `stream_videos` ADD `sort_order` integer;--> statement-breakpoint
ALTER TABLE `stream_videos` ADD `is_incomplete` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stream_videos` ADD `incomplete_note` text;