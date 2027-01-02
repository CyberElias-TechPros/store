import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { saveEnquiryBuyerContact } from "~/modules/enquiries/contact";
import {
  assertOutcome,
  diffSummary,
  dueFollowUps,
  inboxStats,
  listCustomers,
  OUTCOME_LABELS,
  platformBenchmark,
  recordEnquiryOutcome,
  setCustomerTags,
} from "./service";

/**
 * The seller inbox.
 *
 * Recording an outcome is the one write that makes the whole expansion work, so
 * its validation lives in the service (ownership by join, closed vocabulary,
 * response time stamped once) and this router only parses a body.
 */
export const inboxRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  /** What happened on one enquiry. */
  .post("/inbox/enquiries/:id/outcome", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body)
      return c.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: "Send a JSON body." } },
        400,
      );

    const outcome = assertOutcome(body.outcome);
    const amount =
      body.amountMinor === undefined || body.amountMinor === null ? null : Number(body.amountMinor);
    const customer =
      body.customer && typeof body.customer === "object"
        ? (body.customer as Record<string, unknown>)
        : null;

    const result = await recordEnquiryOutcome(db, {
      userId: user.id,
      enquiryId: c.req.param("id"),
      outcome,
      note: typeof body.note === "string" ? body.note : null,
      amountMinor: Number.isFinite(amount ?? NaN) ? amount : null,
      customer: customer
        ? {
            name: typeof customer.name === "string" ? customer.name : null,
            phone: typeof customer.phone === "string" ? customer.phone : null,
            tags: Array.isArray(customer.tags)
              ? customer.tags.filter((tag): tag is string => typeof tag === "string")
              : [],
          }
        : null,
    });
    return c.json(ok(result));
  })

  /** Save the buyer's number on an existing enquiry, even with no outcome yet. */
  .post("/inbox/enquiries/:id/contact", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body)
      return c.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: "Send a JSON body." } },
        400,
      );
    const result = await saveEnquiryBuyerContact(db, {
      userId: user.id,
      enquiryId: c.req.param("id"),
      name: body.name,
      phone: body.phone,
      note: body.note,
    });
    if (!result.saved)
      return c.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Enter a valid phone number or name for this enquiry.",
          },
        },
        400,
      );
    c.header("Cache-Control", "no-store");
    return c.json(ok(result));
  })

  /** Header numbers: median reply time, win rate, recorded amounts. */
  .get("/inbox/stats", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const days = Number.parseInt(c.req.query("days") ?? "30", 10);
    const [stats, benchmark] = await Promise.all([
      inboxStats(db, user.id, { days: Number.isFinite(days) ? days : 30 }),
      platformBenchmark(db, { days: Number.isFinite(days) ? days : 30 }),
    ]);
    return c.json(ok({ ...stats, benchmark, labels: OUTCOME_LABELS }));
  })

  /** Should I record anything? The nudge list. */
  .get("/inbox/follow-ups", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    return c.json(ok({ items: await dueFollowUps(db, user.id) }));
  })

  .get("/inbox/customers", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    return c.json(ok({ items: await listCustomers(db, user.id) }));
  })

  .put("/inbox/customers/:id/tags", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as { tags?: unknown } | null;
    const tags = Array.isArray(body?.tags)
      ? body.tags.filter((tag): tag is string => typeof tag === "string")
      : [];
    const customer = await setCustomerTags(db, user.id, c.req.param("id"), tags);
    return c.json(ok(customer));
  })
  // A tiny endpoint for the overview's benchmark card.
  .get("/inbox/compare", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const [mine, everyone] = await Promise.all([inboxStats(db, user.id), platformBenchmark(db)]);
    return c.json(ok(diffSummary(mine, everyone)));
  });
