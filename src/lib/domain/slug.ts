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
