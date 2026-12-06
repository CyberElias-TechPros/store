import { describe, expect, it } from "vitest";
import { auditConfig } from "~/lib/config";

/**
 * Object storage fails quietly, which is what makes it worth auditing.
 *
 * On the Worker, `env.MEDIA` is a real R2 binding and none of this applies. On
 * the Vercel preview the bucket shim talks to R2's S3 endpoint — but only when
 * all four values are present. With three of four set it treats storage as
 * unconfigured and writes to `/tmp`, where uploads vanish on the next cold
 * start. Nothing errors and the upload appears to succeed.
 */
const FULL = {
  R2_ACCOUNT_ID: "acct",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET_NAME: "bizz-media",
};

const r2Issues = (env: Record<string, string | undefined>, prod = true) =>
  auditConfig(
    {
      TOKEN_SIGNING_KEY: "x".repeat(32),
      GMAIL_SMTP_USER: "u",
      GMAIL_SMTP_PASS: "p",
      GMAIL_SMTP_FROM: "f",
      ...env,
    },
    prod,
  ).filter((i) => i.key === "R2_*");

describe("R2 configuration audit", () => {
  it("says nothing when all four values are set", () => {
    expect(r2Issues(FULL)).toHaveLength(0);
  });

  it("says nothing when none are set (filesystem fallback is expected)", () => {
    expect(r2Issues({})).toHaveLength(0);
  });

  it("is critical in production when the set is partial", () => {
    const { R2_BUCKET_NAME: _omitted, ...threeOfFour } = FULL;
    const [issue] = r2Issues(threeOfFour);
    expect(issue?.severity).toBe("critical");
    // The message must name the absent one; "storage misconfigured" sends the
    // reader hunting through four names.
    expect(issue?.problem).toContain("R2_BUCKET_NAME");
    // And must say what actually happens, because the symptom is data loss
    // noticed days later, not an error noticed now.
    expect(issue?.problem).toMatch(/disappear|local disk/);
  });

  it("is only a warning outside production", () => {
    const { R2_BUCKET_NAME: _omitted, ...threeOfFour } = FULL;
    expect(r2Issues(threeOfFour, false)[0]?.severity).toBe("warning");
  });

  it("handles a single value set", () => {
    const [issue] = r2Issues({ R2_ACCOUNT_ID: "acct" });
    expect(issue?.problem).toContain("R2_BUCKET_NAME");
    expect(issue?.problem).toContain("is set");
  });
});
