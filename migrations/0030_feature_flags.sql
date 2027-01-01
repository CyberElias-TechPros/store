-- Admin-switchable capability flags (docs/jiji-feature-gap-analysis.md).
--
-- Nine Jiji-shaped features were left unbuilt because each needs something Bizz
-- does not have yet: a KYC provider, a licensed escrow partner, an inspection
-- partner, a lender, a Meta approval, or an SMS sender. That is a reason to
-- *defer* them, not to design the absence in — so each one's surface now sits
-- behind a switch an operator can flip from /dashboard/system without a deploy.
--
-- Why a table and not an environment variable: an env var is a deploy. The whole
-- point is that a partner signed on a Thursday should be visible that afternoon,
-- by an operator, and switchable back off the same way if the partner's sandbox
-- fails.
--
-- `key` is the primary key rather than a surrogate id because the set is small
-- and known at compile time; a missing row means "use the declared default",
-- which is what lets this migration land before the admin page has been opened.
--
-- `updated_by` is a real reference to the admin user: a flag that turns a claim
-- on or off on every storefront needs to be attributable afterwards. `ON DELETE
-- SET NULL` keeps the flag when the admin account goes — deleting a user must
-- not silently switch a capability off.
--
-- Purely additive: one new table. No drop, rename or delete.
CREATE TABLE IF NOT EXISTS `feature_flags` (
  `key` text PRIMARY KEY NOT NULL,
  -- 1 when the surface is on. Integer rather than boolean: SQLite has no
  -- boolean, and the schema reads it back as `enabled === 1`.
  `enabled` integer NOT NULL DEFAULT 0,
  -- The admin who last switched it. NULL before the first switch.
  `updated_by` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  -- When that happened, epoch milliseconds like every other timestamp column.
  `updated_at` integer
);
