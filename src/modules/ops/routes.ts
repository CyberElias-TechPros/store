import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { auditConfig, hasCriticalIssue } from "~/lib/config";
import { hmacSha256Hex, timingSafeEqualHex } from "~/lib/crypto";
import { getDb, type Database } from "~/lib/db";
import { ApiError, fail, ok, unauthorized } from "~/lib/http";
import { requireAdmin, requireUserFromRequest } from "~/modules/auth/guards";
import { runDailyRollup, type RollupSummary } from "~/modules/analytics/rollup";
import { drainAllOutboxes } from "~/modules/channels/outbox";
import { runAfkitDropshippingSync } from "~/modules/dropshipping/sync";
import { verifyCronToken } from "./sync-token";

/** Vercel calls this through the route below; the Node server (`server/node.ts`) directly. */
export async function runDailyJob(db: Database): Promise<RollupSummary> {
  const summary = await runDailyRollup(db);
  console.info(JSON.stringify({ event: "daily_rollup", ...summary }));
  // The server-sent channel outbox drains on the same daily cadence as the
  // rollup. A failed pass leaves its rows pending and the next day's job
  // continues them; the recoverable-age guard requeues a crashed `sending`.
  try {
    const drained = await drainAllOutboxes(db);
    console.info(JSON.stringify({ event: "outbox_drain", ...drained[0] }));
  } catch (err) {
    console.error("[outbox] drain failed:", err);
  }
  return summary;
}

/**
 * Admin-only operational health, plus the cron-callable jobs.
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

  // Vercel sends this header when CRON_SECRET is configured. User sessions
  // cannot call this endpoint; operators retain the separate admin POST.
  .get("/cron/daily-rollup", async (c) => {
    const secret = c.env.CRON_SECRET;
    const presented = c.req.header("authorization")?.match(/^Bearer ([^\s]{1,512})$/i)?.[1];
    if (!secret || !presented) throw unauthorized("A valid cron token is required.");
    const domain = "bizz:cron:daily-rollup";
    const [actual, expected] = await Promise.all([
      hmacSha256Hex(presented, domain),
      hmacSha256Hex(secret, domain),
    ]);
    if (!timingSafeEqualHex(actual, expected))
      throw unauthorized("A valid cron token is required.");
    const summary = await runDailyJob(getDb(c.env));
    c.header("Cache-Control", "no-store");
    return c.json(ok(summary));
  })

  /**
   * The 12-hour dropshipping sync, callable from GitHub Actions.
   *
   * Authentication is a signed day-window token derived from `TOKEN_SIGNING_KEY`
   * (see ./sync-token.ts) rather than a stored GitHub secret: Vercel already
   * holds the signing key *and* the Turso credentials, so the deployment is the
   * only place that needs either. A workflow that knows the signing key asks the
   * deployment to do the work, and the database token never leaves Vercel — which
   * is what makes the $0 GitHub Actions cron possible without pasting production
   * database credentials into repository settings.
   *
   * Admin sessions are accepted too, so the same job can be re-run by hand from
   * an authenticated request after an outage.
   */
  .post("/cron/dropship-sync", async (c) => {
    const env = c.env;
    const presented = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
    const db = getDb(env);

    // An operator with a session is stronger proof than a day token, so try it
    // first and fall back to the token rather than the other way round.
    let triggeredBy: string;
    try {
      const user = requireAdmin(await requireUserFromRequest(db, c.req.raw));
      triggeredBy = `admin:${user.id}`;
    } catch {
      const matchedDay = await verifyCronToken(env.TOKEN_SIGNING_KEY, presented);
      if (!matchedDay) throw unauthorized("A valid cron token is required.");
      triggeredBy = `cron:${matchedDay}`;
    }

    const result = await runAfkitDropshippingSync(db);
    return c.json(ok({ ...result, triggeredBy }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 401);
    console.error("Ops API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
