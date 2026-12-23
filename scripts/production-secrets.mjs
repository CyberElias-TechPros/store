#!/usr/bin/env node
/**
 * Collect the production Worker's secrets from the environment, for
 * .github/workflows/production-worker.yml.
 *
 *   NAME=value ... node scripts/production-secrets.mjs <out.json>
 *
 * Exits 1 if the site cannot run without what is missing, and warns about each
 * feature that would be off. Never prints a value. `wrangler deploy
 * --secrets-file` adds to what the Worker already has, so a missing name here
 * leaves an earlier value in place.
 */
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** `anyOf` holds alternatives; a feature is off when none of them is complete. */
const FEATURES = [
  {
    off: "the site cannot read its data",
    required: true,
    anyOf: [["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"]],
  },
  {
    off: "chats are not counted and sellers are not alerted",
    required: true,
    anyOf: [["TOKEN_SIGNING_KEY"]],
  },
  {
    off: "nobody can sign in by email",
    anyOf: [["RESEND_API_KEY"], ["BREVO_API_KEY"], ["GMAIL_SMTP_USER", "GMAIL_SMTP_PASS"]],
  },
  {
    off: "Google sign-in and password reset are off",
    anyOf: [["FIREBASE_WEB_API_KEY", "FIREBASE_WEB_APP_ID"]],
  },
  {
    off: "the Android app gets no push alerts",
    anyOf: [["FIREBASE_ADMIN_PRIVATE_KEY", "FIREBASE_ADMIN_CLIENT_EMAIL"]],
  },
  { off: "forms have no bot check", anyOf: [["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"]] },
  { off: "points and plans cannot be paid for", anyOf: [["PAYSTACK_SECRET_KEY"]] },
];

/** Sent when present, with nothing to say when absent. */
const OPTIONAL = [
  "EMAIL_FROM",
  "RESEND_FROM",
  "BREVO_FROM",
  "GMAIL_SMTP_FROM",
  "SUPPORT_EMAIL",
  "CRON_SECRET",
  "FIREBASE_WEB_AUTH_DOMAIN",
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "LISTING_AI_ENDPOINT",
  "LISTING_AI_KEYLESS_OVH_MODEL",
  "LISTING_AI_KEYLESS_KILO",
  "LISTING_AI_TEXT_MODEL",
  "LISTING_AI_VISION_MODEL",
  "LISTING_AI_MODEL",
  "LISTING_AI_KEY",
  "LISTING_VISUAL_SEARCH_KEY",
  "APP_ANNOUNCEMENT_TEXT",
  "APP_ANNOUNCEMENT_ID",
  "APP_ANNOUNCEMENT_ACTION_LABEL",
  "APP_ANNOUNCEMENT_ACTION_ROUTE",
];

/** A name added here must be added to the workflow too; a test compares them. */
export const WORKER_SECRETS = [...FEATURES.flatMap((f) => f.anyOf.flat()), ...OPTIONAL];

export function pickSecrets(all) {
  const has = (name) => Boolean(all[name]?.trim());
  const secrets = Object.fromEntries(WORKER_SECRETS.filter(has).map((name) => [name, all[name]]));
  const errors = [];
  const warnings = [];
  for (const { off, required, anyOf } of FEATURES) {
    if (anyOf.some((names) => names.every(has))) continue;
    const wanted = anyOf.map((names) => names.join(" + ")).join(", or ");
    (required ? errors : warnings).push(`${wanted} not set: ${off}.`);
  }
  return { secrets, errors, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { secrets, errors, warnings } = pickSecrets(process.env);
  for (const message of warnings) console.log(`::warning::${message}`);
  for (const message of errors) console.log(`::error::${message}`);
  if (errors.length) process.exit(1);
  writeFileSync(process.argv[2], JSON.stringify(secrets), { mode: 0o600 });
  console.log(`Sending ${Object.keys(secrets).length}: ${Object.keys(secrets).join(", ")}`);
}
