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
}
