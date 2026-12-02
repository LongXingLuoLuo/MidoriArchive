ALTER TABLE `works` ADD `progress_summary` text;
--> statement-breakpoint
UPDATE `works` SET `current_episode` = NULL, `total_episodes` = NULL WHERE `category` = 'game';
--> statement-breakpoint
UPDATE `stream_works` SET `episode_end` = NULL WHERE `work_id` IN (SELECT `id` FROM `works` WHERE `category` = 'game');
