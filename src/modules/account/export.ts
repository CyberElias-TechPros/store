/**
 * "Show me everything you hold about me" — the NDPA 2023 access right, as code.
 *
 * The privacy policy lists what Bizz collects. That list is only credible if
 * there is a mechanism behind it, so this module builds the same inventory from
 * the same rows: profile, shops, listings, enquiries against those shops, reviews
 * written and received, saved items, notifications, requests posted with the
 * account's email, bookings and receipts for the shops, and the points ledger.
 *
 * Three rules:
 *
 *   1. **Their data, not everyone's.** A store's enquiries are the merchant's
 *      business records; another buyer's review of their product is included as
 *      *their* received review, with the reviewer's public display name only —
 *      the same name the storefront shows.
 *   2. **No live credentials.** Chat-link tokens, receipt and booking public
 *      tokens, session rows and sign-in links are removed. They are secrets that
 *      unlock a page, not facts about a person, and an export that leaks them
 *      turns a data right into an attack.
 *   3. **Stated limits.** The response says plainly what it cannot include —
 *      anything held only in the browser (the enquiry cookie), aggregate counters
 *      with no identity, and moderation notes about third parties.
 */

import { eq, inArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import {
  bookings,
  enquiries,
  merchants,
  notifications,
  paymentTransactions,
  pointsLedger,
  productReviews,
  products,
  receipts,
  requests,
  savedItems,
  stores,
  users,
} from "~/lib/db/schema";

export const EXPORT_VERSION = 1;

/**
 * The published inventory. A test asserts this covers every table the privacy
 * policy names, so a new table cannot quietly escape the policy or the export.
 */
export const EXPORT_SECTIONS = [
  { key: "profile", table: "users", covers: "account, email, role, status, points balance" },
  { key: "shops", table: "stores", covers: "each store, its location and declared terms" },
  { key: "listings", table: "products", covers: "listings in those shops, including attributes" },
  {
    key: "enquiries",
    table: "enquiries",
    covers: "chat handoffs against those shops (the chat itself is never seen)",
  },
  { key: "reviews_written", table: "product_reviews", covers: "reviews this account wrote" },
  {
    key: "reviews_received",
    table: "product_reviews",
    covers: "reviews on this account's listings",
  },
  { key: "saved_items", table: "saved_items", covers: "saved listings and restock watches" },
  { key: "notifications", table: "notifications", covers: "in-app notifications" },
  { key: "requests", table: "requests", covers: "request-board posts made with this email" },
  { key: "bookings", table: "bookings", covers: "service bookings against those shops" },
  { key: "receipts", table: "receipts", covers: "receipts issued by those shops" },
  { key: "points", table: "points_ledger", covers: "points earned and spent" },
  { key: "payments", table: "payment_transactions", covers: "promotion and points purchases" },
] as const;

/** Columns that unlock a page rather than describe a person. */
const SECRET_KEYS = [
  "token",
  "publicToken",
  "public_token",
  "dedupeKey",
  "reference",
  "secret",
  "signingKey",
];

export function redactSecrets<T extends Record<string, unknown>>(row: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (SECRET_KEYS.includes(key)) continue;
    out[key] = value;
  }
  return out;
}

export type AccountExport = {
  version: number;
  generatedAt: string;
  subject: { userId: string; email: string };
  sections: Record<string, Record<string, unknown>[]>;
  cannotInclude: string[];
  notes: string[];
};

export async function buildAccountExport(db: Database, userId: string): Promise<AccountExport> {
  const [me] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!me) throw new Error("account not found");

  const merchantRows = await db.select().from(merchants).where(eq(merchants.ownerUserId, userId));
  const storeRows =
    merchantRows.length > 0
      ? await db
          .select()
          .from(stores)
          .where(
            inArray(
              stores.merchantId,
              merchantRows.map((merchant) => merchant.id),
            ),
          )
      : [];
  const storeIds = storeRows.map((store) => store.id);
  const productRows =
    storeIds.length > 0
      ? await db.select().from(products).where(inArray(products.storeId, storeIds))
      : [];

  const [enquiryRows, writtenReviews, receivedReviews, savedRows, notificationRows, requestRows] =
    await Promise.all([
      storeIds.length > 0
        ? db.select().from(enquiries).where(inArray(enquiries.storeId, storeIds))
        : Promise.resolve([]),
      db.select().from(productReviews).where(eq(productReviews.userId, userId)),
      storeIds.length > 0
        ? db.select().from(productReviews).where(inArray(productReviews.storeId, storeIds))
        : Promise.resolve([]),
      db.select().from(savedItems).where(eq(savedItems.userId, userId)),
      db.select().from(notifications).where(eq(notifications.userId, userId)),
      // A request is posted without an account; the account email is the only
      // link, and it is the one the requester typed.
      db.select().from(requests).where(eq(requests.contactEmail, me.email)),
    ]);

  const [bookingRows, receiptRows, pointRows, paymentRows] = await Promise.all([
    storeIds.length > 0
      ? db.select().from(bookings).where(inArray(bookings.storeId, storeIds))
      : Promise.resolve([]),
    storeIds.length > 0
      ? db.select().from(receipts).where(inArray(receipts.storeId, storeIds))
      : Promise.resolve([]),
    db.select().from(pointsLedger).where(eq(pointsLedger.userId, userId)),
    db.select().from(paymentTransactions).where(eq(paymentTransactions.userId, userId)),
  ]);

  // A received review carries the reviewer's public display name and their words.
  // The internal moderation note is about somebody else's content, so it is
  // dropped rather than exported by association.
  const received = receivedReviews
    .filter((review) => review.userId !== userId)
    .map((review) => ({
      productId: review.productId,
      authorName: review.authorName,
      rating: review.rating,
      title: review.title,
      body: review.body,
      status: review.status,
      vendorReply: review.vendorReply,
      createdAt: review.createdAt,
    }));

  return {
    version: EXPORT_VERSION,
    generatedAt: new Date().toISOString(),
    subject: { userId: me.id, email: me.email },
    sections: {
      profile: [redactSecrets(me)],
      shops: storeRows.map(redactSecrets),
      listings: productRows.map(redactSecrets),
      enquiries: enquiryRows.map(redactSecrets),
      reviews_written: writtenReviews.map((review) => {
        const { moderationNote: _note, ...rest } = review;
        return redactSecrets(rest);
      }),
      reviews_received: received,
      saved_items: savedRows.map(redactSecrets),
      notifications: notificationRows.map(redactSecrets),
      requests: requestRows.map(redactSecrets),
      bookings: bookingRows.map(redactSecrets),
      receipts: receiptRows.map(redactSecrets),
      points: pointRows.map(redactSecrets),
      payments: paymentRows.map(redactSecrets),
    },
    cannotInclude: [
      "Your browsing history is not stored per person; the enquiry trail lives in a cookie in your browser and is cleared with it.",
      "Product view and WhatsApp-open counts are aggregate counters with no identity attached.",
      "Reports you filed against other sellers are held as a moderation record; ask support if you need a copy.",
      "The WhatsApp conversation itself never passes through Bizz, so it cannot be exported.",
    ],
    notes: [
      "Live links (chat tokens, receipt and booking tokens) are removed on purpose: they unlock a page and are not facts about you.",
      "Deleting the account anonymises the profile and keeps moderation records, as the privacy policy describes.",
    ],
  };
}
