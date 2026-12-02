CREATE TABLE `live_sessions` (
	`live_id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`streamer_uid` text NOT NULL,
	`room_id` text,
	`title` text NOT NULL,
	`title_history_json` text DEFAULT '[]' NOT NULL,
	`parent_area` text,
	`area` text,
	`cover_url` text,
	`start_ms` integer NOT NULL,
	`stop_ms` integer,
	`last_seen_ms` integer,
	`duration_sec` integer,
	`stream_date` text NOT NULL,
	`start_time` text NOT NULL,
	`is_finish` integer DEFAULT 0 NOT NULL,
	`danmakus_count` integer,
	`total_income` real,
	`watch_count` integer,
	`raw_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_live_sessions_uid_finish_start` ON `live_sessions` (`streamer_uid`,`is_finish`,`start_ms`);--> statement-breakpoint
CREATE INDEX `idx_live_sessions_date_start` ON `live_sessions` (`stream_date`,`start_ms`);