/**
 * Runtime configuration audit (pure — unit tested).
 *
 * A Workers app has no boot sequence to fail loudly in, so a missing secret
 * normally surfaces as a broken request at the worst possible moment. This
 * turns "which secrets are set?" into one question that `/healthz`, the admin
 * console and the pre-launch checklist can all ask.
 */

export type ConfigIssue = {
  key: string;
  /** `critical` means a core journey is broken or silently degraded. */
  severity: "critical" | "warning";
  problem: string;
  fix: string;
};

export type ConfigEnv = {
  TOKEN_SIGNING_KEY?: string;
  GMAIL_SMTP_USER?: string;
  GMAIL_SMTP_PASS?: string;
  GMAIL_SMTP_FROM?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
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

  // Naming the individual missing vars matters: "SMTP is broken" sends someone
  // hunting through three secrets, "GMAIL_SMTP_PASS is not set" does not.
  const smtpMissing = (["GMAIL_SMTP_USER", "GMAIL_SMTP_PASS", "GMAIL_SMTP_FROM"] as const).filter(
    (name) => !env[name],
  );
  if (smtpMissing.length > 0) {
    issues.push({
      key: "GMAIL_SMTP_*",
      severity: severity("critical"),
      problem: isProduction
        ? `${smtpMissing.join(", ")} not set — magic links cannot be emailed, so no vendor can sign in.`
        : `${smtpMissing.join(", ")} not set — magic links are printed to the console instead of emailed.`,
      fix: "wrangler secret put GMAIL_SMTP_USER   # and GMAIL_SMTP_PASS, GMAIL_SMTP_FROM",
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
