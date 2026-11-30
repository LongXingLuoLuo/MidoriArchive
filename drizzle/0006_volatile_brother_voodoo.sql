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
ALTER TABLE `uploaders` ADD `avatar_url` text;