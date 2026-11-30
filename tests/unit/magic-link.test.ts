import { describe, expect, it } from "vitest";
import { evaluateMagicLink } from "~/modules/auth/magic-link";

describe("magic link state machine", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  it("accepts a fresh link", () => {
    const result = evaluateMagicLink({
      expiresAt: new Date("2026-11-30T12:30:00Z"),
      consumedAt: null,
      now,
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects an expired link", () => {
    const result = evaluateMagicLink({
      expiresAt: new Date("2026-11-30T11:59:59Z"),
      consumedAt: null,
      now,
    });
    expect(result).toEqual({ ok: false, reason: "EXPIRED" });
  });

  it("rejects a link expiring exactly now", () => {
    const result = evaluateMagicLink({ expiresAt: now, consumedAt: null, now });
    expect(result).toEqual({ ok: false, reason: "EXPIRED" });
  });

  it("rejects a single-use link twice", () => {
    const result = evaluateMagicLink({
      expiresAt: new Date("2026-11-30T12:30:00Z"),
      consumedAt: new Date("2026-11-30T12:01:00Z"),
      now,
    });
    expect(result).toEqual({ ok: false, reason: "USED" });
  });
});
