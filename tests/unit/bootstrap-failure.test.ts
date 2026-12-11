import { afterEach, describe, expect, it } from "vitest";
import { classifyBootstrapFailure } from "../../server/bootstrap-failure";
import { deployedRevision } from "../../src/lib/build-info";

/**
 * The 503 an outage produces says "Bizz is temporarily unavailable" for every
 * cause. These two functions are what make `/healthz` say which cause it was —
 * so they have to recognise the real messages the app throws, not paraphrases.
 */
describe("classifying a failed database bootstrap", () => {
  it("recognises a ledger that is behind, which is the 2026-12-11 outage", () => {
    const error = new Error("Apply the required database migrations before deploying (2 pending).");
    expect(classifyBootstrapFailure(error)).toBe("migrations_pending");
  });

  it("recognises a production environment with no database configuration", () => {
    expect(
      classifyBootstrapFailure(
        new Error("Persistent database configuration is required in production."),
      ),
    ).toBe("database_misconfigured");
  });

  it("recognises a database that is there but unreachable", () => {
    for (const message of [
      "LibsqlError: SERVER_ERROR: network error",
      "SQLITE_BUSY: database is locked",
      "fetch failed",
      "connect ETIMEDOUT",
      "operation timed out",
    ]) {
      expect(classifyBootstrapFailure(new Error(message))).toBe("database_unreachable");
    }
  });

  it("never claims to know more than it does", () => {
    expect(classifyBootstrapFailure(new Error("No such binding: MEDIA"))).toBe("unknown");
    expect(classifyBootstrapFailure("something odd")).toBe("unknown");
    expect(classifyBootstrapFailure(undefined)).toBe("unknown");
  });
});

describe("reporting the deployed revision", () => {
  const original = process.env.VERCEL_GIT_COMMIT_SHA;
  afterEach(() => {
    if (original === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = original;
  });

  it("reports seven characters of the commit Vercel built", () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "09d3f3c26ecbe1c1885a42561a92029e42cac334";
    expect(deployedRevision()).toBe("09d3f3c");
  });

  it("stays absent rather than guessing off Vercel or on a malformed value", () => {
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    expect(deployedRevision()).toBe(null);
    process.env.VERCEL_GIT_COMMIT_SHA = "not-a-sha";
    expect(deployedRevision()).toBe(null);
    process.env.VERCEL_GIT_COMMIT_SHA = "  ";
    expect(deployedRevision()).toBe(null);
  });
});
