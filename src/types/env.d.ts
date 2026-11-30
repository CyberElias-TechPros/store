/**
 * Runtime secrets/vars beyond wrangler.toml bindings (merged into Env).
 * Set via `wrangler secret put NAME` (production) or `.dev.vars` (local).
 */
interface Env {
  GMAIL_SMTP_USER?: string;
  GMAIL_SMTP_PASS?: string;
  GMAIL_SMTP_FROM?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}
