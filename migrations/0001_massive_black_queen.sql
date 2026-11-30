CREATE TABLE `daily_stats` (
	`day` text NOT NULL,
	`product_id` text NOT NULL,
	`store_id` text NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`wa_clicks` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `product_id`),
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `daily_stats_store_day_idx` ON `daily_stats` (`store_id`,`day`);--> statement-breakpoint
CREATE TABLE `stats_cursors` (
	`product_id` text PRIMARY KEY NOT NULL,
	`views_seen` integer DEFAULT 0 NOT NULL,
	`wa_clicks_seen` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
