-- In-platform messaging, behind the `platform_chat` flag
-- (docs/jiji-feature-gap-analysis.md #25).
--
-- Bizz's deal closes in the vendor's own WhatsApp, and that is deliberate: no
-- inbox to moderate, no phone number exposed early, no chat the platform has to
-- police. Jiji has an in-app chat, and the reason to offer one here is narrow
-- but real: a buyer who does not want to hand over a number has no way to ask a
-- question today.
--
-- Two tables rather than one, because a thread and its messages have different
-- lifecycles: the thread is created by the buyer's first message and lives as
-- long as either side wants to talk, while messages are append-only and are
-- read (and reported) one at a time.
--
-- `last_message_at` and `last_message_by` are denormalised onto the thread so
-- the inbox sorts by activity without a subquery over every message — the
-- alternative is a correlated aggregate on each row of a page that is already
-- joining stores and products.
--
-- Purely additive: two new tables. No drop, rename or delete.
CREATE TABLE IF NOT EXISTS `chat_threads` (
  `id` text PRIMARY KEY NOT NULL,
  `product_id` text NOT NULL REFERENCES `products`(`id`) ON DELETE CASCADE,
  `store_id` text NOT NULL REFERENCES `stores`(`id`) ON DELETE CASCADE,
  `buyer_user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `created_at` integer NOT NULL,
  -- Denormalised so the inbox sorts by activity without aggregating messages.
  `last_message_at` integer,
  `last_message_by` text
);

--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `chat_messages` (
  `id` text PRIMARY KEY NOT NULL,
  `thread_id` text NOT NULL REFERENCES `chat_threads`(`id`) ON DELETE CASCADE,
  `sender` text NOT NULL,
  -- Every message is attributable. An anonymous message in a thread is a
  -- message nobody can be held to, and that is not a chat the platform should
  -- host.
  `sender_user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `body` text NOT NULL,
  `created_at` integer NOT NULL,
  -- NULL until the other side opens the thread.
  `read_at` integer
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `chat_threads_buyer_idx` ON `chat_threads`(`buyer_user_id`, `last_message_at` DESC);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `chat_threads_store_idx` ON `chat_threads`(`store_id`, `last_message_at` DESC);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `chat_messages_thread_idx` ON `chat_messages`(`thread_id`, `created_at`);
