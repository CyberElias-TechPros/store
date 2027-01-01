import { and, desc, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { savedSearches } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";
import { parseSearchFilters, type SearchFilters, type SearchLinkParams } from "./query";
import { searchProducts } from "./service";
import { notify } from "~/modules/notifications/service";

/**
 * Saved searches (docs/jiji-feature-gap-analysis.md §2.1 #7).
 *
 * A buyer who searches "tokunbo corolla" and finds nothing today has two
 * options: check back manually, or give up. A saved search turns the second
 * into the first — and, once the daily job reports new matches, into a reason
 * to come back at all.
 */

export type SavedSearch = {
  id: string;
  term: string;
  filters: SearchLinkParams;
  createdAt: Date;
  lastNotifiedAt: Date | null;
};

/**
 * The filter set a buyer saved, as the primitives the search path understands.
 *
 * Stored from `parseSearchFilters` output rather than from the raw URL, so what
 * is persisted is already validated: a filter the parser refused (a typo, a
 * `condition` value no kind offers) is absent, not stored and re-refused on
 * every run. `page` is dropped because a saved search means "the current
 * results", not "page 3 of them".
 */
export function toSavedFilters(filters: SearchFilters): SearchLinkParams {
  return {
    q: filters.q || null,
    category: filters.category,
    group: filters.group,
    city: filters.city,
    state: filters.state,
    country: filters.country,
    inStockOnly: filters.inStockOnly,
    minPriceMinor: filters.minPriceMinor,
    maxPriceMinor: filters.maxPriceMinor,
    condition: filters.condition,
    payOnDeliveryOnly: filters.payOnDeliveryOnly,
    sort: filters.sort,
  };
}

/** The canonical JSON a saved search is stored as. Sorted keys, so two searches
 *  that differ only in parameter order are one search. */
export function serializeSavedFilters(filters: SearchLinkParams): string {
  const keys = Object.keys(filters).sort() as Array<keyof SearchLinkParams>;
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = filters[key];
    if (value !== null && value !== undefined && value !== false) out[key] = value;
  }
  return JSON.stringify(out);
}

function parseSavedFilters(json: string): SearchLinkParams {
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    // Feed the stored values back through the real parser. A stored search from
    // an older build, or one whose filter was since removed, degrades to the
    // filters that still exist rather than erroring the page.
    const params = new URLSearchParams();
    if (typeof parsed.q === "string" && parsed.q) params.set("q", parsed.q);
    if (typeof parsed.category === "string") params.set("category", parsed.category);
    if (typeof parsed.group === "string") params.set("group", parsed.group);
    if (typeof parsed.city === "string") params.set("city", parsed.city);
    if (typeof parsed.state === "string") params.set("state", parsed.state);
    if (typeof parsed.country === "string") params.set("country", parsed.country);
    if (parsed.inStockOnly === true) params.set("in_stock", "1");
    if (typeof parsed.minPriceMinor === "number")
      params.set("min", String(parsed.minPriceMinor / 100));
    if (typeof parsed.maxPriceMinor === "number")
      params.set("max", String(parsed.maxPriceMinor / 100));
    if (typeof parsed.condition === "string") params.set("condition", parsed.condition);
    if (parsed.payOnDeliveryOnly === true) params.set("pay_on_delivery", "1");
    if (typeof parsed.sort === "string") params.set("sort", parsed.sort);

    const filters = parseSearchFilters(params);
    return toSavedFilters(filters);
  } catch {
    return {};
  }
}

/**
 * Save (or refresh) a search for a buyer.
 *
 * Saving the same search twice updates the existing row rather than adding a
 * duplicate: the buyer tapped the button twice, and a list that grows on every
 * tap is a list nobody trusts. The comparison is on the canonical filter JSON,
 * so parameter order cannot create a false duplicate.
 */
export async function saveSearch(
  db: Database,
  userId: string,
  filters: SearchFilters,
): Promise<{ id: string; created: boolean }> {
  const saved = toSavedFilters(filters);
  const canonical = serializeSavedFilters(saved);

  const existing = await db
    .select({ id: savedSearches.id })
    .from(savedSearches)
    .where(and(eq(savedSearches.userId, userId), eq(savedSearches.filtersJson, canonical)))
    .limit(1);

  if (existing[0]) {
    // Refresh the term and the timestamp so the list reads as "saved now",
    // which is what the buyer believes they just did.
    await db
      .update(savedSearches)
      .set({ term: filters.q, createdAt: new Date() })
      .where(eq(savedSearches.id, existing[0].id));
    return { id: existing[0].id, created: false };
  }

  const id = uuidv7();
  await db.insert(savedSearches).values({
    id,
    userId,
    term: filters.q,
    filtersJson: canonical,
  });
  return { id, created: true };
}

export async function listSavedSearches(db: Database, userId: string): Promise<SavedSearch[]> {
  const rows = await db
    .select()
    .from(savedSearches)
    .where(eq(savedSearches.userId, userId))
    .orderBy(desc(savedSearches.createdAt))
    .limit(100);

  return rows.map((row) => ({
    id: row.id,
    term: row.term,
    filters: parseSavedFilters(row.filtersJson),
    createdAt: row.createdAt,
    lastNotifiedAt: row.lastNotifiedAt,
  }));
}

export async function removeSavedSearch(db: Database, userId: string, id: string): Promise<void> {
  // Scoped to the owner: a buyer must not be able to delete someone else's
  // saved search by guessing an id.
  await db
    .delete(savedSearches)
    .where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)));
}

/**
 * A human label for a saved search, for the list the buyer reads back.
 *
 * Built from the same primitives the search uses, so the label cannot claim a
 * filter the search did not apply. Empty when the buyer saved a bare term with
 * no filters — "Ankara" needs no elaboration.
 */
export function describeSavedSearch(search: SavedSearch): string[] {
  const parts: string[] = [];
  if (search.filters.category) parts.push(search.filters.category);
  if (search.filters.city) parts.push(search.filters.city);
  if (search.filters.condition) parts.push(search.filters.condition.replace(/_/g, " "));
  if (search.filters.payOnDeliveryOnly) parts.push("pay on delivery");
  if (search.filters.inStockOnly) parts.push("in stock");
  if (search.filters.minPriceMinor != null)
    parts.push(`from ₦${(search.filters.minPriceMinor / 100).toLocaleString("en-NG")}`);
  if (search.filters.maxPriceMinor != null)
    parts.push(`up to ₦${(search.filters.maxPriceMinor / 100).toLocaleString("en-NG")}`);
  return parts;
}

/**
 * Report the new matches for every saved search, and stamp when each was last
 * told.
 *
 * This is the half that makes a saved search a reason to come back rather than
 * a bookmark. A buyer who saved "tokunbo corolla" and found nothing was told
 * nothing; the daily job is what turns that into "3 new listings since you
 * saved it".
 *
 * The window is `lastNotifiedAt` when there is one, and the search's own
 * creation time when there is not. The first notification therefore covers
 * everything published since the buyer saved the search — the honest answer,
 * rather than one that starts from "now" and misses the listings that made them
 * save it.
 *
 * Only published listings in published stores are matched, because
 * `searchProducts` already enforces that. A search that matches nothing is left
 * alone: no notification, and no stamp, so the next new listing still reports
 * from the last one the buyer actually saw.
 */
export async function reportSavedSearchMatches(
  db: Database,
  env: unknown,
  now = new Date(),
): Promise<{ examined: number; notified: number }> {
  const rows = await db
    .select()
    .from(savedSearches)
    .orderBy(desc(savedSearches.createdAt))
    .limit(500);

  let notified = 0;
  for (const row of rows) {
    const since = row.lastNotifiedAt ?? row.createdAt;
    const filters = parseSavedFilters(row.filtersJson);

    // Re-run the buyer's own search through the real search path, so a saved
    // search cannot drift from what the search page would have shown them.
    const results = await searchProducts(db, {
      ...filters,
      q: filters.q ?? "",
      fts: null,
      page: 1,
    } as SearchFilters);

    const fresh = results.items.filter(
      (item) => item.publishedAt != null && item.publishedAt.getTime() > since.getTime(),
    );
    if (fresh.length === 0) continue;

    const label = row.term || "your saved search";
    await notify(db, env, {
      userId: row.userId,
      kind: "saved_search_match",
      title: `${fresh.length} new ${fresh.length === 1 ? "listing" : "listings"} for “${label}”`,
      body: fresh
        .slice(0, 3)
        .map((item) => `${item.name} — ${item.storeTitle}`)
        .join("\n"),
      // One row per search per day at most: a buyer who saves five searches
      // should get five notifications, not fifty.
      dedupeKey: `saved_search:${row.id}:${now.toISOString().slice(0, 10)}`,
      href: `/search?${new URLSearchParams(
        Object.entries(filters)
          .filter(([, value]) => value !== null && value !== undefined && value !== false)
          .map(([key, value]) => [
            key === "minPriceMinor"
              ? "min"
              : key === "maxPriceMinor"
                ? "max"
                : key === "payOnDeliveryOnly"
                  ? "pay_on_delivery"
                  : key === "inStockOnly"
                    ? "in_stock"
                    : key,
            String(key.endsWith("PriceMinor") ? Number(value) / 100 : value),
          ]),
      ).toString()}`,
    });
    notified++;

    await db.update(savedSearches).set({ lastNotifiedAt: now }).where(eq(savedSearches.id, row.id));
  }

  return { examined: rows.length, notified };
}
