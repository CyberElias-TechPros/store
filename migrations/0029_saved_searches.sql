-- Saved searches (docs/jiji-feature-gap-analysis.md §2.1 #7).
--
-- Jiji lets a buyer save a search and come back to it; more importantly it lets
-- them be *told* when something new matches. A buyer who searches "tokunbo
-- corolla" and finds nothing has two options today: check back manually, or
-- give up. A saved search turns the second into the first.
--
-- The filters are stored as the URL's own search parameters rather than as a
-- set of typed columns. That is a deliberate trade: the search filters are a
-- growing list (category, city, condition, pay-on-delivery, price bounds, sort),
-- and a typed column per filter means a migration every time one is added. The
-- params are already validated by `parseSearchFilters` on the way in, so
-- storing them is storing something the search path will accept verbatim — and
-- re-running the search is a matter of feeding them back through the same
-- parser, which cannot drift from the real one.
--
-- `last_notified_at` is what makes the notification honest. A saved search that
-- matched yesterday must not alert again today for the same listing, and the
-- daily job uses this to ask only for listings published since it.
--
-- Purely additive: one new table. No drop, rename or delete.
CREATE TABLE IF NOT EXISTS `saved_searches` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  -- The search term as the buyer typed it, for the list the buyer reads back.
  `term` text NOT NULL DEFAULT '',
  -- The URL search params as JSON, minus the term. `parseSearchFilters`
  -- validates them when the search is re-run, so nothing here is trusted.
  `filters_json` text NOT NULL DEFAULT '{}',
  -- When the buyer last saved this exact search, so saving it twice is a no-op
  -- rather than a duplicate row.
  `created_at` integer NOT NULL,
  -- The last time a new match was reported. NULL means never, which the job
  -- reads as "everything published since the search was saved".
  `last_notified_at` integer
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `saved_searches_user_idx` ON `saved_searches` (`user_id`, `created_at` DESC);
