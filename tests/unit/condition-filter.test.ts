import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { products, stores } from "~/lib/db/schema";
import { parseConditionFilter } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import {
  allConditionOptions,
  conditionOptionsFor,
  isValidCondition,
} from "~/modules/listings/kinds";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The condition filter (docs/jiji-feature-gap-analysis.md §2.1 #1).
 *
 * Jiji's default filter on phones, cars and electronics is new / foreign used /
 * Nigerian used, and a Nigerian buyer reaches for it before the price. Bizz
 * asked for the value all along — it was a per-kind attribute — but stored it
 * inside `attributes_json`, so nothing could filter on it. These tests pin the
 * two halves of the fix: the vocabulary is the kinds' own (so it cannot drift),
 * and the filter is applied to the promoted column rather than to JSON.
 */
describe("condition vocabulary", () => {
  it("reads the options from the kind's own attribute spec", () => {
    // One list of values, owned by the kind. A second hand-copied list would
    // drift the day a kind gains an option, and a filter that silently refuses
    // the new value is worse than one that refuses a typo.
    const goods = conditionOptionsFor("goods").map((option) => option.value);
    expect(goods).toEqual(["new", "used_like_new", "used_good", "used_fair"]);

    const vehicle = conditionOptionsFor("vehicle").map((option) => option.value);
    expect(vehicle).toEqual(["new", "foreign_used", "nigerian_used"]);
  });

  it("offers no condition for kinds that have no such state", () => {
    // A job, a service and a property listing have no "foreign used" state.
    // Storing one there would be nonsense the search filter would then have to
    // explain away.
    for (const kind of ["service", "job", "property"] as const) {
      expect(conditionOptionsFor(kind)).toEqual([]);
      expect(isValidCondition(kind, "used_good")).toBe(false);
    }
  });

  it("refuses a value the kind does not offer", () => {
    // The distinction that matters: a handbag cannot be "foreign used" and a
    // tokunbo car cannot be "used — fair". Both are the vendor's own words, and
    // letting either cross kinds would put a value in the filter that no form
    // can select.
    expect(isValidCondition("goods", "used_good")).toBe(true);
    expect(isValidCondition("goods", "foreign_used")).toBe(false);
    expect(isValidCondition("vehicle", "foreign_used")).toBe(true);
    expect(isValidCondition("vehicle", "used_fair")).toBe(false);
  });

  it("treats a blank as not-a-condition rather than as new", () => {
    expect(isValidCondition("goods", null)).toBe(false);
    expect(isValidCondition("goods", "")).toBe(false);
  });

  it("collects every kind's options once, for the search picker", () => {
    const options = allConditionOptions();
    const values = options.map((option) => option.value);
    // "new" is offered by both goods and vehicles; the picker shows it once.
    expect(values.filter((value) => value === "new")).toHaveLength(1);
    // Kind-specific values survive the union.
    expect(values).toContain("foreign_used");
    expect(values).toContain("used_fair");
    // Every option carries a buyer-facing label, not a slug.
    for (const option of options) {
      expect(option.label.length).toBeGreaterThan(0);
      expect(option.label).not.toBe(option.value);
    }
  });
});

describe("parseConditionFilter", () => {
  it("accepts a value the kinds define", () => {
    expect(parseConditionFilter("used_good")).toBe("used_good");
    expect(parseConditionFilter("foreign_used")).toBe("foreign_used");
  });

  it("is case- and space-insensitive, because it arrives in a URL", () => {
    expect(parseConditionFilter("  USED_GOOD ")).toBe("used_good");
  });

  it("refuses a value no kind offers", () => {
    // A typo must not become an expensive `condition = 'nonsense'` scan that
    // can only return nothing.
    expect(parseConditionFilter("nonsense")).toBeNull();
    expect(parseConditionFilter("used")).toBeNull();
  });

  it("refuses anything that is not a slug", () => {
    expect(parseConditionFilter("")).toBeNull();
    expect(parseConditionFilter(null)).toBeNull();
    expect(parseConditionFilter("used good")).toBeNull();
    expect(parseConditionFilter("'; DROP TABLE products; --")).toBeNull();
  });
});

describe("the condition filter in search", () => {
  it("narrows results to the chosen condition", async () => {
    const dir = mkdtempSync(join(tmpdir(), "condition-filter-"));
    const handle = await openPreviewDatabase(join(dir, "store.db"));
    try {
      const db = getDb({ DB: handle } as CloudflareEnvironment);

      // Two goods listings that differ only in condition. Both are published
      // and in stock, so condition is the only thing separating them.
      const [store] = await db.select().from(stores).limit(1);
      const rows = await db.select().from(products).where(eq(products.storeId, store!.id));
      const [a, b] = rows;
      expect(a).toBeDefined();
      expect(b).toBeDefined();

      await db
        .update(products)
        .set({ status: "published", stockStatus: "in_stock", condition: "used_good" })
        .where(eq(products.id, a!.id));
      await db
        .update(products)
        .set({ status: "published", stockStatus: "in_stock", condition: "new" })
        .where(eq(products.id, b!.id));

      const used = await searchProducts(db, {
        q: "",
        fts: null,
        category: null,
        group: null,
        city: null,
        near: null,
        state: null,
        country: null,
        inStockOnly: false,
        minPriceMinor: null,
        maxPriceMinor: null,
        condition: "used_good",
        payOnDeliveryOnly: false,
        dealsOnly: false,
        sort: "newest",
        page: 1,
      });
      expect(used.items.map((item) => item.id)).toContain(a!.id);
      expect(used.items.map((item) => item.id)).not.toContain(b!.id);
      // The value travels with the card, so the app and the web card can show
      // it without a second query.
      expect(used.items.find((item) => item.id === a!.id)?.condition).toBe("used_good");

      const fresh = await searchProducts(db, {
        q: "",
        fts: null,
        category: null,
        group: null,
        city: null,
        near: null,
        state: null,
        country: null,
        inStockOnly: false,
        minPriceMinor: null,
        maxPriceMinor: null,
        condition: "new",
        payOnDeliveryOnly: false,
        dealsOnly: false,
        sort: "newest",
        page: 1,
      });
      expect(fresh.items.map((item) => item.id)).toContain(b!.id);
      expect(fresh.items.map((item) => item.id)).not.toContain(a!.id);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns every condition when the filter is absent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "condition-filter-all-"));
    const handle = await openPreviewDatabase(join(dir, "store.db"));
    try {
      const db = getDb({ DB: handle } as CloudflareEnvironment);
      const [store] = await db.select().from(stores).limit(1);
      const rows = await db.select().from(products).where(eq(products.storeId, store!.id));
      await db
        .update(products)
        .set({ status: "published", stockStatus: "in_stock" })
        .where(
          inArray(
            products.id,
            rows.map((r) => r.id),
          ),
        );

      const all = await searchProducts(db, {
        q: "",
        fts: null,
        category: null,
        group: null,
        city: null,
        near: null,
        state: null,
        country: null,
        inStockOnly: false,
        minPriceMinor: null,
        maxPriceMinor: null,
        condition: null,
        payOnDeliveryOnly: false,
        dealsOnly: false,
        sort: "newest",
        page: 1,
      });
      // No filter means no narrowing: the unfiltered search must not start
      // hiding listings whose vendor never stated a condition.
      expect(all.total).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
