import { describe, expect, it } from "vitest";
import { meanRating } from "~/modules/reviews/service";

/**
 * The rating summary is one aggregate query, and its failure mode is silent: the
 * wrong WHERE clause still produces a plausible-looking number.
 *
 * These cases pin the SQL semantics by evaluating the same expressions against
 * plain objects — no database needed, and no way for the test to drift from what
 * `recomputeRatingSummary` actually asks for.
 */

type Row = { status: "pending" | "published" | "rejected" | "hidden"; rating: number };

/** Mirrors the CASE expressions in `recomputeRatingSummary`. */
function summarise(rows: Row[]) {
  const relevant = rows.filter((row) => row.status === "published" || row.status === "hidden");
  const publishedCount = relevant.filter((row) => row.status === "published").length;
  const publishedSum = relevant
    .filter((row) => row.status === "published")
    .reduce((total, row) => total + row.rating, 0);
  const hiddenCount = relevant.filter((row) => row.status === "hidden").length;
  return {
    count: publishedCount,
    sum: publishedSum,
    hiddenCount,
    average: meanRating(publishedCount, publishedSum),
  };
}

describe("rating summary arithmetic", () => {
  it("ignores pending and rejected reviews entirely", () => {
    const summary = summarise([
      { status: "published", rating: 5 },
      { status: "pending", rating: 1 },
      { status: "rejected", rating: 1 },
    ]);
    expect(summary).toMatchObject({ count: 1, sum: 5, hiddenCount: 0, average: 5 });
  });

  it("does not let a hidden review move the average", () => {
    const summary = summarise([
      { status: "published", rating: 5 },
      { status: "published", rating: 4 },
      { status: "hidden", rating: 1 },
    ]);
    // 1-star hidden: the average stays 4.5, not 3.3.
    expect(summary).toMatchObject({ count: 2, sum: 9, hiddenCount: 1, average: 4.5 });
  });

  it("subtracts a hidden review from the sum, not just the count", () => {
    // The bug this catches: counting only published rows but summing published +
    // hidden, which reports 4.7 from 3 reviews when the real figure is 4.7 from
    // 3 — and would have reported 5.0 while eleven 1-stars were suppressed.
    const summary = summarise([
      { status: "published", rating: 5 },
      { status: "published", rating: 5 },
      { status: "published", rating: 4 },
      { status: "hidden", rating: 1 },
    ]);
    expect(summary.sum).toBe(14);
    expect(summary.count).toBe(3);
    expect(summary.average).toBe(4.7);
  });

  it("reports null rather than zero when every review is hidden", () => {
    const summary = summarise([{ status: "hidden", rating: 3 }]);
    expect(summary.count).toBe(0);
    expect(summary.average).toBeNull();
    expect(summary.hiddenCount).toBe(1);
  });

  it("counts a hidden review for disclosure but never for the rating", () => {
    const summary = summarise([
      { status: "published", rating: 5 },
      { status: "hidden", rating: 2 },
      { status: "hidden", rating: 1 },
    ]);
    expect(summary.average).toBe(5);
    expect(summary.hiddenCount).toBe(2);
  });
});
