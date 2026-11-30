import { sql, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { enquiries, products, stores } from "~/lib/db/schema";
import { ApiError, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { formatMoney } from "~/lib/domain/money";
import { getPublishedProductById } from "~/modules/storefront/service";
import { buildWaMeUrl, buildWhatsAppMessage } from "./message";
import { verifyEnquiryToken } from "./token";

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
};

/**
 * Redeem a tracked deep link: verify the HMAC, resolve the published product
 * and its store's WhatsApp number, record the enquiry, bump the counters and
 * return the `wa.me` URL to 302 to.
 *
 * The UNIQUE token means a replayed link still redirects (good for a visitor
 * who taps back) but is only ever counted once (good for merchant analytics).
 */
export async function resolveWhatsAppRedirect(
  db: Database,
  ctx: ClickContext,
): Promise<WhatsAppRedirect> {
  const payload = await verifyEnquiryToken(ctx.token, ctx.secret);
  const product = await getPublishedProductById(db, payload.productId);
  if (!product) {
    throw notFound("This product is no longer available.");
  }

  const productUrl = `${ctx.origin}/product/${product.productSlug}`;
  const message = buildWhatsAppMessage({
    productName: product.productName,
    priceLabel: formatMoney(product.priceMinor, product.currency),
    productUrl,
  });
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

  return { url, productId: product.productId, storeId: product.storeId, counted: true };
}
