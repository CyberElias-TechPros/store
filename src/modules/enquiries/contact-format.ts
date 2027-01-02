import { toCustomerPhone } from "~/modules/inbox/service";
import { buildWaMeUrl } from "./message";

/**
 * Browser-safe half of buyer contact capture: normalisation, URL helpers and
 * the seller's follow-up links. Kept separate from `contact.ts` (database and
 * Hono) so the product page can import these without bundling server code.
 */

const MAX_NAME = 80;
const MAX_NOTE = 500;
/** A pasted number or a short message, not a blob in a public URL. */
const MAX_CONTACT_PARAM = 120;

export type BuyerContact = {
  buyerName: string | null;
  buyerPhone: string | null;
  buyerNote: string | null;
};

/** Clean and normalise an optional buyer contact submission. */
export function normaliseBuyerContact(raw: {
  name?: unknown;
  phone?: unknown;
  note?: unknown;
}): BuyerContact {
  const clean = (value: unknown, max: number) =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) || null : null;
  return {
    buyerName: clean(raw.name, MAX_NAME),
    buyerPhone: toCustomerPhone(typeof raw.phone === "string" ? raw.phone.slice(0, 40) : null),
    buyerNote: clean(raw.note, MAX_NOTE),
  };
}

/** True when at least one useful field survived normalisation. */
export function hasBuyerContact(contact: BuyerContact): boolean {
  return Boolean(contact.buyerName || contact.buyerPhone || contact.buyerNote);
}

/**
 * Read optional contact fields from a tracked `/go/…` link.
 *
 * The URL is untrusted and public, so each field is bounded before parsing and
 * normalised before storage. No field is required: an ordinary tracked link
 * has none of them and still redirects.
 */
export function buyerContactFromUrl(url: string): BuyerContact {
  const params = new URL(url, "https://contact.invalid").searchParams;
  return normaliseBuyerContact({
    name: params.get("name")?.slice(0, MAX_CONTACT_PARAM),
    phone: params.get("phone")?.slice(0, MAX_CONTACT_PARAM),
    note: params.get("note")?.slice(0, MAX_CONTACT_PARAM),
  });
}

/** Add the buyer's optional contact fields to a tracked link, if any. */
export function withBuyerContact(href: string, contact: BuyerContact): string {
  const clean = normaliseBuyerContact({
    name: contact.buyerName,
    phone: contact.buyerPhone,
    note: contact.buyerNote,
  });
  if (!hasBuyerContact(clean)) return href;
  const url = new URL(href, "https://contact.invalid");
  if (clean.buyerName) url.searchParams.set("name", clean.buyerName);
  if (clean.buyerPhone) url.searchParams.set("phone", clean.buyerPhone);
  if (clean.buyerNote) url.searchParams.set("note", clean.buyerNote);
  return `${url.pathname}${url.search}`;
}

/** Direct, one-tap ways for the seller to reach the buyer outside the chat. */
export function buyerReplyLinks(
  phone: string | null,
  productName?: string | null,
): { callUrl: string | null; whatsappUrl: string | null } {
  if (!phone) return { callUrl: null, whatsappUrl: null };
  const body = productName
    ? `Hello — you asked about "${productName}" on Bizz. Following up on your enquiry.`
    : "Hello — following up on your enquiry on Bizz.";
  return {
    callUrl: `tel:${phone}`,
    whatsappUrl: buildWaMeUrl(phone, body),
  };
}
