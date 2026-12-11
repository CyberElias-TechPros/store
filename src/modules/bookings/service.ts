/**
 * Service bookings — a time request, not an appointment.
 *
 * A tailor, caterer, photographer or repairer sells the same thing every other
 * Bizz vendor sells (a listing) and one thing nobody else does: a slot in their
 * week. Today that negotiation happens in the chat and is lost there.
 *
 * The shape follows the platform's fences exactly:
 *
 *   - the buyer **requests** a time; the vendor confirms or declines, which is
 *     what they would have typed anyway;
 *   - **no deposit is taken.** If the vendor wants one, the confirmation email
 *     points at their own payment terms and their own link;
 *   - the confirmation reaches the buyer **by email, never SMS**, matching the
 *     notification decision made for "notify me". A phone number is still
 *     collected because the vendor needs to reach them on the day.
 */

import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { bookings, merchants, products, stores } from "~/lib/db/schema";
import { badRequest, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { randomToken } from "~/lib/crypto";
import { notifyStoreOwner, sendDirectEmail } from "~/modules/notifications/service";
import { isPlausibleEmail } from "~/modules/requests/service";
import { toCustomerPhone } from "~/modules/inbox/service";

export const BOOKING_STATUSES = [
  "requested",
  "confirmed",
  "declined",
  "cancelled",
  "completed",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** How far ahead a slot may be requested. A year is enough for a wedding. */
const MAX_AHEAD_DAYS = 365;

export type BookingInput = {
  productSlug: string;
  buyerName: string;
  buyerPhone: string;
  buyerEmail?: string | null;
  /** ISO string or epoch ms. Parsed and clamped here, never trusted. */
  startsAt: string | number;
  note?: string | null;
};

export type CreatedBooking = {
  id: string;
  token: string;
  startsAt: Date;
  storeTitle: string;
};

/**
 * Parse a requested start time.
 *
 * Rejects the past and the far future with a message a person can act on, and
 * rounds nothing: a vendor who offers "10:00" means 10:00, and a silently
 * shifted slot is a customer arriving at the wrong time.
 */
export function parseSlot(raw: string | number, now: Date = new Date()): Date {
  const date = new Date(typeof raw === "number" ? raw : raw.trim());
  if (Number.isNaN(date.getTime())) throw badRequest("Pick a date and time for the booking.");
  const min = now.getTime() + 30 * 60 * 1000; // at least half an hour out
  const max = now.getTime() + MAX_AHEAD_DAYS * 86_400_000;
  if (date.getTime() < min) throw badRequest("Pick a time at least half an hour from now.");
  if (date.getTime() > max) throw badRequest("That is too far ahead — pick a date within a year.");
  return date;
}

export async function requestBooking(
  db: Database,
  env: unknown,
  input: BookingInput,
  opts: { origin: string },
): Promise<CreatedBooking> {
  const name = input.buyerName.trim().slice(0, 120);
  if (name.length < 2) throw badRequest("Tell the seller your name.");
  const phone = toCustomerPhone(input.buyerPhone);
  if (!phone) throw badRequest("That phone number does not look right.");
  if (input.buyerEmail && !isPlausibleEmail(input.buyerEmail)) {
    throw badRequest("That email address does not look right.");
  }

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      listingType: products.listingType,
      status: products.status,
      storeId: stores.id,
      storeTitle: stores.title,
      storeStatus: stores.status,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(eq(products.slug, input.productSlug))
    .limit(1);
  const listing = rows[0];
  if (!listing || listing.status !== "published" || listing.storeStatus !== "published") {
    throw notFound("That service is not available.");
  }
  // Only a service can be booked. A same-day request against a pair of shoes is
  // a chat message, and pretending otherwise would produce empty calendars.
  if (listing.listingType !== "service") {
    throw badRequest("That listing is not a service.");
  }

  const startsAt = parseSlot(input.startsAt);
  const token = randomToken();
  const id = uuidv7();

  await db.insert(bookings).values({
    id,
    publicToken: token,
    storeId: listing.storeId,
    productId: listing.id,
    buyerName: name,
    buyerPhone: phone,
    buyerEmail: input.buyerEmail?.trim().toLowerCase() || null,
    startsAt,
    note: input.note?.trim().slice(0, 500) || null,
    status: "requested",
  });

  await notifyStoreOwner(db, env, listing.storeId, {
    kind: "booking",
    title: `Booking request: ${listing.name}`,
    body: `${name} asked for ${startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    href: "/dashboard/bookings",
    dedupeKey: `booking:${id}`,
    origin: opts.origin,
  });

  return { id, token, startsAt, storeTitle: listing.storeTitle };
}

export type BookingRow = {
  id: string;
  token: string;
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string | null;
  startsAt: Date;
  note: string | null;
  status: BookingStatus;
  serviceName: string | null;
  createdAt: Date;
};

export async function listBookingsForVendor(
  db: Database,
  userId: string,
  opts: { statuses?: BookingStatus[]; limit?: number } = {},
): Promise<BookingRow[]> {
  const owned = await db
    .select({ id: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
  const ids = owned.map((row) => row.id);
  if (ids.length === 0) return [];

  const filters = [inArray(bookings.storeId, ids)];
  if (opts.statuses?.length) filters.push(inArray(bookings.status, opts.statuses));

  const rows = await db
    .select({
      id: bookings.id,
      token: bookings.publicToken,
      buyerName: bookings.buyerName,
      buyerPhone: bookings.buyerPhone,
      buyerEmail: bookings.buyerEmail,
      startsAt: bookings.startsAt,
      note: bookings.note,
      status: bookings.status,
      serviceName: products.name,
      createdAt: bookings.createdAt,
    })
    .from(bookings)
    .leftJoin(products, eq(bookings.productId, products.id))
    .where(and(...filters))
    .orderBy(asc(bookings.startsAt))
    .limit(Math.min(opts.limit ?? 100, 300));

  return rows;
}

/** Upcoming first — a past booking is history, not a to-do. */
export async function upcomingBookings(
  db: Database,
  userId: string,
  opts: { limit?: number } = {},
): Promise<BookingRow[]> {
  const rows = await listBookingsForVendor(db, userId, {
    statuses: ["requested", "confirmed"],
    limit: opts.limit ?? 50,
  });
  const now = Date.now() - 12 * 60 * 60 * 1000; // keep today's earlier slots visible
  return rows
    .filter((row) => row.startsAt.getTime() >= now)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** What the buyer's own page shows: their slot, plus enough shop identity to
 *  know who to turn up to. Nothing about the store's other bookings. */
export type PublicBooking = BookingRow & {
  storeTitle: string;
  storeSlug: string;
  storeWhatsappE164: string;
};

export async function getBookingByToken(
  db: Database,
  token: string,
): Promise<PublicBooking | null> {
  if (!token || token.length < 10) return null;
  const rows = await db
    .select({
      id: bookings.id,
      token: bookings.publicToken,
      buyerName: bookings.buyerName,
      buyerPhone: bookings.buyerPhone,
      buyerEmail: bookings.buyerEmail,
      startsAt: bookings.startsAt,
      note: bookings.note,
      status: bookings.status,
      serviceName: products.name,
      createdAt: bookings.createdAt,
      storeTitle: stores.title,
      storeSlug: stores.slug,
      storeWhatsappE164: stores.whatsappE164,
    })
    .from(bookings)
    .innerJoin(stores, eq(bookings.storeId, stores.id))
    .leftJoin(products, eq(bookings.productId, products.id))
    .where(eq(bookings.publicToken, token))
    .limit(1);
  return rows[0] ?? null;
}

const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  requested: ["confirmed", "declined", "cancelled"],
  confirmed: ["completed", "cancelled"],
  declined: [],
  cancelled: [],
  completed: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export type DecideResult = { status: BookingStatus };

/**
 * Move a booking through its (small) state machine.
 *
 * The transitions are pure and tested because the interesting cases are all
 * negative: a vendor must not be able to "confirm" something they already
 * declined, and a completed booking must not silently return to requested.
 */
export async function setBookingStatus(
  db: Database,
  env: unknown,
  input: { userId: string; bookingId: string; status: BookingStatus; origin: string },
): Promise<DecideResult> {
  const rows = await db
    .select({
      booking: bookings,
      storeTitle: stores.title,
      storeSlug: stores.slug,
    })
    .from(bookings)
    .innerJoin(stores, eq(bookings.storeId, stores.id))
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(bookings.id, input.bookingId), eq(merchants.ownerUserId, input.userId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw notFound("That booking does not exist.");

  const current = row.booking.status as BookingStatus;
  if (!canTransition(current, input.status)) {
    throw badRequest(`A ${current} booking cannot become ${input.status}.`);
  }

  await db
    .update(bookings)
    .set({ status: input.status, updatedAt: new Date() })
    .where(eq(bookings.id, input.bookingId));

  // The buyer hears about a decision by email — never SMS, and only when they
  // gave an address. Silence here is not a failure: the vendor can still ring.
  if (row.booking.buyerEmail && (input.status === "confirmed" || input.status === "declined")) {
    const when = row.booking.startsAt.toISOString().replace("T", " ").slice(0, 16) + " UTC";
    await sendDirectEmail(env, {
      to: row.booking.buyerEmail,
      subject:
        input.status === "confirmed"
          ? `${row.storeTitle} confirmed your booking`
          : `${row.storeTitle} cannot make that time`,
      text:
        input.status === "confirmed"
          ? [
              `Your slot is confirmed for ${when}.`,
              "",
              `Service: ${row.booking.productId ? "as requested" : "see the shop"}`,
              `Shop: ${input.origin}/store/${row.storeSlug}`,
              "",
              "Pay the seller directly, on the terms on their page. Bizz never takes payment.",
            ].join("\n")
          : [
              `The seller cannot make ${when}.`,
              "",
              `You can ask for another time on their page: ${input.origin}/store/${row.storeSlug}`,
            ].join("\n"),
    });
  }

  return { status: input.status };
}

/** How many requests are waiting, for the dashboard badge. */
export async function pendingBookingCount(db: Database, userId: string): Promise<number> {
  const rows = await listBookingsForVendor(db, userId, { statuses: ["requested"], limit: 300 });
  return rows.length;
}

export const BOOKING_LABELS: Record<BookingStatus, string> = {
  requested: "Waiting for you",
  confirmed: "Confirmed",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Done",
};
