import { describe, expect, it } from "vitest";
import { dialDigitsForCountry, toWhatsAppE164 } from "~/lib/location/phone";

describe("toWhatsAppE164", () => {
  it("keeps explicitly international numbers as typed", () => {
    expect(toWhatsAppE164("+234 801 234 5678", "NG")).toBe("+2348012345678");
    expect(toWhatsAppE164("+44 7700 900123", "NG")).toBe("+447700900123");
  });

  it("converts the 00 international prefix", () => {
    expect(toWhatsAppE164("002348012345678", "NG")).toBe("+2348012345678");
  });

  it("converts national format with the trunk 0 using the store country", () => {
    expect(toWhatsAppE164("08012345678", "NG")).toBe("+2348012345678");
    expect(toWhatsAppE164("0241234567", "GH")).toBe("+233241234567");
  });

  it("treats a national number typed without the 0 as national, not international", () => {
    // The onboarding placeholder shows exactly this shape; it used to become
    // "+8012345678" and route every buyer to a wrong number.
    expect(toWhatsAppE164("8012345678", "NG")).toBe("+2348012345678");
    expect(toWhatsAppE164("801 234 5678", "NG")).toBe("+2348012345678");
  });

  it("accepts the country code typed without a plus", () => {
    expect(toWhatsAppE164("2348012345678", "NG")).toBe("+2348012345678");
  });

  it("returns an empty string for empty input", () => {
    expect(toWhatsAppE164("", "NG")).toBe("");
    expect(toWhatsAppE164("  +  ", "NG")).toBe("");
  });

  it("falls back to Nigeria for an unknown country", () => {
    expect(dialDigitsForCountry("ZZ")).toBe("234");
    expect(dialDigitsForCountry(null)).toBe("234");
    expect(dialDigitsForCountry("gb")).toBe("44");
  });
});
