import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { fail, ok } from "~/lib/http";
import { requireAdmin, requireUserFromRequest } from "~/modules/auth/guards";
import {
  decideVerification,
  getPublishedTrustBySlug,
  listVerificationQueue,
  requestVerification,
} from "./service";

/**
 * The Trust Passport API.
 *
 * Public reads are limited to a *published* store's evidence, and never include
 * the owner's address or the reviewer's note. The queue and the decision are
 * admin-only, gated by `requireAdmin` — which answers 404, not 403, so a vendor
 * probing for the console learns nothing.
 */
export const trustRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/trust/:slug", async (c) => {
    const db = getDb(c.env);
    const trust = await getPublishedTrustBySlug(db, c.req.param("slug"));
    if (!trust) return c.json(fail("NOT_FOUND", "No such shop."), 404);
    return c.json(ok(trust));
  })

  /** A vendor asks to be checked. */
  .post("/trust/verify", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as {
      storeId?: unknown;
      cacNumber?: unknown;
      note?: unknown;
    } | null;
    const storeId = typeof body?.storeId === "string" ? body.storeId : "";
    if (!storeId) return c.json(fail("VALIDATION_ERROR", "A storeId is required."), 400);
    const result = await requestVerification(db, user.id, {
      storeId,
      cacNumber: typeof body?.cacNumber === "string" ? body.cacNumber : null,
      note: typeof body?.note === "string" ? body.note : null,
    });
    return c.json(ok(result));
  })

  // ── Admin ─────────────────────────────────────────────────────────────────
  .get("/admin/trust/queue", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    requireAdmin(user);
    return c.json(ok({ items: await listVerificationQueue(db) }));
  })

  .post("/admin/trust/:storeId/decide", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    requireAdmin(user);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const decision = body?.decision;
    if (decision !== "verified" && decision !== "rejected") {
      return c.json(fail("VALIDATION_ERROR", "Decision must be verified or rejected."), 400);
    }
    const result = await decideVerification(db, {
      adminUserId: user.id,
      storeId: c.req.param("storeId"),
      decision,
      method:
        body?.method === "provider" || body?.method === "document" || body?.method === "manual"
          ? body.method
          : "manual",
      reference: typeof body?.reference === "string" ? body.reference : null,
      cacNumber: typeof body?.cacNumber === "string" ? body.cacNumber : null,
    });
    return c.json(ok(result));
  });
