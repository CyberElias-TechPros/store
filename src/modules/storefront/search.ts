/**
 * Search helpers (pure). M3 ships a simple substring filter; M4 adds ranking,
 * typo tolerance and city SEO — these stay the shared escaping layer.
 */

/** Escape LIKE wildcards so user input cannot widen its own match. */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Substring pattern for LIKE, or null when the query is blank. */
export function buildSearchPattern(query: string): string | null {
  const trimmed = query.trim();
  if (trimmed.length === 0) return null;
  return `%${escapeLikePattern(trimmed)}%`;
}

/** Normalise a city filter value (trimmed, or null when blank). */
export function normalizeCityFilter(city: string | null | undefined): string | null {
  const trimmed = city?.trim();
  if (!trimmed) return null;
  return trimmed;
}
