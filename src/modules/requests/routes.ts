import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { checkIpLimit, checkLimit } from "~/modules/security/rate-limit";
import {
  announceRequest,
  closeRequest,
  createRequest,
  getRequestByToken,
  listOpenRequests,
  listRequestsForVendor,
  respondToRequest,
} from "./service";

/**
 * The request board API.
 *
 * Two audiences, one table:
 *   - **Buyers** post and read. Unauthenticated by design, rate-limited per IP.
 *   - **Vendors** answer and see what matches their metro. Authenticated, and
 *     the store is resolved from the session rather than from the body.
 *
 * A public read never returns `contactEmail`, which is the whole reason the
 * board is safe to index.
 */
export const requestRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/requests", async (c) => {
    const db = getDb(c.env);
    const cityId = Number.parseInt(c.req.query("city") ?? "", 10);
    const limit = Number.parseInt(c.req.query("limit") ?? "40", 10);
    const items = await listOpenRequests(db, {
      cityId: Number.isFinite(cityId) ? cityId : undefined,
      categoryId: c.req.query("category") || undefined,
      kind: c.req.query("kind") || undefined,
      limit: Number.isFinite(limit) ? limit : 40,
    });
    return c.json(ok({ items }));
  })

  .post("/requests", async (c) => {
    const limit = checkIpLimit("requestPostPerIp", c.req.raw);
    if (!limit.ok) {
      return c.json(
        fail("RATE_LIMITED", "Too many requests from this connection. Try again later."),
        429,
        {
          "Retry-After": String(limit.retryAfter),
        },
      );
    }
    const db = getDb(c.env);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.json(fail("VALIDATION_ERROR", "Send a JSON body."), 400);

    const created = await createRequest(
      db,
      {
        title: typeof body.title === "string" ? body.title : "",
        description: typeof body.description === "string" ? body.description : null,
        kind: typeof body.kind === "string" ? body.kind : null,
        categoryId: typeof body.categoryId === "string" ? body.categoryId : null,
        cityId: Number.isFinite(Number(body.cityId)) ? Number(body.cityId) : null,
        budgetMinor: Number.isFinite(Number(body.budgetMinor)) ? Number(body.budgetMinor) : null,
        currency: typeof body.currency === "string" ? body.currency : "NGN",
        buyerName: typeof body.buyerName === "string" ? body.buyerName : null,
        contactEmail: typeof body.contactEmail === "string" ? body.contactEmail : "",
        expiryDays: Number.isFinite(Number(body.expiryDays)) ? Number(body.expiryDays) : undefined,
      },
      { origin: new URL(c.req.url).origin },
    );

    // Tell nearby vendors, after answering the buyer. Best-effort: the request
    // exists whether or not anyone can be reached.
    await announceRequest(db, c.env, {
      id: created.id,
      token: created.token,
      title: typeof body.title === "string" ? body.title.slice(0, 140) : "A buyer request",
      cityId: Number.isFinite(Number(body.cityId)) ? Number(body.cityId) : null,
    });

    return c.json(
      ok({
        ...created,
        // The only moment the token is handed out with the posting. The person
        // should save the link; it is also emailed to them as a confirmation.
        manageUrl: `/requests/${created.token}`,
      }),
    );
  })

  .get("/requests/:token", async (c) => {
    const db = getDb(c.env);
    const detail = await getRequestByToken(db, c.req.param("token"));
    if (!detail) return c.json(fail("NOT_FOUND", "That request does not exist."), 404);
    return c.json(ok(detail));
  })

  .post("/requests/:token/respond", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const perUser = checkLimit("requestRespondPerUser", user.id);
    if (!perUser.ok) {
      return c.json(fail("RATE_LIMITED", "You have answered a lot of requests this hour."), 429, {
        "Retry-After": String(perUser.retryAfter),
      });
    }
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return c.json(fail("VALIDATION_ERROR", "Send a JSON body."), 400);

    const result = await respondToRequest(
      db,
      {
        userId: user.id,
        token: c.req.param("token"),
        message: typeof body.message === "string" ? body.message : "",
        priceMinor: Number.isFinite(Number(body.priceMinor)) ? Number(body.priceMinor) : null,
      },
      { env: c.env, origin: new URL(c.req.url).origin },
    );
    return c.json(ok(result));
  })

  /** What this vendor could answer, for the dashboard card. */
  .get("/requests/mine/matches", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    return c.json(ok({ items: await listRequestsForVendor(db, user.id) }));
  })

  /** The requester closes their own post. Authorised by the token + email. */
  .post("/requests/:token/close", async (c) => {
    const db = getDb(c.env);
    const body = (await c.req.json().catch(() => ({}))) as { email?: unknown };
    const closed = await closeRequest(db, c.req.param("token"), {
      email: typeof body.email === "string" ? body.email : undefined,
    });
    if (!closed) return c.json(fail("NOT_FOUND", "That request does not exist."), 404);
    return c.json(ok({ closed: true }));
  });
