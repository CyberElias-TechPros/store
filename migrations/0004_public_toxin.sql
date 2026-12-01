CREATE TABLE `appeals` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`message` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`decided_by_user_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `appeals_store_idx` ON `appeals` (`store_id`);--> statement-breakpoint
CREATE INDEX `appeals_status_idx` ON `appeals` (`status`);--> statement-breakpoint
-- Added nullable, then backfilled: SQLite refuses ADD COLUMN ... NOT NULL
-- without a default on a table that already has rows, and a store's assent
-- date must never be a placeholder. The schema declares the column NOT NULL;
-- every insert sets it, and this backfill covers the pre-clickwrap rows
-- (pre-launch, so "assented when the store was created" is the true story).
ALTER TABLE `stores` ADD `rules_accepted_at` integer;--> statement-breakpoint
UPDATE `stores` SET `rules_accepted_at` = `created_at` WHERE `rules_accepted_at` IS NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `delivery_terms` text;--> statement-breakpoint
ALTER TABLE `stores` ADD `payment_terms` text;