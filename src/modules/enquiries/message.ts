import { BRAND_NAME } from "~/lib/brand";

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
};

export function buildWhatsAppMessage({
  productName,
  priceLabel,
  productUrl,
  brand = BRAND_NAME,
}: ProductMessageInput): string {
  return [
    `Hello! I found this on ${brand}:`,
    "",
    productName,
    priceLabel,
    productUrl,
    "",
    "Is it still available?",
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
