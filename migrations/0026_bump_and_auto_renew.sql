-- Bump and auto-renew (docs/jiji-feature-gap-analysis.md §2.6 #35).
--
-- This is Jiji's entire revenue model in miniature, and the most proven
-- monetisation lever in the Nigerian market. Jiji's tiers are, mechanically,
-- "your ad is re-sorted to the top every 48 hours / 24 hours / 12 hours / …
-- every 2 hours", and sellers pay for the frequency. Bizz had the ledger
-- (`points_ledger`) and the boost table, but no renewal at all: a boost ran
-- once and expired, and nothing refreshed a listing's position.
--
-- Two separate mechanics, because they answer different questions:
--
--   * **Bump** refreshes a *listing's* position in the "newest" sort. It is not
--     a boost row — it moves `published_at` forward, which is exactly what the
--     sort reads. Free once every seven days per listing, points beyond that.
--     The seven-day window is the honest answer to "why should I pay?": a
--     vendor who posts regularly already gets the effect for free, and the
--     vendor who wants to outrank that pays.
--
--   * **Auto-renew** keeps a *boost* running. A `featured` boost that expires
--     with `auto_renew = 1` is re-bought by the daily job while the vendor has
--     points, so a vendor who pays for a month of visibility gets a month of
--     visibility rather than one day and a surprise.
--
-- `last_bumped_at` is separate from `published_at` on purpose. `published_at`
-- means "when this listing went live" and is also what the sort reads; a bump
-- moves it, but the vendor must still be able to see how long the listing has
-- actually existed. Overwriting one with the other would make a bumped listing
-- look brand new forever.
--
-- Purely additive: one nullable column on `products`, one defaulted column on
-- `product_boosts`, and one index for the daily renewal scan. No drop, rename
-- or delete.
ALTER TABLE `products` ADD COLUMN `last_bumped_at` integer;

--> statement-breakpoint

ALTER TABLE `product_boosts` ADD COLUMN `auto_renew` integer NOT NULL DEFAULT 0;

--> statement-breakpoint

-- The daily renewal job scans for boosts that have expired and want renewing.
-- Leading with `auto_renew` keeps the scan to the rows that can possibly match
-- on a table where the overwhelming majority never renew.
CREATE INDEX IF NOT EXISTS `product_boosts_auto_renew_idx` ON `product_boosts` (`auto_renew`, `expires_at`);
