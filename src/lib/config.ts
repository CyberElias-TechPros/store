/**
 * Runtime configuration audit (pure — unit tested).
 *
 * A Workers app has no boot sequence to fail loudly in, so a missing secret
 * normally surfaces as a broken request at the worst possible moment. This
 * turns "which secrets are set?" into one question that `/healthz`, the admin
 * console and the pre-launch checklist can all ask.
 */

import { isPlaceholderSupportEmail, SUPPORT_EMAIL as SUPPORT_EMAIL_DEFAULT } from "./brand";

export type ConfigIssue = {
  key: string;
  /** `critical` means a core journey is broken or silently degraded. */
  severity: "critical" | "warning";
  problem: string;
  fix: string;
};

export type ConfigEnv = {
  TOKEN_SIGNING_KEY?: string;
  /** Public contact address; falls back to the constant in `src/lib/brand.ts`. */
  SUPPORT_EMAIL?: string;
  GMAIL_SMTP_USER?: string;
  GMAIL_SMTP_PASS?: string;
  GMAIL_SMTP_FROM?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  EMAIL_FROM?: string;
  RESEND_FROM?: string;
  PAYSTACK_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
};

/** Minimum length for the deep-link signing key (see getSigningKey). */
export const MIN_SIGNING_KEY_LENGTH = 16;

export function auditConfig(env: ConfigEnv, isProduction: boolean): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  // Outside production every gap is a warning: dev has deliberate fallbacks
  // (console-logged magic links, a fixed signing key) so the app stays runnable.
  const severity = (prod: "critical" | "warning") => (isProduction ? prod : "warning");

  const key = env.TOKEN_SIGNING_KEY;
  if (!key) {
    issues.push({
      key: "TOKEN_SIGNING_KEY",
      severity: severity("critical"),
      problem:
        "WhatsApp deep links cannot be signed, so product pages fall back to untracked wa.me links. Buyers still reach vendors; click attribution is lost.",
      fix: "wrangler secret put TOKEN_SIGNING_KEY",
    });
  } else if (key.length < MIN_SIGNING_KEY_LENGTH) {
    issues.push({
      key: "TOKEN_SIGNING_KEY",
      severity: severity("critical"),
      problem: `TOKEN_SIGNING_KEY is ${key.length} characters; at least ${MIN_SIGNING_KEY_LENGTH} are required, so links are being served untracked.`,
      fix: "wrangler secret put TOKEN_SIGNING_KEY  # 32+ random characters",
    });
  }

  // Email can leave by four routes and the app only needs one of them:
  //
  //   RESEND_API_KEY   → Resend's HTTP API   (100/day free, verified domain)
  //   BREVO_API_KEY    → Brevo's HTTP API    (300/day free, the stand-in)
  //   GMAIL_SMTP_*     → Gmail SMTP over a Workers socket
  //   (none)           → console sender, development only
  //
  // This check used to look at `GMAIL_SMTP_*` alone, so a deployment sending
  // happily through Resend and Brevo — which is what production does — reported
  // `emailDelivery: false` on `/healthz` and told the operator to go and create
  // three Gmail secrets they did not need. A monitor that cries wolf is worse
  // than no monitor, because it teaches you to ignore the one that matters.
  //
  // So: report what is actually broken. `createEmailSender` prefers Resend,
  // falls back to Brevo, then to SMTP; if none of those is usable, magic links
  // genuinely cannot be delivered and sign-in is impossible.
  const httpEmail = Boolean(env.RESEND_API_KEY || env.BREVO_API_KEY);
  const smtpMissing = (["GMAIL_SMTP_USER", "GMAIL_SMTP_PASS", "GMAIL_SMTP_FROM"] as const).filter(
    (name) => !env[name],
  );
  // Only meaningful when no HTTP provider is configured: Gmail is the last
  // resort, and a half-set Gmail config in the presence of Resend is noise.
  if (!httpEmail && smtpMissing.length > 0) {
    issues.push({
      key: "GMAIL_SMTP_*",
      severity: severity("critical"),
      problem: isProduction
        ? `${smtpMissing.join(", ")} not set and no RESEND_API_KEY or BREVO_API_KEY configured — magic links cannot be emailed, so no vendor can sign in.`
        : `${smtpMissing.join(", ")} not set and no HTTP email provider configured — magic links are printed to the console instead of emailed.`,
      fix: "Set RESEND_API_KEY (preferred) or BREVO_API_KEY — that is all sign-in needs.",
    });
  }

  const turnstileMissing = (["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"] as const).filter(
    (name) => !env[name],
  );
  if (turnstileMissing.length > 0) {
    issues.push({
      key: "TURNSTILE_*",
      severity: severity("warning"),
      problem: `${turnstileMissing.join(", ")} not set — public forms accept automated submissions.`,
      fix: "wrangler secret put TURNSTILE_SECRET_KEY   # and TURNSTILE_SITE_KEY",
    });
  }

  // The policy pages print a contact address. If it is still the placeholder the
  // published privacy policy directs people to an inbox that does not exist — a
  // defect in the page rather than in the code, so warn rather than fail.
  const support = env.SUPPORT_EMAIL ?? SUPPORT_EMAIL_DEFAULT;
  if (isPlaceholderSupportEmail(support)) {
    issues.push({
      key: "SUPPORT_EMAIL",
      severity: "warning",
      problem: `The policy pages publish ${support}, which cannot receive mail, so data-subject requests and abuse appeals have nowhere to land.`,
      fix: 'wrangler vars put SUPPORT_EMAIL "you@yourdomain"   # or edit src/lib/brand.ts',
    });
  }

  // Object storage is what makes an uploaded photo outlive the server that
  // received it. On the Cloudflare Worker that is the bound R2 bucket; on the
  // Vercel preview it is these four values, and only these four — the shim
  // treats a partial set as "not configured" and writes to /tmp instead.
  //
  // That fallback is the dangerous part: it looks like success. The upload
  // returns, the page shows the photo, and it is gone by the next cold start.
  // So a partial set is reported as a fault in its own right, naming which
  // variable is missing rather than saying "R2 is misconfigured".
  const r2 = [
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET_NAME",
  ] as const;
  const r2Set = r2.filter((name) => env[name]);
  if (r2Set.length > 0 && r2Set.length < r2.length) {
    const absent = r2.filter((name) => !env[name]);
    issues.push({
      key: "R2_*",
      severity: severity("critical"),
      problem: `${absent.join(", ")} missing while ${r2Set.join(", ")} ${r2Set.length === 1 ? "is" : "are"} set — object storage is treated as unconfigured, so uploads go to local disk and disappear on the next restart.`,
      fix: "Set all four R2 values, or none of them.",
    });
  }

  return issues;
}

/** Is any core journey broken? Drives `/healthz` and the admin banner. */
export function hasCriticalIssue(issues: ConfigIssue[]): boolean {
  return issues.some((issue) => issue.severity === "critical");
}

/**
 * Dev-only admin bootstrap: the first sign-in of this email becomes an admin, so
 * the moderation console is reachable in local dev, in the e2e run and in CI
 * without anyone hand-editing the users table.
 *
 * In production this returns null **regardless of what the var says** — an env
 * var that can mint admins is a privilege-escalation path, and promoting a real
 * admin is a one-line SQL statement against a database you already control.
 */
export function bootstrapAdminEmail(env: { ADMIN_EMAIL?: string | null }): string | null {
  if (import.meta.env.MODE === "production") return null;
  const raw = typeof env.ADMIN_EMAIL === "string" ? env.ADMIN_EMAIL.trim().toLowerCase() : "";
  return raw.includes("@") ? raw : null;
}
