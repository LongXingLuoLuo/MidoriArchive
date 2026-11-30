CREATE TABLE `stream_categories` (
	`stream_id` text NOT NULL,
	`category` text NOT NULL,
	PRIMARY KEY(`stream_id`, `category`),
	FOREIGN KEY (`stream_id`) REFERENCES `streams`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_stream_categories_category` ON `stream_categories` (`category`,`stream_id`);