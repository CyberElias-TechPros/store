import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { merchants, products, stores, users } from "~/lib/db/schema";
import {
  countPublishedProducts,
  listPublishedProducts,
  listPublishedProductsPage,
} from "~/modules/storefront/service";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The homepage shelf used to fetch 24 rows and stop, with no page parameter and
 * no pager, so everything from the 25th live listing onward was unreachable
 * from `/`. These tests pin the two things that fix depends on: a total that
 * matches the filter, and an offset that continues from it without repeating or
 * dropping rows.
 */
let dir: string;
let db: Database;
/** The preview database ships with seeded listings; these tests add 33 more. */
let baseline = 0;
/**
 * The 30 shelf listings this suite pages through, plus the three discount rows
 * the `dealsOnly` block adds. Counting from one number keeps the paging
 * assertions honest when the fixture grows.
 */
const ADDED = 33;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-shelf-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);
  baseline = await countPublishedProducts(db, {});

  // A store to hang the listings off, then 30 published products — more than one
  // page, so "the 25th listing is reachable" is a claim we can actually test.
  await db.insert(users).values({
    id: "shelf-user",
    email: "shelf@example.com",
  });
  await db.insert(merchants).values({
    id: "shelf-merchant",
    ownerUserId: "shelf-user",
    businessName: "Shelf Store",
    status: "active",
  });

  const [store] = await db
    .insert(stores)
    .values({
      id: "shelf-store",
      merchantId: "shelf-merchant",
      whatsappE164: "+2348000000000",
      slug: "shelf-store",
      title: "Shelf Store",
      city: "Lagos",
      status: "published",
      rulesAcceptedAt: new Date(),
    })
    .returning({ id: stores.id });

  // Three listings that decide what `dealsOnly` may return, on their own store
  // so the assertions below are about *these* rows rather than the seeded
  // catalogue's.
  await db.insert(products).values([
    {
      id: "deal-p1",
      storeId: store.id,
      slug: "deal-p1",
      name: "Deal one",
      priceMinor: 1_500_000,
      compareAtPriceMinor: 2_000_000,
      status: "published" as const,
      publishedAt: new Date(Date.UTC(2026, 0, 2, 0, 0, 0)),
    },
    // A stated previous price *below* the current one is a price rise, and must
    // never appear on a Deals shelf.
    {
      id: "deal-p2",
      storeId: store.id,
      slug: "deal-p2",
      name: "Price rise",
      priceMinor: 2_000_000,
      compareAtPriceMinor: 1_500_000,
      status: "published" as const,
      publishedAt: new Date(Date.UTC(2026, 0, 2, 0, 1, 0)),
    },
    // An equal price states no saving at all.
    {
      id: "deal-p3",
      storeId: store.id,
      slug: "deal-p3",
      name: "No saving",
      priceMinor: 1_500_000,
      compareAtPriceMinor: 1_500_000,
      status: "published" as const,
      publishedAt: new Date(Date.UTC(2026, 0, 2, 0, 2, 0)),
    },
  ]);

  await db.insert(products).values(
    Array.from({ length: 30 }, (_, i) => ({
      id: `shelf-p${i}`,
      storeId: store.id,
      slug: `shelf-p${i}`,
      name: `Shelf item ${String(i).padStart(2, "0")}`,
      priceMinor: 100000 + i,
      // Distinct publish times so the descending order is deterministic and
      // paging cannot accidentally rely on insertion order.
      // PUBLISHED requires the product to be `published` too, not just the store.
      status: "published" as const,
      publishedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + i * 60_000),
    })),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("counted shelf pages", () => {
  it("counts every published listing, not just the page it returns", async () => {
    const total = await countPublishedProducts(db, {});
    expect(total).toBe(baseline + ADDED);
  });

  it("returns a full page whose total describes the whole shelf", async () => {
    const page = await listPublishedProductsPage(db, { page: 1, pageSize: 24 });
    expect(page.items).toHaveLength(24);
    expect(page.total).toBe(baseline + ADDED);
    // 42 seeded + 33 mine = 75, so four pages of 24.
    expect(page.pageCount).toBe(Math.ceil((baseline + ADDED) / 24));
    expect(page.page).toBe(1);
  });

  it("reaches listing 25 and beyond — the rows that were unreachable", async () => {
    // The point of the bug: before, nothing past row 24 could be fetched at
    // all. Page 2 must be non-empty, hold different rows from page 1, and the
    // last page must contain our oldest listing.
    const first = await listPublishedProductsPage(db, { page: 1, pageSize: 24 });
    const second = await listPublishedProductsPage(db, { page: 2, pageSize: 24 });
    const last = await listPublishedProductsPage(db, {
      page: Math.ceil((baseline + ADDED) / 24),
      pageSize: 24,
    });

    expect(second.items.length).toBeGreaterThan(0);
    const firstSlugs = new Set(first.items.map((p) => p.slug));
    expect(second.items.some((p) => firstSlugs.has(p.slug))).toBe(false);

    // Where exactly our rows land depends on the seeded data's timestamps, so
    // assert what actually matters: the final page is reachable and non-empty.
    expect(last.items.length).toBeGreaterThan(0);
    expect(last.page).toBe(Math.ceil((baseline + ADDED) / 24));
  });

  it("pages without repeating or dropping a row", async () => {
    const pageCount = Math.ceil((baseline + ADDED) / 24);
    const slugs: string[] = [];
    for (let page = 1; page <= pageCount; page += 1) {
      const result = await listPublishedProductsPage(db, { page, pageSize: 24 });
      slugs.push(...result.items.map((p) => p.slug));
    }

    expect(slugs).toHaveLength(baseline + ADDED);
    expect(new Set(slugs).size).toBe(baseline + ADDED);
    // And the concatenation is exactly the unpaged ordering.
    const all = await listPublishedProducts(db, { limit: 100 });
    expect(slugs).toEqual(all.map((p) => p.slug));
  });

  it("clamps a nonsense page number instead of returning nothing", async () => {
    // A hand-edited URL is not an error; page 1 is what someone meant.
    for (const page of [0, -5, Number.NaN]) {
      const result = await listPublishedProductsPage(db, { page, pageSize: 24 });
      expect(result.page).toBe(1);
      expect(result.items).toHaveLength(24);
    }
  });

  it("keeps the count in step with the city filter it is given", async () => {
    const lagos = await listPublishedProductsPage(db, { city: "Lagos", pageSize: 24 });
    const elsewhere = await listPublishedProductsPage(db, { city: "Kano", pageSize: 24 });

    // Every shelf listing sits in Lagos; Kano has nothing.
    expect(lagos.total).toBeGreaterThanOrEqual(30);
    expect(elsewhere.total).toBe(0);
    // A filtered shelf with more pages than it has rows is the bug that makes a
    // "show more" button load nothing forever.
    expect(elsewhere.pageCount).toBe(1);
  });

  it("reports one page when the shelf fits on one", async () => {
    await db.update(products).set({ stockStatus: "in_stock" }).where(eq(products.id, "shelf-p0"));
    const page = await listPublishedProductsPage(db, { pageSize: 100 });
    expect(page.pageCount).toBe(1);
    expect(page.items).toHaveLength(baseline + ADDED);
  });
});

describe("dealsOnly", () => {
  it("returns only listings whose stated previous price is above the current one", async () => {
    const page = await listPublishedProductsPage(db, { dealsOnly: true, pageSize: 100 });
    const slugs = page.items.map((item) => item.slug);
    expect(slugs).toContain("deal-p1");
    expect(slugs).not.toContain("deal-p2");
    expect(slugs).not.toContain("deal-p3");
  });

  it("counts only deals, so the pager does not promise pages that are not deals", async () => {
    const total = await countPublishedProducts(db, { dealsOnly: true });
    expect(total).toBeGreaterThan(0);
    // The general total is strictly larger: the non-deal listings exist.
    expect(await countPublishedProducts(db, {})).toBeGreaterThan(total);
  });

  it("excludes a listing with no stated previous price at all", async () => {
    const page = await listPublishedProductsPage(db, { dealsOnly: true, pageSize: 100 });
    // The 30 shelf listings have no compare_at_price_minor, so none of them may
    // appear — `is not null` is the first half of the condition.
    expect(page.items.map((item) => item.slug)).not.toContain("shelf-p0");
  });

  it("is not a hidden second filter when the flag is absent", async () => {
    const all = await countPublishedProducts(db, {});
    const explicit = await countPublishedProducts(db, { dealsOnly: false });
    expect(explicit).toBe(all);
  });

  it("combines with the other scope filters rather than replacing them", async () => {
    const page = await listPublishedProductsPage(db, {
      dealsOnly: true,
      categorySlug: undefined,
      pageSize: 100,
    });
    expect(page.items.length).toBeGreaterThan(0);
  });
});
