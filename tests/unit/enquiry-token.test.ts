import { describe, expect, it } from "vitest";
import {
  getSigningKey,
  mintNonce,
  signEnquiryToken,
  verifyEnquiryToken,
} from "~/modules/enquiries/token";
import { hmacSha256Hex, timingSafeEqualHex } from "~/lib/crypto";

const SECRET = "test-signing-key-that-is-long-enough";
const PRODUCT_ID = "0199b000-0000-7000-8000-000000000001";

describe("enquiry token signing", () => {
  it("round-trips the payload", async () => {
    const token = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    await expect(verifyEnquiryToken(token, SECRET)).resolves.toEqual({
      productId: PRODUCT_ID,
      nonce: "abc123",
    });
  });

  it("produces three dot-separated parts", async () => {
    const token = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    expect(token.split(".")).toHaveLength(3);
  });

  it("is deterministic for the same payload", async () => {
    const a = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    const b = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    expect(a).toBe(b);
  });

  it("mints distinct nonces so separate clicks count separately", () => {
    const nonces = new Set(Array.from({ length: 50 }, () => mintNonce()));
    expect(nonces.size).toBe(50);
  });

  it("rejects a tampered product id", async () => {
    const token = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    const [id, nonce, sig] = token.split(".");
    const forgedId = id.replace(/.$/, (ch) => (ch === "1" ? "2" : "1"));
    await expect(verifyEnquiryToken(`${forgedId}.${nonce}.${sig}`, SECRET)).rejects.toMatchObject({
      code: "INVALID_LINK",
    });
  });

  it("rejects a tampered signature", async () => {
    const token = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    const body = token.slice(0, token.lastIndexOf("."));
    await expect(verifyEnquiryToken(`${body}.${"0".repeat(32)}`, SECRET)).rejects.toMatchObject({
      code: "INVALID_LINK",
    });
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signEnquiryToken({ productId: PRODUCT_ID, nonce: "abc123" }, SECRET);
    await expect(
      verifyEnquiryToken(token, "a-completely-different-signing-key"),
    ).rejects.toMatchObject({ code: "INVALID_LINK" });
  });

  it("rejects malformed tokens", async () => {
    for (const bad of ["", "abc", "a.b", `${PRODUCT_ID}.abc123`, "not-a-uuid.abc123.0"]) {
      await expect(verifyEnquiryToken(bad, SECRET)).rejects.toMatchObject({ code: "INVALID_LINK" });
    }
  });

  it("surfaces a 404 status so bad links do not 500", async () => {
    await expect(verifyEnquiryToken("junk", SECRET)).rejects.toMatchObject({ status: 404 });
  });
});

describe("getSigningKey", () => {
  it("uses the configured secret when it is long enough", () => {
    expect(getSigningKey({ TOKEN_SIGNING_KEY: "a-strong-production-key" })).toBe(
      "a-strong-production-key",
    );
  });

  it("falls back to a dev key outside production", () => {
    // vitest runs with MODE=test
    expect(getSigningKey({})).toBe("dev-only-insecure-signing-key");
    expect(getSigningKey({ TOKEN_SIGNING_KEY: "short" })).toBe("dev-only-insecure-signing-key");
  });
});

describe("crypto helpers", () => {
  it("HMAC is deterministic and key-dependent", async () => {
    const a = await hmacSha256Hex("k1", "message");
    const b = await hmacSha256Hex("k1", "message");
    const c = await hmacSha256Hex("k2", "message");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("timingSafeEqualHex compares without early exit", () => {
    expect(timingSafeEqualHex("abcd", "abcd")).toBe(true);
    expect(timingSafeEqualHex("abcd", "abce")).toBe(false);
    expect(timingSafeEqualHex("abcd", "abc")).toBe(false);
  });
});
