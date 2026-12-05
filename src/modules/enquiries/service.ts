import { sql, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { enquiries, productVariants, products, stores } from "~/lib/db/schema";
import { ApiError, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { formatMoney } from "~/lib/domain/money";
import { formatListingPrice, toListingKind } from "~/modules/listings/kinds";
import { getPublishedProductById } from "~/modules/storefront/service";
import { buildRestockMessage, buildWaMeUrl, buildWhatsAppMessage } from "./message";
import { sendEnquiryPush } from "./fcm";
import { verifyEnquiryToken } from "./token";
import { findVariantByHandle, parseOptionsJson } from "~/modules/products/variants";

export type WhatsAppRedirect = {
  url: string;
  productId: string;
  storeId: string;
  /** False when the token had already been redeemed (replay) or was filtered. */
  counted: boolean;
};

export type ClickContext = {
  token: string;
  secret: string;
  /** Absolute origin, for the product URL inside the prefilled message. */
  origin: string;
  referrerHost: string | null;
  /** False for bots/previews — the redirect still happens, the count does not. */
  count: boolean;
  /**
   * The variation the shopper picked, as `?variant=` on the tracked link.
   *
   * Deliberately *not* inside the HMAC. The token's job is to prove which
   * product was asked about and that this server minted the link; the variation
   * is cosmetic to that proof and is re-validated against the product's real
   * rows below. Folding it into the signature would mean the client could not
   * append it — which is exactly what the picker does as a shopper changes
   * size.
   */
  variantHandle?: string | null;
};

/**
 * Redeem a tracked deep link: verify the HMAC, resolve the published product
 * and its store's WhatsApp number, record the enquiry, bump the counters and
 * return the `wa.me` URL to 302 to.
 *
 * The UNIQUE token means a replayed link still redirects (good for a visitor
 * who taps back) but is only ever counted once (good for merchant analytics).
 */
/**
 * Look up a variation by SKU or generated slug, for the chat message.
 *
 * Reads the product's own rows rather than trusting the query string, so a
 * tampered `?variant=` can at most name a different real combination of the same
 * product — it can never inject text into the message or change the price to
 * something the vendor did not set.
 */
async function findVariantForProduct(
  db: Database,
  productId: string,
  handle: string,
): Promise<{ priceMinor: number | null; options: Array<{ name: string; value: string }> } | null> {
  const rows = await db
    .select({
      sku: productVariants.sku,
      optionsJson: productVariants.optionsJson,
      priceMinor: productVariants.priceMinor,
    })
    .from(productVariants)
    .where(eq(productVariants.productId, productId));

  const variants = rows.map((row) => ({ ...row, options: parseOptionsJson(row.optionsJson) }));
  return findVariantByHandle(variants, handle);
}

export async function resolveWhatsAppRedirect(
  db: Database,
  ctx: ClickContext,
  /**
   * The worker env, passed through so a counted enquiry can push the store
   * owner. Optional so existing callers that don't care about push keep
   * compiling; when absent the redirect happens and no push is sent.
   */
  env?: unknown,
): Promise<WhatsAppRedirect> {
  const payload = await verifyEnquiryToken(ctx.token, ctx.secret);
  const product = await getPublishedProductById(db, payload.productId);
  if (!product) {
    throw notFound("This product is no longer available.");
  }

  // A handle that no longer matches any row is ignored rather than rejected: a
  // shared link can outlive the combination it named, and the right answer then
  // is "here is the product", not a dead end.
  const variant = ctx.variantHandle
    ? await findVariantForProduct(db, product.productId, ctx.variantHandle)
    : null;

  const productUrl = `${ctx.origin}/product/${product.productSlug}`;
  const kind = toListingKind(product.listingType);
  // An unavailable listing is still a lead, but the honest opener is a question
  // about a restock, a similar car or the next opening — not an order for the
  // thing the page just said is gone.
  const available = product.stockStatus === "in_stock";
  const message = available
    ? buildWhatsAppMessage({
        productName: product.productName,
        // A chosen variation carries its own fixed price; otherwise the listing's
        // own wording ("From ₦5,000", "₦150,000/month", "Negotiable").
        priceLabel:
          variant?.priceMinor != null
            ? formatMoney(variant.priceMinor, product.currency)
            : formatListingPrice(product),
        productUrl,
        variantLabel: variant ? variant.options.map((option) => option.value).join(", ") : null,
        kind,
      })
    : buildRestockMessage({ productName: product.productName, productUrl, kind });
  const url = buildWaMeUrl(product.whatsappE164, message);
  if (!url) {
    throw new ApiError(502, "NO_WHATSAPP_NUMBER", "This store has no valid WhatsApp number yet.");
  }

  if (!ctx.count) {
    return { url, productId: product.productId, storeId: product.storeId, counted: false };
  }

  const inserted = await db
    .insert(enquiries)
    .values({
      id: uuidv7(),
      token: ctx.token,
      productId: product.productId,
      storeId: product.storeId,
      referrerHost: ctx.referrerHost,
    })
    .onConflictDoNothing({ target: enquiries.token })
    .returning({ id: enquiries.id });

  if (inserted.length === 0) {
    // Same token redeemed twice — redirect without double-counting.
    return { url, productId: product.productId, storeId: product.storeId, counted: false };
  }

  await db
    .update(products)
    .set({ waClicks: sql`${products.waClicks} + 1` })
    .where(eq(products.id, product.productId));
  await db
    .update(stores)
    .set({ waClicks: sql`${stores.waClicks} + 1` })
    .where(eq(stores.id, product.storeId));

  // A real, new enquiry is worth a push to the owner's phones. Fire it without
  // awaiting: the 302 must not sit behind a Google round-trip, and `fcm.ts` is
  // already written to swallow every failure on its own. `void` keeps the
  // redirect latency untouched even though nothing here catches the promise.
  if (env != null) {
    void sendEnquiryPush(db, env, product.storeId, product.productName).catch(() => {});
  }

  return { url, productId: product.productId, storeId: product.storeId, counted: true };
}
