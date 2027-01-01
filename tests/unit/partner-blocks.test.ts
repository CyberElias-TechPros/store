import { describe, expect, it } from "vitest";
import {
  depositFor,
  monthlyPayment,
  partnerConfig,
  partnerDisclosure,
  type PartnerEnv,
} from "~/modules/partners/referrals";

/**
 * Partner-gated blocks: escrow, inspection, finance.
 *
 * Each needs a partner Bizz does not have yet. The block is built anyway, and
 * the rule that keeps it honest is simple: with no partner configured, nothing
 * renders. Not a disabled button, not "coming soon" — a dead link on a public
 * page is worse than an absent one.
 */

/** The fixtures are bare objects, not a full environment. */
const cfg = (values: Record<string, string>): PartnerEnv => values as PartnerEnv;

describe("partnerConfig", () => {
  it("needs a name, a url and a blurb, and all three together", () => {
    expect(partnerConfig(cfg({}), "ESCROW")).toBeNull();
    expect(partnerConfig(cfg({ ESCROW_PARTNER: "Paystack" }), "ESCROW")).toBeNull();
    expect(
      partnerConfig(cfg({ ESCROW_PARTNER: "Paystack", ESCROW_URL: "https://x.ng" }), "ESCROW"),
    ).toBeNull();
    expect(
      partnerConfig(
        cfg({
          ESCROW_PARTNER: "Paystack",
          ESCROW_URL: "https://escrow.example.ng",
          ESCROW_BLURB: "Holds the money until you confirm delivery.",
        }),
        "ESCROW",
      ),
    ).toEqual({
      partnerName: "Paystack",
      url: "https://escrow.example.ng",
      blurb: "Holds the money until you confirm delivery.",
    });
  });

  it("reads each partner's block from its own prefix", () => {
    const values = cfg({
      INSPECTION_PARTNER: "Cars45",
      INSPECTION_URL: "https://inspect.example.ng",
      INSPECTION_BLURB: "A 200-point report.",
      FINANCE_PARTNER: "Lender",
      FINANCE_URL: "https://finance.example.ng",
      FINANCE_BLURB: "Monthly instalments.",
    });
    expect(partnerConfig(values, "INSPECTION")?.partnerName).toBe("Cars45");
    expect(partnerConfig(values, "FINANCE")?.partnerName).toBe("Lender");
    // Neither partner's variables satisfy the other's prefix.
    expect(partnerConfig(values, "ESCROW")).toBeNull();
  });

  it("refuses an http link, because a buyer was told it is safe", () => {
    expect(
      partnerConfig(
        cfg({
          ESCROW_PARTNER: "X",
          ESCROW_URL: "http://escrow.example.ng",
          ESCROW_BLURB: "Blurb.",
        }),
        "ESCROW",
      ),
    ).toBeNull();
  });

  it("refuses a relative link, which would point at Bizz itself", () => {
    // A relative URL in a partner block would make the platform vouch for its
    // own page while claiming a third party is holding the money.
    expect(
      partnerConfig(
        cfg({ ESCROW_PARTNER: "X", ESCROW_URL: "/escrow", ESCROW_BLURB: "Blurb." }),
        "ESCROW",
      ),
    ).toBeNull();
  });

  it("treats whitespace as absent, so a stray space is not a partner", () => {
    expect(
      partnerConfig(
        cfg({ ESCROW_PARTNER: "  ", ESCROW_URL: "https://x.ng", ESCROW_BLURB: "Blurb." }),
        "ESCROW",
      ),
    ).toBeNull();
  });

  it("treats a non-string at one of its keys as absent rather than crashing", () => {
    // `Env` carries bindings as well as vars, so a value at one of these keys
    // is not guaranteed to be a string. A public loader must not throw on it.
    const values = { ESCROW_PARTNER: 42, ESCROW_URL: "https://x.ng", ESCROW_BLURB: "Blurb." };
    expect(partnerConfig(values as unknown as PartnerEnv, "ESCROW")).toBeNull();
  });
});

describe("partnerDisclosure", () => {
  it("says what the platform is not doing, for each kind", () => {
    expect(partnerDisclosure("escrow")).toMatch(/does not hold the money/i);
    expect(partnerDisclosure("inspection")).toMatch(/does not inspect/i);
    expect(partnerDisclosure("finance")).toMatch(/does not lend/i);
  });
});

describe("monthlyPayment", () => {
  it("computes a reducing-balance payment", () => {
    // ₦5,000,000 at 24% over 24 months. The closed form and a month-by-month
    // amortisation agree to the kobo — the second is the real check, because
    // it is what a lender's statement actually does.
    const payment = monthlyPayment({ price: 5_000_000, annualRatePercent: 24, months: 24 });
    expect(Math.round(payment)).toBe(264_355);
  });

  it("amortises to exactly zero over the term", () => {
    // The property that makes the number trustworthy: paying it every month
    // clears the balance, rather than leaving a remainder a buyer did not
    // expect or overpaying by a month.
    const price = 5_000_000;
    const months = 24;
    const monthlyRate = 24 / 100 / 12;
    const payment = monthlyPayment({ price, annualRatePercent: 24, months });
    let balance = price;
    for (let month = 0; month < months; month++) {
      balance = balance + balance * monthlyRate - payment;
    }
    expect(Math.abs(balance)).toBeLessThan(1);
  });

  it("handles 0% finance, which divides by zero in the general formula", () => {
    expect(monthlyPayment({ price: 1_200_000, annualRatePercent: 0, months: 12 })).toBe(100_000);
  });

  it("refuses to invent a payment for a price it was not given", () => {
    expect(monthlyPayment({ price: 0, annualRatePercent: 24, months: 12 })).toBe(0);
    expect(monthlyPayment({ price: -1, annualRatePercent: 24, months: 12 })).toBe(0);
    expect(monthlyPayment({ price: 1_000_000, annualRatePercent: 24, months: 0 })).toBe(0);
  });

  it("grows the payment as the rate grows, the only sanity check that matters", () => {
    const at10 = monthlyPayment({ price: 1_000_000, annualRatePercent: 10, months: 12 });
    const at30 = monthlyPayment({ price: 1_000_000, annualRatePercent: 30, months: 12 });
    expect(at30).toBeGreaterThan(at10);
  });
});

describe("depositFor", () => {
  it("rounds to the nearest naira, because a buyer cannot pay kobo fractions", () => {
    expect(depositFor(5_000_000, 20)).toBe(1_000_000);
    expect(depositFor(1_234_567, 15)).toBe(185_185);
  });

  it("refuses to invent a deposit for an invalid price or percentage", () => {
    expect(depositFor(0, 20)).toBe(0);
    expect(depositFor(1_000_000, 0)).toBe(0);
  });
});
