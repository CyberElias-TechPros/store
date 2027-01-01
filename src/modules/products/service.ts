import { and, asc, eq, gte, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import {
  categories,
  merchants,
  productImages,
  productVariants,
  products,
  stores,
} from "~/lib/db/schema";
import { ApiError, notFound } from "~/lib/http";
import { MIN_DESCRIPTION_LENGTH } from "~/modules/products/completeness";
import { dedupeSlug, slugPrefixRange, slugify } from "~/lib/domain/slug";
import { uuidv7 } from "~/lib/domain/ids";
import { canAccessStore } from "~/modules/auth/guards";
import { checkStorePlanLimits } from "~/modules/monetization/plans";
import {
  isValidCondition,
  kindCopy,
  parseAttributes,
  sanitizeAttributes,
  serializeAttributes,
  toListingKind,
  type Attributes,
  type ListingKind,
  type PricePeriod,
  type PriceType,
} from "~/modules/listings/kinds";
import type { CreateProductInput, PatchProductInput } from "./schema";
import { applyStock, normalizeCompareAt } from "./stock";
import { draftIsStale } from "~/modules/seo/draft-guard";
import { notifyRestockWatchers, rearmRestockWatchers } from "~/modules/watch/service";
import { parseOptionsJson, type VariantOption } from "./variants";

export type ProductRow = typeof products.$inferSelect;

/** Resolve a product for a user or throw 404 (tenant isolation, plan §6.4). */
export async function requireOwnedProduct(db: Database, userId: string, productId: string) {
  const rows = await db
    .select({
      id: products.id,
      storeId: products.storeId,
      ownerUserId: merchants.ownerUserId,
      // The columns the publish guard needs. Without them, publishing would
      // have to re-read the row it is about to update.
      name: products.name,
      description: products.description,
      status: products.status,
      // The kind and pricing columns, so a patch can re-derive them without a
      // second read.
      categoryId: products.categoryId,
      listingType: products.listingType,
      priceType: products.priceType,
      pricePeriod: products.pricePeriod,
      attributesJson: products.attributesJson,
      // The stock pair is read so a patch can tell a restock from any other
      // edit — that transition is what alerts the people watching the listing.
      stockStatus: products.stockStatus,
      stockQuantity: products.stockQuantity,
      // The condition, so a patch that re-homes the listing can re-validate it
      // against the new kind without a second read.
      condition: products.condition,
      // The version stamp, so an edit generated against an older draft can be
      // refused instead of silently reverting a newer one (draft-guard.ts).
      updatedAt: products.updatedAt,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(products.id, productId))
    .limit(1);
  if (!canAccessStore(rows[0], userId)) {
    throw notFound("Product not found.");
  }
  return rows[0];
}

/**
 * First free product slug. Product URLs are global (`/product/:slug`, per the
 * README) even though the DB constraint is store-scoped, so dedupe across all
 * products — otherwise two vendors could both own `/product/ankara-gown`.
 * The lookup is bounded to slugs that could actually collide.
 */
export async function dedupeProductSlug(db: Database, name: string): Promise<string> {
  const base = slugify(name) || "product";
  // Range scan, not LIKE: see slugPrefixRange. A long product name used to 500
  // this query, and names are vendor-typed, so "long" is the normal case.
  const range = slugPrefixRange(base);
  const rows = await db
    .select({ slug: products.slug })
    .from(products)
    .where(
      or(eq(products.slug, base), and(gte(products.slug, range.gte), lt(products.slug, range.lt))),
    );
  const taken = new Set(rows.map((r) => r.slug));
  try {
    return dedupeSlug(base, (candidate) => taken.has(candidate));
  } catch {
    throw new ApiError(409, "SLUG_EXHAUSTED", "Could not derive a unique product slug.");
  }
}

export async function getOwnedStoreIdForUser(db: Database, userId: string): Promise<string | null> {
  const rows = await db
    .select({ storeId: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId))
    .limit(1);
  return rows[0]?.storeId ?? null;
}

/**
 * Reject a categoryId that does not exist *before* the write.
 *
 * Without this the insert hits the foreign key and D1 throws, which the API
 * turns into a 500 "Something went wrong" — the worst possible answer to a
 * client that simply sent a stale or invented id. Found by the M5 input-fuzzing
 * pass, which asserts that no hostile or merely-wrong input produces a 5xx.
 */
async function assertCategoryExists(
  db: Database,
  categoryId: string | null | undefined,
): Promise<{ kind: ListingKind } | null> {
  if (!categoryId) return null;
  const rows = await db
    .select({ id: categories.id, kind: categories.kind })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);
  if (!rows[0]) {
    throw new ApiError(400, "CATEGORY_NOT_FOUND", "That category does not exist.");
  }
  return { kind: toListingKind(rows[0].kind) };
}

/**
 * What a listing *is* comes from its category: pick "Cars" and it is a vehicle
 * listing whatever the client said. Only a listing with no category keeps the
 * client's `listingType` (older apps send "goods").
 */
function resolveKind(
  category: { kind: ListingKind } | null,
  requested: ListingKind | undefined,
): ListingKind {
  return category?.kind ?? requested ?? "goods";
}

/**
 * The pricing columns, made consistent with the kind: a negotiable listing
 * stores no period, and a kind that has no periods (goods) stores none either.
 */
function normalizePricing(
  kind: ListingKind,
  priceType: PriceType,
  pricePeriod: PricePeriod | null,
): { priceType: PriceType; pricePeriod: PricePeriod | null } {
  // The period survives "negotiable": an asking rent of ₦1.5m a year that is
  // open to discussion is still a yearly figure.
  const allowed = kindCopy(kind).periods;
  const period = pricePeriod && allowed.includes(pricePeriod) ? pricePeriod : null;
  return { priceType, pricePeriod: period };
}

/**
 * Validate a submitted condition against the listing kind's own options.
 *
 * Returns the value when the kind offers it, and null when the vendor left it
 * blank *or* sent something the kind does not define. The two cases are
 * deliberately the same answer: a handbag cannot be "foreign used", and
 * storing that would put a value in the search filter that no form can select
 * and no listing legitimately holds. The vendor's own blank stays blank — an
 * unstated condition must never become "new" by default, because a listing
 * nobody described is not a listing in mint condition.
 */
function resolveCondition(kind: ListingKind, value: string | null | undefined): string | null {
  if (!value) return null;
  return isValidCondition(kind, value) ? value : null;
}

export async function createProduct(
  db: Database,
  userId: string,
  input: CreateProductInput,
): Promise<{ id: string; slug: string }> {
  const storeId = await getOwnedStoreIdForUser(db, userId);
  if (!storeId) {
    throw new ApiError(409, "STORE_REQUIRED", "Create your store before adding products.");
  }

  // Enforce the store's paid-plan product cap. The limit check is
  // the single choke point for product creation, so `duplicateProduct` is
  // covered by the same guard.
  const limit = await checkStorePlanLimits(db, storeId, { addingProduct: true });
  if (!limit.ok) {
    throw new ApiError(409, "PLAN_LIMIT_REACHED", limit.error);
  }

  // Same rule as patchProduct: a product may be *created* as a draft with no
  // description, but not published that way. Drafts are how a vendor saves
  // half-finished work.
  if (input.status === "published") {
    assertPublishable({ name: input.name, description: input.description });
  }

  const category = await assertCategoryExists(db, input.categoryId);
  const kind = resolveKind(category, input.listingType);
  const pricing = normalizePricing(kind, input.priceType, input.pricePeriod);
  // The condition is validated against the kind's own options, because only
  // here is the kind known. An unknown value is refused rather than stored:
  // a search filter that can hold a value no form offers is a filter with a
  // dead end in it.
  const condition = resolveCondition(kind, input.condition);

  const slug = await dedupeProductSlug(db, input.name);
  const id = uuidv7();
  const now = new Date();

  // Resolve the status/quantity pair together so a listing cannot be created
  // claiming "in stock" while its count is zero.
  const stock = applyStock({
    stockStatus: input.stockStatus,
    stockQuantity: input.stockQuantity,
  });
  const compareAt = normalizeCompareAt(input.priceMinor, input.compareAtPriceMinor);

  const insert = db.insert(products).values({
    id,
    storeId,
    name: input.name,
    slug,
    description: input.description ?? null,
    priceMinor: input.priceMinor,
    currency: input.currency,
    categoryId: input.categoryId ?? null,
    stockStatus: stock.stockStatus,
    stockQuantity: stock.stockQuantity,
    compareAtPriceMinor: compareAt,
    status: input.status,
    listingType: kind,
    priceType: pricing.priceType,
    pricePeriod: pricing.pricePeriod,
    attributesJson: serializeAttributes(sanitizeAttributes(kind, input.attributes)),
    condition,
    videoKey: input.videoKey ?? null,
    publishedAt: input.status === "published" ? now : null,
  });

  if (input.images.length > 0) {
    await db.batch([
      insert,
      db.insert(productImages).values(
        input.images.map((baseKey, index) => ({
          id: uuidv7(),
          productId: id,
          r2Key: baseKey,
          sortOrder: index,
        })),
      ),
    ]);
  } else {
    await insert;
  }

  return { id, slug };
}

export type ProductListItem = {
  id: string;
  /** The owning shop — the readiness report groups terms by store. */
  storeId: string;
  name: string;
  slug: string;
  priceMinor: number;
  currency: string;
  priceType: PriceType;
  pricePeriod: PricePeriod | null;
  listingType: ListingKind;
  attributes: Attributes;
  /** Needed by the edit form — omitting it would clear the category on save. */
  categoryId: string | null;
  description: string | null;
  stockStatus: "in_stock" | "out_of_stock";
  /** The count, or null when the vendor is not counting — the edit form has to
   *  tell those apart, because saving null as 0 would sell out the listing. */
  stockQuantity: number | null;
  /** Pre-discount price, or null for no sale. */
  compareAtPriceMinor: number | null;
  /**
   * The listing's condition, as one of the kind's own option values. Carried
   * so the edit form can show the current selection — a form that omits it
   * would clear the condition on the next save.
   */
  condition: string | null;
  /** The listing's short clip, as an R2 base key. Null when there is none. */
  videoKey: string | null;
  status: "draft" | "published" | "hidden";
  viewCount: number;
  waClicks: number;
  createdAt: Date;
  /** The row's version stamp — what a generated draft is checked against. */
  updatedAt: Date;
  images: string[]; // base keys
};

function toListItem(row: ProductRow, images: string[]): ProductListItem {
  const listingType = toListingKind(row.listingType);
  return {
    id: row.id,
    storeId: row.storeId,
    name: row.name,
    slug: row.slug,
    priceMinor: row.priceMinor,
    currency: row.currency,
    priceType: row.priceType,
    pricePeriod: row.pricePeriod,
    listingType,
    attributes: parseAttributes(listingType, row.attributesJson),
    categoryId: row.categoryId,
    description: row.description,
    stockStatus: row.stockStatus,
    stockQuantity: row.stockQuantity,
    compareAtPriceMinor: row.compareAtPriceMinor,
    condition: row.condition,
    videoKey: row.videoKey,
    status: row.status,
    viewCount: row.viewCount,
    waClicks: row.waClicks,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    images,
  };
}

export async function listProductsForUser(
  db: Database,
  userId: string,
): Promise<ProductListItem[]> {
  const storeId = await getOwnedStoreIdForUser(db, userId);
  if (!storeId) return [];

  const rows = await db
    .select()
    .from(products)
    .where(eq(products.storeId, storeId))
    .orderBy(asc(products.createdAt));

  const ids = rows.map((r) => r.id);
  const imageRows =
    ids.length > 0
      ? await db
          .select({
            productId: productImages.productId,
            r2Key: productImages.r2Key,
            sortOrder: productImages.sortOrder,
          })
          .from(productImages)
          .where(inArray(productImages.productId, ids))
          .orderBy(asc(productImages.sortOrder))
      : [];

  const imagesByProduct = new Map<string, string[]>();
  for (const img of imageRows) {
    const list = imagesByProduct.get(img.productId) ?? [];
    list.push(img.r2Key);
    imagesByProduct.set(img.productId, list);
  }

  return rows.map((r) => toListItem(r, imagesByProduct.get(r.id) ?? []));
}

export async function getProductForUser(
  db: Database,
  userId: string,
  productId: string,
): Promise<ProductListItem> {
  const owned = await requireOwnedProduct(db, userId, productId);
  const rows = await db.select().from(products).where(eq(products.id, owned.id)).limit(1);
  const row = rows[0];
  if (!row) throw notFound("Product not found.");
  const images = (
    await db
      .select({ r2Key: productImages.r2Key })
      .from(productImages)
      .where(eq(productImages.productId, row.id))
      .orderBy(asc(productImages.sortOrder))
  ).map((i) => i.r2Key);

  return toListItem(row, images);
}

/**
 * Refuse a publish whose description tells a buyer nothing.
 *
 * Deliberately narrow: it checks length, not quality. Judging quality would
 * mean guessing at the vendor's business, and the whole point of this feature
 * is to advise rather than rewrite. The richer `listingIssues` in
 * `completeness.ts` drives the *prompts*; this only blocks the one case where
 * a listing is actively harmful — live, searchable and empty.
 */
export function assertPublishable(listing: {
  name: string;
  description: string | null | undefined;
}): void {
  const description = (listing.description ?? "").trim();
  if (description.length >= MIN_DESCRIPTION_LENGTH) return;
  throw new ApiError(
    400,
    "DESCRIPTION_REQUIRED",
    `Add a description of at least ${MIN_DESCRIPTION_LENGTH} characters before publishing.`,
  );
}

export async function patchProduct(
  db: Database,
  userId: string,
  productId: string,
  patch: PatchProductInput,
  /**
   * The worker env, so a restock can tell the people waiting for it. Optional
   * so service-level callers and tests keep working without one; when absent
   * the stock change is saved and nobody is alerted — the watch row survives
   * and the next in-stock edit will fire.
   */
  env?: unknown,
): Promise<void> {
  const current = await requireOwnedProduct(db, userId, productId);
  if (
    patch.expectedUpdatedAt !== undefined &&
    draftIsStale(patch.expectedUpdatedAt, current.updatedAt)
  ) {
    throw new ApiError(
      409,
      "STALE_PRODUCT",
      "This listing changed after the draft was written. Read the current title and description, then apply again.",
    );
  }
  const stockBefore = current.stockStatus;

  // The kind follows the category. When the category changes (or the client
  // sends one explicitly) the kind is re-derived; otherwise the stored kind
  // stands — a patch that only toggles stock must not reset anything.
  let kind = toListingKind(current.listingType);
  if (patch.categoryId !== undefined) {
    const category = await assertCategoryExists(db, patch.categoryId);
    kind = resolveKind(category, patch.listingType ?? kind);
  } else if (patch.listingType !== undefined && !current.categoryId) {
    kind = patch.listingType;
  }

  const updates: Partial<ProductRow> = { updatedAt: new Date() };
  if (kind !== current.listingType) updates.listingType = kind;
  if (patch.name !== undefined) updates.name = patch.name;
  if (patch.priceMinor !== undefined) updates.priceMinor = patch.priceMinor;
  if (
    patch.priceType !== undefined ||
    patch.pricePeriod !== undefined ||
    kind !== current.listingType
  ) {
    const pricing = normalizePricing(
      kind,
      patch.priceType ?? current.priceType,
      patch.pricePeriod === undefined ? current.pricePeriod : patch.pricePeriod,
    );
    updates.priceType = pricing.priceType;
    updates.pricePeriod = pricing.pricePeriod;
  }
  if (patch.attributes !== undefined) {
    updates.attributesJson = serializeAttributes(sanitizeAttributes(kind, patch.attributes));
  } else if (kind !== current.listingType) {
    // A listing re-homed to another kind keeps only the details that kind knows.
    updates.attributesJson = serializeAttributes(
      sanitizeAttributes(kind, parseAttributes(current.listingType, current.attributesJson)),
    );
  }
  if (patch.categoryId !== undefined) updates.categoryId = patch.categoryId;

  // The condition is validated against the kind the listing will have *after*
  // this patch, not the one it has now: a patch that re-homes a handbag to a
  // vehicle must not leave "used_fair" behind on a listing whose form now
  // offers "tokunbo". An explicit null clears it, which is how a vendor takes
  // a condition back.
  if (patch.condition !== undefined) {
    updates.condition = resolveCondition(kind, patch.condition);
  } else if (kind !== current.listingType) {
    updates.condition = resolveCondition(kind, current.condition);
  }
  if (patch.videoKey !== undefined) updates.videoKey = patch.videoKey;

  // Stock is a pair, so changing either half must re-resolve both. Sending only
  // a quantity (the common "sold one, now 4" case) has to move the status too,
  // and sending only the toggle must not silently drop a count the vendor kept.
  if (patch.stockStatus !== undefined || patch.stockQuantity !== undefined) {
    const currentQty = await db
      .select({ stockStatus: products.stockStatus, stockQuantity: products.stockQuantity })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    const stock = applyStock({
      stockStatus: patch.stockStatus === undefined ? currentQty[0]?.stockStatus : patch.stockStatus,
      stockQuantity:
        patch.stockQuantity === undefined ? currentQty[0]?.stockQuantity : patch.stockQuantity,
    });
    updates.stockStatus = stock.stockStatus;
    updates.stockQuantity = stock.stockQuantity;
  }

  // A "was" price is meaningful only next to the price it is compared with.
  if (patch.priceMinor !== undefined || patch.compareAtPriceMinor !== undefined) {
    const currentPrice = await db
      .select({
        priceMinor: products.priceMinor,
        compareAtPriceMinor: products.compareAtPriceMinor,
      })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    const price =
      patch.priceMinor === undefined ? (currentPrice[0]?.priceMinor ?? 0) : patch.priceMinor;
    const was =
      patch.compareAtPriceMinor === undefined
        ? (currentPrice[0]?.compareAtPriceMinor ?? null)
        : patch.compareAtPriceMinor;
    // Re-normalised, not just stored: raising the price above the old "was"
    // figure must clear it, or the page advertises a discount that is an
    // increase.
    updates.compareAtPriceMinor = normalizeCompareAt(price, was);
  }
  if (patch.description !== undefined) updates.description = patch.description;
  if (patch.status !== undefined) {
    if (current.status === "hidden") throw moderationLocked();
    updates.status = patch.status;
    if (patch.status === "published") {
      // Publishing is the moment a listing becomes findable, so it is the
      // moment a description stops being optional: a card with no description
      // cannot be found in search and tells a stranger nothing.
      //
      // Enforced only on the transition *into* published. A listing that is
      // already live can still be edited — blocking an edit to a live product
      // would strand a vendor who wants to fix a typo, or unpublish it.
      if (current.status !== "published") {
        assertPublishable({
          name: patch.name ?? current.name,
          description: patch.description === undefined ? current.description : patch.description,
        });
      }
      const publishedAtRow = await db
        .select({ publishedAt: products.publishedAt })
        .from(products)
        .where(eq(products.id, productId))
        .limit(1);
      if (!publishedAtRow[0]?.publishedAt) updates.publishedAt = new Date();
    }
  }

  if (Object.keys(updates).length > 1) {
    const changed = await db
      .update(products)
      .set(updates)
      .where(
        and(
          eq(products.id, productId),
          patch.status === undefined ? undefined : ne(products.status, "hidden"),
        ),
      )
      .returning({ id: products.id });
    if (!changed.length && patch.status !== undefined) throw moderationLocked();
  }

  // A listing coming back into stock is the moment the people who asked to be
  // told should hear about it — and a listing selling out is what re-arms them
  // for next time. Both are best-effort: the save already happened.
  if (env && updates.stockStatus && updates.stockStatus !== stockBefore) {
    try {
      if (updates.stockStatus === "in_stock") {
        await notifyRestockWatchers(db, env, productId);
      } else {
        await rearmRestockWatchers(db, productId);
      }
    } catch (err) {
      console.error("restock notification failed", err);
    }
  }

  // Replace image set (diff by base key; R2 objects for removed keys linger — M5 cleanup).
  if (patch.images !== undefined) {
    const existing = await db
      .select({ id: productImages.id, r2Key: productImages.r2Key })
      .from(productImages)
      .where(eq(productImages.productId, productId));
    const next = patch.images;
    const nextSet = new Set(next);

    const toDelete = existing.filter((e) => !nextSet.has(e.r2Key)).map((e) => e.id);
    if (toDelete.length > 0) {
      await db.delete(productImages).where(inArray(productImages.id, toDelete));
    }

    const existingKeys = new Set(existing.map((e) => e.r2Key));
    const toInsert = next
      .map((baseKey, index) => ({ baseKey, index }))
      .filter((e) => !existingKeys.has(e.baseKey))
      .map((e) => ({
        id: uuidv7(),
        productId,
        r2Key: e.baseKey,
        sortOrder: e.index,
      }));
    if (toInsert.length > 0) {
      await db.insert(productImages).values(toInsert);
    }

    // Normalize sort order for kept rows.
    const kept = existing.filter((e) => nextSet.has(e.r2Key));
    for (const row of kept) {
      const target = next.indexOf(row.r2Key);
      if (target >= 0) {
        await db
          .update(productImages)
          .set({ sortOrder: target })
          .where(eq(productImages.id, row.id));
      }
    }
  }
}

function moderationLocked() {
  return new ApiError(
    409,
    "MODERATION_LOCKED",
    "This listing is hidden by moderation. Use your dashboard to appeal the decision.",
  );
}

export async function duplicateProduct(
  db: Database,
  userId: string,
  productId: string,
): Promise<{ id: string; slug: string }> {
  await requireOwnedProduct(db, userId, productId);
  const full = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  const source = full[0];
  if (!source) throw notFound("Product not found.");
  if (source.status === "hidden") throw moderationLocked();

  const images = (
    await db
      .select({ r2Key: productImages.r2Key })
      .from(productImages)
      .where(eq(productImages.productId, productId))
      .orderBy(asc(productImages.sortOrder))
  ).map((i) => i.r2Key);

  // Duplicates start as draft — the vendor reviews before publishing.
  return createProduct(db, userId, {
    name: source.name,
    priceMinor: source.priceMinor,
    priceType: source.priceType,
    pricePeriod: source.pricePeriod,
    currency: source.currency,
    categoryId: source.categoryId ?? undefined,
    stockStatus: source.stockStatus,
    // A duplicate keeps the count and the sale, so "clone this listing" is one
    // tap rather than a full re-entry.
    stockQuantity: source.stockQuantity ?? null,
    compareAtPriceMinor: source.compareAtPriceMinor ?? null,
    status: "draft",
    listingType: toListingKind(source.listingType),
    description: source.description ?? undefined,
    attributes: parseAttributes(source.listingType, source.attributesJson),
    images,
    // A duplicate keeps its condition and its clip too. Cloning a listing and
    // losing the "foreign used" that made it findable would make the clone
    // worse than the original for no reason.
    condition: source.condition ?? null,
    videoKey: source.videoKey ?? null,
  });
}

/** One published variation, as both storefronts need it. */
export type StorefrontVariant = {
  id: string;
  sku: string | null;
  options: VariantOption[];
  priceMinor: number | null;
  stockStatus: "in_stock" | "out_of_stock";
  imageKey: string | null;
};

/**
 * The variations of a product, exactly as a storefront reads them.
 *
 * The web product page and the mobile API both need this, and they were about
 * to grow one each — the shape is small enough that a copy looks harmless,
 * right up to the day one of them gains the count per variation and the app
 * silently shows the old one. Shared, the two clients cannot disagree about a
 * size being sold out.
 */
export async function listStorefrontVariants(
  db: Database,
  productId: string,
): Promise<StorefrontVariant[]> {
  const rows = await prepared(db, "variants", (db) =>
    db
      .select({
        id: productVariants.id,
        sku: productVariants.sku,
        optionsJson: productVariants.optionsJson,
        priceMinor: productVariants.priceMinor,
        stockStatus: productVariants.stockStatus,
        imageKey: productImages.r2Key,
      })
      .from(productVariants)
      .leftJoin(productImages, eq(productVariants.imageId, productImages.id))
      .where(eq(productVariants.productId, sql.placeholder("productId")))
      .orderBy(asc(productVariants.sortOrder), asc(productVariants.createdAt))
      .prepare(),
  ).all({ productId });

  return rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    options: parseOptionsJson(row.optionsJson),
    priceMinor: row.priceMinor,
    stockStatus: row.stockStatus as "in_stock" | "out_of_stock",
    imageKey: row.imageKey,
  }));
}
