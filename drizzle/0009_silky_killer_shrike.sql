ALTER TABLE `works` ADD `is_commentary` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE works SET is_commentary = 1, category = 'other' WHERE category = 'commentary';
