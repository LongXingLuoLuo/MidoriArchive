ALTER TABLE `tracked_ups` RENAME COLUMN "role" TO "roles_json";--> statement-breakpoint
UPDATE `tracked_ups` SET `roles_json` = json_array(`roles_json`);
