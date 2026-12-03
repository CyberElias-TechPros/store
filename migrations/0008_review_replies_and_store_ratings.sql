-- Vendor replies to reviews, and a rating for the store itself.
--
-- Two additions that share a reason: both turn a review from a number into a
-- conversation, and both are things a buyer can only trust if they are shown
-- alongside the thing they describe.
--
-- ── Replies ─────────────────────────────────────────────────────────────────
-- A reply lives on the review rather than in its own table. A review has exactly
-- one reply (the vendor's), the product page renders them together, and a join
-- to fetch one optional string per review is a cost with no payoff — the same
-- reasoning as `options_json` on variations.
--
-- Why a reply matters more than it sounds: most negative reviews on this
-- marketplace will be "the item never arrived" or "the colour was different".
-- A vendor who can answer in public — "we refunded on the 4th, here is the
-- receipt" — converts a complaint into visible service, and a vendor who cannot
-- answer leaves the complaint standing unanswered in front of every future
-- buyer. The reply is editable and clearable, because a vendor may want to
-- correct themselves.

ALTER TABLE product_reviews ADD COLUMN vendor_reply TEXT;
ALTER TABLE product_reviews ADD COLUMN vendor_replied_at INTEGER;

-- ── Store ratings ───────────────────────────────────────────────────────────
-- A shop's trustworthiness is a property of the shop, not of one item. Today the
-- only rating a buyer can see is per product, so a store whose five listings have
-- one review each looks like five unknown products rather than one known seller.
--
-- This is a denormalised rollup, recomputed from published product reviews on
-- every moderation decision — the same read-through approach as
-- `product_rating_summary`, for the same reason: increment/decrement counters
-- drift the first time a row is deleted or a decision is reversed.
--
-- `hidden_count` is carried here too, so the disclosure cannot be lost when the
-- number is aggregated: a store that hid eleven reviews while showing four is
-- exactly what a buyer needs to see before trusting the average.

CREATE TABLE IF NOT EXISTS store_rating_summary (
  store_id TEXT PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  rating_count INTEGER NOT NULL DEFAULT 0,
  rating_sum INTEGER NOT NULL DEFAULT 0,
  hidden_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_store_rating_count
  ON store_rating_summary(rating_count DESC);
