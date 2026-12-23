/**
 * The Vercel preview's stand-in for the Cloudflare `env` bindings.
 *
 * On Cloudflare, `env` is injected by the runtime: secrets plus the `DB` (D1)
 * and `MEDIA` (R2) bindings declared in wrangler.toml. A Vercel function gets
 * `process.env` and nothing else, so this builds an object with the same shape
 * once per function instance:
 *
 * Non-production hosted builds only use disposable storage. Production needs
 * persistent Turso and never uses the filesystem for media. Apply required
 * production migrations separately.
 *
 * `TOKEN_SIGNING_KEY` is deliberately *not* defaulted: a per-instance random
 * key would sign links one instance cannot verify, which is worse than the
 * untracked fallback the app already handles.
 */

import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitUntil } from "@vercel/functions";
import { flushPurge } from "./public-cache";
import { openTursoDatabase } from "./shims/d1-libsql";
import { openPreviewDatabase } from "./shims/d1-sqlite";
import { runtimeSettings } from "./runtime-settings";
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
  const settings = runtimeSettings(process.env);
  const scoped = settings.scoped;
  return {
    CRON_SECRET: scoped("CRON_SECRET"),
    TOKEN_SIGNING_KEY: scoped("TOKEN_SIGNING_KEY"),
    GMAIL_SMTP_USER: scoped("GMAIL_SMTP_USER"),
    GMAIL_SMTP_PASS: scoped("GMAIL_SMTP_PASS"),
    GMAIL_SMTP_FROM: scoped("GMAIL_SMTP_FROM"),
    RESEND_API_KEY: scoped("RESEND_API_KEY"),
    BREVO_API_KEY: scoped("BREVO_API_KEY"),
    EMAIL_FROM: scoped("EMAIL_FROM"),
    RESEND_FROM: scoped("RESEND_FROM"),
    BREVO_FROM: scoped("BREVO_FROM"),
    PAYSTACK_SECRET_KEY: settings.paymentKey,
    LISTING_AI_ENDPOINT: scoped("LISTING_AI_ENDPOINT"),
    LISTING_AI_KEYLESS_OVH_MODEL: scoped("LISTING_AI_KEYLESS_OVH_MODEL"),
    LISTING_AI_KEYLESS_KILO: scoped("LISTING_AI_KEYLESS_KILO"),
    LISTING_AI_TEXT_MODEL: scoped("LISTING_AI_TEXT_MODEL"),
    LISTING_AI_VISION_MODEL: scoped("LISTING_AI_VISION_MODEL"),
    LISTING_AI_MODEL: scoped("LISTING_AI_MODEL"),
    LISTING_AI_KEY: scoped("LISTING_AI_KEY"),
    LISTING_VISUAL_SEARCH_KEY: scoped("LISTING_VISUAL_SEARCH_KEY"),
    R2_ACCOUNT_ID: settings.media.accountId,
    R2_ACCESS_KEY_ID: settings.media.accessKeyId,
    R2_SECRET_ACCESS_KEY: settings.media.secretAccessKey,
    R2_BUCKET_NAME: settings.media.bucketName,
    R2_PUBLIC_URL: settings.mediaPublicUrl,
    TURNSTILE_SITE_KEY: scoped("TURNSTILE_SITE_KEY"),
    TURNSTILE_SECRET_KEY: scoped("TURNSTILE_SECRET_KEY"),
    SUPPORT_EMAIL: secret("SUPPORT_EMAIL"),
    ADMIN_EMAIL: scoped("ADMIN_EMAIL"),
    // FCM push: the service-account credentials that sign the OAuth JWT for
    // `/api/v1/mobile/*` enquiry pushes. `FIREBASE_PROJECT_ID` is a wrangler
    // `[vars]` entry and is named below; these two are secrets.
    //
    // They were missing from this allowlist, which made push fail *silently* on
    // Vercel: `fetchOAuthBearer` throws when the key is absent, and the caller
    // fires the push with `.catch(() => {})` so a missing redirect never breaks
    // an enquiry. Correct behaviour for a push — but it means an operator who
    // set these in the Vercel dashboard saw no error and no notification, ever.
    FIREBASE_ADMIN_PRIVATE_KEY: scoped("FIREBASE_ADMIN_PRIVATE_KEY"),
    FIREBASE_ADMIN_CLIENT_EMAIL: scoped("FIREBASE_ADMIN_CLIENT_EMAIL"),
    FIREBASE_PROJECT_ID: scoped("FIREBASE_PROJECT_ID"),
    FIREBASE_PROJECT_ID_2: scoped("FIREBASE_PROJECT_ID_2"),
    // Public Firebase *Web* app config, read by `/login` (Google sign-in) and by
    // the reset/verify pages. Public by design — the API key ships in the bundle
    // — but they must be named here, because this object is an allowlist and a
    // Vercel variable that is not listed is invisible to the app.
    // Current names. Public client values — set them in the Vercel dashboard as
    // type "Plain Text" (visibility: config), not "Secret": Vercel refuses
    // `secret` on a `VITE_`-prefixed name, and these are shipped to the browser
    // regardless.
    FIREBASE_WEB_API_KEY: scoped("FIREBASE_WEB_API_KEY"),
    FIREBASE_WEB_PROJECT_ID: scoped("FIREBASE_WEB_PROJECT_ID"),
    FIREBASE_WEB_APP_ID: scoped("FIREBASE_WEB_APP_ID"),
    FIREBASE_WEB_AUTH_DOMAIN: scoped("FIREBASE_WEB_AUTH_DOMAIN"),
    // Pre-rename names, still honoured so an existing deployment keeps working.
    VITE_FIREBASE_API_KEY: scoped("VITE_FIREBASE_API_KEY"),
    VITE_FIREBASE_PROJECT_ID: scoped("VITE_FIREBASE_PROJECT_ID"),
    VITE_FIREBASE_APP_ID: scoped("VITE_FIREBASE_APP_ID"),
    VITE_FIREBASE_AUTH_DOMAIN: scoped("VITE_FIREBASE_AUTH_DOMAIN"),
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
    DB: settings.databaseUrl
      ? await openTursoDatabase(settings.databaseUrl, settings.databaseToken, {
          // Production verifies the migration ledger and refuses to serve when
          // it is behind; `DB_MIGRATE_ON_BOOT=1` is the one-release exception
          // that lets the deploy apply what it needs (docs/production-database.md).
          initialize: !settings.production || settings.migrateOnBoot,
        })
      : await openPreviewDatabase(join(root, "store.db")),
    MEDIA: openPreviewBucket(join(root, "media"), {
      r2: settings.mediaConfig,
      requirePersistent: settings.production,
    }),
  } as unknown as CloudflareEnvironment;
}

/**
 * The `ctx` the Worker receives.
 *
 * `waitUntil` is real: the search log, the vendor's enquiry notification and
 * the KingsChat outbox all run after the response, and Vercel freezes the
 * instance once a response is sent unless it is told there is more to do. This
 * used to only swallow rejections, so that work was finished by luck. Outside
 * Vercel `waitUntil` from the package is a no-op and the promise simply runs.
 */
export const previewContext: ExecutionContext = {
  waitUntil(promise: Promise<unknown>) {
    waitUntil(
      promise
        .catch((error) => console.error("deferred work failed", error))
        // Deferred work can write too, after the request's own flush has run.
        .then(() => flushPurge(waitUntil)),
    );
  },
  passThroughOnException() {},
} as unknown as ExecutionContext;
