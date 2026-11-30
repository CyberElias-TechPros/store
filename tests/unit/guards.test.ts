import { describe, expect, it } from "vitest";
import type { ApiError } from "~/lib/http";
import { canAccessStore, requireAdmin } from "~/modules/auth/guards";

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

describe("admin gate (requireAdmin)", () => {
  const admin = { id: "u-1", email: "a@b.c", role: "admin" } as const;
  const vendor = { id: "u-2", email: "d@e.f", role: "vendor" } as const;

  it("passes an admin through unchanged", () => {
    expect(requireAdmin(admin)).toBe(admin);
  });

  it("rejects a vendor with 404, not 403 (no existence leak)", () => {
    try {
      requireAdmin(vendor);
      expect.unreachable("should have thrown");
    } catch (error) {
      const apiError = error as ApiError;
      expect(apiError.status).toBe(404);
      expect(apiError.code).toBe("NOT_FOUND");
    }
  });
});
