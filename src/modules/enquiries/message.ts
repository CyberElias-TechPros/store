import { BRAND_NAME } from "~/lib/brand";
import { kindCopy, type ListingKind } from "~/modules/listings/kinds";

/**
 * `wa.me` click-to-chat builders (plan D8 / §7 message template).
 * Pure so the prefilled text the merchant receives is unit-tested.
 */

export type ProductMessageInput = {
  productName: string;
  /** Already formatted with currency, e.g. "₦35,000". */
  priceLabel: string;
  /** Absolute product URL. */
  productUrl: string;
  brand?: string;
  /**
   * The chosen variation, already formatted for a person — "M, Red".
   *
   * Included because of what the vendor receives otherwise: a chat that says
   * "Ankara Wrap Dress, ₦35,000 — is it still available?" from a shopper who
   * picked XL in Indigo, which the vendor then has to ask about. One line in the
   * template removes a whole round trip, and the price shown is that
   * combination's price, so the two never disagree.
   */
  variantLabel?: string | null;
  /**
   * What is being asked about. Decides the closing question: "Is it still
   * available?" for goods, "Is it still open? How do I apply?" for a job, and
   * so on. Defaults to goods so older callers keep their wording.
   */
  kind?: ListingKind;
  /**
   * How many, when the buyer said. One line, before the question, because a
   * vendor reading "how much for 12?" can answer once instead of haggling over
   * six and then discovering the number.
   */
  quantity?: number | null;
  /**
   * Where it is going, when the buyer said. The delivery question is the second
   * thing every chat costs a round trip on, and the buyer usually already knows
   * the answer.
   */
  deliverTo?: string | null;
  /**
   * The shop's declared payment answer, when it has one — "Pay on delivery
   * available" or "Payment before delivery".
   *
   * The payment question is the third round trip every chat costs, and unlike
   * the delivery question the vendor has usually already answered it on their
   * store page. Passing the declared answer into the message means the buyer
   * opens the chat knowing it, instead of asking a question the storefront
   * already answered. It is the vendor's declaration, never the platform's:
   * `payOnDeliveryLabel` returns null for a shop that has not said, and null
   * renders no line.
   */
  paymentNote?: string | null;
};

export function buildWhatsAppMessage({
  productName,
  priceLabel,
  productUrl,
  brand = BRAND_NAME,
  variantLabel,
  kind,
  quantity,
  deliverTo,
  paymentNote,
}: ProductMessageInput): string {
  return [
    `Hello! I found this on ${brand}:`,
    "",
    variantLabel ? `${productName} (${variantLabel})` : productName,
    priceLabel,
    // Only for a real count above one: "1× Ankara tote" is the shop's voice,
    // not the buyer's, and the buyer is the one whose message this is.
    quantity && quantity > 1 ? `Qty: ${quantity}` : null,
    deliverTo ? `Deliver to: ${deliverTo}` : null,
    paymentNote ?? null,
    productUrl,
    "",
    // The question fits the thing: nobody asks whether a job is "still
    // available" — they ask how to apply.
    kindCopy(kind).enquiryQuestion,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

/**
 * Restock enquiry for a sold-out listing.
 *
 * A sold-out shelf is still a lead: the item is visible, the buyer wants it, and
 * the only honest action left is a question. The message names the product and
 * the listing URL exactly like the in-stock template, so it is the same tracked
 * link and the vendor's click counter treats "how many more do you have?" as
 * what it is — an enquiry about that product.
 */
export function buildRestockMessage({
  productName,
  productUrl,
  brand = BRAND_NAME,
  kind,
}: {
  productName: string;
  productUrl: string;
  brand?: string;
  kind?: ListingKind;
}): string {
  return [
    `Hello! I found this on ${brand}:`,
    "",
    productName,
    productUrl,
    "",
    kindCopy(kind).unavailableQuestion,
  ].join("\n");
}

export type StoreMessageInput = {
  storeTitle: string;
  storeUrl: string;
  brand?: string;
};

/** Store-level CTA (storefront header) — no product context. */
export function buildStoreWhatsAppMessage({
  storeTitle,
  storeUrl,
  brand = BRAND_NAME,
}: StoreMessageInput): string {
  return [
    `Hello! I found ${storeTitle} on ${brand}:`,
    "",
    storeUrl,
    "",
    "I'd like to ask about your products.",
  ].join("\n");
}

/**
 * The email prefill. Only the email channel can carry a prefilled message
 * (`mailto:` has `subject` + `body`); Telegram and phone are pure handoffs —
 * `t.me` opens the chat and `tel:` opens the dialler, neither accepts a body
 * in the link. So this builder is email-only, and it reuses the exact same
 * lines the WhatsApp message uses so the two never word the same enquiry
 * differently.
 */
export function buildEmailMessage(input: ProductMessageInput): { subject: string; body: string } {
  const {
    productName,
    priceLabel,
    productUrl,
    brand = BRAND_NAME,
    variantLabel,
    kind,
    quantity,
    deliverTo,
  } = input;
  const subject = variantLabel
    ? `About ${productName} (${variantLabel}) on ${brand}`
    : `About ${productName} on ${brand}`;
  const body = [
    `Hello! I found this on ${brand}:`,
    "",
    variantLabel ? `${productName} (${variantLabel})` : productName,
    priceLabel,
    quantity && quantity > 1 ? `Qty: ${quantity}` : null,
    deliverTo ? `Deliver to: ${deliverTo}` : null,
    productUrl,
    "",
    kindCopy(kind).enquiryQuestion,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
  return { subject, body };
}

/**
 * `wa.me` wants digits with no `+`, spaces or dashes.
 * Returns null when the number cannot be a valid international number.
 */
export function normalizeWhatsAppNumber(e164: string): string | null {
  const digits = e164.replace(/[^\d]/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function buildWaMeUrl(e164: string, message: string): string | null {
  const digits = normalizeWhatsAppNumber(e164);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** Prefilled WhatsApp Status text for the store share sheet. */
export function buildStatusText({
  storeTitle,
  storeUrl,
  brand = BRAND_NAME,
}: {
  storeTitle: string;
  storeUrl: string;
  brand?: string;
}): string {
  return `🛍 ${storeTitle} — shop my products on ${brand}: ${storeUrl}`;
}
