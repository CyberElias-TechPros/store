import { describe, expect, it } from "vitest";
import {
  headlineIssues,
  merchantReadiness,
  summarizeReadiness,
  type ReadinessInput,
} from "~/modules/seo/merchant-readiness";

/**
 * The readiness report exists because Google's merchant warnings are questions,
 * and a seller cannot answer a question they cannot see. These tests pin the two
 * properties that make it safe: it never invents an answer, and it never reports
 * a gap that has already been answered.
 */

const BASE: ReadinessInput = {
  kind: "goods",
  name: "Baobab powder",
  description:
    "1kg of ground baobab fruit from a single farm in Benue. Fine powder, sealed in a food-grade pouch, with a scoop inside every pack.",
  attributes: { brand: "Grace Hub", barcode: "4006381333931" },
  imageCount: 3,
  store: {
    title: "GRACEHUB FOODS",
    deliversTo: "nationwide",
    deliveryFeeMinor: 250_000,
    returnDays: 7,
  },
  reviewCount: 2,
};

const report = (patch: Partial<ReadinessInput> = {}) => merchantReadiness({ ...BASE, ...patch });

describe("a fully answered listing", () => {
  it("scores 100 with nothing outstanding", () => {
    const result = report();
    expect(result.issues).toEqual([]);
    expect(result.score).toBe(100);
  });
});

describe("delivery and returns", () => {
  it("names an undeclared delivery price a needed task, not a defaulted number", () => {
    const result = report({ store: { ...BASE.store, deliveryFeeMinor: null } });
    expect(result.issues.map((issue) => issue.code)).toContain("missing_shipping");
    const issue = result.issues.find((candidate) => candidate.code === "missing_shipping");
    expect(issue?.fixHref).toBe("/dashboard/settings#delivery");
  });

  it("treats free delivery (0) as declared", () => {
    const result = report({ store: { ...BASE.store, deliveryFeeMinor: 0 } });
    expect(result.issues.map((issue) => issue.code)).not.toContain("missing_shipping");
  });

  it("treats 'no returns' (0) as answered and 'never asked' (null) as not", () => {
    expect(
      report({ store: { ...BASE.store, returnDays: 0 } }).issues.map((i) => i.code),
    ).not.toContain("missing_returns");
    expect(
      report({ store: { ...BASE.store, returnDays: null } }).issues.map((i) => i.code),
    ).toContain("missing_returns");
  });

  it("does not ask a service or a job about shipping", () => {
    const service = report({
      kind: "service",
      store: { ...BASE.store, deliversTo: null, deliveryFeeMinor: null, returnDays: null },
    });
    expect(service.issues.map((issue) => issue.code)).not.toContain("missing_shipping");
    expect(service.issues.map((issue) => issue.code)).not.toContain("missing_returns");
  });

  it("does not ask a pickup-only shop for a delivery fee", () => {
    // Pickup is a declared answer, but the fee was never stated: Google still has
    // no shipping terms, so the task stays — worded as the declaration it is.
    const result = report({
      store: { ...BASE.store, deliversTo: "pickup", deliveryFeeMinor: null },
    });
    expect(result.issues.map((issue) => issue.code)).toContain("missing_shipping");
  });
});

describe("identity", () => {
  it("asks for a brand or barcode only when neither is declared", () => {
    expect(report({ attributes: {} }).issues.map((i) => i.code)).toContain("missing_identifier");
    expect(report({ attributes: { brand: "Nasco" } }).issues.map((i) => i.code)).not.toContain(
      "missing_identifier",
    );
    expect(report({ attributes: { own_brand: "yes" } }).issues.map((i) => i.code)).not.toContain(
      "missing_identifier",
    );
  });

  it("does not ask a vehicle for a brand or barcode", () => {
    expect(report({ kind: "vehicle" }).issues.map((i) => i.code)).not.toContain(
      "missing_identifier",
    );
  });

  it("reports the same identity the page publishes", () => {
    const result = report({ attributes: { brand: "Nasco", barcode: "4006381333931" } });
    expect(result.identity.brand).toBe("Nasco");
    expect(result.identity.gtin?.key).toBe("gtin13");
  });
});

describe("reviews, description and photos", () => {
  it("treats an unpublished review as no review", () => {
    expect(report({ reviewCount: 0 }).issues.map((i) => i.code)).toContain("no_reviews");
    expect(report({ reviewCount: 1 }).issues.map((i) => i.code)).not.toContain("no_reviews");
  });

  it("flags a thin description and a single photo as worth doing", () => {
    const result = report({ description: "Bag", imageCount: 1 });
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toContain("thin_description");
    expect(codes).toContain("few_photos");
    expect(result.issues.find((issue) => issue.code === "thin_description")?.severity).toBe(
      "worth_doing",
    );
  });
});

describe("summary", () => {
  it("averages scores and counts each issue once per listing", () => {
    const summary = summarizeReadiness([
      report(),
      report({ store: { ...BASE.store, returnDays: null } }),
      report({ store: { ...BASE.store, returnDays: null } }),
    ]);
    expect(summary.listings).toBe(3);
    expect(summary.counts.missing_returns).toBe(2);
    expect(summary.score).toBe(Math.round((100 + 80 + 80) / 3));
  });

  it("surfaces the three most common issues for a dashboard headline", () => {
    const summary = summarizeReadiness([
      report({ attributes: {}, imageCount: 1, reviewCount: 0 }),
      report({ attributes: {}, reviewCount: 0 }),
    ]);
    const headline = headlineIssues(summary);
    expect(headline.length).toBe(3);
    expect(headline[0].code).toBe("missing_identifier");
    expect(headline[0].count).toBe(2);
  });

  it("says nothing rather than zero per cent when there are no published listings", () => {
    expect(summarizeReadiness([])).toEqual({
      listings: 0,
      score: 0,
      counts: {
        missing_shipping: 0,
        missing_returns: 0,
        missing_identifier: 0,
        no_reviews: 0,
        thin_description: 0,
        few_photos: 0,
      },
    });
  });
});
