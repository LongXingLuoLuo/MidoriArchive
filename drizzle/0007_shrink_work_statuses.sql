-- Custom SQL migration file, put your code below! --
UPDATE `works` SET `status` = 'completed' WHERE `status` = 'completed_offline';--> statement-breakpoint
UPDATE `works` SET `status` = 'paused' WHERE `status` IN ('tried', 'dropped');--> statement-breakpoint
UPDATE `works` SET `status` = 'in_progress' WHERE `category` <> 'game' AND `status` = 'recurring';
