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
  /**
   * Second email provider. Sign-in is email-only, so one provider is a single
   * point of failure for the whole product; when set, a failed Resend send is
   * retried through Brevo. Free tier 300/day vs Resend's 100.
   */
  BREVO_API_KEY?: string;
  EMAIL_FROM?: string;
  RESEND_FROM?: string;
  BREVO_FROM?: string;
  PAYSTACK_SECRET_KEY?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  R2_PUBLIC_URL?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /**
   * Public Firebase *Web* app config (not the Android one in
   * `google-services.json`). Public by design — the API key ships inside every
   * web bundle — so these are vars, not secrets. Without all three of api key,
   * project id and app id, `firebaseWebConfig()` returns null and every
   * Firebase-backed screen degrades rather than throwing.
   */
  /**
   * FCM push credentials. The service-account key signs the OAuth JWT that is
   * exchanged for a Firebase messaging bearer; pushes are skipped when it is
   * absent, so a WhatsApp redirect never depends on them.
   */
  FIREBASE_ADMIN_PRIVATE_KEY?: string;
  FIREBASE_ADMIN_CLIENT_EMAIL?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  FIREBASE_WEB_PROJECT_ID?: string;
  FIREBASE_WEB_APP_ID?: string;
  FIREBASE_WEB_AUTH_DOMAIN?: string;
  /** Pre-rename aliases, still read. See `app/lib/firebase-client.ts`. */
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  /** Overrides the public contact address printed on the policy pages. */
  SUPPORT_EMAIL?: string;
  /**
   * Dev-only: this email is promoted to admin on first sign-in so the
   * moderation console can be reached without editing the database by hand.
   * Ignored entirely in production. See `bootstrapAdminEmail`.
   */
  ADMIN_EMAIL?: string;
  /**
   * The Turso/libSQL database URL (`libsql://…`) that holds production data, on
   * Vercel and on the production Worker. When unset, Vercel falls back to a
   * per-instance preview database in `/tmp` and a Worker uses its D1 binding.
   * See docs/runbook.md, server/shims/d1-libsql.ts and workers/turso.ts.
   */
  TURSO_DATABASE_URL?: string;
  /** Turso auth token paired with `TURSO_DATABASE_URL`. */
  TURSO_AUTH_TOKEN?: string;
  /** Vercel production cron authentication; not sent to browsers. */
  CRON_SECRET?: string;
  /** The commit the production Worker was built from; reported by `/healthz`. */
  RELEASE_SHA?: string;
  // --- Remote config (`/api/v1/mobile/config`) -------------------------
  // All optional. With none set the app uses the copy baked into its
  // strings.xml and the force-update gate stays disabled (0). These are plain
  // vars, not secrets — the document is public and carries no user data.

  /** Releases below this versionCode are told to update. 0/unset disables the gate. */
  MIN_APP_VERSION_CODE?: string;
  /** A banner across the app. Text is required; the rest is optional. */
  APP_ANNOUNCEMENT_TEXT?: string;
  /** Stable id so "dismissed" survives a copy edit. Change it to re-show the banner. */
  APP_ANNOUNCEMENT_ID?: string;
  APP_ANNOUNCEMENT_ACTION_LABEL?: string;
  /** One of: points, search, saved, account, open-store:<slug>. Anything else is dropped. */
  APP_ANNOUNCEMENT_ACTION_ROUTE?: string;
  /** Where "update" sends the user. Galaxy Store link. */
  APP_STORE_URL?: string;

  // --- Partner-gated blocks (`sms_alerts` and the referral flags) -----------
  // Every one of these is optional, and every one gates a surface that renders
  // NOTHING unless it is fully configured. A partner name with no URL is a
  // claim without a destination; a URL with no name is a link to an unnamed
  // third party. Both are worse than an absent block, and AGENTS.md §4 forbids
  // publishing a claim the platform cannot back.
  //
  // The switches themselves live in the `feature_flags` table and are toggled
  // by an admin at /dashboard/system — an env var is a deploy, and a partner
  // signed on a Thursday should be visible that afternoon.

  /** Termii bulk-SMS credentials. Both required before an SMS is attempted. */
  TERMII_API_KEY?: string;
  /** The registered sender ID, e.g. "BIZZ". */
  TERMII_SENDER_ID?: string;

  /** Escrow partner: name, https destination, and the one-line description. */
  ESCROW_PARTNER?: string;
  ESCROW_URL?: string;
  ESCROW_BLURB?: string;

  /** Vehicle inspection partner (Cars45 or similar). */
  INSPECTION_PARTNER?: string;
  INSPECTION_URL?: string;
  INSPECTION_BLURB?: string;

  /** Vehicle finance partner, plus the estimate the block shows. */
  FINANCE_PARTNER?: string;
  FINANCE_URL?: string;
  FINANCE_BLURB?: string;
  /** Annual rate for the estimate, as a percentage string. Default 24. */
  FINANCE_RATE_PERCENT?: string;
  /** Term for the estimate, in months. Default 24. */
  FINANCE_MONTHS?: string;
  /** Deposit for the estimate, as a percentage. Default 20. */
  FINANCE_DEPOSIT_PERCENT?: string;
}

/** Build-time constant from `vite.config.ts`. */
declare const __ON_VERCEL__: boolean;
