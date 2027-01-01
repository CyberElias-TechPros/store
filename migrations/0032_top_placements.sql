-- TOP placements (docs/jiji-feature-gap-analysis.md #36).
--
-- Jiji's TOP / TOP+ is the same lever as auto-renew with one difference that
-- matters: a TOP slot ranks *above* an ordinary boost, and there are only N of
-- them. That scarcity is the whole product — a boost everyone can buy is a
-- discount, a slot with a fixed count is a position.
--
-- Bizz already had the ranking half (`BOOST_RANK_SQL` floats an active boost
-- above an unboosted listing) and the pricing half (`product_boosts` with a
-- points cost). What was missing was a third kind that outranks the other two,
-- and the cap that makes it a position rather than a discount.
--
-- `top_slots` holds one row per (category, period) so the cap can be counted
-- without scanning every boost ever bought. The count is what decides whether a
-- vendor can buy in: `SELECT count(*) WHERE category = ? AND expires_at > now`
-- against a declared allowance, which is a bounded query on a small table.
--
-- Purely additive: a new table plus a wider enum on an existing column. The
-- enum change is SQLite-compatible because the column is text — no table
-- rebuild, and no existing row changes meaning.
CREATE TABLE IF NOT EXISTS `top_slots` (
  `id` text PRIMARY KEY NOT NULL,
  -- The category a slot is for. NULL would mean "site-wide", which is not a
  -- product anyone asked for: a TOP position is only scarce inside a category.
  `category_id` text NOT NULL REFERENCES `categories`(`id`) ON DELETE CASCADE,
  `store_id` text NOT NULL,
  `product_id` text NOT NULL REFERENCES `products`(`id`) ON DELETE CASCADE,
  -- When the slot was bought and when it lapses. The count query reads both.
  `starts_at` text NOT NULL,
  `expires_at` text NOT NULL,
  `created_at` text NOT NULL
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `top_slots_category_idx` ON `top_slots`(`category_id`, `expires_at`);
