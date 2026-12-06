import { describe, expect, it } from "vitest";
import { auditConfig } from "~/lib/config";

/**
 * `/healthz` reported `emailDelivery: false` on a deployment sending mail
 * perfectly well, because the audit only knew about Gmail SMTP. These pin the
 * rule that matters: sign-in needs *one* working route, and the audit must stay
 * quiet when one exists.
 */
const BASE = { TOKEN_SIGNING_KEY: "x".repeat(32) };

const emailIssues = (env: Record<string, string | undefined>) =>
  auditConfig({ ...BASE, ...env }, true).filter((i) => i.key === "GMAIL_SMTP_*");

describe("email delivery audit", () => {
  it("is silent when Resend is configured, even with no Gmail", () => {
    expect(emailIssues({ RESEND_API_KEY: "re_123" })).toHaveLength(0);
  });

  it("is silent when only Brevo is configured", () => {
    expect(emailIssues({ BREVO_API_KEY: "xkeysib-1" })).toHaveLength(0);
  });

  it("is silent when Resend is configured and Gmail is half-set", () => {
    // The exact shape production had: Resend + EMAIL_FROM, no Gmail at all.
    expect(emailIssues({ RESEND_API_KEY: "re_123", GMAIL_SMTP_USER: "me@x" })).toHaveLength(0);
  });

  it("is critical when nothing can deliver, naming what to set", () => {
    const [issue] = emailIssues({});
    expect(issue?.severity).toBe("critical");
    expect(issue?.fix).toContain("RESEND_API_KEY");
  });

  it("is critical when only a partial Gmail config exists", () => {
    const [issue] = emailIssues({ GMAIL_SMTP_USER: "u", GMAIL_SMTP_PASS: "p" });
    expect(issue?.problem).toContain("GMAIL_SMTP_FROM");
  });

  it("is silent when Gmail is fully configured on its own", () => {
    expect(
      emailIssues({ GMAIL_SMTP_USER: "u", GMAIL_SMTP_PASS: "p", GMAIL_SMTP_FROM: "f" }),
    ).toHaveLength(0);
  });
});
