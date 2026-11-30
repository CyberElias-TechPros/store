import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireAdmin, requireUserFromRequest } from "~/modules/auth/guards";
import { runDailyRollup } from "./rollup";

/**
 * Admin-only analytics operations.
 *
 * The nightly Cron in workers/app.ts is the normal trigger. This endpoint covers
 * the two things a Cron cannot: catching up after an outage, and verifying the
 * job locally, where the Cloudflare vite plugin does not dispatch cron events to
 * a default-export `scheduled` handler.
 */
export const analyticsRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .post("/rollup", async (c) => {
    const db = getDb(c.env);
    const user = requireAdmin(await requireUserFromRequest(db, c.req.raw));
    const summary = await runDailyRollup(db);
    return c.json(ok({ ...summary, requestedBy: user.id }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Analytics API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
