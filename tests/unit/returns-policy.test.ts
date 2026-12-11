import { describe, expect, it } from "vitest";
import { parseReturnDays, returnsSummary, RETURN_POLICY_OPTIONS } from "~/modules/stores/returns";

/**
 * A shop's return policy has three states, and the difference between "never
 * asked" and "no returns" is the entire reason the column is nullable: a shop
 * nobody has asked must not read as refusing returns in a search result, and a
 * shop that refuses them must not read as silent.
 */
describe("returnsSummary", () => {
  it("says nothing when the vendor was never asked", () => {
    expect(returnsSummary({ returnDays: null })).toBeNull();
  });

  it("states a refusal plainly", () => {
    const summary = returnsSummary({ returnDays: 0 });
    expect(summary?.category).toBe("none");
    expect(summary?.headline).toContain("No returns");
  });

  it("states the window the vendor gave", () => {
    const summary = returnsSummary({ returnDays: 7 });
    expect(summary?.category).toBe("window");
    expect(summary?.headline).toContain("7 days");
  });

  it("does not write '1 days'", () => {
    expect(returnsSummary({ returnDays: 1 })?.headline).toContain("1 day —");
  });

  it("keeps the shop as the party, never the platform", () => {
    // A buyer reading "7-day returns" under a marketplace's logo assumes the
    // marketplace honours it. The sentence has to name the shop.
    expect(returnsSummary({ returnDays: 7 })?.headline).toContain("by the shop");
  });
});

describe("parseReturnDays", () => {
  it("maps the empty choice to 'not stated' rather than zero", () => {
    expect(parseReturnDays("")).toBeNull();
    expect(parseReturnDays(null)).toBeNull();
    expect(parseReturnDays(undefined)).toBeNull();
  });

  it("keeps an explicit zero, because zero is an answer", () => {
    expect(parseReturnDays("0")).toBe(0);
  });

  it("accepts the windows the form offers", () => {
    for (const option of RETURN_POLICY_OPTIONS) {
      const parsed = parseReturnDays(option.value);
      expect(parsed === null || parsed >= 0).toBe(true);
    }
    expect(parseReturnDays("30")).toBe(30);
  });

  it("refuses nonsense instead of storing it", () => {
    expect(parseReturnDays("abc")).toBeNull();
    expect(parseReturnDays("-1")).toBeNull();
    expect(parseReturnDays("365")).toBeNull();
    expect(parseReturnDays("2.5")).toBeNull();
  });
});
