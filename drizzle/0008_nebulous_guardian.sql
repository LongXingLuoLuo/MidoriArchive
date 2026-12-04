ALTER TABLE `suggestions` ADD `dedupe_key` text;--> statement-breakpoint
ALTER TABLE `suggestions` ADD `report_count` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_suggestions_dedupe_status` ON `suggestions` (`dedupe_key`,`status`);