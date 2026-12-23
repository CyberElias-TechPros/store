import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import {
  customers,
  enquiries,
  merchants,
  productVariants,
  products,
  stores,
} from "~/lib/db/schema";
import { ApiError, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { formatMoney } from "~/lib/domain/money";
import { BRAND_NAME } from "~/lib/brand";
import { formatListingPrice, toListingKind } from "~/modules/listings/kinds";
import { getPublishedProductById } from "~/modules/storefront/service";
import { buildRestockMessage, buildWaMeUrl, buildWhatsAppMessage } from "./message";
import { notifyStoreOwner } from "~/modules/notifications/service";
import { enqueueEnquiryForStore } from "~/modules/channels/outbox";
import type { EnquirySource } from "./source";
import { enquiryKey, verifyEnquiryToken } from "./token";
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
  /** `?n=` from the click; see `enquiryKey`. */
  clickNonce?: string | null;
  secret: string;
  /** Absolute origin, for the product URL inside the prefilled message. */
  origin: string;
  referrerHost: string | null;
  source?: EnquirySource;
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
  /**
   * "How many?" and "where to?", as the buyer typed them before tapping.
   *
   * Parsed and clamped here rather than trusted: these arrive on a URL, so a
   * hand-edited `?qty=999999999` must become a sane number or nothing at all,
   * and a 4 KB `?to=` must not become a WhatsApp message. They are not stored —
   * they go into the text the buyer is about to send, on the buyer's own
   * screen, which they can still edit.
   */
  quantity?: string | null;
  deliverTo?: string | null;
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
): Promise<{
  priceMinor: number | null;
  stockStatus: string;
  options: Array<{ name: string; value: string }>;
} | null> {
  const rows = await db
    .select({
      sku: productVariants.sku,
      optionsJson: productVariants.optionsJson,
      priceMinor: productVariants.priceMinor,
      stockStatus: productVariants.stockStatus,
    })
    .from(productVariants)
    .where(eq(productVariants.productId, productId));

  const variants = rows.map((row) => ({ ...row, options: parseOptionsJson(row.optionsJson) }));
  return findVariantByHandle(variants, handle);
}

/**
 * The one place a variation is read from the product's own rows, shared by
 * every tracked channel (WhatsApp and the newer chat channels) so a tampered
 * `?variant=` can only ever name a real combination of the same product.
 */
export { findVariantForProduct };

export async function resolveWhatsAppRedirect(
  db: Database,
  ctx: ClickContext,
  /**
   * The worker env, passed through so a counted enquiry can push the store
   * owner. Optional so existing callers that don't care about push keep
   * compiling; when absent the redirect happens and no push is sent.
   */
  env?: unknown,
  /**
   * How to run work that must not delay the redirect (the Worker's
   * `ctx.waitUntil`). Without it the notification is fired and may be cut off
   * when the response finishes, which is acceptable — the push path already had
   * that property and the in-app record is a single fast insert.
   */
  defer?: (work: Promise<unknown>) => void,
): Promise<WhatsAppRedirect> {
  const payload = await verifyEnquiryToken(ctx.token, ctx.secret);
  const key = enquiryKey(ctx.token, payload, ctx.clickNonce, "whatsapp");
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

  const listingUrl = new URL(`/product/${product.productSlug}`, ctx.origin);
  if (variant && ctx.variantHandle) listingUrl.searchParams.set("variant", ctx.variantHandle);
  const productUrl = listingUrl.href;
  const variantLabel = variant ? variant.options.map((option) => option.value).join(", ") : null;
  const kind = toListingKind(product.listingType);
  // Digits only, clamped to a plausible order. `Number.parseInt("12abc")` is
  // 12, which is fine — the URL is the buyer's own input and the message shows
  // them exactly what it became.
  const parsedQuantity = Number.parseInt((ctx.quantity ?? "").replace(/[^\d]/g, ""), 10);
  const quantity =
    Number.isFinite(parsedQuantity) && parsedQuantity > 1 ? Math.min(parsedQuantity, 999) : null;
  const deliverTo = (ctx.deliverTo ?? "").trim().slice(0, 80) || null;
  // An unavailable listing is still a lead, but the honest opener is a question
  // about a restock, a similar car or the next opening — not an order for the
  // thing the page just said is gone.
  const available = product.stockStatus === "in_stock" && variant?.stockStatus !== "out_of_stock";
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
        variantLabel,
        kind,
        quantity,
        deliverTo,
      })
    : buildRestockMessage({
        productName: variantLabel
          ? `${product.productName} (${variantLabel})`
          : product.productName,
        productUrl,
        kind,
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
      token: key,
      productId: product.productId,
      storeId: product.storeId,
      referrerHost: ctx.referrerHost,
      source: payload.source ?? ctx.source ?? null,
      channel: "whatsapp",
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

  // A real, new enquiry becomes one durable notification (in-app + email +
  // push, subject to the owner's preferences) instead of a bare FCM poke. The
  // row is what makes the bell worth opening when the push is missed.
  //
  // It must not delay the 302 — the buyer is waiting to land in WhatsApp — so
  // it goes through `waitUntil` when the caller has one, and is fired best-effort
  // otherwise. Delivery failure still leaves the notification unread in the app.
  if (env != null) {
    const work = notifyStoreOwner(db, env, product.storeId, {
      kind: "enquiry",
      title: `New enquiry: ${product.productName}`,
      body: "Someone opened a chat about this listing. Reply while it is fresh.",
      href: "/dashboard/requests",
      dedupeKey: `enquiry:${key}`,
      origin: ctx.origin,
    }).catch((err) => {
      console.error("enquiry notification failed", err);
    });
    // The server-sent channel half of the same event: if the vendor opted into
    // KingsChat, the drain pass will deliver it. It writes before we reply for
    // the same reason the notification row does — the durable record outlives
    // the redirect. It must not make the buyer wait, so it defers too. A store
    // without an opt-in enqueues nothing.
    const outbox = enqueueEnquiryForStore(db, product.storeId, {
      id: inserted[0].id,
      body: `${product.productName}: a new enquiry just landed on ${new URL(ctx.origin).hostname}.`,
    }).catch((err) => {
      console.error("enquiry outbox enqueue failed", err);
    });
    if (defer) {
      defer(work);
      defer(outbox);
    } else {
      void work;
      void outbox;
    }
  }

  return { url, productId: product.productId, storeId: product.storeId, counted: true };
}

/** One line of a vendor's inbox: who got in touch, about what, and how to answer. */
export type VendorRequest = {
  id: string;
  /** Null when the listing has since been deleted — the enquiry survives it. */
  productName: string | null;
  productSlug: string | null;
  /** Pre-written message that names the item, so replying is one tap. */
  replyUrl: string | null;
  referrerHost: string | null;
  source: string | null;
  createdAt: Date;
  /** What the vendor said happened. `null` means "not recorded yet". */
  outcome: "replied" | "negotiating" | "won" | "lost" | "no_reply" | null;
  outcomeNote: string | null;
  outcomeAmountMinor: number | null;
  respondedAt: Date | null;
  customerId: string | null;
  customerName: string | null;
};

/**
 * The vendor's inbox: every enquiry from the last `days`, newest first.
 *
 * This is the answer to the question the dashboard's "latest clicks" card
 * cannot answer — "what should I do now?". A click is a lead that is decaying
 * minute by minute, and the vendor reaches it from a phone, so the useful shape
 * is not a log; it is a list of people to reply to, each with the reply already
 * addressed and worded.
 *
 * Not an order system, and deliberately: the platform never sees the chat, so
 * it cannot know whether an enquiry became a sale. What it *can* know is that
 * somebody asked, about which item, and when — and that is enough to be useful
 * without pretending to be more.
 */
export async function listVendorRequests(
  db: Database,
  userId: string,
  opts: { days?: number; limit?: number; now?: number } = {},
): Promise<VendorRequest[]> {
  const days = opts.days ?? 14;
  const limit = opts.limit ?? 100;
  const since = new Date((opts.now ?? Date.now()) - days * 24 * 60 * 60 * 1000);

  const rows = await db
    .select({
      id: enquiries.id,
      productName: products.name,
      productSlug: products.slug,
      referrerHost: enquiries.referrerHost,
      source: enquiries.source,
      createdAt: enquiries.createdAt,
      whatsappE164: stores.whatsappE164,
      outcome: enquiries.outcome,
      outcomeNote: enquiries.outcomeNote,
      outcomeAmountMinor: enquiries.outcomeAmountMinor,
      respondedAt: enquiries.respondedAt,
      customerId: enquiries.customerId,
      customerName: customers.name,
    })
    .from(enquiries)
    .innerJoin(stores, eq(enquiries.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .leftJoin(products, eq(enquiries.productId, products.id))
    .leftJoin(customers, eq(enquiries.customerId, customers.id))
    .where(and(eq(merchants.ownerUserId, userId), gte(enquiries.createdAt, since)))
    .orderBy(desc(enquiries.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    productName: row.productName,
    productSlug: row.productSlug,
    // The vendor is answering their own WhatsApp number, so the "reply" is the
    // same number the buyer's chat opened — pre-worded with the item so the
    // vendor does not have to remember which listing this was.
    replyUrl: buildWaMeUrl(
      row.whatsappE164,
      row.productName
        ? `Hello — you asked about "${row.productName}" on ${BRAND_NAME}. Yes, it is still available.`
        : `Hello — you asked about an item on ${BRAND_NAME}. How can I help?`,
    ),
    referrerHost: row.referrerHost,
    source: row.source,
    createdAt: row.createdAt,
    outcome: row.outcome,
    outcomeNote: row.outcomeNote,
    outcomeAmountMinor: row.outcomeAmountMinor,
    respondedAt: row.respondedAt,
    customerId: row.customerId,
    customerName: row.customerName,
  }));
}
