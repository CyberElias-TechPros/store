/**
 * Account deletion (README's critical scenario 14: "Account deletion").
 *
 * ── What deleting an account means here ─────────────────────────────────────
 * A vendor asking to delete their account is asking for two different things at
 * once, and conflating them is how marketplaces either strand personal data or
 * destroy records they are obliged to keep:
 *
 *   1. **Their listings must go.** Stores, products and the images behind them
 *      are deleted outright — hard-deleted, including the R2 objects, so nothing
 *      of theirs remains reachable on a public URL, in a sitemap or in search.
 *   2. **Their personal data must go, but the account row must not.** The user
 *      row is *anonymised* rather than removed: the email address is replaced
 *      with `deleted-<id>@deleted.invalid` (RFC 2606 reserves `.invalid`, so it
 *      can never receive mail) and the account is suspended.
 *
 * The reason for (2) is referential, not sentimental. `audit_logs.actor_user_id`
 * and `merchants.owner_user_id` both reference `users.id` **without** ON DELETE
 * CASCADE, and moderation history is exactly the record a marketplace must not
 * lose: if an admin hid a counterfeit listing and then deleted their account,
 * erasing the user row would either fail on the foreign key or take the audit
 * trail with it. Anonymising keeps the reference valid while removing the
 * personal data — which is the shape erasure rights actually ask for.
 *
 * What is left behind on purpose, and why it is not personal data:
 *   - `enquiries.product_id` / `store_id` become NULL (ON DELETE SET NULL). A
 *     click happened; the analytics record survives the listing it points at.
 *   - `reports.target_id` keeps its value with no foreign key at all, so the
 *     moderation queue still shows the report as "(deleted listing)" — the
 *     evidence that a listing was removed is more useful than a hole.
 *   - `audit_logs` rows keep their actor id, now pointing at an anonymised user.
 *
 * ── Admins cannot self-delete ───────────────────────────────────────────────
 * An admin is the actor in moderation history, and this deployment bootstraps
 * exactly one admin from `ADMIN_EMAIL`. Letting that account delete itself would
 * leave the platform with nobody able to action a report. Removing an admin is
 * therefore an act another admin performs, not a self-service one.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import {
  fcmTokens,
  merchants,
  magicLinks,
  productImages,
  products,
  stores,
  userSessions,
  users,
} from "~/lib/db/schema";
import { variantKey } from "~/modules/products/images";

/** RFC 2606 reserves `.invalid`: this address can never be delivered to. */
export const DELETED_EMAIL_DOMAIN = "deleted.invalid";

/** Pure: the placeholder email that replaces a deleted vendor's address. */
export function anonymisedEmail(userId: string): string {
  return `deleted-${userId}@${DELETED_EMAIL_DOMAIN}`;
}

export type DeleteAccountRefusal = { allowed: false; reason: "not-found" | "admin" };
export type DeleteAccountApproval = { allowed: true };

/**
 * Pure: can this user self-delete? Kept separate from the database work so the
 * rule is testable without a database and so the route can render a refusal
 * instead of discovering it halfway through a batch.
 */
export function authoriseDeletion(
  user: {
    id: string;
    role: string;
  } | null,
): DeleteAccountRefusal | DeleteAccountApproval {
  if (!user) return { allowed: false, reason: "not-found" };
  if (user.role === "admin") return { allowed: false, reason: "admin" };
  return { allowed: true };
}

/** The three variants `POST /api/v1/media/product-images` writes per base key. */
export const IMAGE_VARIANTS = ["thumb", "medium", "large"] as const;

/**
 * Pure: every R2 object a vendor owns, from their image base keys and store
 * logos. Split out because getting a key wrong leaves an orphaned object in a
 * bucket nobody ever lists, and because it is trivially testable.
 */
export function ownedObjectKeys(opts: {
  imageBaseKeys: string[];
  logoKeys: (string | null | undefined)[];
}): string[] {
  const keys: string[] = [];
  for (const base of opts.imageBaseKeys) {
    if (!base) continue;
    // The extension follows the key: uploads from an iPhone land as JPEG
    // variants (see src/ui/image-pipeline.ts), and a `.webp`-only guess would
    // leave those objects behind in the bucket after the account is deleted.
    for (const variant of IMAGE_VARIANTS) keys.push(variantKey(base, variant));
  }
  for (const logo of opts.logoKeys) {
    if (logo) keys.push(logo);
  }
  // Deduplicate: the same logo key can appear on more than one store row if a
  // vendor reused an upload, and R2 delete on a missing key is a no-op anyway.
  return [...new Set(keys)];
}

/** Anything with a `delete(key)` method — R2Bucket satisfies this. */
export type ObjectStore = { delete: (key: string) => Promise<void> };

export type DeleteAccountOutcome =
  | { ok: false; reason: "not-found" | "admin" }
  | {
      ok: true;
      deleted: { stores: number; products: number; images: number };
      objects: { removed: number; failed: number };
    };

/**
 * Delete a vendor's account: their listings, their media, their sessions, and
 * their email address. Idempotent — running it twice on the same user is a
 * no-op rather than an error, because a retry after a network failure is the
 * most likely second call.
 */
export async function deleteVendorAccount(opts: {
  db: Database;
  media?: ObjectStore;
  userId: string;
}): Promise<DeleteAccountOutcome> {
  const { db, media, userId } = opts;

  const found = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = found[0] ?? null;
  const decision = authoriseDeletion(user);
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const email = user?.email ?? "";

  const merchantRows = await db
    .select({ id: merchants.id })
    .from(merchants)
    .where(eq(merchants.ownerUserId, userId));
  const merchantIds = merchantRows.map((row) => row.id);

  const storeRows = merchantIds.length
    ? await db
        .select({ id: stores.id, logoKey: stores.logoKey })
        .from(stores)
        .where(inArray(stores.merchantId, merchantIds))
    : [];
  const storeIds = storeRows.map((row) => row.id);

  const productRows = storeIds.length
    ? await db.select({ id: products.id }).from(products).where(inArray(products.storeId, storeIds))
    : [];
  const productIds = productRows.map((row) => row.id);

  const imageRows = productIds.length
    ? await db
        .select({ id: productImages.id, r2Key: productImages.r2Key })
        .from(productImages)
        .where(inArray(productImages.productId, productIds))
    : [];

  // Media first and best-effort. An unreachable bucket must not strand the
  // deletion — the database rows are the thing that makes the listings stop
  // being public, and a few orphaned objects are recoverable later in a way a
  // half-deleted account is not.
  const keys = ownedObjectKeys({
    imageBaseKeys: imageRows.map((row) => row.r2Key),
    logoKeys: storeRows.map((row) => row.logoKey),
  });
  let removed = 0;
  let failed = 0;
  if (media) {
    for (const key of keys) {
      try {
        await media.delete(key);
        removed += 1;
      } catch (error) {
        failed += 1;
        console.error(`[account] could not delete media object ${key}`, error);
      }
    }
  }

  // One batch, parents before children. D1 cannot do db.transaction() (drizzle
  // issues BEGIN, which D1 rejects), and a partial delete here would leave a
  // vendor with a store they can no longer see.
  const statements = [];
  if (imageRows.length) {
    statements.push(
      db.delete(productImages).where(
        inArray(
          productImages.id,
          imageRows.map((r) => r.id),
        ),
      ),
    );
  }
  if (productIds.length) {
    // Cascades to daily_stats and stats_cursors (both ON DELETE CASCADE).
    statements.push(db.delete(products).where(inArray(products.id, productIds)));
  }
  if (storeIds.length) {
    // enquiries.store_id and reports.store_id are ON DELETE SET NULL, so the
    // click history and any report against the store survive as records.
    statements.push(db.delete(stores).where(inArray(stores.id, storeIds)));
  }
  if (merchantIds.length) {
    statements.push(db.delete(merchants).where(inArray(merchants.id, merchantIds)));
  }
  statements.push(db.delete(userSessions).where(eq(userSessions.userId, userId)));
  /*
   * Push tokens have to go explicitly. The `users` row is anonymised below, not
   * deleted, so the `ON DELETE CASCADE` on `fcm_tokens` never fires — and a
   * vendor who closed their shop would keep getting notifications for it on
   * their phone until they uninstalled. This is also the data-deletion promise
   * made in the privacy policy: no device stays registered to a closed account.
   */
  statements.push(db.delete(fcmTokens).where(eq(fcmTokens.userId, userId)));
  // Magic links are keyed by email, and the email is about to stop existing.
  // A live link left behind would still mint a session for an anonymised row.
  statements.push(db.delete(magicLinks).where(eq(magicLinks.email, email)));
  statements.push(
    db
      .update(users)
      .set({ email: anonymisedEmail(userId), status: "suspended", updatedAt: new Date() })
      .where(and(eq(users.id, userId), eq(users.role, "vendor"))),
  );

  await db.batch(statements as unknown as Parameters<Database["batch"]>[0]);

  return {
    ok: true,
    deleted: {
      stores: storeIds.length,
      products: productIds.length,
      images: imageRows.length,
    },
    objects: { removed, failed },
  };
}
