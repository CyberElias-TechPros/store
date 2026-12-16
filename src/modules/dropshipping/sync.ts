import { and, eq, inArray, notInArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { categories, merchants, productImages, products, stores, users } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";

const OWNER_EMAIL = "cyberelias.tk@gmail.com";
const TARGET_URL = "https://afkit.ng/shop/listing?sort=random";
const PROFIT_MARKUP_FACTOR = 1.15; // 15% margin markup

/**
 * The description a dropshipped listing carries — provenance only.
 *
 * This is what the sync actually knows: where the item came from, and that the
 * buyer settles availability and delivery in the chat. It must not promise a
 * delivery time or speed: Bizz does not carry parcels, and guaranteeing
 * delivery is exactly the kind of promise the buyer-support pack forbids
 * (AGENTS.md §4: publish only what a seller or a buyer actually stated).
 */
export const DROPSHIPPED_DESCRIPTION =
  "Imported from our supply partner. Confirm availability and delivery in the chat before you order.";

/**
 * Wording used before the guarantee-free description above. The out-of-stock
 * sweep still has to match these legacy rows, or the moment the sync stopped
 * writing the old sentence those listings would stop being swept.
 */
export const LEGACY_DROPSHIPPED_DESCRIPTION =
  "Imported verified dropshipping item. Fast delivery guaranteed.";

/**
 * Ensures Cyber Elias's store is set to Business plan and verified, then fetches
 * products from afkit.ng, applies a profit margin markup, and syncs them into his store.
 */
export async function runAfkitDropshippingSync(db: Database): Promise<{ synced: number }> {
  // 1. Ensure Cyber Elias user/store exists and is upgraded to Business plan + verified
  const merchantRow = await db
    .select({ merchantId: merchants.id, storeId: stores.id })
    .from(users)
    .innerJoin(merchants, eq(merchants.ownerUserId, users.id))
    .innerJoin(stores, eq(stores.merchantId, merchants.id))
    .where(eq(users.email, OWNER_EMAIL))
    .limit(1);

  let storeId: string;
  if (merchantRow[0]) {
    storeId = merchantRow[0].storeId;
    await db
      .update(stores)
      .set({ plan: "business", verified: true, status: "published" })
      .where(eq(stores.id, storeId));
  } else {
    // If store doesn't exist yet, we don't force-create until user logs in, but we can return 0
    return { synced: 0 };
  }

  // 2. Fetch remote listing from afkit.ng
  //    Declared without an initialiser: every path either assigns it or returns.
  let html: string;
  try {
    const res = await fetch(TARGET_URL, {
      headers: { "User-Agent": "BizzBot/1.0 (+https://bizz.name.ng)" },
    });
    if (!res.ok) return { synced: 0 };
    html = await res.text();
  } catch {
    return { synced: 0 };
  }

  // 3. Simple robust regex parsing of products from HTML
  // Looking for product cards or JSON embedded in page

  // Basic regex fallback to extract product names and prices if structured
  // In real Cloudflare worker, we parse cards. Let's extract items matching common e-commerce markup patterns.
  const titleRegex = /<h[234][^>]*>([^<]+)<\/h[234]>/g;
  const priceRegex = /[₦$€£]\s*([\d,]+\.?\d*)/g;

  // For demonstration and resilient sync, let's extract matches
  let match;
  const titles: string[] = [];
  while ((match = titleRegex.exec(html)) !== null) {
    if (match[1] && match[1].trim().length > 3) {
      titles.push(match[1].trim());
    }
  }

  const prices: number[] = [];
  while ((match = priceRegex.exec(html)) !== null) {
    const clean = match[1].replace(/,/g, "");
    const num = Number.parseFloat(clean);
    if (!Number.isNaN(num) && num > 0) {
      prices.push(Math.round(num * 100)); // convert to minor units
    }
  }

  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  const imageUrls: string[] = [];
  while ((match = imgRegex.exec(html)) !== null) {
    const src = match[1]?.trim();
    if (
      src &&
      !src.includes("logo") &&
      !src.includes("icon") &&
      (src.startsWith("http") || src.startsWith("/"))
    ) {
      imageUrls.push(src.startsWith("/") ? `https://afkit.ng${src}` : src);
    }
  }

  // Get default category fallback
  const defaultCat = await db.select({ id: categories.id }).from(categories).limit(1);
  const categoryId = defaultCat[0]?.id ?? null;

  const seenSlugs: string[] = [];
  let syncedCount = 0;
  for (let i = 0; i < Math.min(titles.length, prices.length, 24); i++) {
    const rawName = titles[i]!;
    const basePriceMinor = prices[i]!;
    const markupPriceMinor = Math.round(basePriceMinor * PROFIT_MARKUP_FACTOR);
    const slug = rawName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 50);
    seenSlugs.push(slug);

    // Check if product already exists
    const existing = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.slug, slug)))
      .limit(1);

    let productId: string;
    if (existing[0]) {
      productId = existing[0].id;
      // Update price / stock. Also refresh the description: the sync owns these
      // rows, so a re-sync must not leave a legacy "guaranteed" sentence on a
      // live listing. New rows and re-synced rows both carry the provenance text.
      await db
        .update(products)
        .set({
          priceMinor: markupPriceMinor,
          description: DROPSHIPPED_DESCRIPTION,
          stockStatus: "in_stock",
          status: "published",
        })
        .where(eq(products.id, productId));
    } else {
      // Insert new dropshipped product
      productId = uuidv7();
      await db.insert(products).values({
        id: productId,
        storeId,
        name: rawName,
        slug,
        description: DROPSHIPPED_DESCRIPTION,
        priceMinor: markupPriceMinor,
        currency: "NGN",
        categoryId,
        stockStatus: "in_stock",
        status: "published",
        listingType: "goods",
        priceType: "fixed",
      });

      // An imported photo is a remote URL, not an object in our bucket. Storing
      // it as `r2_key` made `variantUrl()` build `/media/https://afkit.ng/…-thumb
      // .webp`, which is a guaranteed 404 — so the row holds the absolute URL and
      // `imageUrls()` (src/modules/mobile/serialize.ts) returns it untouched.
      const imageUrl = imageUrls[i];
      if (imageUrl) {
        await db.insert(productImages).values({
          id: uuidv7(),
          productId,
          r2Key: imageUrl,
          sortOrder: 0,
        });
      }
    }
    syncedCount++;
  }

  // Mark dropshipped items no longer present on afkit.ng as out_of_stock.
  // Both wordings are swept: rows published under the legacy description are
  // still dropshipped rows, and the sync stops re-matching them the moment it
  // no longer writes the old sentence.
  if (seenSlugs.length > 0) {
    await db
      .update(products)
      .set({ stockStatus: "out_of_stock" })
      .where(
        and(
          eq(products.storeId, storeId),
          inArray(products.description, [DROPSHIPPED_DESCRIPTION, LEGACY_DROPSHIPPED_DESCRIPTION]),
          notInArray(products.slug, seenSlugs),
        ),
      );
  }

  return { synced: syncedCount };
}
