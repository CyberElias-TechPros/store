/**
 * Why the app could not open its database, reduced to a word.
 *
 * `server/app.ts` converts a failed bootstrap into a 503 on every page, and
 * `/healthz` can only say `database: false`. On 2026-12-11 that cost half an
 * hour: the cause was two unapplied migrations, and the only place that fact
 * existed was the exception message inside the deployment's function logs.
 *
 * These are the four things that actually happen. They name no secret, no host
 * and no SQL: `/healthz` is public.
 */
export type BootstrapFailureReason =
  "migrations_pending" | "database_misconfigured" | "database_unreachable" | "unknown";

export function classifyBootstrapFailure(error: unknown): BootstrapFailureReason {
  const message = error instanceof Error ? error.message : String(error);
  // server/shims/d1-libsql.ts `verifyMigrations`
  if (/required database migrations before deploying/i.test(message)) return "migrations_pending";
  // server/runtime-settings.ts
  if (/persistent database configuration is required/i.test(message))
    return "database_misconfigured";
  if (/libsql|sqlite|econn|etimedout|timed out|fetch failed|network|socket|tls/i.test(message)) {
    return "database_unreachable";
  }
  return "unknown";
}
