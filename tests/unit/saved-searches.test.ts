import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { notifications, products, savedSearches, stores } from "~/lib/db/schema";
import { parseSearchFilters } from "~/modules/search/query";
import {
  describeSavedSearch,
  listSavedSearches,
  removeSavedSearch,
  reportSavedSearchMatches,
  saveSearch,
  serializeSavedFilters,
  toSavedFilters,
} from "~/modules/search/saved-searches";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Saved searches (docs/jiji-feature-gap-analysis.md §2.1 #7).
 *
 * A buyer who searches "tokunbo corolla" and finds nothing today has two
 * options: check back manually, or give up. A saved search turns the second
 * into the first — and, once new matches are reported, into a reason to come
 * back at all.
 *
 * The filters are stored as the URL's own search parameters rather than a typed
 * column each, because the filter list grows and a column per filter means a
 * migration every time one is added. These cases pin that the stored form
 * round-trips through the real parser, so it cannot drift from the search.
 */

const VENDOR = "00000000-0000-4000-8000-000000000001";

async function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), "saved-search-"));
  const raw = (await openPreviewDatabase(join(dir, "store.db"))) as D1Database;
  const db = getDb({ DB: raw } as CloudflareEnvironment);
  return { db, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function filters(queryString: string) {
  return parseSearchFilters(new URLSearchParams(queryString));
}

describe("saved search serialization", () => {
  it("drops the page, because a saved search means the current results", () => {
    const saved = toSavedFilters(filters("q=ankara&page=3"));
    expect(saved.page).toBeUndefined();
    expect(saved.q).toBe("ankara");
  });

  it("produces the same JSON regardless of parameter order", () => {
    // Saving a search twice must not create a duplicate row, and the only
    // reliable way to compare two searches is on a canonical form.
    const a = serializeSavedFilters(
      toSavedFilters(filters("q=bag&city=Lagos&condition=used_good")),
    );
    const b = serializeSavedFilters(
      toSavedFilters(filters("condition=used_good&city=Lagos&q=bag")),
    );
    expect(a).toBe(b);
  });

  it("omits false and null so the stored form stays small", () => {
    const json = serializeSavedFilters(toSavedFilters(filters("q=bag")));
    expect(json).not.toContain("inStockOnly");
    expect(json).not.toContain("condition");
    expect(JSON.parse(json)).toEqual({ q: "bag", sort: "relevance" });
  });

  it("round-trips through the real parser, so a stored search cannot drift", () => {
    // The stored values are fed back through parseSearchFilters on read. A
    // search saved by an older build, or one whose filter was since removed,
    // degrades to the filters that still exist rather than erroring the page.
    const stored = toSavedFilters(
      filters("q=corolla&category=vehicles&condition=foreign_used&pay_on_delivery=1&max=50000"),
    );
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(stored)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "minPriceMinor" || key === "maxPriceMinor") {
        params.set(key === "minPriceMinor" ? "min" : "max", String(Number(value) / 100));
      } else if (key === "payOnDeliveryOnly") {
        params.set("pay_on_delivery", "1");
      } else if (key === "inStockOnly") {
        params.set("in_stock", "1");
      } else {
        params.set(key, String(value));
      }
    }
    const reparsed = parseSearchFilters(params);
    expect(reparsed.q).toBe("corolla");
    expect(reparsed.category).toBe("vehicles");
    expect(reparsed.condition).toBe("foreign_used");
    expect(reparsed.payOnDeliveryOnly).toBe(true);
    // `max=50000` in a URL is ₦50,000, which is 5,000,000 minor units — the
    // same major-to-minor conversion the search page does on the way in.
    expect(reparsed.maxPriceMinor).toBe(5_000_000);
  });
});

describe("describeSavedSearch", () => {
  it("names the filters the buyer actually applied", () => {
    const labels = describeSavedSearch({
      id: "s1",
      term: "corolla",
      filters: toSavedFilters(filters("q=corolla&condition=foreign_used&pay_on_delivery=1")),
      createdAt: new Date(),
      lastNotifiedAt: null,
    });
    expect(labels).toContain("foreign used");
    expect(labels).toContain("pay on delivery");
  });

  it("says nothing for a bare term, which needs no elaboration", () => {
    const labels = describeSavedSearch({
      id: "s1",
      term: "ankara",
      filters: toSavedFilters(filters("q=ankara")),
      createdAt: new Date(),
      lastNotifiedAt: null,
    });
    expect(labels).toEqual([]);
  });
});

describe("saved search persistence", () => {
  it("saves a search and lists it back", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const saved = await saveSearch(db, VENDOR, filters("q=tokunbo corolla&city=Lagos"));
      expect(saved.created).toBe(true);

      const list = await listSavedSearches(db, VENDOR);
      expect(list).toHaveLength(1);
      expect(list[0]!.term).toBe("tokunbo corolla");
      expect(list[0]!.filters.city).toBe("Lagos");
      // The buyer can open the search again from the list.
      expect(list[0]!.filters.q).toBe("tokunbo corolla");
    } finally {
      cleanup();
    }
  });

  it("refreshes rather than duplicating when the same search is saved twice", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const first = await saveSearch(db, VENDOR, filters("q=bag&city=Lagos"));
      const second = await saveSearch(db, VENDOR, filters("city=Lagos&q=bag"));
      expect(second.created).toBe(false);
      expect(second.id).toBe(first.id);

      const list = await listSavedSearches(db, VENDOR);
      expect(list).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("keeps searches that differ by a filter distinct", async () => {
    const { db, cleanup } = await freshDb();
    try {
      await saveSearch(db, VENDOR, filters("q=bag&condition=used_good"));
      await saveSearch(db, VENDOR, filters("q=bag&condition=new"));
      const list = await listSavedSearches(db, VENDOR);
      expect(list).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  it("lets the owner remove their own search and nobody else's", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const saved = await saveSearch(db, VENDOR, filters("q=bag"));
      const other = "00000000-0000-4000-8000-000000000002";

      // Scoped to the owner: guessing an id must not delete someone else's row.
      await removeSavedSearch(db, other, saved.id);
      expect(await listSavedSearches(db, VENDOR)).toHaveLength(1);

      await removeSavedSearch(db, VENDOR, saved.id);
      expect(await listSavedSearches(db, VENDOR)).toHaveLength(0);
    } finally {
      cleanup();
    }
  });
});

describe("reportSavedSearchMatches", () => {
  /** A published listing in Mary's store, with a known publication time. */
  async function seedListing(db: ReturnType<typeof getDb>, name: string, publishedAt: Date) {
    const [store] = await db.select().from(stores).where(eq(stores.slug, "mary-fashion"));
    const [product] = await db
      .insert(products)
      .values({
        id: `prod-${name.replace(/\W/g, "")}`,
        storeId: store!.id,
        name,
        slug: name.replace(/\W/g, "-").toLowerCase(),
        priceMinor: 100_000,
        currency: "NGN",
        status: "published",
        stockStatus: "in_stock",
        publishedAt,
      })
      .returning();
    return product!;
  }

  it("notifies for a listing published after the search was saved", async () => {
    const { db, cleanup } = await freshDb();
    try {
      // Saved yesterday, and a listing published today is new.
      const savedAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await db.insert(savedSearches).values({
        id: "ss-1",
        userId: VENDOR,
        term: "tokunbo corolla",
        filtersJson: serializeSavedFilters({ q: "tokunbo corolla" }),
        createdAt: savedAt,
      });
      await seedListing(db, "Tokunbo corolla 2015", new Date());

      const outcome = await reportSavedSearchMatches(db, undefined);
      expect(outcome.notified).toBe(1);

      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.kind, "saved_search_match"));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.title).toMatch(/1 new listing/i);
      expect(rows[0]!.userId).toBe(VENDOR);
    } finally {
      cleanup();
    }
  });

  it("does not notify for a listing published before the search was saved", async () => {
    const { db, cleanup } = await freshDb();
    try {
      // The buyer saved the search *because* of this listing — it is not news.
      const publishedAt = new Date(Date.now() - 48 * 60 * 60 * 1000);
      await seedListing(db, "Old tokunbo corolla", publishedAt);
      await db.insert(savedSearches).values({
        id: "ss-2",
        userId: VENDOR,
        term: "tokunbo corolla",
        filtersJson: serializeSavedFilters({ q: "tokunbo corolla" }),
        createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });

      const outcome = await reportSavedSearchMatches(db, undefined);
      expect(outcome.notified).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("reports from the last notification, so the same listing is not reported twice", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const publishedAt = new Date(Date.now() - 60 * 60 * 1000);
      await seedListing(db, "Tokunbo corolla 2018", publishedAt);
      await db.insert(savedSearches).values({
        id: "ss-3",
        userId: VENDOR,
        term: "tokunbo corolla",
        filtersJson: serializeSavedFilters({ q: "tokunbo corolla" }),
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      });

      const first = await reportSavedSearchMatches(db, undefined);
      expect(first.notified).toBe(1);

      // A second pass must find nothing new: the stamp moved forward.
      const second = await reportSavedSearchMatches(db, undefined);
      expect(second.notified).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("sends nothing when a search matches nothing at all", async () => {
    const { db, cleanup } = await freshDb();
    try {
      await db.insert(savedSearches).values({
        id: "ss-4",
        userId: VENDOR,
        term: "a search that matches nothing at all zzz",
        filtersJson: serializeSavedFilters({ q: "a search that matches nothing at all zzz" }),
        createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });

      const outcome = await reportSavedSearchMatches(db, undefined);
      expect(outcome.notified).toBe(0);
      // And no stamp: the next listing that *does* match still reports from the
      // last one the buyer actually saw.
      const [row] = await db.select().from(savedSearches).where(eq(savedSearches.id, "ss-4"));
      expect(row!.lastNotifiedAt).toBeNull();
    } finally {
      cleanup();
    }
  });
});
