import { describe, expect, it } from "vitest";
import { canAccessStore } from "~/modules/auth/guards";

describe("tenant guard (canAccessStore)", () => {
  const userId = "user-1";

  it("allows the owning user", () => {
    expect(canAccessStore({ ownerUserId: "user-1" }, userId)).toBe(true);
  });

  it("denies another vendor (IDOR attempt)", () => {
    expect(canAccessStore({ ownerUserId: "user-2" }, userId)).toBe(false);
  });

  it("denies missing rows", () => {
    expect(canAccessStore(null, userId)).toBe(false);
    expect(canAccessStore(undefined, userId)).toBe(false);
  });
});
