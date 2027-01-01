import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb, type Database } from "~/lib/db";
import { eq } from "drizzle-orm";
import { merchants, stores, users } from "~/lib/db/schema";
import { createStoreForUser } from "~/modules/stores/service";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * Multiple stores on one profile (docs/jiji-feature-gap-analysis.md #13).
 *
 * The rule that decides these tests: one store per merchant is the default, and
 * it is a policy rather than an oversight. The cost of the wrong answer is
 * asymmetric — an agency blocked is annoyed, while a vendor with three
 * half-finished duplicate shops has damaged search results for every buyer. So
 * the second store is allowed only when an admin has switched it on.
 */

let dir: string;
let db: Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-multi-"));
  const env = {
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);
  await db.insert(users).values([
    { id: "ms-user", email: "ms-user@example.com" },
    { id: "ms-agency", email: "ms-agency@example.com" },
  ]);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * How many stores one user's merchant owns.
 *
 * Counted per merchant rather than across the table: the preview database is
 * seeded with real shops, so a global count would be asserting about the seed.
 */
async function storeTitlesFor(userId: string): Promise<string[]> {
  const rows = await db
    .select({ title: stores.title })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
  return rows.map((row) => row.title);
}

/**
 * Two stores with the same owner. Built fresh per test because the schema is
 * shared and a second creation would otherwise trip the slug's uniqueness.
 */
function storeInput(n: number) {
  return {
    businessName: `Shop ${n}`,
    country: "NG",
    currency: "NGN",
    title: `Shop ${n}`,
    whatsappE164: `+234800000000${n}`,
    slug: `shop-${n}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    rulesAccepted: true as const,
  };
}

describe("with the flag off, the ordinary case", () => {
  it("refuses a second store for the same user", async () => {
    const user = { id: "ms-user", email: "ms-user@example.com" } as never;
    await createStoreForUser(db, user, storeInput(1));
    await expect(createStoreForUser(db, user, storeInput(2))).rejects.toMatchObject({
      status: 409,
      code: "STORE_EXISTS",
    });
    expect(await storeTitlesFor("ms-user")).toEqual(["Shop 1"]);
  });

  it("names the refusal in terms a vendor understands", async () => {
    const user = { id: "ms-user", email: "ms-user@example.com" } as never;
    await expect(createStoreForUser(db, user, storeInput(2))).rejects.toThrow(
      /already have a store/i,
    );
  });
});

describe("with the flag on, an agency or multi-brand seller", () => {
  it("lets one profile hold two stores", async () => {
    const user = { id: "ms-agency", email: "ms-agency@example.com" } as never;
    await createStoreForUser(db, user, storeInput(3), true);
    await createStoreForUser(db, user, storeInput(4), true);
    expect((await storeTitlesFor("ms-agency")).sort()).toEqual(["Shop 3", "Shop 4"]);
  });

  it("still keeps them distinct rather than overwriting the first", async () => {
    const titles = await storeTitlesFor("ms-agency");
    expect(titles).toHaveLength(2);
    expect(new Set(titles).size).toBe(2);
  });
});
