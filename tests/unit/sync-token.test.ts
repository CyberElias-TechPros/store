import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "~/lib/crypto";
import { acceptedCronDates, mintCronToken, verifyCronToken } from "~/modules/ops/sync-token";

const KEY = "test-signing-key-for-cron-tokens";

describe("cron sync token", () => {
  it("accepts a freshly minted token", async () => {
    const token = await mintCronToken(KEY);
    expect(await verifyCronToken(KEY, token)).toBe(acceptedCronDates()[1]);
  });

  it("rejects a token minted with a different key", async () => {
    const token = await mintCronToken("some-other-key");
    expect(await verifyCronToken(KEY, token)).toBeNull();
  });

  it("rejects an empty or missing token", async () => {
    expect(await verifyCronToken(KEY, "")).toBeNull();
    expect(await verifyCronToken(KEY, null)).toBeNull();
  });

  it("rejects everything when the server has no signing key", async () => {
    const token = await mintCronToken(KEY);
    expect(await verifyCronToken(undefined, token)).toBeNull();
  });

  it("accepts yesterday, today and tomorrow so clock skew does not break the cron", async () => {
    const accepted = await Promise.all(
      acceptedCronDates().map((day) => hmacSha256Hex(KEY, `cron:dropship:${day}`)),
    );
    for (const token of accepted) {
      expect(await verifyCronToken(KEY, token)).not.toBeNull();
    }
  });

  it("rejects yesterday-minus-one, so a leaked token expires", async () => {
    const now = new Date();
    const stale = new Date(now.getTime() - 3 * 86_400_000).toISOString().slice(0, 10);
    const token = await hmacSha256Hex(KEY, `cron:dropship:${stale}`);
    expect(await verifyCronToken(KEY, token)).toBeNull();
  });

  it("is case-insensitive on the presented hex", async () => {
    const token = await mintCronToken(KEY);
    expect(await verifyCronToken(KEY, token.toUpperCase())).not.toBeNull();
  });
});
