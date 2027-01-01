import { and, eq, lt, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, pointsLedger, productBoosts, products, stores, users } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";
import { BOOST_SPECS, type BoostKind } from "./plans";

/**
 * Auto-renew — keep a paid boost running until the vendor stops it or runs out
 * of points.
 *
 * Jiji's tiers are sold as a *frequency*: an ad is re-sorted every 48 hours up
 * to every 2 hours, and the seller pays for the interval. Bizz's boosts ran
 * once and expired, so a vendor who paid for visibility got one day of it and
 * a surprise. This is the missing half of that mechanic.
 *
 * ### Idempotent by construction
 *
 * The job renews a boost by creating a *new* row and clearing `auto_renew` on
 * the expired one. A re-run therefore finds nothing to do: the row it already
 * renewed no longer has the flag, and the new row has not expired yet. That
 * matters because the scheduled handler can run twice — a Worker retry, or an
 * operator pressing the button again — and a double renewal would charge a
 * vendor twice for one day of visibility.
 *
 * ### Renewal never spends a vendor into the negative
 *
 * A boost is only renewed when the balance covers it *and* the listing is still
 * published in a still-published store. If either fails, the flag is cleared
 * and the vendor is told, rather than the boost quietly lapsing. A vendor who
 * finds their boost stopped without explanation concludes the platform is
 * broken; a vendor who is told "your boost ended, you have 4 points left" can
 * act on it.
 */
export type RenewalOutcome = {
  renewed: number;
  stopped: number;
  /** Boosts that could not renew, with the reason — surfaced to the vendor. */
  skipped: Array<{ productId: string; storeId: string; reason: string }>;
};

const BOOST_DURATION_MS: Record<BoostKind, number> = {
  featured: BOOST_SPECS.featured.durationHours * 3600 * 1000,
  city_pin: BOOST_SPECS.city_pin.durationHours * 3600 * 1000,
  top: BOOST_SPECS.top.durationHours * 3600 * 1000,
};

export async function renewExpiringBoosts(db: Database, now = new Date()): Promise<RenewalOutcome> {
  const outcome: RenewalOutcome = { renewed: 0, stopped: 0, skipped: [] };
  const nowIso = now.toISOString();

  // Only rows that are both flagged and actually expired. The index
  // (`auto_renew`, `expires_at`) is what keeps this a small scan on a table
  // where the overwhelming majority of rows never renew.
  const due = await db
    .select({
      id: productBoosts.id,
      productId: productBoosts.productId,
      storeId: productBoosts.storeId,
      kind: productBoosts.kind,
      pointsSpent: productBoosts.pointsSpent,
    })
    .from(productBoosts)
    .where(and(eq(productBoosts.autoRenew, true), lt(productBoosts.expiresAt, nowIso)));

  for (const boost of due) {
    const kind = boost.kind as BoostKind;
    const spec = BOOST_SPECS[kind];
    if (!spec) {
      // An unknown kind cannot be priced, so it cannot be renewed. Clear the
      // flag rather than leave a row that will be re-examined every day.
      await db
        .update(productBoosts)
        .set({ autoRenew: false })
        .where(eq(productBoosts.id, boost.id));
      outcome.stopped++;
      continue;
    }

    // The listing must still be live and the store still published. A listing
    // that was unpublished or moderated mid-boost has no position to renew.
    const [row] = await db
      .select({
        productStatus: products.status,
        storeStatus: stores.status,
        ownerUserId: merchants.ownerUserId,
        balance: users.pointsBalance,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .innerJoin(merchants, eq(stores.merchantId, merchants.id))
      .innerJoin(users, eq(merchants.ownerUserId, users.id))
      .where(eq(products.id, boost.productId))
      .limit(1);

    if (!row || row.productStatus !== "published" || row.storeStatus !== "published") {
      await db
        .update(productBoosts)
        .set({ autoRenew: false })
        .where(eq(productBoosts.id, boost.id));
      outcome.stopped++;
      outcome.skipped.push({
        productId: boost.productId,
        storeId: boost.storeId,
        reason: "The listing is no longer published, so the boost stopped.",
      });
      continue;
    }

    if (row.balance < spec.pointsCost) {
      await db
        .update(productBoosts)
        .set({ autoRenew: false })
        .where(eq(productBoosts.id, boost.id));
      outcome.stopped++;
      outcome.skipped.push({
        productId: boost.productId,
        storeId: boost.storeId,
        reason: `Not enough points to renew (needs ${spec.pointsCost}, you have ${row.balance}).`,
      });
      continue;
    }

    // Renew: a new row for the next period, the old one retired, and the points
    // charged — all in one batch, so a partial failure cannot renew without
    // charging or charge without renewing.
    const expiresAt = new Date(now.getTime() + BOOST_DURATION_MS[kind]).toISOString();
    await db.batch([
      db.insert(productBoosts).values({
        id: uuidv7(),
        productId: boost.productId,
        storeId: boost.storeId,
        kind,
        pointsSpent: spec.pointsCost,
        startsAt: nowIso,
        expiresAt,
        autoRenew: true,
        createdAt: nowIso,
      }),
      db.update(productBoosts).set({ autoRenew: false }).where(eq(productBoosts.id, boost.id)),
      db.insert(pointsLedger).values({
        id: uuidv7(),
        userId: row.ownerUserId,
        delta: -spec.pointsCost,
        reason: `boost_renew_${kind}`,
        refId: boost.productId,
        createdAt: nowIso,
      }),
      db
        .update(users)
        .set({ pointsBalance: sql`${users.pointsBalance} - ${spec.pointsCost}` })
        .where(eq(users.id, row.ownerUserId)),
    ]);
    outcome.renewed++;
  }

  return outcome;
}
