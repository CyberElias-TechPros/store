import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { auditConfig, hasCriticalIssue } from "~/lib/config";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireAdmin, requireUserFromRequest } from "~/modules/auth/guards";

/**
 * Admin-only operational health.
 *
 * `/healthz` is public and deliberately vague — it reports booleans, because
 * which secret is missing is not the internet's business. This is the other half
 * of that decision: the administrator gets the actual problems *and the exact
 * command that fixes each one*, which is what makes a 2am `degraded` actionable
 * instead of merely worrying.
 *
 * It also answers "how much moderation work is waiting?", because the most common
 * operational task on a young marketplace is a report nobody has looked at yet.
 */
export const opsRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/health", async (c) => {
    const db = getDb(c.env);
    const user = requireAdmin(await requireUserFromRequest(db, c.req.raw));
    const isProduction = import.meta.env.MODE === "production";
    const issues = auditConfig(c.env, isProduction);

    // One round trip for the whole queue summary; these are small tables and the
    // numbers are what an admin needs before deciding what to open first.
    const rows = await db.all<{
      openReports: number;
      suspendedStores: number;
      hiddenProducts: number;
      publishedProducts: number;
      vendors: number;
    }>(sql`SELECT
        (SELECT COUNT(*) FROM reports WHERE status = 'open') AS openReports,
        (SELECT COUNT(*) FROM stores WHERE status = 'suspended') AS suspendedStores,
        (SELECT COUNT(*) FROM products WHERE status = 'hidden') AS hiddenProducts,
        (SELECT COUNT(*) FROM products WHERE status = 'published') AS publishedProducts,
        (SELECT COUNT(*) FROM users WHERE role = 'vendor') AS vendors`);
    const queue = rows[0];

    return c.json(
      ok({
        mode: import.meta.env.MODE,
        status: hasCriticalIssue(issues) ? "degraded" : "ok",
        issues,
        queue: queue ?? null,
        requestedBy: user.id,
      }),
    );
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 404);
    console.error("Ops API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
