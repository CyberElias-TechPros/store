import { describe, expect, it } from "vitest";
import {
  BULK_DISMISS_LIMIT,
  BULK_REASON_MIN_LENGTH,
  planBulkDismiss,
} from "../../src/modules/moderation/bulk";

/**
 * The failure these tests exist for: one tap closes forty reports with no reason,
 * and the seller who filed them has nothing to appeal against because the trail
 * says "dismissed" and nothing else.
 */
const rows = [
  { id: "r1", status: "open" },
  { id: "r2", status: "open" },
  { id: "r3", status: "dismissed" },
];

describe("planBulkDismiss", () => {
  it("plans only the open reports and says why the rest were skipped", () => {
    const plan = planBulkDismiss(rows, {
      reportIds: ["r1", "r2", "r3", "gone"],
      reason: "duplicate reports of the same spam listing",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.dismiss).toEqual(["r1", "r2"]);
    expect(plan.skipped).toEqual([
      { id: "r3", why: "already dismissed" },
      { id: "gone", why: "report not found" },
    ]);
  });

  it("refuses a reason too short to appear in an audit trail", () => {
    const plan = planBulkDismiss(rows, { reportIds: ["r1"], reason: "spam" });
    expect(plan).toEqual({ ok: false, problem: "reason_too_short" });
    expect("spam".length).toBeLessThan(BULK_REASON_MIN_LENGTH);
  });

  it("refuses an empty selection", () => {
    expect(planBulkDismiss(rows, { reportIds: [], reason: "duplicate spam reports" })).toEqual({
      ok: false,
      problem: "no_reports",
    });
  });

  it("refuses more than the cap instead of silently truncating", () => {
    const many = Array.from({ length: BULK_DISMISS_LIMIT + 1 }, (_, index) => `r${index}`);
    expect(planBulkDismiss(rows, { reportIds: many, reason: "duplicate spam reports" })).toEqual({
      ok: false,
      problem: "too_many",
    });
  });

  it("dedupes a checkbox that submits twice", () => {
    const plan = planBulkDismiss(rows, {
      reportIds: ["r1", "r1", " r1 "],
      reason: "duplicate spam reports",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.dismiss).toEqual(["r1"]);
  });
});
