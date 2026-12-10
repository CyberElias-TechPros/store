import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { checkIpLimit } from "~/modules/security/rate-limit";
import {
  BOOKING_LABELS,
  BOOKING_STATUSES,
  getBookingByToken,
  listBookingsForVendor,
  requestBooking,
  setBookingStatus,
  type BookingStatus,
} from "./service";

/**
 * Bookings for service listings.
 *
 * Creating one is public — the buyer is on a product page, not signed in — and
 * is rate-limited per IP because it sends email. Everything else is the
 * vendor's, resolved from the session.
 */
export const bookingRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .post("/bookings", async (c) => {
    const limit = checkIpLimit("bookingPerIp", c.req.raw);
    if (!limit.ok) {
      return c.json(fail("RATE_LIMITED", "Too many booking attempts. Try again later."), 429, {
        "Retry-After": String(limit.retryAfter),
      });
    }
    const db = getDb(c.env);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.json(fail("VALIDATION_ERROR", "Send a JSON body."), 400);

    const created = await requestBooking(
      db,
      c.env,
      {
        productSlug: typeof body.productSlug === "string" ? body.productSlug : "",
        buyerName: typeof body.buyerName === "string" ? body.buyerName : "",
        buyerPhone: typeof body.buyerPhone === "string" ? body.buyerPhone : "",
        buyerEmail: typeof body.buyerEmail === "string" ? body.buyerEmail : null,
        startsAt:
          typeof body.startsAt === "string" || typeof body.startsAt === "number"
            ? body.startsAt
            : "",
        note: typeof body.note === "string" ? body.note : null,
      },
      { origin: new URL(c.req.url).origin },
    );

    return c.json(ok({ ...created, url: `/booking/${created.token}` }));
  })

  .get("/bookings/:token", async (c) => {
    const db = getDb(c.env);
    const booking = await getBookingByToken(db, c.req.param("token"));
    if (!booking) return c.json(fail("NOT_FOUND", "That booking does not exist."), 404);
    // The token is the credential; the vendor's internal id is not needed here.
    return c.json(ok(booking));
  })

  .get("/bookings", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const status = c.req.query("status");
    const statuses = (BOOKING_STATUSES as readonly string[]).includes(status ?? "")
      ? [status as BookingStatus]
      : undefined;
    const items = await listBookingsForVendor(db, user.id, { statuses });
    return c.json(ok({ items, labels: BOOKING_LABELS }));
  })

  .post("/bookings/:id/status", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as { status?: unknown } | null;
    const status = body?.status;
    if (typeof status !== "string" || !(BOOKING_STATUSES as readonly string[]).includes(status)) {
      return c.json(fail("VALIDATION_ERROR", "Unknown booking status."), 400);
    }
    const result = await setBookingStatus(db, c.env, {
      userId: user.id,
      bookingId: c.req.param("id"),
      status: status as BookingStatus,
      origin: new URL(c.req.url).origin,
    });
    return c.json(ok(result));
  });
