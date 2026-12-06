import { describe, expect, it, vi, afterEach } from "vitest";
import {
  auditConfig,
  bootstrapAdminEmail,
  hasCriticalIssue,
  MIN_SIGNING_KEY_LENGTH,
} from "~/lib/config";
import { mintTrackedLink } from "~/modules/enquiries/token";
import {
  isReportReason,
  isReportStatus,
  REASON_LABELS,
  REPORT_REASONS,
  REPORT_STATUSES,
  toEpochMs,
} from "~/modules/moderation/service";

/**
 * The failure mode these tests exist for: a missing secret used to take the
 * whole product page down with a 500 in production MODE. Config problems must be
 * *reported*, never *thrown into a buyer's request path*.
 */
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("auditConfig", () => {
  it("is silent when everything a production deploy needs is present", () => {
    const env = {
      TOKEN_SIGNING_KEY: "x".repeat(MIN_SIGNING_KEY_LENGTH),
      GMAIL_SMTP_USER: "a@b.c",
      GMAIL_SMTP_PASS: "app-password",
      GMAIL_SMTP_FROM: "a@b.c",
      TURNSTILE_SITE_KEY: "site",
      TURNSTILE_SECRET_KEY: "secret",
      SUPPORT_EMAIL: "support@real-domain.ng",
    };
    expect(auditConfig(env, true)).toEqual([]);
  });

  it("warns while the policy pages still publish a placeholder contact address", () => {
    // A privacy policy that points at an inbox nobody reads is a defect in the
    // published page, so it is reported rather than shipped silently.
    const issues = auditConfig({ SUPPORT_EMAIL: "hello@store.test" }, true);
    const contact = issues.find((i) => i.key === "SUPPORT_EMAIL");
    expect(contact?.severity).toBe("warning");
    expect(contact?.problem).toContain("cannot receive mail");
    // ...and a real address clears that one issue (the missing secrets still
    // report, which is the point of auditing them individually).
    expect(
      auditConfig({ SUPPORT_EMAIL: "support@real-domain.ng" }, true).some(
        (i) => i.key === "SUPPORT_EMAIL",
      ),
    ).toBe(false);
  });

  it("calls a missing signing key critical in production, with the exact fix", () => {
    const issues = auditConfig({}, true);
    const key = issues.find((i) => i.key === "TOKEN_SIGNING_KEY");
    expect(key?.severity).toBe("critical");
    expect(key?.fix).toContain("wrangler secret put TOKEN_SIGNING_KEY");
    expect(hasCriticalIssue(issues)).toBe(true);
  });

  it("downgrades everything to a warning outside production", () => {
    // Dev has a documented fallback key, so a missing secret is not an outage.
    const issues = auditConfig({}, false);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((i) => i.severity === "warning")).toBe(true);
    expect(hasCriticalIssue(issues)).toBe(false);
  });

  it("rejects a signing key too short to be a secret", () => {
    const issues = auditConfig({ TOKEN_SIGNING_KEY: "short" }, true);
    const key = issues.find((i) => i.key === "TOKEN_SIGNING_KEY");
    expect(key?.severity).toBe("critical");
    expect(key?.problem).toContain("16");
  });

  it("treats a partial SMTP config as one problem naming what is missing", () => {
    const issues = auditConfig({ GMAIL_SMTP_USER: "a@b.c" }, true);
    const smtp = issues.find((i) => i.key === "GMAIL_SMTP_*");
    expect(smtp?.problem).toContain("GMAIL_SMTP_PASS");
    expect(smtp?.problem).toContain("GMAIL_SMTP_FROM");
    expect(smtp?.problem).not.toContain("GMAIL_SMTP_USER");
  });

  it("does not ask for Turnstile, because sign-in no longer uses it", () => {
    // Sign-in is email-only now; the CAPTCHA was removed from both the form and
    // the API (see app/routes/login.tsx and the mobile twin). A config audit
    // that still demanded the keys would send someone to create a Cloudflare
    // widget that nothing reads.
    const issues = auditConfig({}, true);
    expect(issues.find((i) => i.key === "TURNSTILE_*")).toBeUndefined();
  });
});

describe("mintTrackedLink", () => {
  const env = { TOKEN_SIGNING_KEY: "a-key-that-is-long-enough" };

  it("mints a verifiable tracked link when the key is present", async () => {
    vi.stubEnv("MODE", "production");
    const link = await mintTrackedLink(env, {
      productId: "01900000-0000-7000-8000-000000000000",
      nonce: "abc123",
    });
    expect(link.tracked).toBe(true);
    if (link.tracked) {
      expect(link.href).toMatch(/^\/go\/whatsapp\/[^.]+\.abc123\.[0-9a-f]{32}$/);
    }
  });

  it("degrades to an untracked result instead of throwing when the key is missing", async () => {
    // The fallback dev key only applies outside production, so this is the case
    // that 500ed every product page before mintTrackedLink existed.
    vi.stubEnv("MODE", "production");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const link = await mintTrackedLink(
      {},
      {
        productId: "01900000-0000-7000-8000-000000000000",
        nonce: "abc123",
      },
    );
    expect(link.tracked).toBe(false);
    if (!link.tracked) expect(link.reason).toContain("TOKEN_SIGNING_KEY");
    expect(errorSpy).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });
});

describe("bootstrapAdminEmail", () => {
  it("returns the configured address outside production", () => {
    vi.stubEnv("MODE", "development");
    expect(bootstrapAdminEmail({ ADMIN_EMAIL: " Admin@Example.Test " })).toBe("admin@example.test");
  });

  it("refuses to mint an admin in production, whatever the var says", () => {
    vi.stubEnv("MODE", "production");
    expect(bootstrapAdminEmail({ ADMIN_EMAIL: "admin@example.test" })).toBeNull();
  });

  it("ignores junk values", () => {
    vi.stubEnv("MODE", "development");
    expect(bootstrapAdminEmail({})).toBeNull();
    expect(bootstrapAdminEmail({ ADMIN_EMAIL: "not-an-email" })).toBeNull();
  });
});

describe("report vocabulary", () => {
  it("accepts only known reasons and statuses", () => {
    expect(isReportReason("counterfeit")).toBe(true);
    expect(isReportReason("'; DROP TABLE reports; --")).toBe(false);
    expect(isReportReason(null)).toBe(false);
    expect(isReportStatus("dismissed")).toBe(true);
    expect(isReportStatus("closed")).toBe(false);
  });

  it("has a human label for every reason a buyer can pick", () => {
    expect(REPORT_REASONS.every((r) => REASON_LABELS[r].length > 0)).toBe(true);
    expect(Object.keys(REASON_LABELS)).toHaveLength(REPORT_REASONS.length);
    expect(REPORT_STATUSES).toEqual(["open", "resolved", "dismissed"]);
  });
});

describe("toEpochMs", () => {
  it("normalises the three shapes a timestamp can arrive in", () => {
    expect(toEpochMs(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(toEpochMs(new Date(1_700_000_000_000))).toBe(1_700_000_000_000);
    expect(toEpochMs("1700000000000")).toBe(1_700_000_000_000);
    expect(toEpochMs(null)).toBeNull();
    expect(toEpochMs("nope")).toBeNull();
  });
});
