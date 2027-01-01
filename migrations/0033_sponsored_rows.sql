-- Sponsored rows and pay-per-click (docs/jiji-feature-gap-analysis.md #37, #38).
--
-- Jiji's Pro Sales is pay-per-click: a vendor sets a daily budget from ₦5,000
-- and a bid from ₦50, and pays each time a buyer taps. The sponsored row is the
-- product — a clearly labelled listing above the organic results.
--
-- Two gaps in one table because a campaign without a row is not a campaign and
-- a row without a budget is a promise the platform cannot keep. Splitting them
-- would let one exist without the other, which is the state that produces an
-- unlabelled ad or an unbilled click.
--
-- `spent_minor` is tracked on the campaign rather than recomputed from clicks,
-- because the click ledger is the platform's record and the campaign budget is
-- the vendor's promise. Recomputing one from the other means a lost click row
-- silently frees budget the vendor has already spent.
--
-- `spent_on` is the UTC day the spend covers, so a new day resets the budget
-- without a scheduled job — a midnight cron that fails would leave a vendor
-- blocked all day, and a reset that depends on nobody's clock is one less thing
-- to break.
--
-- Purely additive: one new table. No drop, rename or delete.
CREATE TABLE IF NOT EXISTS `sponsored_campaigns` (
  `id` text PRIMARY KEY NOT NULL,
  `store_id` text NOT NULL REFERENCES `stores`(`id`) ON DELETE CASCADE,
  `product_id` text NOT NULL REFERENCES `products`(`id`) ON DELETE CASCADE,
  -- The vendor's daily ceiling, in minor units.
  `daily_budget_minor` integer NOT NULL,
  -- What one tap costs the vendor, in minor units.
  `bid_minor` integer NOT NULL,
  -- What has actually been spent, in minor units.
  `spent_minor` integer NOT NULL DEFAULT 0,
  -- The UTC day `spent_minor` covers. A new day resets the spend.
  `spent_on` text NOT NULL,
  `status` text NOT NULL DEFAULT 'active',
  `created_at` integer NOT NULL
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `sponsored_campaigns_store_idx` ON `sponsored_campaigns`(`store_id`, `status`);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `sponsored_campaigns_product_idx` ON `sponsored_campaigns`(`product_id`, `status`);
