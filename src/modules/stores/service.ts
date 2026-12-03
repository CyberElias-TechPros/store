import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, stores } from "~/lib/db/schema";
import { ApiError, badRequest } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import type { CreateStoreInput } from "./schema";
import type { AuthUser } from "~/modules/auth/session";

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
 * Enforces one store per merchant in v1.
 */
export async function createStoreForUser(
  db: Database,
  user: AuthUser,
  input: CreateStoreInput,
): Promise<{ id: string; slug: string }> {
  const existingMerchant = await db
    .select()
    .from(merchants)
    .where(eq(merchants.ownerUserId, user.id))
    .limit(1);

  let merchantId: string;
  if (existingMerchant[0]) {
    merchantId = existingMerchant[0].id;
    const existingStores = await db
      .select({ id: stores.id })
      .from(stores)
      .where(eq(stores.merchantId, merchantId))
      .limit(1);
    if (existingStores[0]) {
      throw new ApiError(409, "STORE_EXISTS", "You already have a store.");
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

  const slug = await dedupeSlugAsync(db, input.slug);
  const storeId = uuidv7();
  await db.insert(stores).values({
    id: storeId,
    merchantId,
    slug,
    title: input.businessName,
    description: input.description ?? null,
    address: input.address ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    country: input.country,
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
