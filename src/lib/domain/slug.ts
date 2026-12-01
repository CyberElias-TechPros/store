/**
 * URL slug generation — Unicode-aware, URL-safe.
 * Uniqueness is enforced at the database level (unique constraints),
 * this only guarantees a clean base slug.
 */
export function slugify(input: string): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .toLowerCase()
    .trim()
    .replace(/['’]/g, "") // drop apostrophes: "Ada's" -> "adas"
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug;
}

/** Ensure a slug is unique by appending -2, -3, … when taken. */
export function dedupeSlug(base: string, isTaken: (slug: string) => boolean): string {
  if (!isTaken(base)) return base;
  for (let n = 2; n <= 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!isTaken(candidate)) return candidate;
  }
  throw new Error(`Unable to find a unique slug for: ${base}`);
}

/**
 * The half-open range that contains exactly `base` and everything dedupeSlug
 * could derive from it (`base-2`, `base-3`, …).
 *
 * This exists because the obvious query — `slug LIKE 'base-%'` — fails on D1
 * once the base reaches ~49 characters:
 *
 *     D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR
 *
 * SQLite refuses to turn a long LIKE pattern into a range scan, and since
 * `slugify` allows 80 characters, a perfectly ordinary product name such as
 * "Handmade Genuine Nigerian Leather Tote Bag With Ankara Lining" turned
 * POST /api/v1/products into a 500. A `>=`/`<` pair says the same thing, uses
 * the index, and has no length limit.
 *
 * `-` is 0x2D and `.` is 0x2E, so [`base-`, `base.`) is precisely the set of
 * strings starting with `base-`. Slug columns use BINARY collation, so this is
 * byte ordering, not locale ordering.
 */
export function slugPrefixRange(base: string): { gte: string; lt: string } {
  return { gte: `${base}-`, lt: `${base}.` };
}
