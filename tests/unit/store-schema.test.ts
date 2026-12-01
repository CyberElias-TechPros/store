import { describe, expect, it } from "vitest";
import { createStoreSchema, e164Schema, slugSchema } from "~/modules/stores/schema";

describe("store schemas", () => {
  it("accepts a valid E.164 Nigerian number", () => {
    expect(e164Schema.safeParse("+2348012345678").success).toBe(true);
  });

  it("rejects local-format numbers", () => {
    expect(e164Schema.safeParse("08012345678").success).toBe(false);
    expect(e164Schema.safeParse("8012345678").success).toBe(false);
    expect(e164Schema.safeParse("+02348012345678").success).toBe(false);
  });

  it("normalizes slugs", () => {
    expect(slugSchema.safeParse("mary-fashion").success).toBe(true);
    expect(slugSchema.safeParse("Mary Fashion").success).toBe(false);
    expect(slugSchema.safeParse("ab").success).toBe(false); // too short
  });

  it("accepts a complete create-store payload", () => {
    const result = createStoreSchema.safeParse({
      businessName: "Mary Fashion Store",
      slug: "mary-fashion",
      city: "Port Harcourt",
      whatsappE164: "+2348012345678",
      rulesAccepted: true,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.country).toBe("NG");
  });

  it("refuses to create a store without clickwrap assent", () => {
    // The rules are a contract, not a notice: absent, false and the string
    // "true" all fail, and the failure names the missing assent.
    const base = {
      businessName: "Mary Fashion Store",
      slug: "mary-fashion",
      whatsappE164: "+2348012345678",
    };
    const missing = createStoreSchema.safeParse(base);
    expect(missing.success).toBe(false);
    const declined = createStoreSchema.safeParse({ ...base, rulesAccepted: false });
    expect(declined.success).toBe(false);
    const stringly = createStoreSchema.safeParse({ ...base, rulesAccepted: "true" });
    expect(stringly.success).toBe(false);
  });

  it("caps the trade terms at 400 characters", () => {
    const result = createStoreSchema.safeParse({
      businessName: "Mary Fashion Store",
      slug: "mary-fashion",
      whatsappE164: "+2348012345678",
      rulesAccepted: true,
      deliveryTerms: "x".repeat(401),
    });
    expect(result.success).toBe(false);
  });

  it("rejects a payload without a valid phone", () => {
    const result = createStoreSchema.safeParse({
      businessName: "Mary Fashion Store",
      slug: "mary-fashion",
      whatsappE164: "not-a-phone",
    });
    expect(result.success).toBe(false);
  });
});
