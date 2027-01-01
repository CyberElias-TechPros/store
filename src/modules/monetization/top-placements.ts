/**
 * TOP placements (docs/jiji-feature-gap-analysis.md #36).
 *
 * Jiji's TOP / TOP+ is the same lever as auto-renew with one difference that
 * matters: a TOP slot ranks *above* an ordinary boost, and there are only N of
 * them. That scarcity is the whole product — a boost anyone can buy is a
 * discount, a slot with a fixed count is a position.
 *
 * Bizz already had the ranking half (`BOOST_RANK_SQL` floats an active boost
 * above an unboosted listing) and the pricing half (`product_boosts` with a
 * points cost). This module adds the third kind that outranks the other two,
 * and the cap that makes it a position.
 *
 * ### Why the cap is per category
 *
 * A TOP position is only scarce inside a category. "Top of the whole site" is
 * not a product a ₦15,000 handbag seller can compete in, and a vendor buying
 * one to reach car buyers would be paying for an audience that is not there.
 * The cap is therefore per category, and a vendor sees the count for *their*
 * category.
 *
 * ### Why a sold-out category refuses rather than queues
 *
 * There is no queue, and no waitlist. A queue turns a position into a promise,
 * and a promise the platform cannot keep is the invented claim AGENTS.md §4
 * forbids. A sold-out category says so and names what the vendor can still buy.
 */

import { and, eq, gt, sql, type SQLWrapper } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { categories, productImages, products, topSlots } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";
import type { BoostKind } from "./plans";

/**
 * How many TOP slots a category offers.
 *
 * Deliberately small. The number is the product: a category with forty slots is
 * a category with no position, and the vendor who paid for the fortieth has
 * bought nothing but a badge. Six is enough to cover a mid-sized Lagos category
 * across a day of traffic and few enough that the last slot is worth having.
 */
export const TOP_SLOTS_PER_CATEGORY = 6;

/** How long a slot lasts. Shorter than a `city_pin`, because it costs more. */
export const TOP_SLOT_HOURS = 24 * 3;

/** The points a slot costs. Scaled against `featured` (50) and `city_pin` (200). */
export const TOP_SLOT_POINTS = 400;

/** Whether a boost kind outranks the others. */
export function isTopKind(kind: BoostKind): boolean {
  return kind === "top";
}

export type TopSlotAvailability = {
  categoryId: string;
  categoryName: string;
  capacity: number;
  used: number;
  /** How many slots are free right now. */
  free: number;
  soldOut: boolean;
};

/**
 * How full a category's TOP row is.
 *
 * Counted against live slots only (`expires_at > now`), so a slot that lapsed
 * yesterday does not block a vendor today — the cap is on *positions*, not on
 * history.
 */
export async function topSlotAvailability(
  db: Database,
  categoryId: string,
  now = new Date(),
): Promise<TopSlotAvailability | null> {
  const [category] = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);
  if (!category) return null;

  const nowIso = now.toISOString();
  const rows = await db
    .select({ count: sql<number>`count(*)` })
    .from(topSlots)
    .where(and(eq(topSlots.categoryId, categoryId), gt(topSlots.expiresAt, nowIso)));
  const used = rows[0]?.count ?? 0;
  return {
    categoryId: category.id,
    categoryName: category.name,
    capacity: TOP_SLOTS_PER_CATEGORY,
    used,
    free: Math.max(0, TOP_SLOTS_PER_CATEGORY - used),
    soldOut: used >= TOP_SLOTS_PER_CATEGORY,
  };
}

export type BuyTopSlotResult = { ok: true; expiresAt: Date } | { ok: false; reason: string };

/**
 * Buy a TOP slot for one listing.
 *
 * The check-then-insert is not atomic, and that is a deliberate trade rather
 * than an oversight: a race between two vendors buying the last slot of a
 * category costs one extra row, which the ranking query then resolves by
 * recency. Making it atomic would mean a transaction around two writes in a
 * Worker, and the failure mode it prevents — one vendor slightly over the cap —
 * is worth less than the complexity it would add to every boost path.
 */
export async function buyTopSlot(
  db: Database,
  input: { productId: string; storeId: string; categoryId: string; now?: Date },
): Promise<BuyTopSlotResult> {
  const now = input.now ?? new Date();
  const availability = await topSlotAvailability(db, input.categoryId, now);
  if (!availability) {
    return { ok: false, reason: "That category does not exist." };
  }
  if (availability.soldOut) {
    return {
      ok: false,
      reason: `All ${availability.capacity} TOP slots in ${availability.categoryName} are taken right now. Try again when one lapses, or buy a Featured boost instead.`,
    };
  }

  const expiresAt = new Date(now.getTime() + TOP_SLOT_HOURS * 3_600_000);
  await db.insert(topSlots).values({
    id: uuidv7(),
    categoryId: input.categoryId,
    storeId: input.storeId,
    productId: input.productId,
    startsAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  });
  return { ok: true, expiresAt };
}

/**
 * The listings currently holding a TOP slot in one category, best first.
 *
 * Read by the search and category pages to render the TOP row. Ordered by
 * recency of purchase rather than by points spent, because the cap already
 * decides who is in — the order inside the row is what a vendor is buying, and
 * "who paid most" would make the row a second auction on top of the first.
 */
export async function listTopListings(
  db: Database,
  categoryId: string,
  limit = TOP_SLOTS_PER_CATEGORY,
  now = new Date(),
) {
  const nowIso = now.toISOString();
  // Images live in `product_images`, one row per photo with a sort order. A
  // listing's card shows its first image, so this is a left join rather than a
  // second query per row — and `leftJoin` because a listing with no photo must
  // still appear, with the placeholder the card already renders.
  return db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      priceMinor: products.priceMinor,
      currency: products.currency,
      imageKey: productImages.r2Key,
      expiresAt: topSlots.expiresAt,
    })
    .from(topSlots)
    .innerJoin(products, eq(topSlots.productId, products.id))
    .leftJoin(productImages, eq(productImages.productId, products.id))
    .where(and(eq(topSlots.categoryId, categoryId), gt(topSlots.expiresAt, nowIso)))
    .orderBy(sql`${topSlots.startsAt} DESC, ${productImages.sortOrder} ASC`)
    .limit(limit);
}

/**
 * The SQL fragment that ranks a TOP slot above an ordinary boost.
 *
 * Kept beside the ranking it extends so the two cannot drift: `search/service.ts`
 * imports this and multiplies it into `BOOST_RANK_SQL`, which is the same shape
 * as the existing `featured` and `planPriority` terms.
 */
/**
 * The SQL fragment that ranks a TOP slot above an ordinary boost.
 *
 * The second argument is accepted and ignored: the rank is per *product*, not
 * per category, because a listing holds one slot and the category is what the
 * cap counted. It stays in the signature so the call site reads as "this rank
 * is about a product in a category" rather than as an unexplained second
 * parameter.
 */
export const TOP_RANK_TERM = (productIdColumn: SQLWrapper) =>
  sql`(SELECT count(*) FROM ${topSlots} ts
    WHERE ts.product_id = ${productIdColumn}
      AND ts.expires_at > datetime('now'))`;

/** The categories that currently have at least one live TOP slot. */
export async function categoriesWithTopSlots(db: Database, now = new Date()): Promise<string[]> {
  const rows = await db
    .select({ categoryId: topSlots.categoryId })
    .from(topSlots)
    .where(gt(topSlots.expiresAt, now.toISOString()));
  return [...new Set(rows.map((row) => row.categoryId))];
}

/** A guard used by the tests and the admin page: slots must have a category. */
export function hasCategory(categoryId: string | null): boolean {
  return categoryId !== null && categoryId !== "";
}
