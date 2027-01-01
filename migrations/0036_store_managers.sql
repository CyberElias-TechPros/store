-- The manager assigned to a vendor's store (#41).
--
-- The spec sells "a personal manager" as a reward on the top plan tiers. The gap
-- analysis was right that this is a staffing decision rather than a build — but
-- the record of who is assigned is not, and without it a vendor has nobody to
-- contact and the platform cannot say whether the promise was kept.
--
-- One manager per store. This creates no inbox and routes no messages; that is
-- the staffing decision. It renders nothing until someone is assigned, so a
-- store with no manager never advertises one.
CREATE TABLE `store_managers` (
  `id` text PRIMARY KEY NOT NULL,
  `store_id` text NOT NULL REFERENCES `stores`(`id`) ON DELETE CASCADE,
  `manager_user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `contact` text NOT NULL,
  `note` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_managers_store_id_unique` ON `store_managers` (`store_id`);
--> statement-breakpoint
CREATE INDEX `store_managers_manager_idx` ON `store_managers` (`manager_user_id`);
