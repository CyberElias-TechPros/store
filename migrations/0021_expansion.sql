-- Expansion blueprint, phase 1 (docs/expansion-blueprint.md).
--
-- Adds the four hero bets and the notification spine they share:
--   1. notifications + preferences   — persistent in-app, email and push
--   2. enquiry outcomes + customers  — the seller inbox (daily-use surface)
--   3. store verification            — the Trust Passport
--   4. receipts                      — records, invoices' first slice
--   5. requests + responses          — the buyer request board
--   6. saved items / restock watches — "notify me" without SMS
--   7. bookings                      — a time request for service listings
--   8. wholesale fields              — the first slice of Bizz Supply
--
-- IDs 0017–0020 were retired before promotion (scripts/check-migrations.mjs),
-- so the chain resumes at 0021.

-- ── 1. Notifications ────────────────────────────────────────────────────────
-- One row per thing a person should know about. `dedupe_key` makes delivery
-- idempotent: the same event replayed (a webhook retry, a double-submit) can
-- never produce two notifications for one user.
CREATE TABLE `notifications` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `kind` text NOT NULL,
  `title` text NOT NULL,
  `body` text,
  `href` text,
  `dedupe_key` text,
  `emailed_at` integer,
  `read_at` integer,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `notifications_user_dedupe_uq`
  ON `notifications` (`user_id`, `dedupe_key`)
  WHERE `dedupe_key` IS NOT NULL;
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`, `created_at`);
CREATE INDEX `notifications_unread_idx` ON `notifications` (`user_id`, `read_at`);

-- Preferences. Defaults are on: the vendor opted into a storefront product and
-- a missed lead is the expensive failure. Every email carries its own opt-out.
ALTER TABLE `users` ADD COLUMN `notify_email` integer NOT NULL DEFAULT 1;
ALTER TABLE `users` ADD COLUMN `notify_push` integer NOT NULL DEFAULT 1;

-- ── 2. Enquiry outcomes and customers ───────────────────────────────────────
-- The platform cannot see the chat, so the vendor tells it what happened. Six
-- values, chosen so the two questions that matter (did it convert? did anybody
-- answer?) are answerable without a free-text taxonomy.
ALTER TABLE `enquiries` ADD COLUMN `outcome` text;
ALTER TABLE `enquiries` ADD COLUMN `outcome_note` text;
ALTER TABLE `enquiries` ADD COLUMN `outcome_amount_minor` integer;
ALTER TABLE `enquiries` ADD COLUMN `outcome_at` integer;
ALTER TABLE `enquiries` ADD COLUMN `responded_at` integer;
ALTER TABLE `enquiries` ADD COLUMN `customer_id` text;

CREATE TABLE `customers` (
  `id` text PRIMARY KEY NOT NULL,
  `store_id` text NOT NULL,
  `name` text,
  `phone_e164` text,
  `tags` text,
  `note` text,
  `enquiries_count` integer NOT NULL DEFAULT 0,
  `won_count` integer NOT NULL DEFAULT 0,
  `last_enquiry_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX `customers_store_idx` ON `customers` (`store_id`);
CREATE UNIQUE INDEX `customers_store_phone_uq`
  ON `customers` (`store_id`, `phone_e164`)
  WHERE `phone_e164` IS NOT NULL;

-- ── 3. Trust Passport ───────────────────────────────────────────────────────
-- `stores.verified` already exists and is the rendered badge. These columns add
-- the *reason* behind it. `verification_status` is the queue state; `verified`
-- remains the boolean the rest of the code reads, kept in step on every write.
ALTER TABLE `stores` ADD COLUMN `verification_status` text NOT NULL DEFAULT 'none';
ALTER TABLE `stores` ADD COLUMN `verified_at` integer;
-- `manual` (a human checked a document) or a provider name. Recorded so a badge
-- never claims more than the check that produced it.
ALTER TABLE `stores` ADD COLUMN `verification_method` text;
-- Provider reference, or the reviewing admin's note. Never a document image:
-- Bizz stores the outcome of a check, not the identity documents behind it.
ALTER TABLE `stores` ADD COLUMN `verification_ref` text;
ALTER TABLE `stores` ADD COLUMN `cac_number` text;
ALTER TABLE `stores` ADD COLUMN `cac_checked_at` integer;

-- ── 4. Receipts ─────────────────────────────────────────────────────────────
CREATE TABLE `receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `store_id` text NOT NULL,
  `number` text NOT NULL,
  `public_token` text NOT NULL,
  `buyer_name` text,
  `buyer_phone` text,
  `items_json` text NOT NULL,
  `subtotal_minor` integer NOT NULL,
  `delivery_minor` integer NOT NULL DEFAULT 0,
  `total_minor` integer NOT NULL,
  `currency` text NOT NULL DEFAULT 'NGN',
  `note` text,
  `status` text NOT NULL DEFAULT 'issued',
  `issued_at` integer NOT NULL,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `receipts_public_token_uq` ON `receipts` (`public_token`);
CREATE UNIQUE INDEX `receipts_store_number_uq` ON `receipts` (`store_id`, `number`);
CREATE INDEX `receipts_store_issued_idx` ON `receipts` (`store_id`, `issued_at`);

-- ── 5. Request board ───────────────────────────────────────────────────────
-- The reverse marketplace: a buyer states what they want, verified vendors
-- answer. `contact_email` is the only identity required, because the answer to
-- a request has to reach somebody who has not signed up.
CREATE TABLE `requests` (
  `id` text PRIMARY KEY NOT NULL,
  `public_token` text NOT NULL,
  `title` text NOT NULL,
  `description` text,
  `kind` text NOT NULL DEFAULT 'goods',
  `category_id` text,
  `city_id` integer,
  `budget_minor` integer,
  `currency` text NOT NULL DEFAULT 'NGN',
  `buyer_name` text,
  `contact_email` text NOT NULL,
  `status` text NOT NULL DEFAULT 'open',
  `responses_count` integer NOT NULL DEFAULT 0,
  `created_at` integer NOT NULL,
  `expires_at` integer,
  FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
  FOREIGN KEY (`city_id`) REFERENCES `cities`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE UNIQUE INDEX `requests_public_token_uq` ON `requests` (`public_token`);
CREATE INDEX `requests_status_created_idx` ON `requests` (`status`, `created_at`);
CREATE INDEX `requests_city_idx` ON `requests` (`city_id`);

CREATE TABLE `request_responses` (
  `id` text PRIMARY KEY NOT NULL,
  `request_id` text NOT NULL,
  `store_id` text NOT NULL,
  `message` text NOT NULL,
  `price_minor` integer,
  `status` text NOT NULL DEFAULT 'sent',
  `created_at` integer NOT NULL,
  FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `request_responses_unique` ON `request_responses` (`request_id`, `store_id`);
CREATE INDEX `request_responses_request_idx` ON `request_responses` (`request_id`);

-- ── 6. Saved items and restock watches ──────────────────────────────────────
-- "Notify me" is a persistent notification plus an email — never SMS. One row
-- per (person, listing); `notified_at` makes the restock alert fire once.
CREATE TABLE `saved_items` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `product_id` text NOT NULL,
  `notify_on_restock` integer NOT NULL DEFAULT 1,
  `notified_at` integer,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX `saved_items_user_product_uq` ON `saved_items` (`user_id`, `product_id`);
CREATE INDEX `saved_items_product_pending_idx` ON `saved_items` (`product_id`, `notified_at`);

-- ── 7. Bookings ─────────────────────────────────────────────────────────────
-- A service seller's inventory is time. This is a *request* for a slot, not a
-- confirmed appointment: the vendor accepts or declines, exactly as the chat
-- would, and the platform still never takes money.
CREATE TABLE `bookings` (
  `id` text PRIMARY KEY NOT NULL,
  `public_token` text NOT NULL,
  `store_id` text NOT NULL,
  `product_id` text,
  `buyer_name` text NOT NULL,
  `buyer_phone` text NOT NULL,
  `buyer_email` text,
  `starts_at` integer NOT NULL,
  `note` text,
  `status` text NOT NULL DEFAULT 'requested',
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE UNIQUE INDEX `bookings_public_token_uq` ON `bookings` (`public_token`);
CREATE INDEX `bookings_store_starts_idx` ON `bookings` (`store_id`, `starts_at`);

-- ── 8. Wholesale (Supply, first slice) ──────────────────────────────────────
-- MOQ and a wholesale unit price. A listing carrying both renders as a
-- wholesale offer; nothing else about the listing model changes.
ALTER TABLE `products` ADD COLUMN `moq` integer;
ALTER TABLE `products` ADD COLUMN `wholesale_price_minor` integer;
