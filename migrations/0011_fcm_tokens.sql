-- Firebase Cloud Messaging registration tokens.
--
-- The app registers a device token on first launch and after every token
-- refresh (see `FcmTokenStore`), so that a vendor can be told about a new
-- enquiry without polling. Until now the call went to
-- `POST /api/v1/mobile/fcm/register`, which returned 404 — the app swallowed
-- the failure with `runCatching`, so the only symptom was silence.
--
-- ── uniqueness ──────────────────────────────────────────────────────────────
-- A token identifies an *install*, not a person: signing out and back in on
-- the same phone reuses it, and one vendor may have a phone and a tablet.
-- Firebase guarantees the token itself is unique, so it is the natural key:
-- registering it upserts rather than appending a row on every app start, and
-- a phone that signs out of one shop and into another *re-homes* the token
-- instead of leaving the old owner subscribed to the new owner's enquiries.
--
-- ON DELETE CASCADE: a deleted account must not keep receiving pushes, and
-- leaving orphaned rows would mean sending to a device nobody can sign in on.
--
-- No `last_seen`: updating it on every launch would turn app starts into
-- writes. `created_at` is enough until a sender needs to know activity.
CREATE TABLE `fcm_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_fcm_tokens_token` ON `fcm_tokens` (`token`);--> statement-breakpoint
CREATE INDEX `idx_fcm_tokens_user` ON `fcm_tokens` (`user_id`);
