/**
 * Storefront filter helpers (pure).
 *
 * There is deliberately no LIKE-pattern builder here any more. Two reasons:
 *
 * 1. Text search is the FTS5 engine's job (`src/modules/search`), which ranks
 *    and uses an index; `LIKE '%q%'` scans the catalogue on every request.
 * 2. D1 rejects long LIKE patterns outright — `LIKE or GLOB pattern too
 *    complex` from ~50-60 characters — and query text is user input, so a
 *    helper that invites building patterns from it is a 500 waiting to happen.
 *
 * The one place a slug prefix still needs matching (`dedupeProductSlug`) uses
 * `slugPrefixRange` in `~/lib/domain/slug` instead: a `>=`/`<` pair.
 */

/** Normalise a city filter value (trimmed, or null when blank). */
export function normalizeCityFilter(city: string | null | undefined): string | null {
  const trimmed = city?.trim();
  if (!trimmed) return null;
  return trimmed;
}
