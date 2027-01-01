-- Condition as a first-class column (docs/jiji-feature-gap-analysis.md §2.1 #1).
--
-- Jiji's default filter on phones, cars and electronics is new / foreign used /
-- Nigerian used, and a Nigerian buyer reaches for it before the price. Bizz
-- already *asks* for it — `condition` is a per-kind attribute in
-- `modules/listings/kinds.ts` — but it was stored inside `attributes_json`, so
-- `search/service.ts` could not filter on it and the search UI had no control.
-- A filter nobody can apply is not a filter.
--
-- This promotes the value to its own column so it can be indexed, filtered and
-- emitted as schema.org `itemCondition`. The attribute stays in the JSON too:
-- the listing form and the product page already read it from there, and
-- dropping it would break every surface that renders the details table. The
-- column is the *query* copy; the JSON is the *display* copy. They are written
-- together by the product service, and a backfill below copies the existing
-- values across so no listing loses its condition on the day this ships.
--
-- The vocabulary is the union of the two kinds that ask for it, and it is
-- deliberately the vendor's own words rather than a normalised enum:
--   goods    → new | used_like_new | used_good | used_fair
--   vehicle  → new | foreign_used | nigerian_used
-- A single enum would force a used phone and a tokunbo car into one list and
-- lose the distinction buyers actually filter on. The column is therefore
-- unconstrained text; the form's select is the only writer and it validates
-- against the kind's own options.
--
-- Purely additive: one nullable column and one index. No drop, rename or delete.
ALTER TABLE `products` ADD COLUMN `condition` text;

--> statement-breakpoint

-- The search filter is an equality on this column, and it is always combined
-- with `status = 'published'`, so the index leads with status to keep the
-- published-only scan narrow on a catalogue that will outgrow a full scan.
CREATE INDEX IF NOT EXISTS `products_condition_idx` ON `products` (`status`, `condition`);

--> statement-breakpoint

-- Backfill: copy the condition the vendor already typed into the attribute.
-- `json_extract` returns NULL for a listing that never filled it in, which is
-- the correct answer — an unstated condition must not become "new" by default.
-- Only the two kinds that define the attribute are touched, so a job or a
-- property listing cannot pick up a stray value from an unrelated key.
UPDATE `products`
SET `condition` = json_extract(`attributes_json`, '$.condition')
WHERE `condition` IS NULL
  AND `attributes_json` IS NOT NULL
  AND `listing_type` IN ('goods', 'vehicle')
  AND json_extract(`attributes_json`, '$.condition') IS NOT NULL;
