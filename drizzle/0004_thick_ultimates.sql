CREATE TABLE `stream_works` (
	`stream_id` text NOT NULL,
	`work_id` text NOT NULL,
	`episode_end` integer,
	`progress_note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`stream_id`, `work_id`),
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_stream_works_work_id` ON `stream_works` (`work_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `stream_works` (`stream_id`, `work_id`, `created_at`, `updated_at`)
SELECT `stream_id`, `work_id`, MIN(`created_at`), MAX(`updated_at`)
FROM `segments` WHERE `work_id` IS NOT NULL GROUP BY `stream_id`, `work_id`;--> statement-breakpoint
CREATE TABLE `__new_segments` (
	`id` text PRIMARY KEY NOT NULL,
	`stream_id` text NOT NULL,
	`source_id` text NOT NULL,
	`work_id` text,
	`segment_type` text,
	`title` text NOT NULL,
	`page_num` integer DEFAULT 1 NOT NULL,
	`start_sec` integer DEFAULT 0 NOT NULL,
	`end_sec` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `video_sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_segments`("id", "stream_id", "source_id", "work_id", "segment_type", "title", "page_num", "start_sec", "end_sec", "created_at", "updated_at")
SELECT "id", "stream_id", "source_id", "work_id",
CASE WHEN "segment_type" IN ('opening', 'chat', 'main', 'interaction', 'break', 'collab', 'ending') THEN "segment_type" ELSE NULL END,
"title", "page_num", "start_sec", "end_sec", "created_at", "updated_at" FROM `segments` WHERE `source_id` IS NOT NULL;--> statement-breakpoint
DROP TABLE `segments`;--> statement-breakpoint
ALTER TABLE `__new_segments` RENAME TO `segments`;--> statement-breakpoint
CREATE INDEX `idx_segments_source_pos` ON `segments` (`source_id`,`page_num`,`start_sec`);--> statement-breakpoint
CREATE INDEX `idx_segments_stream_source_pos` ON `segments` (`stream_id`,`source_id`,`page_num`,`start_sec`);--> statement-breakpoint
CREATE INDEX `idx_segments_work_id` ON `segments` (`work_id`);--> statement-breakpoint
DROP INDEX `idx_tags_group`;--> statement-breakpoint
WITH RECURSIVE duplicates AS (
  SELECT id, name, ROW_NUMBER() OVER (PARTITION BY name ORDER BY id) AS rank FROM tags
), choices(id, candidate, n) AS (
  SELECT id, '__midori_duplicate_' || hex(id) || '_0', 0 FROM duplicates WHERE rank > 1
  UNION ALL
  SELECT choices.id, '__midori_duplicate_' || hex(choices.id) || '_' || (choices.n + 1), choices.n + 1
  FROM choices WHERE EXISTS (SELECT 1 FROM tags WHERE name = choices.candidate)
)
UPDATE tags SET name = (SELECT candidate FROM choices WHERE choices.id = tags.id
  AND NOT EXISTS (SELECT 1 FROM tags AS existing WHERE existing.name = choices.candidate) LIMIT 1)
WHERE id IN (SELECT id FROM duplicates WHERE rank > 1);--> statement-breakpoint
CREATE UNIQUE INDEX `tags_name_unique` ON `tags` (`name`);--> statement-breakpoint
ALTER TABLE `tags` DROP COLUMN `group`;--> statement-breakpoint
ALTER TABLE `works` ADD `total_episodes` integer;--> statement-breakpoint
ALTER TABLE `works` ADD `external_ref` text;--> statement-breakpoint
CREATE UNIQUE INDEX `works_external_ref_unique` ON `works` (`external_ref`);--> statement-breakpoint
ALTER TABLE `works` DROP COLUMN `progress_note`;--> statement-breakpoint
ALTER TABLE `works` DROP COLUMN `notes`;--> statement-breakpoint
ALTER TABLE `streams` DROP COLUMN `summary`;
