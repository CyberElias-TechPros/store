import { and, eq, gte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, type Database } from "~/lib/db";
import { enquiries, merchants, stores } from "~/lib/db/schema";
import { fail, ok } from "~/lib/http";
import { upsertCustomer } from "~/modules/inbox/service";
import { hasBuyerContact, normaliseBuyerContact, type BuyerContact } from "./contact-format";
import { enquiryKey, getSigningKey, verifyEnquiryToken } from "./token";

export {
  buyerContactFromUrl,
  buyerReplyLinks,
  hasBuyerContact,
  normaliseBuyerContact,
  withBuyerContact,
  type BuyerContact,
} from "./contact-format";

/**
 * Server half of recoverable leads: the buyer's own contact details on an
 * enquiry.
 *
 * A tracked click used to record *that* somebody was interested, never *who*.
 * The seller's only copy of the number was inside the WhatsApp chat, so a lost
 * phone, a busy afternoon, or a buyer who tapped through without pressing send
 * meant a lead nobody could ever follow up on. Storing the number on the
 * enquiry at the moment of interest is what makes a lead a lead.
 *
 * Asking is always optional: every column is nullable, empty submissions are
 * ignored, and the redirect is never gated on contact details.
 */

/** Rewrite a customer's counters from the enquiries themselves. */
async function recountCustomer(db: Database, customerId: string): Promise<void> {
  await db.run(sql`
    UPDATE customers SET
      enquiries_count = (SELECT count(*) FROM enquiries WHERE customer_id = ${customerId}),
      won_count = (SELECT count(*) FROM enquiries WHERE customer_id = ${customerId} AND outcome = 'won'),
      last_enquiry_at = (SELECT max(created_at) FROM enquiries WHERE customer_id = ${customerId}),
      updated_at = ${Date.now()}
    WHERE id = ${customerId}
  `);
}

/**
 * Match or create the customer row a buyer's contact details belong to.
 *
 * Used at capture time as well as recovery time, so the customer list and the
 * enquiry's `customer_id` agree no matter which door the number came through.
 */
export async function resolveCustomerIdForContact(
  db: Database,
  input: { storeId: string; contact: BuyerContact; at?: Date },
): Promise<string | null> {
  const { buyerName, buyerPhone } = input.contact;
  if (!buyerPhone && !buyerName) return null;
  return upsertCustomer(db, {
    storeId: input.storeId,
    name: buyerName,
    phone: buyerPhone,
    tags: [],
    at: input.at,
  });
}

/** Attach a buyer's contact details to an enquiry row, and to the customer list. */
async function applyBuyerContact(
  db: Database,
  enquiryId: string,
  storeId: string | null,
  createdAt: Date,
  contact: BuyerContact,
): Promise<void> {
  let customerId: string | null = null;
  if (storeId) {
    customerId = await resolveCustomerIdForContact(db, { storeId, contact, at: createdAt });
  }
  await db
    .update(enquiries)
    .set({
      buyerName: contact.buyerName,
      buyerPhone: contact.buyerPhone,
      buyerNote: contact.buyerNote,
      ...(customerId ? { customerId } : {}),
    })
    .where(eq(enquiries.id, enquiryId));
  if (customerId) await recountCustomer(db, customerId);
}

/**
 * Post-click capture: attach contact details to an enquiry that was already
 * counted, without creating a new enquiry or inflating the lead count.
 *
 * The signed token and the visit's `?n=` nonce identify the exact row. A
 * buyer who taps through, comes back to leave a number, or whose URL params
 * were stripped by a chat app can still make their lead recoverable.
 */
export async function captureEnquiryContact(
  db: Database,
  input: {
    token: string;
    secret: string;
    clickNonce?: string | null;
    channel: "whatsapp" | "email" | "telegram" | "phone";
    name?: unknown;
    phone?: unknown;
    note?: unknown;
  },
): Promise<{ saved: boolean }> {
  const contact = normaliseBuyerContact(input);
  if (!hasBuyerContact(contact)) return { saved: false };

  const payload = await verifyEnquiryToken(input.token, input.secret);
  const key = enquiryKey(input.token, payload, input.clickNonce, input.channel);
  const [row] = await db
    .select({ id: enquiries.id, storeId: enquiries.storeId, createdAt: enquiries.createdAt })
    .from(enquiries)
    .where(
      and(eq(enquiries.token, key), gte(enquiries.createdAt, new Date(Date.now() - 86_400_000))),
    )
    .limit(1);
  if (!row) return { saved: false };

  await applyBuyerContact(db, row.id, row.storeId, row.createdAt, contact);
  return { saved: true };
}

/**
 * Seller-side capture: save the number from a conversation onto the enquiry
 * and the customer list, so a lead whose chat was lost is still recoverable.
 *
 * Ownership is proved by the merchant join, never by a store id in the body.
 */
export async function saveEnquiryBuyerContact(
  db: Database,
  input: {
    userId: string;
    enquiryId: string;
    name?: unknown;
    phone?: unknown;
    note?: unknown;
  },
): Promise<{ saved: boolean; buyerPhone: string | null }> {
  const contact = normaliseBuyerContact(input);
  if (!hasBuyerContact(contact)) return { saved: false, buyerPhone: null };

  const [row] = await db
    .select({ id: enquiries.id, storeId: enquiries.storeId, createdAt: enquiries.createdAt })
    .from(enquiries)
    .innerJoin(stores, eq(enquiries.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(enquiries.id, input.enquiryId), eq(merchants.ownerUserId, input.userId)))
    .limit(1);
  if (!row) return { saved: false, buyerPhone: null };

  await applyBuyerContact(db, row.id, row.storeId, row.createdAt, contact);
  return { saved: true, buyerPhone: contact.buyerPhone };
}

/** Buyer-facing endpoint for post-click contact capture. No auth by design. */
export const enquiryContactRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().post(
  "/enquiries/contact",
  async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.token !== "string" || body.token.length > 300) {
      return c.json(fail("VALIDATION_ERROR", "Invalid enquiry."), 400);
    }
    const channel =
      typeof body.channel === "string" &&
      ["whatsapp", "email", "telegram", "phone"].includes(body.channel)
        ? (body.channel as "whatsapp" | "email" | "telegram" | "phone")
        : "whatsapp";
    const result = await captureEnquiryContact(getDb(c.env), {
      token: body.token,
      secret: getSigningKey(c.env),
      clickNonce: typeof body.nonce === "string" ? body.nonce : null,
      channel,
      name: body.name,
      phone: body.phone,
      note: body.note,
    });
    c.header("Cache-Control", "no-store");
    return c.json(ok(result));
  },
);
