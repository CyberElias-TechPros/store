import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, stores } from "~/lib/db/schema";
import { ApiError, badRequest } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import type { CreateStoreInput } from "./schema";
import type { AuthUser } from "~/modules/auth/session";
import { resolveStoreLocation } from "~/modules/locations/service";

export async function isSlugTaken(db: Database, slug: string): Promise<boolean> {
  const rows = await db
    .select({ id: stores.id })
    .from(stores)
    .where(eq(stores.slug, slug))
    .limit(1);
  return rows.length > 0;
}

/** First free slug in the base, base-2, base-3, … series. */
export async function dedupeSlugAsync(db: Database, base: string): Promise<string> {
  if (!(await isSlugTaken(db, base))) return base;
  for (let n = 2; n <= 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!(await isSlugTaken(db, candidate))) return candidate;
  }
  throw badRequest("Too many stores share that name — try a different slug.", "SLUG_EXHAUSTED");
}

export async function checkSlugAvailability(db: Database, slug: string) {
  const taken = await isSlugTaken(db, slug);
  if (!taken) return { available: true as const, suggestion: null as string | null };
  const suggestion = await dedupeSlugAsync(db, slug);
  return { available: false as const, suggestion };
}

/**
 * Create merchant (first time) + store for a user.
 *
 * One store per merchant by default (docs/jiji-feature-gap-analysis.md #13). The
 * rule is not an oversight: a second store on one profile is only meaningful for
 * an agency or a multi-brand seller, and every other vendor who reaches it has
 * misread the form and made a duplicate they cannot delete.
 *
 * So it is a switch rather than a lifted rule. `allowMultipleStores` is the admin
 * flag; off, a second store is refused with the same message as before, and on,
 * an agency can hold several. The flag exists because the cost of the wrong
 * answer is asymmetric — an agency blocked is annoyed, and a vendor with three
 * half-finished duplicate shops has damaged the marketplace's search results for
 * every buyer.
 */
export async function createStoreForUser(
  db: Database,
  user: AuthUser,
  input: CreateStoreInput,
  allowMultipleStores = false,
): Promise<{ id: string; slug: string }> {
  const existingMerchant = await db
    .select()
    .from(merchants)
    .where(eq(merchants.ownerUserId, user.id))
    .limit(1);

  let merchantId: string;
  if (existingMerchant[0]) {
    merchantId = existingMerchant[0].id;
    if (!allowMultipleStores) {
      const existingStores = await db
        .select({ id: stores.id })
        .from(stores)
        .where(eq(stores.merchantId, merchantId))
        .limit(1);
      if (existingStores[0]) {
        throw new ApiError(409, "STORE_EXISTS", "You already have a store.");
      }
    }
  } else {
    merchantId = uuidv7();
    await db.insert(merchants).values({
      id: merchantId,
      ownerUserId: user.id,
      businessName: input.businessName,
      country: input.country,
      status: "active",
    });
  }

  // One place, spelled one way: whatever the vendor picked or typed becomes
  // the canonical city/state (and their ids) before the row is written.
  const location = await resolveStoreLocation(db, {
    country: input.country,
    cityId: input.cityId ?? null,
    city: input.city ?? null,
    stateId: input.stateId ?? null,
    state: input.state ?? null,
  });

  const slug = await dedupeSlugAsync(db, input.slug);
  const storeId = uuidv7();
  await db.insert(stores).values({
    id: storeId,
    merchantId,
    slug,
    title: input.businessName,
    description: input.description ?? null,
    address: input.address ?? null,
    city: location.city,
    state: location.state,
    country: location.country,
    cityId: location.cityId,
    stateId: location.stateId,
    postalCode: input.postalCode ?? null,
    currency: input.currency ?? "NGN",
    whatsappE164: input.whatsappE164,
    rulesAcceptedAt: new Date(),
    deliveryTerms: input.deliveryTerms ?? null,
    paymentTerms: input.paymentTerms ?? null,
    logoKey: input.logoKey ?? null,
    status: "published",
  });

  return { id: storeId, slug };
}
