import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { merchants, products, stores, users } from "~/lib/db/schema";
import { BULK_EDIT_MAX, bulkEditProducts, isBulkAction } from "~/modules/products/bulk-edit";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Multi-select publish, pause and price edit — the second half of
 * docs/jiji-feature-gap-analysis.md #12.
 *
 * The CSV import gets a catalogue in; this gets it managed. The tests that
 * matter here are the ones about the boundary: a bulk edit must not be a
 * second, looser door into the same table than a single edit is.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-bulk-edit-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);

  await db.insert(users).values([
    { id: "be-owner", email: "be-owner@example.com" },
    { id: "be-other", email: "be-other@example.com" },
  ]);
  await db.insert(merchants).values([
    { id: "be-m1", ownerUserId: "be-owner", businessName: "Owner Store", status: "active" },
    { id: "be-m2", ownerUserId: "be-other", businessName: "Other Store", status: "active" },
  ]);
  await db.insert(stores).values([
    {
      id: "be-s1",
      merchantId: "be-m1",
      whatsappE164: "+2348000000001",
      slug: "be-owner-store",
      title: "Owner Store",
      status: "published",
      rulesAcceptedAt: new Date(),
    },
    {
      id: "be-s2",
      merchantId: "be-m2",
      whatsappE164: "+2348000000002",
      slug: "be-other-store",
      title: "Other Store",
      status: "published",
      rulesAcceptedAt: new Date(),
    },
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * A fresh set of listings per test: four published, one hidden, one draft, and
 * one belonging to another store. The hidden and foreign rows are what the
 * boundary tests need.
 */
async function seed(): Promise<{ ids: string[]; foreignId: string; hiddenId: string }> {
  await db.delete(products).where(inArray(products.storeId, ["be-s1", "be-s2"]));
  const rows = [
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `be-p${i}`,
      storeId: "be-s1",
      slug: `be-p${i}`,
      name: `Listing ${i}`,
      priceMinor: 100_000,
      status: "published" as const,
    })),
    {
      id: "be-p-hidden",
      storeId: "be-s1",
      slug: "be-p-hidden",
      name: "Hidden listing",
      priceMinor: 200_000,
      status: "hidden" as const,
    },
    {
      id: "be-p-draft",
      storeId: "be-s1",
      slug: "be-p-draft",
      name: "Draft listing",
      priceMinor: 300_000,
      status: "draft" as const,
      // A draft that cannot be published would make "publish all" fail on a
      // listing the vendor did not select for any particular reason. The 40-
      // character minimum is the real rule, so the fixture meets it.
      description:
        "A draft listing written well enough to be published, which is what the publish test needs.",
    },
    {
      id: "be-p-foreign",
      storeId: "be-s2",
      slug: "be-p-foreign",
      name: "Someone else's",
      priceMinor: 400_000,
      status: "published" as const,
    },
  ];
  await db.insert(products).values(rows);
  return {
    ids: ["be-p0", "be-p1", "be-p2", "be-p3", "be-p-hidden", "be-p-draft"],
    foreignId: "be-p-foreign",
    hiddenId: "be-p-hidden",
  };
}

async function statusOf(id: string): Promise<string | undefined> {
  const [row] = await db
    .select({ status: products.status })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  return row?.status;
}

async function priceOf(id: string): Promise<number | undefined> {
  const [row] = await db
    .select({ price: products.priceMinor })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  return row?.price;
}

describe("the action vocabulary", () => {
  it("accepts only the three operations the page offers", () => {
    expect(isBulkAction("publish")).toBe(true);
    expect(isBulkAction("pause")).toBe(true);
    expect(isBulkAction("price")).toBe(true);
    expect(isBulkAction("delete")).toBe(false);
    expect(isBulkAction("")).toBe(false);
  });
});

describe("bulkEditProducts", () => {
  it("publishes every selected listing", async () => {
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "publish",
      productIds: ids.filter((id) => !id.endsWith("hidden")),
    });
    expect(outcome.applied).toBe(5);
    expect(outcome.skipped).toEqual([]);
    expect(await statusOf("be-p-draft")).toBe("published");
  });

  it("pauses every selected listing, including one already hidden", async () => {
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "pause",
      productIds: ids,
    });
    // Five change. The hidden one is refused by the moderation guard that a
    // single edit also hits — a bulk edit is not a way around it.
    expect(outcome.applied).toBe(5);
    expect(outcome.skipped).toHaveLength(1);
    expect(outcome.skipped[0]!.reason).toMatch(/hidden by moderation/i);
    expect(await statusOf("be-p0")).toBe("draft");
  });

  it("applies a percentage to each listing's own price", async () => {
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "price",
      productIds: ids,
      pricePercent: 10,
    });
    expect(outcome.applied).toBe(6);
    // ₦1,000 + 10% is ₦1,100 — relative, not an absolute amount added to each.
    expect(await priceOf("be-p0")).toBe(110_000);
    expect(await priceOf("be-p-hidden")).toBe(220_000);
  });

  it("supports a negative percentage, which is how a vendor runs a sale", async () => {
    const { ids } = await seed();
    await bulkEditProducts(db, "be-owner", {
      action: "price",
      productIds: ids,
      pricePercent: -10,
    });
    expect(await priceOf("be-p0")).toBe(90_000);
  });

  it("refuses a percentage that would make a price zero", async () => {
    // A ₦0 listing publishes and a buyer opens a chat about a free product.
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "price",
      productIds: ids,
      pricePercent: -100,
    });
    expect(outcome.applied).toBe(0);
    expect(outcome.skipped[0]!.reason).toMatch(/zero/i);
    expect(await priceOf("be-p0")).toBe(100_000);
  });

  it("refuses a percentage outside the range", async () => {
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "price",
      productIds: ids,
      pricePercent: 5000,
    });
    expect(outcome.applied).toBe(0);
    expect(outcome.skipped[0]!.reason).toMatch(/between/);
  });

  it("does nothing for a 0% change rather than writing every row", async () => {
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "price",
      productIds: ids,
      pricePercent: 0,
    });
    expect(outcome.applied).toBe(0);
    expect(outcome.skipped[0]!.reason).toMatch(/does nothing/i);
  });

  it("de-duplicates ids so a double-submitted form cannot compound a price", async () => {
    // A percentage applied twice compounds: +10% twice is +21%, not +10%.
    const { ids } = await seed();
    const duplicated = [...ids, ...ids];
    await bulkEditProducts(db, "be-owner", {
      action: "price",
      productIds: duplicated,
      pricePercent: 10,
    });
    expect(await priceOf("be-p0")).toBe(110_000);
  });
});

describe("the boundary", () => {
  it("will not change another store's listing, however it was selected", async () => {
    // A bulk edit must not be a second, looser door into the same table than a
    // single edit is: the ownership check is the boundary in both.
    const { foreignId } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "pause",
      productIds: [foreignId],
    });
    expect(outcome.applied).toBe(0);
    expect(outcome.skipped[0]!.reason).toMatch(/not yours/i);
    expect(await statusOf(foreignId)).toBe("published");
  });

  it("will not republish a listing hidden by moderation", async () => {
    const { hiddenId } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "publish",
      productIds: [hiddenId],
    });
    expect(outcome.applied).toBe(0);
    expect(outcome.skipped[0]!.reason).toMatch(/moderation/i);
    expect(await statusOf(hiddenId)).toBe("hidden");
  });

  it("applies the rest when one row fails, rather than aborting the batch", async () => {
    // A vendor who selected thirty and has one hidden listing should get
    // twenty-nine changed and one explained — not an error and thirty
    // unchanged rows.
    const { hiddenId } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "publish",
      productIds: ["be-p0", "be-p1", hiddenId],
    });
    expect(outcome.applied).toBe(2);
    expect(outcome.skipped).toHaveLength(1);
    expect(outcome.skipped[0]!.id).toBe(hiddenId);
  });

  it("reports an id that does not exist rather than throwing", async () => {
    const { ids } = await seed();
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "pause",
      productIds: [...ids.slice(0, 2), "be-p-nope"],
    });
    expect(outcome.applied).toBe(2);
    expect(outcome.skipped[0]!.id).toBe("be-p-nope");
  });

  it("caps a selection at the batch limit", async () => {
    const { ids } = await seed();
    const many = Array.from({ length: BULK_EDIT_MAX + 50 }, (_, i) => `be-x${i}`).concat(ids);
    const outcome = await bulkEditProducts(db, "be-owner", {
      action: "pause",
      productIds: many,
    });
    // The cap applies to the whole selection, so the ids beyond it are never
    // considered at all — including ones that would have succeeded.
    expect(outcome.applied + outcome.skipped.length).toBe(BULK_EDIT_MAX);
  });
});
