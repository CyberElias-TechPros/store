/**
 * Saved items and restock watches — "notify me", without SMS.
 *
 * A shopper who finds the right thing but not the right availability has no way
 * to come back except memory. Saving the listing gives them a durable place to
 * return to; watching it gives them one message when it is back.
 *
 * ### Delivery, and the decision recorded with the owner
 *
 * **In-app always, email when the account has an address, push when a device is
 * registered. No SMS.** An SMS in Nigeria costs money per message, needs a
 * sender ID, fails on DND numbers, and truncates a URL — for an alert whose whole
 * job is to carry a link. The persistent notification is the record; email is
 * the reach; push is the bonus.
 *
 * ### One alert per restock, not per visit
 *
 * `notifiedAt` is set when the alert goes out and cleared when the listing sells
 * out again. That way a product that oscillates in and out of stock produces one
 * message per genuine restock instead of one per edit — and a shopper who
 * ignores the first alert still gets the second restock, because the second one
 * is real news.
 */

import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { products, savedItems, stores } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";
import { notFound } from "~/lib/http";
import { notify } from "~/modules/notifications/service";

export type SaveInput = {
  userId: string;
  productId: string;
  /** Defaults true: saving an out-of-stock item is usually a watch. */
  notifyOnRestock?: boolean;
};

export async function saveItem(db: Database, input: SaveInput): Promise<{ id: string }> {
  const rows = await db
    .select({ id: products.id, status: products.status })
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);
  const product = rows[0];
  if (!product || product.status !== "published") throw notFound("That listing is not available.");

  const existing = await db
    .select({ id: savedItems.id })
    .from(savedItems)
    .where(and(eq(savedItems.userId, input.userId), eq(savedItems.productId, input.productId)))
    .limit(1);

  if (existing[0]) {
    await db
      .update(savedItems)
      .set({ notifyOnRestock: input.notifyOnRestock ?? true })
      .where(eq(savedItems.id, existing[0].id));
    return { id: existing[0].id };
  }

  const id = uuidv7();
  await db
    .insert(savedItems)
    .values({
      id,
      userId: input.userId,
      productId: input.productId,
      notifyOnRestock: input.notifyOnRestock !== false,
    })
    .onConflictDoNothing();
  return { id };
}

export async function removeSavedItem(
  db: Database,
  userId: string,
  productId: string,
): Promise<void> {
  await db
    .delete(savedItems)
    .where(and(eq(savedItems.userId, userId), eq(savedItems.productId, productId)));
}

export type SavedItemRow = {
  productId: string;
  name: string;
  slug: string;
  priceMinor: number;
  currency: string;
  stockStatus: "in_stock" | "out_of_stock";
  storeSlug: string;
  storeTitle: string;
  notifyOnRestock: boolean;
  notifiedAt: Date | null;
  savedAt: Date;
};

export async function listSavedItems(db: Database, userId: string): Promise<SavedItemRow[]> {
  const rows = await db
    .select({
      productId: products.id,
      name: products.name,
      slug: products.slug,
      priceMinor: products.priceMinor,
      currency: products.currency,
      stockStatus: products.stockStatus,
      storeSlug: stores.slug,
      storeTitle: stores.title,
      notifyOnRestock: savedItems.notifyOnRestock,
      notifiedAt: savedItems.notifiedAt,
      savedAt: savedItems.createdAt,
    })
    .from(savedItems)
    .innerJoin(products, eq(savedItems.productId, products.id))
    .innerJoin(stores, eq(products.storeId, stores.id))
    // Only published listings. A saved item whose product was unpublished or
    // hidden by moderation must not render a card that links to a 404 — the
    // shopper's own list should not be the place they discover a dead listing.
    .where(and(eq(savedItems.userId, userId), eq(products.status, "published")))
    .limit(200);
  return rows;
}

/**
 * Tell every watcher that this listing is back.
 *
 * Called from the product write that moves a listing from `out_of_stock` to
 * `in_stock`. Two guards matter: the product must be published (a draft
 * restocking is not news to a shopper), and the item must still be watched with
 * `notify_on_restock` on. `notifiedAt` is stamped in one statement so a
 * concurrent editor cannot alert the same person twice for the same restock.
 */
export async function notifyRestockWatchers(
  db: Database,
  env: unknown,
  productId: string,
): Promise<number> {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      status: products.status,
      stockStatus: products.stockStatus,
      storeTitle: stores.title,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(and(eq(products.id, productId), eq(products.status, "published")))
    .limit(1);
  const product = rows[0];
  if (!product || product.stockStatus !== "in_stock") return 0;

  const watchers = await db
    .select({ id: savedItems.id, userId: savedItems.userId })
    .from(savedItems)
    .where(
      and(
        eq(savedItems.productId, productId),
        eq(savedItems.notifyOnRestock, true),
        isNull(savedItems.notifiedAt),
      ),
    )
    .limit(500);
  if (watchers.length === 0) return 0;

  const now = new Date();
  // Stamp first: the alert is at-most-once by design, and a duplicate "it's
  // back!" is more annoying than a missed one on a second device.
  await db
    .update(savedItems)
    .set({ notifiedAt: now })
    .where(
      inArray(
        savedItems.id,
        watchers.map((row) => row.id),
      ),
    );

  let sent = 0;
  for (const watcher of watchers) {
    const result = await notify(db, env, {
      userId: watcher.userId,
      kind: "restock",
      title: `Back in stock: ${product.name}`,
      body: `${product.storeTitle} has it again. It may go quickly.`,
      href: `/product/${product.slug}`,
      dedupeKey: `restock:${productId}:${watcher.userId}:${now.toISOString().slice(0, 10)}`,
    });
    if (result.created) sent += 1;
  }
  return sent;
}

/**
 * The listing sold out again: arm the watch for the next restock.
 *
 * Deliberately does not clear `notify_on_restock` — the person asked to hear
 * about this product, not about this particular restock.
 */
export async function rearmRestockWatchers(db: Database, productId: string): Promise<void> {
  await db
    .update(savedItems)
    .set({ notifiedAt: null })
    .where(and(eq(savedItems.productId, productId), eq(savedItems.notifyOnRestock, true)));
}
