CREATE TABLE `admin_audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_uid` text,
	`actor_name` text NOT NULL,
	`actor_role` text NOT NULL,
	`actor_auth_mode` text NOT NULL,
	`action` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text,
	`target_label` text,
	`detail_json` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_admin_audit_logs_created` ON `admin_audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_admin_audit_logs_actor_created` ON `admin_audit_logs` (`actor_uid`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_admin_audit_logs_target` ON `admin_audit_logs` (`target_type`,`target_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `admin_login_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`target_uid` text NOT NULL,
	`code_hash` text NOT NULL,
	`issued_by_uid` text,
	`issued_by_name` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`revoked_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`target_uid`) REFERENCES `admin_users`(`uid`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `admin_login_codes_code_hash_unique` ON `admin_login_codes` (`code_hash`);--> statement-breakpoint
CREATE INDEX `idx_admin_login_codes_target_created` ON `admin_login_codes` (`target_uid`,`created_at`);--> statement-breakpoint
CREATE TABLE `admin_users` (
	`uid` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`avatar_url` text,
	`role` text DEFAULT 'editor' NOT NULL,
	`is_active` integer DEFAULT 1 NOT NULL,
	`note` text,
	`last_login_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
