import { describe, expect, it } from "vitest";
import { BOOST_SPECS, PLANS, POINT_PACKS, POINT_REWARDS } from "~/modules/monetization/plans";
import { verifyPaystackSignature } from "~/modules/monetization/paystack";

describe("monetization plans & rewards", () => {
  it("defines free, pro, and business plans with increasing limits", () => {
    expect(PLANS.free.maxProducts).toBe(15);
    expect(PLANS.free.maxVideos).toBe(0);
    expect(PLANS.pro.maxProducts).toBe(100);
    expect(PLANS.pro.maxVideos).toBe(2);
    expect(PLANS.business.maxProducts).toBeNull();
    expect(PLANS.business.maxVideos).toBe(10);
  });

  it("defines point packs and boost specs", () => {
    expect(POINT_PACKS.length).toBeGreaterThanOrEqual(3);
    expect(BOOST_SPECS.featured.pointsCost).toBeGreaterThan(0);
    expect(POINT_REWARDS.DAILY_CHECKIN).toBe(10);
  });

  it("verifies Paystack HMAC-SHA512 webhook signatures", async () => {
    const secret = "sk_test_secret";
    const body = JSON.stringify({ event: "charge.success", data: { reference: "ref_123" } });
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"],
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(body));
    const sig = Array.from(new Uint8Array(sigBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    expect(await verifyPaystackSignature(secret, body, sig)).toBe(true);
    expect(await verifyPaystackSignature(secret, body, "0000")).toBe(false);
    expect(await verifyPaystackSignature(secret, body, null)).toBe(false);

    // A correct-length signature that differs in the last character must fail.
    // `===` would also reject it, but this pins the constant-effort path that
    // replaced `===` — a short-circuiting compare leaks a prefix.
    const nearly = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
    expect(await verifyPaystackSignature(secret, body, nearly)).toBe(false);

    // Uppercase is the same signature: Paystack is not consistent about case.
    expect(await verifyPaystackSignature(secret, body, sig.toUpperCase())).toBe(true);
  });
});
