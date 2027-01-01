import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { merchants, productBoosts, products, users } from "~/lib/db/schema";
import { BUMP_SPEC } from "~/modules/monetization/plans";
import { bumpProduct } from "~/modules/monetization/points";
import { renewExpiringBoosts } from "~/modules/monetization/renewal";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Bump and auto-renew (docs/jiji-feature-gap-analysis.md §2.6 #35).
 *
 * This is Jiji's revenue model in miniature. Their tiers are, mechanically,
 * "your ad is re-sorted every 48 hours up to every 2 hours", and sellers pay
 * for the frequency. Bizz had the points ledger and the boost table but no
 * renewal at all: a boost ran once and expired, and nothing refreshed a
 * listing's position.
 *
 * The two mechanics answer different questions, so they are tested separately:
 * a bump moves a *listing's* position in the "newest" sort, and auto-renew
 * keeps a *boost* running.
 */

const VENDOR = "00000000-0000-4000-8000-000000000001";
const MARY_STORE = "00000000-0000-4000-8000-000000000021";

/**
 * Two handles on the same file, because the two functions under test take
 * different ones: `bumpProduct` is written against the raw D1 driver (like the
 * rest of `monetization/points.ts`), while `renewExpiringBoosts` is a Drizzle
 * module like the rest of the codebase.
 */
async function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), "bump-"));
  const raw = (await openPreviewDatabase(join(dir, "store.db"))) as D1Database;
  const db = getDb({ DB: raw } as CloudflareEnvironment);
  return {
    db,
    raw,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** A published listing in Mary's published store, with points to spend. */
async function setupListing(db: ReturnType<typeof getDb>) {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.storeId, MARY_STORE), eq(products.status, "published")))
    .limit(1);
  if (!product) throw new Error("the seed must contain a published product for this test");
  await db.update(users).set({ pointsBalance: 500 }).where(eq(users.id, VENDOR));
  return product;
}

describe("bumpProduct", () => {
  it("is free the first time and does not touch the balance", async () => {
    const { db, raw, cleanup } = await freshDb();
    try {
      const product = await setupListing(db);
      const before = new Date(product.publishedAt ?? 0);

      const res = await bumpProduct(raw, VENDOR, product.id);
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.error);
      // The first bump is free — the honest answer to "why should I pay?" is
      // that a vendor who posts regularly already gets the effect for free.
      expect(res.free).toBe(true);
      expect(res.balance).toBe(500);

      const [after] = await db.select().from(products).where(eq(products.id, product.id));
      // The bump moves the sort position, which is the whole point.
      expect(new Date(after!.publishedAt!).getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(after!.lastBumpedAt).not.toBeNull();
    } finally {
      cleanup();
    }
  });

  it("refuses a second bump inside the hour floor, free or paid", async () => {
    const { db, raw, cleanup } = await freshDb();
    try {
      const product = await setupListing(db);
      const first = await bumpProduct(raw, VENDOR, product.id);
      expect(first.ok).toBe(true);

      const second = await bumpProduct(raw, VENDOR, product.id);
      expect(second.ok).toBe(false);
      if (second.ok) throw new Error("expected a refusal");
      // Without the floor a vendor with points could hold the top of the sort
      // all day — not visibility, a denial of service against the category.
      expect(second.error).toMatch(/bumped this listing/i);
    } finally {
      cleanup();
    }
  });

  it("charges points once the free window has been used", async () => {
    const { db, raw, cleanup } = await freshDb();
    try {
      const product = await setupListing(db);
      // Simulate a listing bumped yesterday: past the one-hour floor, but still
      // inside the seven-day free window, so this bump is paid. A listing last
      // bumped eight days ago would be *outside* the window and therefore free
      // again — the free window is a cooldown, not a lifetime allowance.
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await db
        .update(products)
        .set({ lastBumpedAt: yesterday, publishedAt: yesterday })
        .where(eq(products.id, product.id));

      const res = await bumpProduct(raw, VENDOR, product.id);
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.error);
      expect(res.free).toBe(false);
      expect(res.balance).toBe(500 - BUMP_SPEC.pointsCost);

      const [user] = await db.select().from(users).where(eq(users.id, VENDOR));
      expect(user!.pointsBalance).toBe(500 - BUMP_SPEC.pointsCost);
    } finally {
      cleanup();
    }
  });

  it("refuses to bump a listing that is not published", async () => {
    const { db, raw, cleanup } = await freshDb();
    try {
      const product = await setupListing(db);
      await db.update(products).set({ status: "draft" }).where(eq(products.id, product.id));

      const res = await bumpProduct(raw, VENDOR, product.id);
      expect(res.ok).toBe(false);
      if (res.ok) throw new Error("expected a refusal");
      // A draft has no position to refresh, and bumping one would be a way to
      // resurrect a listing the vendor deliberately took down.
      expect(res.error).toMatch(/publish the listing/i);
    } finally {
      cleanup();
    }
  });

  it("refuses to bump a listing the vendor does not own", async () => {
    const { db, raw, cleanup } = await freshDb();
    try {
      const product = await setupListing(db);
      const [other] = await db
        .select()
        .from(merchants)
        .where(eq(merchants.ownerUserId, "00000000-0000-4000-8000-000000000002"));
      // Point the vendor id at a different account entirely.
      const res = await bumpProduct(raw, other!.ownerUserId, product.id);
      expect(res.ok).toBe(false);
    } finally {
      cleanup();
    }
  });
});

describe("renewExpiringBoosts", () => {
  /** An expired featured boost flagged for renewal. */
  async function seedExpiredBoost(db: ReturnType<typeof getDb>, autoRenew: boolean) {
    const product = await setupListing(db);
    const past = "2000-01-01T00:00:00.000Z";
    const expired = "2000-01-02T00:00:00.000Z";
    await db.insert(productBoosts).values({
      id: "bst_expired_test",
      productId: product.id,
      storeId: MARY_STORE,
      kind: "featured",
      pointsSpent: 50,
      startsAt: past,
      expiresAt: expired,
      autoRenew,
      createdAt: past,
    });
    return product;
  }

  it("renews an expired boost, charges for it, and leaves the new one running", async () => {
    const { db, cleanup } = await freshDb();
    try {
      await seedExpiredBoost(db, true);

      const outcome = await renewExpiringBoosts(db);
      expect(outcome.renewed).toBe(1);
      expect(outcome.stopped).toBe(0);

      const rows = await db.select().from(productBoosts);
      const active = rows.filter((r) => r.expiresAt > new Date().toISOString());
      expect(active).toHaveLength(1);
      expect(active[0]!.autoRenew).toBe(true);
      // The expired row is retired, which is what makes the job idempotent.
      const retired = rows.find((r) => r.id === "bst_expired_test");
      expect(retired!.autoRenew).toBe(false);

      const [user] = await db.select().from(users).where(eq(users.id, VENDOR));
      expect(user!.pointsBalance).toBe(500 - 50);
    } finally {
      cleanup();
    }
  });

  it("is idempotent — a second run renews nothing", async () => {
    const { db, cleanup } = await freshDb();
    try {
      await seedExpiredBoost(db, true);
      await renewExpiringBoosts(db);
      const second = await renewExpiringBoosts(db);
      expect(second.renewed).toBe(0);
      expect(second.stopped).toBe(0);

      const rows = await db.select().from(productBoosts);
      // Exactly one active boost, not two: a retried scheduled event must not
      // double-charge a vendor for one day of visibility.
      expect(rows.filter((r) => r.expiresAt > new Date().toISOString())).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("stops renewing when the vendor cannot afford it, and says why", async () => {
    const { db, cleanup } = await freshDb();
    try {
      await seedExpiredBoost(db, true);
      // Not enough for another 50-point boost.
      await db.update(users).set({ pointsBalance: 10 }).where(eq(users.id, VENDOR));

      const outcome = await renewExpiringBoosts(db);
      expect(outcome.renewed).toBe(0);
      expect(outcome.stopped).toBe(1);
      expect(outcome.skipped).toHaveLength(1);
      // A vendor who finds their boost stopped without explanation concludes
      // the platform is broken; one who is told the balance can act on it.
      expect(outcome.skipped[0]!.reason).toMatch(/not enough points/i);

      const rows = await db.select().from(productBoosts);
      expect(rows.filter((r) => r.expiresAt > new Date().toISOString())).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("stops renewing a listing that is no longer published", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await seedExpiredBoost(db, true);
      await db.update(products).set({ status: "draft" }).where(eq(products.id, product.id));

      const outcome = await renewExpiringBoosts(db);
      expect(outcome.renewed).toBe(0);
      expect(outcome.stopped).toBe(1);
      expect(outcome.skipped[0]!.reason).toMatch(/no longer published/i);
    } finally {
      cleanup();
    }
  });

  it("leaves a boost that was not flagged for renewal alone", async () => {
    const { db, cleanup } = await freshDb();
    try {
      await seedExpiredBoost(db, false);
      const outcome = await renewExpiringBoosts(db);
      expect(outcome.renewed).toBe(0);
      expect(outcome.stopped).toBe(0);
    } finally {
      cleanup();
    }
  });
});
