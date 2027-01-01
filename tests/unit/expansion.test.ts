import { describe, expect, it } from "vitest";
import {
  diffSummary,
  humaniseResponse,
  isOutcome,
  median,
  mergeTags,
  normaliseTags,
  OUTCOMES,
  OUTCOME_LABELS,
  recordEnquiryOutcome,
  responseMinutes,
  shouldNudgeOutcome,
  summariseOutcomes,
  toCustomerPhone,
} from "~/modules/inbox/service";
import { formatTenure, daysBetween, trustBadges } from "~/modules/trust/service";
import {
  formatReceiptNumber,
  normaliseItems,
  parseSequence,
  receiptTotals,
  receiptsToCsv,
} from "~/modules/records/service";
import { canTransition, parseSlot } from "~/modules/bookings/service";
import { isPlausibleEmail } from "~/modules/requests/service";
import {
  completenessHint,
  completenessLabel,
  listingCompleteness,
} from "~/modules/listings/completeness";
import { notificationEmail, safeHref } from "~/modules/notifications/service";

const at = (iso: string) => new Date(iso);

describe("inbox outcomes", () => {
  it("accepts only the closed vocabulary", () => {
    for (const outcome of OUTCOMES) expect(isOutcome(outcome)).toBe(true);
    for (const bad of ["sold", "", null, undefined, "WON", 1]) expect(isOutcome(bad)).toBe(false);
    expect(Object.keys(OUTCOME_LABELS)).toHaveLength(OUTCOMES.length);
  });

  it("measures the first reply, not the last edit", () => {
    const minutes = responseMinutes({
      createdAt: at("2026-12-10T09:00:00Z"),
      respondedAt: at("2026-12-10T09:42:00Z"),
    });
    expect(minutes).toBe(42);
  });

  it("treats 'never answered' as missing rather than instant", () => {
    expect(
      responseMinutes({ createdAt: at("2026-12-10T09:00:00Z"), respondedAt: null }),
    ).toBeNull();
  });

  it("does not report a negative reply time if clocks disagree", () => {
    expect(
      responseMinutes({
        createdAt: at("2026-12-10T10:00:00Z"),
        respondedAt: at("2026-12-10T09:59:00Z"),
      }),
    ).toBe(0);
  });

  it("medians an even and an odd sample set", () => {
    expect(median([])).toBeNull();
    expect(median([40])).toBe(40);
    expect(median([10, 30])).toBe(20);
    expect(median([5, 100, 15])).toBe(15);
  });

  it("phrases reply speed the way a buyer reads it", () => {
    expect(humaniseResponse(null)).toBeNull();
    expect(humaniseResponse(10)).toMatch(/within minutes/);
    expect(humaniseResponse(45)).toMatch(/within the hour/);
    expect(humaniseResponse(180)).toBe("usually replies in about 3 hours");
    expect(humaniseResponse(2880)).toBe("usually replies in about 2 days");
  });

  it("counts a win rate over decided enquiries only", () => {
    const summary = summariseOutcomes([
      { outcome: "won", outcomeAmountMinor: 500_000 },
      { outcome: "won", outcomeAmountMinor: 250_000 },
      { outcome: "lost", outcomeAmountMinor: null },
      { outcome: "no_reply", outcomeAmountMinor: null },
      { outcome: "negotiating", outcomeAmountMinor: null },
      { outcome: null, outcomeAmountMinor: null },
    ]);
    expect(summary.total).toBe(6);
    expect(summary.recorded).toBe(5);
    expect(summary.won).toBe(2);
    expect(summary.winRate).toBeCloseTo(2 / 4);
    expect(summary.wonAmountMinor).toBe(750_000);
  });

  it("nudges only old, unrecorded enquiries", () => {
    const now = at("2026-12-10T18:00:00Z");
    expect(
      shouldNudgeOutcome({ createdAt: at("2026-12-10T10:00:00Z"), outcome: null }, now, 6),
    ).toBe(true);
    expect(
      shouldNudgeOutcome({ createdAt: at("2026-12-10T16:00:00Z"), outcome: null }, now, 6),
    ).toBe(false);
    expect(
      shouldNudgeOutcome({ createdAt: at("2026-12-01T10:00:00Z"), outcome: "won" }, now, 6),
    ).toBe(false);
  });

  it("normalises Nigerian numbers without inventing one", () => {
    expect(toCustomerPhone("0803 123 4567")).toBe("+2348031234567");
    expect(toCustomerPhone("+2348031234567")).toBe("+2348031234567");
    expect(toCustomerPhone("2348031234567")).toBe("+2348031234567");
    expect(toCustomerPhone("")).toBeNull();
    expect(toCustomerPhone("12345")).toBeNull();
  });

  it("keeps tags lowercase, deduped and comma-free", () => {
    expect(normaliseTags([" VIP ", "vip", "Lagos", "a,b"])).toEqual(["vip", "lagos"]);
    expect(mergeTags("vip", ["owes"])).toBe("vip,owes");
    expect(mergeTags(null, [])).toBeNull();
  });

  it("compares a store against the platform without dividing by zero", () => {
    const mine = {
      medianResponseMinutes: 30,
      enquiries: 10,
      answered: 8,
      summary: summariseOutcomes([
        { outcome: "won", outcomeAmountMinor: null },
        { outcome: "lost", outcomeAmountMinor: null },
      ]),
    };
    expect(
      diffSummary(mine, { stores: 0, medianEnquiriesPerStore: 0, medianWinRate: null }),
    ).toEqual(expect.objectContaining({ enquiryRatio: null, peers: 0, winRate: 0.5 }));
    expect(
      diffSummary(mine, { stores: 4, medianEnquiriesPerStore: 5, medianWinRate: 0.4 }).enquiryRatio,
    ).toBe(2);
  });
});

describe("trust passport", () => {
  it("formats tenure in the units a person would use", () => {
    expect(formatTenure(0)).toBe("today");
    expect(formatTenure(1)).toBe("1 day");
    expect(formatTenure(45)).toBe("2 months");
    expect(formatTenure(800)).toBe("2 years");
  });

  it("floors whole days and never goes negative", () => {
    expect(daysBetween(at("2026-12-10T00:00:00Z"), at("2026-12-12T23:00:00Z"))).toBe(2);
    expect(daysBetween(at("2026-12-12T00:00:00Z"), at("2026-12-10T00:00:00Z"))).toBe(0);
  });

  it("claims nothing it has not got evidence for", () => {
    const bare = trustBadges({
      verified: false,
      cacNumber: null,
      cacCheckedAt: null,
      daysOnBizz: 2,
      responseMinutes: null,
      reviews: { average: null, count: 0 },
      reportsUpheld: 0,
    });
    expect(bare).toEqual([]);

    // A single review is not a rating worth advertising, however good it is.
    const oneReview = trustBadges({
      verified: false,
      cacNumber: null,
      cacCheckedAt: null,
      daysOnBizz: 10,
      responseMinutes: 20,
      reviews: { average: 5, count: 1 },
      reportsUpheld: 0,
    });
    expect(oneReview.map((badge) => badge.id)).toEqual(["responsive"]);
  });

  /**
   * The CAC badge is gated on a *check*, not on a typed number.
   *
   * A vendor can type anything into the CAC field. Publishing "Registered
   * business" off that string would be a claim the platform cannot support —
   * exactly the invented-claim rule AGENTS.md §4 forbids, and the same reason
   * a store name is never promoted to a product brand.
   */
  it("does not publish 'Registered business' for a CAC number nobody checked", () => {
    const ids = trustBadges({
      verified: false,
      cacNumber: "RC1234567",
      cacCheckedAt: null,
      daysOnBizz: 400,
      responseMinutes: null,
      reviews: { average: null, count: 0 },
      reportsUpheld: 0,
    }).map((badge) => badge.id);
    expect(ids).not.toContain("registered");
  });

  it("publishes 'Registered business' once an admin has checked the number", () => {
    const ids = trustBadges({
      verified: false,
      cacNumber: "RC1234567",
      cacCheckedAt: at("2026-06-01T00:00:00Z"),
      daysOnBizz: 400,
      responseMinutes: null,
      reviews: { average: null, count: 0 },
      reportsUpheld: 0,
    }).map((badge) => badge.id);
    expect(ids).toContain("registered");
  });

  it("publishes the strong signals when they exist", () => {
    const badges = trustBadges({
      verified: true,
      cacNumber: "RC1234567",
      cacCheckedAt: at("2026-06-01T00:00:00Z"),
      daysOnBizz: 400,
      responseMinutes: 25,
      reviews: { average: 4.6, count: 12 },
      reportsUpheld: 0,
    }).map((badge) => badge.id);
    expect(badges).toContain("verified");
    expect(badges).toContain("registered");
    expect(badges).toContain("reviewed");
    expect(badges).toContain("clear");
  });

  it("withholds 'clear record' until the shop is old enough for it to mean something", () => {
    const ids = trustBadges({
      verified: false,
      cacNumber: null,
      cacCheckedAt: null,
      daysOnBizz: 20,
      responseMinutes: null,
      reviews: { average: null, count: 0 },
      reportsUpheld: 0,
    }).map((badge) => badge.id);
    expect(ids).not.toContain("clear");
  });

  it("refuses to record an unknown outcome before touching the database", async () => {
    // The guard runs first, so no db double is needed.
    await expect(
      recordEnquiryOutcome({} as never, {
        userId: "u1",
        enquiryId: "e1",
        outcome: "sold" as never,
      }),
    ).rejects.toThrow(/unknown outcome/i);
  });
});

describe("receipts", () => {
  it("totals quantity × unit price plus delivery", () => {
    expect(
      receiptTotals(
        [
          { name: "Ankara tote", quantity: 2, unitMinor: 1_850_000 },
          { name: "Gift wrap", quantity: 1, unitMinor: 50_000 },
        ],
        250_000,
      ),
    ).toEqual({ subtotalMinor: 3_750_000, deliveryMinor: 250_000, totalMinor: 4_000_000 });
  });

  it("numbers receipts per store per year and reads its own numbers back", () => {
    expect(formatReceiptNumber(2026, 1)).toBe("BZ-2026-0001");
    expect(formatReceiptNumber(2026, 1234)).toBe("BZ-2026-1234");
    expect(parseSequence("BZ-2026-0042")).toBe(42);
    expect(parseSequence("nonsense")).toBeNull();
  });

  it("drops items with no name or no price instead of storing junk", () => {
    expect(
      normaliseItems([
        { name: "  Bag ", quantity: 2, unit: 1500 },
        { name: "", quantity: 1, unit: 900 },
        { name: "No price" },
        { name: "Negative", quantity: 1, unit: -5 },
      ]),
    ).toEqual([{ name: "Bag", quantity: 2, unitMinor: 1500 }]);
  });

  it("clamps a hostile quantity", () => {
    expect(normaliseItems([{ name: "Bag", quantity: 999999, unit: 100 }])[0]!.quantity).toBe(999);
    expect(normaliseItems([{ name: "Bag", quantity: 0, unit: 100 }])[0]!.quantity).toBe(1);
  });

  it("exports CSV with the spreadsheet-formula guard applied", () => {
    const csv = receiptsToCsv([
      {
        id: "r1",
        number: "BZ-2026-0001",
        publicToken: "tok",
        buyerName: "=HYPERLINK('http://evil')",
        buyerPhone: null,
        items: [{ name: "Bag", quantity: 1, unitMinor: 1_000_000 }],
        subtotalMinor: 1_000_000,
        deliveryMinor: 0,
        totalMinor: 1_000_000,
        currency: "NGN",
        note: null,
        status: "issued",
        issuedAt: at("2026-12-10T10:00:00Z"),
      },
    ]);
    expect(csv.split("\n")[0]).toContain('"number"');
    expect(csv).toContain("\"'=HYPERLINK");
    expect(csv).toContain('"10000.00"');
  });
});

describe("bookings", () => {
  it("allows only the moves that make sense", () => {
    expect(canTransition("requested", "confirmed")).toBe(true);
    expect(canTransition("requested", "declined")).toBe(true);
    expect(canTransition("confirmed", "completed")).toBe(true);
    expect(canTransition("declined", "confirmed")).toBe(false);
    expect(canTransition("completed", "requested")).toBe(false);
    expect(canTransition("cancelled", "confirmed")).toBe(false);
  });

  it("rejects a slot in the past and one too far ahead", () => {
    const now = at("2026-12-10T12:00:00Z");
    expect(() => parseSlot("2026-12-10T11:00:00Z", now)).toThrow(/half an hour/);
    expect(() => parseSlot("2028-01-01T10:00:00Z", now)).toThrow(/within a year/);
    expect(parseSlot("2026-12-11T10:00:00Z", now).toISOString()).toBe("2026-12-11T10:00:00.000Z");
  });

  it("rejects nonsense dates with a message a person can act on", () => {
    expect(() => parseSlot("not a date")).toThrow(/pick a date/i);
  });
});

describe("request board", () => {
  it("accepts the emails people actually have and rejects obvious junk", () => {
    expect(isPlausibleEmail("ada@example.com")).toBe(true);
    expect(isPlausibleEmail("ada+shopping@gmail.com")).toBe(true);
    expect(isPlausibleEmail("ada@localhost")).toBe(false);
    expect(isPlausibleEmail("ada example.com")).toBe(false);
    expect(isPlausibleEmail("@example.com")).toBe(false);
    expect(isPlausibleEmail("ada@.com")).toBe(false);
  });
});

describe("listing completeness", () => {
  const complete = {
    name: "Ankara tote",
    description: "x".repeat(200),
    imageCount: 4,
    categoryId: "bags",
    priceMinor: 1_850_000,
    priceType: "fixed",
    kind: "goods",
    attributeCount: 3,
    videoKey: "videos/1",
    moq: 12,
    wholesalePriceMinor: 1_500_000,
  };

  it("gives a full score to a listing with nothing missing", () => {
    const result = listingCompleteness(complete);
    expect(result.score).toBe(100);
    expect(result.next).toBeNull();
    expect(completenessLabel(result)).toBe("Complete");
  });

  it("names the biggest gap as the next action", () => {
    const result = listingCompleteness({ ...complete, imageCount: 0, description: "" });
    expect(result.score).toBeLessThan(100);
    expect(result.next?.id).toBe("photos");
    expect(completenessLabel(result)).toMatch(/missing · \d+%/);
  });

  it("treats a negotiable price with no figure as unclear", () => {
    const result = listingCompleteness({ ...complete, priceType: "negotiable", priceMinor: 0 });
    expect(result.issues.find((issue) => issue.id === "price")?.done).toBe(false);
  });

  it("never returns a score outside 0–100", () => {
    const score = listingCompleteness({
      ...complete,
      imageCount: 0,
      description: null,
      categoryId: null,
      priceMinor: 0,
      priceType: "fixed",
      attributeCount: 0,
      videoKey: null,
      moq: null,
      wholesalePriceMinor: null,
    }).score;
    expect(score).toBe(0);
  });
});

describe("the dashboard row hint", () => {
  const row = {
    name: "Ankara tote",
    description: "x".repeat(200),
    images: ["a.jpg", "b.jpg", "c.jpg"],
    priceMinor: 1_850_000,
    priceType: "fixed",
    listingType: "goods",
    attributes: { condition: "new", brand: "Ankara", size: "M" },
    categoryId: "bags",
  };

  it("names the highest-weight open substantive gap and keeps the label with it", () => {
    // Photos (25) outweighs description (20), category/price/attributes (15).
    const sparse = {
      ...row,
      images: [],
      description: "",
      categoryId: null,
      priceType: "negotiable",
      priceMinor: 0,
      attributes: {},
    };
    const hint = completenessHint(sparse);
    expect(hint).toMatch(/Add two more/);
    expect(hint).toMatch(/things missing · \d+%/);
  });

  it("picks the right issue when only one substantive gap is open", () => {
    expect(completenessHint({ ...row, images: [] })).toMatch(/Add two more/);
    expect(completenessHint({ ...row, description: "" })).toMatch(/Say what it is/);
    expect(completenessHint({ ...row, categoryId: null })).toMatch(/Pick the closest category/);
    expect(completenessHint({ ...row, priceType: "negotiable", priceMinor: 0 })).toMatch(
      /Add a starting figure/,
    );
    expect(completenessHint({ ...row, attributes: {} })).toMatch(/Add brand, size or colour/);
  });

  it("stays silent when only the optional trade and video issues are open", () => {
    // The full row closes every substantive gap; the two 5-point extras
    // (wholesale terms, a short video) are never nagged from the row.
    expect(completenessHint(row)).toBeNull();
  });
});

describe("notification spine", () => {
  it("only accepts relative links — an absolute one is a phishing vector", () => {
    expect(safeHref("/dashboard/requests")).toBe("/dashboard/requests");
    expect(safeHref("https://evil.example")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref(null)).toBeNull();
  });

  it("writes a plain-text email with a deep link and an opt-out", () => {
    const message = notificationEmail({
      title: "Back in stock: Ankara tote",
      body: "Mary's Shop has it again.",
      href: "/product/ankara-tote",
      origin: "https://bizz.name.ng",
      to: "ada@example.com",
    });
    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Bizz: Back in stock: Ankara tote");
    expect(message.text).toContain("https://bizz.name.ng/dashboard/notifications");
    expect(message.text).toContain("https://bizz.name.ng/product/ankara-tote");
    // No HTML, no tracking pixel, no marketing wrapper.
    expect(message.text).not.toMatch(/<[a-z]/i);
  });

  it("falls back to the dashboard when the notification has no link", () => {
    const message = notificationEmail({
      title: "Welcome",
      origin: "https://bizz.name.ng/",
      to: "ada@example.com",
    });
    expect(message.text).toContain("https://bizz.name.ng/dashboard");
  });
});
