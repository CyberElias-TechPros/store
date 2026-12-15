-- Search-zero report (docs/production-readiness-gaps.md §P2.4).
--
-- The operator's question is "what did buyers type and not find?" — and the
-- honest answer needs a log, because a storefront cannot tell the difference
-- between a search that found nothing and a search nobody made.
--
-- Two decisions are encoded in the columns:
--
--   * There is **no user column, no IP, no cookie and no filter** here. A row
--     records that some term was searched, on which UTC day, and how many
--     results came back. It cannot be joined back to a person, so it is not
--     personal data and cannot become a profile by accident.
--   * The term is stored normalised and capped at 80 characters by the writer
--     (`analytics/search-log.ts`), not by the database: a 4 MB query string
--     must never reach D1.
--
-- Retention is 30 days, enforced by the daily scheduled purge rather than by
-- trust. `search_queries_day_idx` exists because every read is a range over
-- days and every delete is `day < cutoff`.
CREATE TABLE IF NOT EXISTS `search_queries` (
  `id` text PRIMARY KEY NOT NULL,
  `term` text NOT NULL,
  `day` text NOT NULL,
  `result_count` integer NOT NULL,
  `created_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `search_queries_day_idx` ON `search_queries` (`day`);
CREATE INDEX IF NOT EXISTS `search_queries_term_idx` ON `search_queries` (`term`, `day`);
