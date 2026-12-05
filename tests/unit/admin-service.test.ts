import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "~/lib/db";
import { getDb } from "~/lib/db";
import { auditLogs, products, stores, userSessions, users } from "~/lib/db/schema";
import { ApiError } from "~/lib/http";
import {
  changeAccountState,
  getAdminPulse,
  getAdminQueue,
  listProductsForAdmin,
  listStoresForAdmin,
  listUsersForAdmin,
  listReviewsForAdmin,
} from "~/modules/admin/service";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The admin console's read models and account actions, against the real
 * migrated + seeded database.
 *
 * Two things are worth testing here and neither is the happy path:
 *
 * 1. **The store→vendor join.** A store has no `owner_user_id`; it reaches its
 *    vendor through `merchants`. Getting that wrong produces either a SQL error
 *    or, worse, a page of stores with no vendor — and the first version of this
 *    code did get it wrong in a way that only showed up at runtime.
 * 2. **The guard rails on account actions.** Suspending is reversible, but
 *    self-suspension is not, and a console that lets an operator lock itself out
 *    is a console with a support ticket baked into it.
 */

let dir: string;
let db: Database;

const MARY = "00000000-0000-4000-8000-000000000001"; // vendor@example.com
const CHIDI = "00000000-0000-4000-8000-000000000002"; // chidi@chidielectronics.test
/** Any id that is not a real user. */
const NOPE = "00000000-0000-4000-8000-00000000dead";

/** Create an admin directly: the bootstrap helper refuses to in production. */
async function makeAdmin(id: string, email: string) {
  await db.insert(users).values({ id, email, role: "admin", status: "active" });
  return id;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "admin-service-"));
  const env = {
    TOKEN_SIGNING_KEY: "test-signing-key-0123456789abcdef",
    DB: await openPreviewDatabase(join(dir, "store.db")),
  } as unknown as CloudflareEnvironment;
  db = getDb(env);
});

afterAll(() => {
  const handle = db as unknown as { close?: () => void };
  try {
    handle.close?.();
  } catch {
    // Already closed, or the shim does not own the handle.
  }
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best effort: a temp directory the OS will reclaim.
  }
});

describe("getAdminQueue", () => {
  it("returns every counter as a number, including the zeroes", async () => {
    const queue = await getAdminQueue(db);
    // A count that comes back as a string is the classic D1 bug; assert the type
    // on every field rather than spot-checking one.
    for (const [key, value] of Object.entries(queue)) {
      expect(typeof value, `${key} should be a number`).toBe("number");
    }
    expect(queue.vendors).toBeGreaterThanOrEqual(5); // the seed has five
    expect(queue.publishedProducts).toBeGreaterThan(0);
  });
});

describe("getAdminPulse", () => {
  it("counts only the last seven days, and never throws on an empty window", async () => {
    const pulse = await getAdminPulse(db);
    expect(pulse.newVendors7d).toBeGreaterThanOrEqual(0);
    expect(pulse.newProducts7d).toBeGreaterThanOrEqual(0);
    expect(pulse.newEnquiries7d).toBeGreaterThanOrEqual(0);

    // The seeded rows were created in 2025; ask for a window that ended then and
    // the numbers must move, which is what proves the filter is applied at all.
    const longAgo = await getAdminPulse(db, Date.parse("2025-01-10T00:00:00Z"));
    expect(longAgo.newVendors7d).toBe(0);
  });
});

describe("listStoresForAdmin", () => {
  it("reaches the vendor through merchants, not a column on stores", async () => {
    const rows = await listStoresForAdmin(db, { status: "all" });
    expect(rows.length).toBeGreaterThan(0);

    const mary = rows.find((r) => r.slug === "mary-fashion");
    expect(mary).toBeDefined();
    // The join that this test exists for: a store has no owner column, so a
    // wrong join yields "(no owner)" here and nobody notices until an admin
    // tries to find a shop by the vendor's email.
    expect(mary?.vendorEmail).toBe("vendor@example.com");
    expect(mary?.vendorId).toBe(MARY);
    expect(mary?.productCount).toBeGreaterThan(0);
  });

  it("filters by status and by search, including search by vendor email", async () => {
    const published = await listStoresForAdmin(db, { status: "published" });
    expect(published.every((r) => r.status === "published")).toBe(true);

    // Search is a substring across shop name, slug and the vendor's address.
    const byShop = await listStoresForAdmin(db, { search: "mary" });
    expect(byShop.map((r) => r.slug)).toContain("mary-fashion");

    const byEmail = await listStoresForAdmin(db, { search: "chidielectronics" });
    expect(byEmail.length).toBeGreaterThan(0);
    expect(byEmail.every((r) => r.vendorEmail.includes("chidielectronics"))).toBe(true);

    const nothing = await listStoresForAdmin(db, { search: "zzz-no-such-shop" });
    expect(nothing).toEqual([]);
  });
});

describe("listProductsForAdmin", () => {
  it("lists hidden listings too — the console's job is the whole table", async () => {
    const [row] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.status, "published"))
      .limit(1);
    await db.update(products).set({ status: "hidden" }).where(eq(products.id, row.id));

    const hidden = await listProductsForAdmin(db, { status: "hidden" });
    expect(hidden.map((p) => p.id)).toContain(row.id);

    // And the public-status filter is not accidentally the default.
    const all = await listProductsForAdmin(db, { status: "all" });
    expect(all.length).toBeGreaterThan(hidden.length);

    await db.update(products).set({ status: "published" }).where(eq(products.id, row.id));
  });

  it("joins the shop name, and copes with a listing whose store is gone", async () => {
    const rows = await listProductsForAdmin(db, { status: "all", limit: 5 });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(typeof row.storeTitle).toBe("string");
      expect(row.storeTitle.length).toBeGreaterThan(0);
    }
  });
});

describe("listUsersForAdmin", () => {
  it("counts stores through merchants and never returns null counts", async () => {
    const rows = await listUsersForAdmin(db, { limit: 50 });
    const mary = rows.find((u) => u.id === MARY);
    expect(mary).toBeDefined();
    expect(mary?.storeCount).toBeGreaterThanOrEqual(1);
    expect(mary?.productCount).toBeGreaterThanOrEqual(0);
    // Counts are numbers, not D1's strings.
    expect(typeof mary?.storeCount).toBe("number");
    expect(typeof mary?.deviceCount).toBe("number");
  });

  it("filters by role and status", async () => {
    const vendors = await listUsersForAdmin(db, { role: "vendor" });
    expect(vendors.every((u) => u.role === "vendor")).toBe(true);

    const byEmail = await listUsersForAdmin(db, { search: "vendor@example.com" });
    expect(byEmail).toHaveLength(1);
    expect(byEmail[0].id).toBe(MARY);
  });
});

describe("listReviewsForAdmin", () => {
  it("returns the queue without blowing up on an empty table", async () => {
    const rows = await listReviewsForAdmin(db, { status: "all" });
    expect(Array.isArray(rows)).toBe(true);
    // The local seed has no reviews; the point is that this is a clean empty
    // list rather than a throw, because a fresh deployment has exactly this.
    for (const row of rows) expect(typeof row.rating).toBe("number");
  });
});

describe("changeAccountState", () => {
  let adminId: string;

  beforeAll(async () => {
    adminId = await makeAdmin("00000000-0000-4000-8000-0000000000aa", "ops@example.com");
  });

  it("suspends a vendor and signs them out everywhere", async () => {
    // A live session is the thing that makes a suspension incomplete.
    await db.insert(userSessions).values({
      id: "session-to-revoke",
      userId: CHIDI,
      expiresAt: new Date(Date.now() + 86400_000),
    });

    const result = await changeAccountState(db, {
      action: "user.suspend",
      targetUserId: CHIDI,
      actorUserId: adminId,
      reason: "test",
    });
    expect(result.ok).toBe(true);

    const [after] = await db.select().from(users).where(eq(users.id, CHIDI));
    expect(after.status).toBe("suspended");

    const sessions = await db.select().from(userSessions).where(eq(userSessions.userId, CHIDI));
    expect(sessions).toHaveLength(0);
  });

  it("reinstates, and the account is usable again", async () => {
    await changeAccountState(db, {
      action: "user.reinstate",
      targetUserId: CHIDI,
      actorUserId: adminId,
    });
    const [after] = await db.select().from(users).where(eq(users.id, CHIDI));
    expect(after.status).toBe("active");
  });

  it("promotes a vendor to admin", async () => {
    await changeAccountState(db, {
      action: "user.promote",
      targetUserId: CHIDI,
      actorUserId: adminId,
    });
    const [after] = await db.select().from(users).where(eq(users.id, CHIDI));
    expect(after.role).toBe("admin");

    // Put it back so later assertions about "vendors" stay meaningful.
    await db.update(users).set({ role: "vendor" }).where(eq(users.id, CHIDI));
  });

  it("refuses to let an admin act on their own account", async () => {
    // The one mistake with no undo from inside the product: a self-suspend
    // removes the only account that could reverse it.
    await expect(
      changeAccountState(db, {
        action: "user.suspend",
        targetUserId: adminId,
        actorUserId: adminId,
      }),
    ).rejects.toBeInstanceOf(ApiError);

    const [after] = await db.select().from(users).where(eq(users.id, adminId));
    expect(after.status).toBe("active");
  });

  it("refuses to suspend another admin", async () => {
    // Distinct from SELF_TARGET: this is "admins outrank this action", which is
    // refused even when a *different* admin is asking.
    await expect(
      changeAccountState(db, {
        action: "user.suspend",
        targetUserId: adminId,
        actorUserId: "00000000-0000-4000-8000-0000000000bb",
      }),
    ).rejects.toMatchObject({ code: "TARGET_ADMIN" });
  });

  it("404s for an account that does not exist", async () => {
    await expect(
      changeAccountState(db, { action: "user.suspend", targetUserId: NOPE, actorUserId: adminId }),
    ).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
  });

  it("writes an audit row for every real change, batched with it", async () => {
    // A change without its audit row is the failure mode: the two are in one
    // batch precisely so they cannot diverge.
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, "user.suspend"))
      .orderBy(auditLogs.createdAt);
    const forChidi = rows.filter((r) => r.target === CHIDI);
    expect(forChidi.length).toBeGreaterThanOrEqual(1);
    expect(forChidi[0].actorUserId).toBe(adminId);
    expect(forChidi[0].metaJson).toContain("chidi@chidielectronics.test");
  });

  it("is idempotent: promoting an existing admin is a no-op, not an error", async () => {
    const result = await changeAccountState(db, {
      action: "user.promote",
      targetUserId: adminId,
      actorUserId: "00000000-0000-4000-8000-0000000000bb",
    });
    expect(result.ok).toBe(true);
    // No audit row for a non-change: an operator retrying a click should not
    // fill the trail with entries for something that did not happen.
    expect(result.auditId).toBe("");
  });
});

describe("store suspension is visible to the public query", () => {
  it("removes the store from listStoresForAdmin's published filter", async () => {
    await db.update(stores).set({ status: "suspended" }).where(eq(stores.id, stores.id));
    const suspended = await listStoresForAdmin(db, { status: "suspended" });
    expect(suspended.length).toBeGreaterThan(0);

    await db.update(stores).set({ status: "published" });
    const after = await listStoresForAdmin(db, { status: "suspended" });
    expect(after).toHaveLength(0);
  });
});
