/**
 * The Vercel preview's stand-in for the Cloudflare `env` bindings.
 *
 * On Cloudflare, `env` is injected by the runtime: secrets plus the `DB` (D1)
 * and `MEDIA` (R2) bindings declared in wrangler.toml. A Vercel function gets
 * `process.env` and nothing else, so this builds an object with the same shape
 * once per function instance:
 *
 * - secrets come from the Vercel project's environment variables (none are set
 *   for a temporary deployment — the app degrades exactly as `/healthz`
 *   describes: untracked WhatsApp links, magic links in the function log);
 * - `DB` is Turso (libSQL) when `TURSO_DATABASE_URL` is set — the persistent
 *   production option, migrated and category-seeded on first use — and
 *   otherwise the `/tmp`-backed preview in `./shims/d1-sqlite.ts`, migrated
 *   and seeded on first use and discarded on the next cold start;
 * - `MEDIA` is the `/tmp`-backed preview bucket in `./shims/r2-fs.ts` (see the
 *   runbook: persistent media storage is the remaining Vercel-side gap).
 *
 * `TOKEN_SIGNING_KEY` is deliberately *not* defaulted: a per-instance random
 * key would sign links one instance cannot verify, which is worse than the
 * untracked fallback the app already handles.
 */

import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTursoDatabase } from "./shims/d1-libsql";
import { openPreviewDatabase } from "./shims/d1-sqlite";
import { openPreviewBucket } from "./shims/r2-fs";

let cached: Promise<CloudflareEnvironment> | undefined;

function secret(
  name: keyof CloudflareEnvironment | keyof import("~/modules/seo/listing-ai.server").ListingAiEnv,
): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}

export function previewEnv(): Promise<CloudflareEnvironment> {
  // Memoised as a promise, not a value: two first requests arriving together
  // must not both run the migrations.
  cached ??= open().catch((error) => {
    // A transient database/bootstrap error must not poison a warm function.
    cached = undefined;
    throw error;
  });
  return cached;
}

async function open(): Promise<CloudflareEnvironment> {
  const root = join(tmpdir(), "store-preview");
  const tursoUrl = secret("TURSO_DATABASE_URL");
  const tursoToken = secret("TURSO_AUTH_TOKEN");
  if (
    process.env.VERCEL_ENV === "production" &&
    (!tursoUrl?.startsWith("libsql://") || !tursoToken)
  ) {
    throw new Error("Persistent database configuration is required in production.");
  }
  return {
    CRON_SECRET: secret("CRON_SECRET"),
    TOKEN_SIGNING_KEY: secret("TOKEN_SIGNING_KEY"),
    GMAIL_SMTP_USER: secret("GMAIL_SMTP_USER"),
    GMAIL_SMTP_PASS: secret("GMAIL_SMTP_PASS"),
    GMAIL_SMTP_FROM: secret("GMAIL_SMTP_FROM"),
    RESEND_API_KEY: secret("RESEND_API_KEY"),
    BREVO_API_KEY: secret("BREVO_API_KEY"),
    EMAIL_FROM: secret("EMAIL_FROM"),
    RESEND_FROM: secret("RESEND_FROM"),
    BREVO_FROM: secret("BREVO_FROM"),
    PAYSTACK_SECRET_KEY: secret("PAYSTACK_SECRET_KEY"),
    LISTING_AI_ENDPOINT: secret("LISTING_AI_ENDPOINT"),
    LISTING_AI_KEYLESS_OVH_MODEL: secret("LISTING_AI_KEYLESS_OVH_MODEL"),
    LISTING_AI_KEYLESS_KILO: secret("LISTING_AI_KEYLESS_KILO"),
    LISTING_AI_TEXT_MODEL: secret("LISTING_AI_TEXT_MODEL"),
    LISTING_AI_VISION_MODEL: secret("LISTING_AI_VISION_MODEL"),
    LISTING_AI_MODEL: secret("LISTING_AI_MODEL"),
    LISTING_AI_KEY: secret("LISTING_AI_KEY"),
    LISTING_VISUAL_SEARCH_KEY: secret("LISTING_VISUAL_SEARCH_KEY"),
    R2_ACCOUNT_ID: secret("R2_ACCOUNT_ID"),
    R2_ACCESS_KEY_ID: secret("R2_ACCESS_KEY_ID"),
    R2_SECRET_ACCESS_KEY: secret("R2_SECRET_ACCESS_KEY"),
    R2_BUCKET_NAME: secret("R2_BUCKET_NAME"),
    R2_PUBLIC_URL: secret("R2_PUBLIC_URL"),
    TURNSTILE_SITE_KEY: secret("TURNSTILE_SITE_KEY"),
    TURNSTILE_SECRET_KEY: secret("TURNSTILE_SECRET_KEY"),
    SUPPORT_EMAIL: secret("SUPPORT_EMAIL"),
    ADMIN_EMAIL: secret("ADMIN_EMAIL"),
    // FCM push: the service-account credentials that sign the OAuth JWT for
    // `/api/v1/mobile/*` enquiry pushes. `FIREBASE_PROJECT_ID` is a wrangler
    // `[vars]` entry and is named below; these two are secrets.
    //
    // They were missing from this allowlist, which made push fail *silently* on
    // Vercel: `fetchOAuthBearer` throws when the key is absent, and the caller
    // fires the push with `.catch(() => {})` so a missing redirect never breaks
    // an enquiry. Correct behaviour for a push — but it means an operator who
    // set these in the Vercel dashboard saw no error and no notification, ever.
    FIREBASE_ADMIN_PRIVATE_KEY: secret("FIREBASE_ADMIN_PRIVATE_KEY"),
    FIREBASE_ADMIN_CLIENT_EMAIL: secret("FIREBASE_ADMIN_CLIENT_EMAIL"),
    FIREBASE_PROJECT_ID: secret("FIREBASE_PROJECT_ID"),
    // Public Firebase *Web* app config, read by `/login` (Google sign-in) and by
    // the reset/verify pages. Public by design — the API key ships in the bundle
    // — but they must be named here, because this object is an allowlist and a
    // Vercel variable that is not listed is invisible to the app.
    // Current names. Public client values — set them in the Vercel dashboard as
    // type "Plain Text" (visibility: config), not "Secret": Vercel refuses
    // `secret` on a `VITE_`-prefixed name, and these are shipped to the browser
    // regardless.
    FIREBASE_WEB_API_KEY: secret("FIREBASE_WEB_API_KEY"),
    FIREBASE_WEB_PROJECT_ID: secret("FIREBASE_WEB_PROJECT_ID"),
    FIREBASE_WEB_APP_ID: secret("FIREBASE_WEB_APP_ID"),
    FIREBASE_WEB_AUTH_DOMAIN: secret("FIREBASE_WEB_AUTH_DOMAIN"),
    // Pre-rename names, still honoured so an existing deployment keeps working.
    VITE_FIREBASE_API_KEY: secret("VITE_FIREBASE_API_KEY"),
    VITE_FIREBASE_PROJECT_ID: secret("VITE_FIREBASE_PROJECT_ID"),
    VITE_FIREBASE_APP_ID: secret("VITE_FIREBASE_APP_ID"),
    VITE_FIREBASE_AUTH_DOMAIN: secret("VITE_FIREBASE_AUTH_DOMAIN"),
    // Remote config (`/api/v1/mobile/config`). Without these the Vercel
    // deployment serves the built-in defaults: no announcement, gate off. They
    // are not secrets, but they must be listed here — this object is an
    // allowlist, so a var set in the Vercel dashboard is invisible to the app
    // until it is named in this file.
    MIN_APP_VERSION_CODE: secret("MIN_APP_VERSION_CODE"),
    APP_ANNOUNCEMENT_TEXT: secret("APP_ANNOUNCEMENT_TEXT"),
    APP_ANNOUNCEMENT_ID: secret("APP_ANNOUNCEMENT_ID"),
    APP_ANNOUNCEMENT_ACTION_LABEL: secret("APP_ANNOUNCEMENT_ACTION_LABEL"),
    APP_ANNOUNCEMENT_ACTION_ROUTE: secret("APP_ANNOUNCEMENT_ACTION_ROUTE"),
    APP_STORE_URL: secret("APP_STORE_URL"),
    // Turso when configured (persistent), else the per-instance preview file.
    DB: tursoUrl
      ? await openTursoDatabase(tursoUrl, tursoToken)
      : await openPreviewDatabase(join(root, "store.db")),
    MEDIA: openPreviewBucket(join(root, "media")),
  } as unknown as CloudflareEnvironment;
}

/**
 * The `ctx` the Worker receives. Nothing in the app calls `waitUntil` (the
 * analytics rollup is a cron), so this only needs to satisfy the type.
 */
export const previewContext: ExecutionContext = {
  waitUntil(promise: Promise<unknown>) {
    void promise.catch(() => {});
  },
  passThroughOnException() {},
} as unknown as ExecutionContext;
