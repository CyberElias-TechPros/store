import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { categories, merchants, products, stores, topSlots, users } from "~/lib/db/schema";
import {
  TOP_SLOTS_PER_CATEGORY,
  TOP_SLOT_HOURS,
  buyTopSlot,
  categoriesWithTopSlots,
  hasCategory,
  isTopKind,
  listTopListings,
  topSlotAvailability,
} from "~/modules/monetization/top-placements";
import { BOOST_SPECS } from "~/modules/monetization/plans";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * TOP placements (docs/jiji-feature-gap-analysis.md #36).
 *
 * The scarcity is the product: a boost anyone can buy is a discount, a slot
 * with a fixed count is a position. So the tests that matter are about the cap —
 * that it is per category, that it counts only live slots, and that a sold-out
 * category refuses rather than queueing.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-top-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([{ id: "top-user", email: "top-user@example.com" }]);
  await db.insert(merchants).values({
    id: "top-m1",
    ownerUserId: "top-user",
    businessName: "Top Store",
    status: "active",
  });
  await db.insert(stores).values({
    id: "top-s1",
    merchantId: "top-m1",
    whatsappE164: "+2348000000000",
    slug: "top-store",
    title: "Top Store",
    status: "published",
    rulesAcceptedAt: new Date(),
  });
  await db.insert(categories).values([
    { id: "top-cat-a", slug: "top-cat-a", name: "Category A", kind: "goods" },
    { id: "top-cat-b", slug: "top-cat-b", name: "Category B", kind: "goods" },
  ]);
  await db.insert(products).values(
    Array.from({ length: 10 }, (_, i) => ({
      id: `top-p${i}`,
      storeId: "top-s1",
      slug: `top-p${i}`,
      name: `Listing ${i}`,
      priceMinor: 100_000,
      categoryId: "top-cat-a",
      status: "published" as const,
    })),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function reset() {
  await db.delete(topSlots);
}

describe("the spec", () => {
  it("prices TOP above both other kinds, which is what makes it a position", () => {
    expect(BOOST_SPECS.top.pointsCost).toBeGreaterThan(BOOST_SPECS.city_pin.pointsCost);
    expect(BOOST_SPECS.city_pin.pointsCost).toBeGreaterThan(BOOST_SPECS.featured.pointsCost);
  });

  it("recognises the third kind", () => {
    expect(isTopKind("top")).toBe(true);
    expect(isTopKind("featured")).toBe(false);
    expect(isTopKind("city_pin")).toBe(false);
  });

  it("declares a slot length that is shorter than a city pin but longer than a boost", () => {
    expect(TOP_SLOT_HOURS).toBeLessThan(BOOST_SPECS.city_pin.durationHours);
    expect(TOP_SLOT_HOURS).toBeGreaterThan(BOOST_SPECS.featured.durationHours);
  });
});

describe("topSlotAvailability", () => {
  it("starts empty and reports the full capacity", async () => {
    await reset();
    const availability = await topSlotAvailability(db, "top-cat-a");
    expect(availability).not.toBeNull();
    expect(availability!.used).toBe(0);
    expect(availability!.free).toBe(TOP_SLOTS_PER_CATEGORY);
    expect(availability!.soldOut).toBe(false);
  });

  it("refuses an unknown category", async () => {
    await reset();
    expect(await topSlotAvailability(db, "top-nope")).toBeNull();
  });

  it("counts live slots only, so a lapsed slot frees its position", async () => {
    await reset();
    const now = new Date();
    // A slot that expired an hour ago must not count against the cap.
    await db.insert(topSlots).values({
      id: "top-expired",
      categoryId: "top-cat-a",
      storeId: "top-s1",
      productId: "top-p0",
      startsAt: new Date(now.getTime() - 5 * 3_600_000).toISOString(),
      expiresAt: new Date(now.getTime() - 3_600_000).toISOString(),
      createdAt: now.toISOString(),
    });
    const availability = await topSlotAvailability(db, "top-cat-a", now);
    expect(availability!.used).toBe(0);
    expect(availability!.free).toBe(TOP_SLOTS_PER_CATEGORY);
  });
});

describe("buyTopSlot", () => {
  it("sells a slot and reports when it lapses", async () => {
    await reset();
    const now = new Date("2026-12-30T10:00:00.000Z");
    const result = await buyTopSlot(db, {
      productId: "top-p0",
      storeId: "top-s1",
      categoryId: "top-cat-a",
      now,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.expiresAt.toISOString()).toBe(
        new Date(now.getTime() + TOP_SLOT_HOURS * 3_600_000).toISOString(),
      );
    }
  });

  it("caps the category at the declared capacity", async () => {
    await reset();
    for (let i = 0; i < TOP_SLOTS_PER_CATEGORY; i++) {
      const result = await buyTopSlot(db, {
        productId: `top-p${i}`,
        storeId: "top-s1",
        categoryId: "top-cat-a",
      });
      expect(result.ok, `slot ${i} should sell`).toBe(true);
    }
    // The next one must be refused, and the refusal must say what to do instead
    // rather than leaving the vendor to guess.
    const overflow = await buyTopSlot(db, {
      productId: "top-p9",
      storeId: "top-s1",
      categoryId: "top-cat-a",
    });
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) {
      expect(overflow.reason).toMatch(/all 6/i);
      expect(overflow.reason).toMatch(/featured/i);
    }
  });

  it("keeps the cap per category, so one full category does not block another", async () => {
    await reset();
    // Fill category A completely.
    for (let i = 0; i < TOP_SLOTS_PER_CATEGORY; i++) {
      await buyTopSlot(db, {
        productId: `top-p${i}`,
        storeId: "top-s1",
        categoryId: "top-cat-a",
      });
    }
    // Category B still has its full capacity.
    const result = await buyTopSlot(db, {
      productId: "top-p0",
      storeId: "top-s1",
      categoryId: "top-cat-b",
    });
    expect(result.ok).toBe(true);
  });

  it("refuses an unknown category", async () => {
    await reset();
    const result = await buyTopSlot(db, {
      productId: "top-p0",
      storeId: "top-s1",
      categoryId: "top-nope",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/does not exist/i);
  });
});

describe("listTopListings", () => {
  it("returns the held slots, most recently bought first", async () => {
    await reset();
    const now = new Date("2026-12-30T10:00:00.000Z");
    await buyTopSlot(db, {
      productId: "top-p0",
      storeId: "top-s1",
      categoryId: "top-cat-a",
      now,
    });
    await buyTopSlot(db, {
      productId: "top-p1",
      storeId: "top-s1",
      categoryId: "top-cat-a",
      now: new Date(now.getTime() + 60_000),
    });
    const rows = await listTopListings(db, "top-cat-a");
    // Ordered by recency of purchase: the cap decided who is in, so the order
    // inside the row is what the vendor is buying. Ordering by points spent
    // would make the row a second auction on top of the first.
    expect(rows.map((row) => row.id)).toEqual(["top-p1", "top-p0"]);
  });

  it("excludes lapsed slots", async () => {
    await reset();
    const now = new Date();
    await db.insert(topSlots).values([
      {
        id: "top-live",
        categoryId: "top-cat-a",
        storeId: "top-s1",
        productId: "top-p0",
        startsAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
        createdAt: now.toISOString(),
      },
      {
        id: "top-gone",
        categoryId: "top-cat-a",
        storeId: "top-s1",
        productId: "top-p1",
        startsAt: new Date(now.getTime() - 7 * 3_600_000).toISOString(),
        expiresAt: new Date(now.getTime() - 3_600_000).toISOString(),
        createdAt: now.toISOString(),
      },
    ]);
    const rows = await listTopListings(db, "top-cat-a", TOP_SLOTS_PER_CATEGORY, now);
    expect(rows.map((row) => row.id)).toEqual(["top-p0"]);
  });

  it("is scoped to one category", async () => {
    await reset();
    await buyTopSlot(db, {
      productId: "top-p0",
      storeId: "top-s1",
      categoryId: "top-cat-a",
    });
    expect(await listTopListings(db, "top-cat-b")).toEqual([]);
  });
});

describe("helpers", () => {
  it("lists the categories that currently hold a slot", async () => {
    await reset();
    await buyTopSlot(db, {
      productId: "top-p0",
      storeId: "top-s1",
      categoryId: "top-cat-a",
    });
    expect(await categoriesWithTopSlots(db)).toEqual(["top-cat-a"]);
  });

  it("treats a missing category as no category", () => {
    expect(hasCategory("top-cat-a")).toBe(true);
    expect(hasCategory(null)).toBe(false);
    expect(hasCategory("")).toBe(false);
  });
});
