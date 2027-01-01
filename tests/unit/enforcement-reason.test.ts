import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { auditLogs, products } from "~/lib/db/schema";
import { applyEnforcement, latestEnforcementReason } from "~/modules/moderation/service";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The moderation reason a vendor can act on
 * (docs/jiji-feature-gap-analysis.md §2.4 #25).
 *
 * A listing that has been hidden is a dead end for the vendor who owns it: the
 * editor opens, the save fails with "hidden by moderation", and nothing says
 * why. Jiji's editor shows the rejection reason in the form itself, and that is
 * the difference between a vendor who fixes the problem and a vendor who opens
 * a ticket.
 *
 * The reason is already recorded by `applyEnforcement`; these cases pin the
 * reader that surfaces it, including the two ways it must stay silent.
 */

const MARY_STORE = "00000000-0000-4000-8000-000000000021";

async function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), "enforcement-reason-"));
  const raw = (await openPreviewDatabase(join(dir, "store.db"))) as D1Database;
  const db = getDb({ DB: raw } as CloudflareEnvironment);
  return { db, raw, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

async function seedProduct(db: ReturnType<typeof getDb>) {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.storeId, MARY_STORE), eq(products.status, "published")))
    .limit(1);
  if (!product) throw new Error("the seed must contain a published product");
  return product;
}

describe("latestEnforcementReason", () => {
  it("returns the reason a moderator recorded, with the action and when", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await seedProduct(db);
      await applyEnforcement(db, {
        action: "product.hide",
        targetId: product.id,
        actorUserId: null,
        reason: "Price is below the minimum for this category — please correct it.",
      });

      const found = await latestEnforcementReason(db, product.id);
      expect(found).not.toBeNull();
      expect(found!.reason).toBe(
        "Price is below the minimum for this category — please correct it.",
      );
      expect(found!.action).toBe("product.hide");
      expect(found!.at).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });

  it("returns null for a listing nobody moderated", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await seedProduct(db);
      expect(await latestEnforcementReason(db, product.id)).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("returns null when the enforcement carried no reason, rather than an empty box", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await seedProduct(db);
      await applyEnforcement(db, {
        action: "product.hide",
        targetId: product.id,
        actorUserId: null,
        reason: null,
      });

      // The audit row exists, so the reader must say "there was an action but
      // no reason" — which the caller renders as nothing, not as a blank alert.
      const found = await latestEnforcementReason(db, product.id);
      expect(found).not.toBeNull();
      expect(found!.reason).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("ignores a dismissed report, which is not an enforcement against the listing", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await seedProduct(db);
      await applyEnforcement(db, {
        action: "report.dismiss",
        targetId: product.id,
        actorUserId: null,
        reason: "Duplicate report of the same listing.",
      });

      // A dismissed report is evidence about the reporter, not a moderation
      // decision against the vendor — showing it as "your listing was hidden
      // because..." would be a false statement.
      expect(await latestEnforcementReason(db, product.id)).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("returns the newest reason when a listing was moderated more than once", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await seedProduct(db);
      // Inserted directly with distinct timestamps rather than through
      // `applyEnforcement`, which stamps `Date.now()` — two calls in the same
      // millisecond would tie and make this case depend on the wall clock.
      // The contract under test is "the newest reason", so the test states
      // which one is newest instead of racing to make it so.
      await db.insert(auditLogs).values([
        {
          id: "audit-first",
          actorUserId: null,
          action: "product.hide",
          target: product.id,
          metaJson: JSON.stringify({ reason: "First reason.", reportId: null }),
          createdAt: new Date("2026-06-01T10:00:00Z"),
        },
        {
          id: "audit-second",
          actorUserId: null,
          action: "product.hide",
          target: product.id,
          metaJson: JSON.stringify({ reason: "Second reason.", reportId: null }),
          createdAt: new Date("2026-06-02T10:00:00Z"),
        },
      ]);

      // A later hide must win: the vendor needs the reason for the state their
      // listing is in *now*, not the history of how it got there.
      const found = await latestEnforcementReason(db, product.id);
      expect(found!.reason).toBe("Second reason.");
      expect(found!.at).toBe(new Date("2026-06-02T10:00:00Z").getTime());
    } finally {
      cleanup();
    }
  });
});
