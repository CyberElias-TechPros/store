-- A store's optional contact channels, plus the channel a tracked enquiry
-- opened on, and the channel an outbox row belongs to.
--
-- WhatsApp stays on `stores.whatsapp_e164` (the spine: NOT NULL, read by the
-- mobile serializer, the theme and the tracked link). This table holds only
-- the channels that are optional by nature — email, Telegram, phone, and the
-- presence links (Instagram, Facebook, own website). A store that fills in
-- none has no rows, which reads as "WhatsApp only".
--
-- `enquiries.channel` records which channel a tracked deep link opened, so the
-- vendor inbox and analytics can say *how* a lead arrived without re-deriving
-- it from the token. `kingschat_outbox.channel` generalises the outbox so any
-- server-sent channel reuses the same drain, retry bounds and status machine.
--
-- Purely additive: one new table, and one defaulted/nullable column on two
-- existing tables. No drop, rename or delete.

-- ── store_channels ──────────────────────────────────────────────────────────
CREATE TABLE `store_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`label` text,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_channels_store_kind_uq` ON `store_channels` (`store_id`,`kind`);--> statement-breakpoint
ALTER TABLE `enquiries` ADD `channel` text;--> statement-breakpoint
ALTER TABLE `kingschat_outbox` ADD `channel` text DEFAULT 'kingschat' NOT NULL;
