import { sql } from "drizzle-orm";
import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { deployedRevision } from "~/lib/build-info";
import { auditConfig, hasCriticalIssue } from "~/lib/config";

/** Can we reach D1 at all? A thrown binding error must not become a 500 here. */
async function probeDatabase(db: ReturnType<typeof getDb>): Promise<boolean> {
  try {
    const rows = await db.all<{ ok: number }>(sql`
      SELECT 1 AS ok FROM (SELECT id FROM products LIMIT 0)
      UNION ALL SELECT 1 AS ok FROM (SELECT id FROM stores LIMIT 0)
      UNION ALL SELECT 1 AS ok
    `);
    return rows[0]?.ok === 1;
  } catch {
    return false;
  }
}

/**
 * Liveness + configuration health for uptime checks and the pre-launch list.
 *
 * Deliberately thin on detail: which secrets are missing is not the public's
 * business, so this reports booleans and a status word. `GET /api/v1/admin/health`
 * returns the problems and the exact command to fix each one.
 *
 * A missing secret is `degraded`, not `down` — the storefront still serves and
 * buyers can still reach vendors, which is the distinction an on-call person
 * needs at 2am.
 */
export async function loader({ context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const isProduction = import.meta.env.MODE === "production";
  const issues = auditConfig(env, isProduction);

  const database = await probeDatabase(db);

  const missing = (key: string) => issues.some((issue) => issue.key === key);
  const r2Complete = (e: typeof env) =>
    Boolean(e.R2_ACCOUNT_ID && e.R2_ACCESS_KEY_ID && e.R2_SECRET_ACCESS_KEY && e.R2_BUCKET_NAME);
  const status = !database ? "down" : hasCriticalIssue(issues) ? "degraded" : "ok";

  const body = {
    status,
    mode: import.meta.env.MODE,
    // Which build is answering. Without it, "is the rollback still live?" took
    // a dashboard visit and a sitemap diff to answer.
    revision: deployedRevision(env),
    checks: {
      database,
      whatsappTracking: !missing("TOKEN_SIGNING_KEY"),
      emailDelivery: !missing("EMAIL_DELIVERY"),
      botProtection: !missing("TURNSTILE_*"),
      // Whether an uploaded photo will still be there tomorrow.
      //
      // Derived from the environment, not from the audit: the audit stays
      // silent when *no* R2 value is set (a local checkout legitimately uses
      // disk), so "no issue" must not be read as "storage is durable".
      //
      // On Cloudflare storage is a real R2 binding and needs none of them. The
      // Vercel stand-in has no multipart upload, which tells the two apart.
      mediaPersistent: r2Complete(env) || "createMultipartUpload" in env.MEDIA,
    },
  };

  return new Response(JSON.stringify(body), {
    status: database ? 200 : 503,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
