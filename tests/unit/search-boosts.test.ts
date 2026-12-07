import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, inArray } from "drizzle-orm";
import { expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { productBoosts, products, stores } from "~/lib/db/schema";
import { parseSearchFilters } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import { listPublishedProducts } from "~/modules/storefront/service";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

it("ranks active promotion first across sorts without bypassing search or stock filters", async () => {
  const dir = mkdtempSync(join(tmpdir(), "search-boosts-"));
  const handle = await openPreviewDatabase(join(dir, "store.db"));
  try {
    const db = getDb({ DB: handle } as CloudflareEnvironment);
    const free = [
      "leather-handbag-123",
      "ankara-tote-bag",
      "adire-wrap-skirt",
      "lace-gele-headtie",
    ];
    const [pro] = await db.select().from(stores).where(eq(stores.slug, "aunty-bisi-groceries"));
    await db.update(stores).set({ plan: "pro", verified: true }).where(eq(stores.id, pro!.id));
    const paid = await db.select().from(products).where(eq(products.storeId, pro!.id)).limit(2);
    expect(paid).toHaveLength(2);
    const [paidNormal, paidBoosted] = paid;
    const slugs = [...free, paidNormal!.slug, paidBoosted!.slug];
    await db
      .update(products)
      .set({ name: "Boosttest unique item", status: "published", stockStatus: "in_stock" })
      .where(inArray(products.slug, slugs));
    await db
      .update(products)
      .set({ stockStatus: "out_of_stock" })
      .where(eq(products.slug, free[2]!));
    const rows = await db.select().from(products).where(inArray(products.slug, slugs));
    const promote = (slug: string, startsAt: string, expiresAt: string) => {
      const row = rows.find((p) => p.slug === slug)!;
      return {
        id: row.id,
        productId: row.id,
        storeId: row.storeId,
        startsAt,
        expiresAt,
        pointsSpent: 1,
        createdAt: startsAt,
      };
    };
    const past = "2000-01-01T00:00:00.000Z";
    const future = "2099-01-01T00:00:00.000Z";
    await db
      .insert(productBoosts)
      .values([
        promote(free[0]!, past, future),
        promote(free[1]!, past, "2001-01-01T00:00:00.000Z"),
        promote(free[2]!, past, future),
        promote(free[3]!, "2098-01-01T00:00:00.000Z", future),
        promote(paidBoosted!.slug, past, future),
      ]);
    await db
      .insert(productBoosts)
      .values({ ...promote(free[3]!, past, future), id: "city-pin-fixture", kind: "city_pin" });
    const home = await listPublishedProducts(db, { promotion: "featured", limit: 100 });
    expect(home[0]?.promoted).toBe(true);
    expect(home.find((item) => item.slug === free[3])?.promoted).toBe(false);
    const city = await listPublishedProducts(db, {
      city: "Port Harcourt",
      promotion: "city_pin",
      limit: 100,
    });
    expect(city[0]).toMatchObject({ slug: free[3], promoted: true });
    expect(city.find((item) => item.slug === free[0])?.promoted).toBe(false);
    for (const sort of ["relevance", "price_asc", "price_desc", "newest"]) {
      const page = await searchProducts(
        db,
        parseSearchFilters(new URLSearchParams({ q: "boosttest", sort, in_stock: "1" })),
      );
      const [first, second, third, ...ordinary] = page.items.map((row) => row.slug);
      expect([first, second, third]).toEqual([paidBoosted!.slug, free[0], paidNormal!.slug]);
      expect(ordinary.sort()).toEqual([free[1], free[3]].sort());
      expect(page.items.find((p) => p.slug === free[3])?.promoted).toBe(false);
    }
    const unmatched = await searchProducts(
      db,
      parseSearchFilters(new URLSearchParams({ q: "zzznomatchtoken boosttest" })),
    );
    expect(unmatched.total).toBe(0);
  } finally {
    (handle as { close?: () => void }).close?.();
    rmSync(dir, { force: true, recursive: true });
  }
});
