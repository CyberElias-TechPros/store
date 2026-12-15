import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireAdmin, requireUserFromRequest } from "~/modules/auth/guards";
import { searchZeroHeadline, searchZeroReport, SEARCH_LOG_RETENTION_DAYS } from "./search-log";

/**
 * `GET /api/v1/admin/search-zero?days=7` — what buyers typed and did not find.
 *
 * Admin-only, aggregate-only. The response never contains a row-level record and
 * the table has no user column, so this endpoint cannot leak a shopper even if it
 * is called in a loop; the worst it reveals is that "school bag" is popular.
 */
export const searchAnalyticsRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/search-zero", async (c) => {
    const db = getDb(c.env);
    const admin = requireAdmin(await requireUserFromRequest(db, c.req.raw));
    const days = Number(c.req.query("days") ?? 7);
    const report = await searchZeroReport(db, { days: Number.isFinite(days) ? days : 7 });
    return c.json(
      ok({
        requestedBy: admin.id,
        retentionDays: SEARCH_LOG_RETENTION_DAYS,
        privacy:
          "Aggregate only: terms, days and result counts. No user, session, IP or filter is stored.",
        headline: searchZeroHeadline(report),
        ...report,
      }),
    );
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Search analytics error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
