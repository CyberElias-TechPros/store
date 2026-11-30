import { describe, expect, it } from "vitest";
import { formatMoney, minorUnitsFor, toMinorUnits } from "~/lib/domain/money";

describe("money", () => {
  it("knows minor units per currency", () => {
    expect(minorUnitsFor("NGN")).toBe(2);
    expect(minorUnitsFor("usd")).toBe(2);
    expect(minorUnitsFor("JPY")).toBe(0);
    expect(minorUnitsFor("XYZ")).toBe(2); // conservative default
  });

  it("parses user input into integer minor units", () => {
    expect(toMinorUnits("35000", "NGN")).toBe(3500000);
    expect(toMinorUnits("₦35,000.50", "NGN")).toBe(3500050);
    expect(toMinorUnits(9.99, "USD")).toBe(999);
    expect(toMinorUnits("1500", "JPY")).toBe(1500);
  });

  it("rejects garbage input", () => {
    expect(() => toMinorUnits("not-a-price", "NGN")).toThrow();
  });

  it("formats NGN without decimals", () => {
    expect(formatMoney(3500000, "NGN")).toBe("₦35,000");
  });

  it("formats USD with two decimals", () => {
    expect(formatMoney(999, "USD")).toMatch(/9\.99/);
  });
});
