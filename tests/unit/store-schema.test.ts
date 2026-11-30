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
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.country).toBe("NG");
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
