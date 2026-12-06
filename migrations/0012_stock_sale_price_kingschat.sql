-- Stock quantity, sale prices, and the KingsChat channel.
--
-- ── stock_quantity ──────────────────────────────────────────────────────────
-- `stock_status` has always been a two-state flag: "In stock" or "Out of
-- stock". It answers "can I chat about this?" but not "how many are left?",
-- which is the question every buyer asks and every store checklist names as
-- the first requirement. It is also the only way a vendor learns their own
-- shelf is nearly empty.
--
-- NULL is load-bearing. It means "this vendor is not counting" — the state of
-- every listing that exists today, and of every job, service and property
-- listing forever. Zero means sold out. Collapsing the two would make a
-- listing that was never counted claim it has none left.
--
-- Nothing is backfilled: existing rows get NULL, keep their `stock_status`,
-- and behave exactly as before.
--
-- ── compare_at_price_minor ──────────────────────────────────────────────────
-- The pre-discount price. NULL is the ordinary case. Every existing listing
-- is genuinely not on sale, so NULL is not a guess.
--
-- ── kingschat_user_id ───────────────────────────────────────────────────────
-- An optional second messaging channel per store. Opaque to us: KingsChat ids
-- are not derived from a phone number, so the vendor pastes theirs and NULL
-- means "WhatsApp only", which is every existing store.
--
-- ── kingschat_outbox ────────────────────────────────────────────────────────
-- Delivery of a KingsChat message is an OAuth2 call against a third party, so
-- it cannot happen inside the request that caused it. Rows are written here
-- and drained separately; the row *is* the retry state.
ALTER TABLE `products` ADD `stock_quantity` integer;--> statement-breakpoint
ALTER TABLE `products` ADD `compare_at_price_minor` integer;--> statement-breakpoint
ALTER TABLE `stores` ADD `kingschat_user_id` text;--> statement-breakpoint

CREATE TABLE `kingschat_outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`to_user_id` text NOT NULL,
	`store_id` text,
	`enquiry_id` text,
	`body` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`sent_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_kingschat_outbox_pending` ON `kingschat_outbox` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_kingschat_outbox_store` ON `kingschat_outbox` (`store_id`);
