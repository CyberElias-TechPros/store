/**
 * Runtime secrets/vars beyond wrangler.toml bindings (merged into Env).
 * Set via `wrangler secret put NAME` (production) or `.dev.vars` (local).
 */
interface Env {
  /** Signs tracked WhatsApp deep links. Required in production. */
  TOKEN_SIGNING_KEY?: string;
  GMAIL_SMTP_USER?: string;
  GMAIL_SMTP_PASS?: string;
  GMAIL_SMTP_FROM?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  RESEND_FROM?: string;
  PAYSTACK_SECRET_KEY?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_URL?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Overrides the public contact address printed on the policy pages. */
  SUPPORT_EMAIL?: string;
  /**
   * Dev-only: this email is promoted to admin on first sign-in so the
   * moderation console can be reached without editing the database by hand.
   * Ignored entirely in production. See `bootstrapAdminEmail`.
   */
  ADMIN_EMAIL?: string;
  /**
   * Vercel-only (ignored on Cloudflare, where `DB` is the D1 binding): the
   * Turso/libSQL database URL (`libsql://…`) that makes the Vercel deployment
   * persistent. When unset, the server falls back to a per-instance preview
   * database in `/tmp`. See docs/runbook.md and server/shims/d1-libsql.ts.
   */
  TURSO_DATABASE_URL?: string;
  /** Turso auth token paired with `TURSO_DATABASE_URL`. */
  TURSO_AUTH_TOKEN?: string;
}
