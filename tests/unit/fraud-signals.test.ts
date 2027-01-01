import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { eq } from "drizzle-orm";
import {
  categories,
  merchants,
  productImages,
  products,
  reports,
  stores,
  users,
} from "~/lib/db/schema";
import {
  assessListing,
  duplicateImageListings,
  priceBelowMedian,
  riskQueue,
  unresolvedReports,
} from "~/modules/trust/fraud-signals";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Listing risk signals (#23).
 *
 * The rule that decides these tests: every signal is a reason to look, never a
 * reason to suspend. A score queues a listing for a human; it does not punish a
 * seller, because a real seller suspended on a heuristic is the failure this
 * design exists to avoid.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-risk-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([
    { id: "rf-vendor", email: "rf-vendor@example.com" },
    { id: "rf-buyer", email: "rf-buyer@example.com" },
  ]);
  await db.insert(merchants).values({
    id: "rf-m1",
    ownerUserId: "rf-vendor",
    businessName: "Risk Shop",
    status: "active",
  });
  await db.insert(stores).values({
    id: "rf-s1",
    merchantId: "rf-m1",
    whatsappE164: "+2348000000000",
    slug: "risk-shop",
    title: "Risk Shop",
    status: "published",
    rulesAcceptedAt: new Date(),
  });

  // A category with a real spread of prices, so a median means something.
  await db.insert(categories).values({ id: "rf-cat", slug: "phones", name: "Phones" });
  const prices = [500_000, 520_000, 540_000, 560_000, 580_000, 600_000];
  await db.insert(products).values(
    prices.map((priceMinor, i) => ({
      id: `rf-p${i}`,
      storeId: "rf-s1",
      categoryId: "rf-cat",
      slug: `rf-p${i}`,
      name: `Phone ${i}`,
      priceMinor,
      status: "published" as const,
    })),
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("unresolvedReports", () => {
  it("counts open reports", async () => {
    await db.insert(reports).values({
      id: "rf-r1",
      targetType: "product",
      targetId: "rf-p0",
      reason: "suspicious",
      status: "open",
    });
    expect(await unresolvedReports(db, "rf-p0")).toBe(1);
  });

  it("ignores a dismissed report, because that is evidence about the reporter", async () => {
    // A dismissed report says a moderator looked and found nothing wrong. If
    // dismissed reports counted, one malicious buyer could bury any seller.
    await db.update(reports).set({ status: "dismissed" });
    expect(await unresolvedReports(db, "rf-p0")).toBe(0);
    await db.delete(reports);
  });
});

describe("priceBelowMedian", () => {
  it("flags a listing priced far under its category", async () => {
    // The median of 500k..600k is 550k. A 100k listing is 82% below it.
    const fraction = await priceBelowMedian(db, "rf-p0", 100_000);
    expect(fraction).not.toBeNull();
    expect(fraction!).toBeGreaterThan(0.8);
  });

  it("does not flag an ordinary price", async () => {
    expect(await priceBelowMedian(db, "rf-p0", 560_000)).toBeNull();
  });

  it("refuses to judge a category too thin to have a median", async () => {
    await db.update(products).set({ categoryId: null });
    expect(await priceBelowMedian(db, "rf-p0", 1_000)).toBeNull();
    await db.update(products).set({ categoryId: "rf-cat" });
  });
});

describe("duplicateImageListings", () => {
  it("counts the listings sharing a photo", async () => {
    await db.insert(productImages).values([
      { id: "rf-i1", productId: "rf-p0", r2Key: "photos/same.jpg", sortOrder: 0 },
      { id: "rf-i2", productId: "rf-p1", r2Key: "photos/same.jpg", sortOrder: 0 },
      { id: "rf-i3", productId: "rf-p2", r2Key: "photos/other.jpg", sortOrder: 0 },
    ]);
    expect(await duplicateImageListings(db, "rf-p0")).toBe(2);
  });

  it("counts one when the photo is unique", async () => {
    expect(await duplicateImageListings(db, "rf-p2")).toBe(1);
  });
});

describe("assessListing", () => {
  it("is empty for an ordinary listing", async () => {
    await db.delete(reports);
    await db.delete(productImages);
    await db.update(stores).set({ viewCount: 100 });
    const assessment = await assessListing(db, "rf-p3");
    expect(assessment.signals).toEqual([]);
    expect(assessment.action).toBe("none");
  });

  it("queues a listing with several signals at once", async () => {
    // A very cheap listing, on a store with no views, drawing clicks: the
    // combination is what a moderator should see first.
    await db.update(stores).set({ viewCount: 0 });
    await db.update(products).set({ waClicks: 30 }).where(eq(products.id, "rf-p0"));
    await db.insert(reports).values({
      id: "rf-r2",
      targetType: "product",
      targetId: "rf-p0",
      reason: "suspicious",
      status: "open",
    });
    await db.update(products).set({ priceMinor: 50_000 }).where(eq(products.id, "rf-p0"));

    const assessment = await assessListing(db, "rf-p0");
    expect(assessment.score).toBeGreaterThan(60);
    expect(assessment.action).toBe("queue");
    expect(assessment.signals.length).toBeGreaterThanOrEqual(3);
    // Every signal names itself, so a moderator can argue with it.
    expect(assessment.signals.every((signal) => signal.detail.length > 20)).toBe(true);
  });

  it("returns nothing for a listing that does not exist", async () => {
    expect((await assessListing(db, "nope")).signals).toEqual([]);
  });
});

describe("riskQueue", () => {
  it("returns the highest scores first and never an empty-score listing", async () => {
    const queue = await riskQueue(db, 5);
    expect(queue.length).toBeGreaterThan(0);
    for (let i = 1; i < queue.length; i++) {
      expect(queue[i - 1]!.score).toBeGreaterThanOrEqual(queue[i]!.score);
    }
    expect(queue.every((row) => row.score > 0)).toBe(true);
  });
});
