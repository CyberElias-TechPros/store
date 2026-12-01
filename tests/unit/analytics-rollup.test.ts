import { describe, expect, it } from "vitest";
import { computeMovement, utcDay } from "~/modules/analytics/rollup";
import { applyLiveToday, lastNDays, sumSeries, toDaySeries } from "~/modules/analytics/series";
import type { CounterSnapshot } from "~/modules/analytics/rollup";

const row = (over: Partial<CounterSnapshot> = {}): CounterSnapshot => ({
  productId: "p-1",
  storeId: "s-1",
  viewCount: 10,
  waClicks: 4,
  viewsSeen: 3,
  waClicksSeen: 1,
  ...over,
});

describe("utcDay", () => {
  it("uses the UTC calendar day, not the server's local one", () => {
    // 23:30 UTC on the 4th is the 5th in Lagos (UTC+1) — the rollup must not
    // move a day depending on where the worker happened to run.
    expect(utcDay(new Date("2026-03-04T23:30:00Z"))).toBe("2026-03-04");
    expect(utcDay(new Date("2026-03-05T00:30:00Z"))).toBe("2026-03-05");
  });
});

describe("computeMovement", () => {
  it("attributes only what moved since the cursor", () => {
    expect(computeMovement(row())).toEqual({ views: 7, waClicks: 3 });
  });

  it("treats a missing cursor as zero, so a first run attributes everything", () => {
    expect(computeMovement(row({ viewsSeen: null, waClicksSeen: null }))).toEqual({
      views: 10,
      waClicks: 4,
    });
  });

  it("reports no movement when nothing changed — re-running the job is free", () => {
    expect(computeMovement(row({ viewCount: 3, waClicks: 1 }))).toEqual({
      views: 0,
      waClicks: 0,
    });
  });

  it("clamps at zero when a restored backup shows lower counters", () => {
    // Attributing a negative day would silently subtract from a vendor's
    // history instead of failing loudly.
    expect(computeMovement(row({ viewCount: 1, waClicks: 0 }))).toEqual({
      views: 0,
      waClicks: 0,
    });
  });

  it("handles a half-migrated cursor (views seen, clicks not)", () => {
    expect(computeMovement(row({ waClicksSeen: null }))).toEqual({ views: 7, waClicks: 4 });
  });
});

describe("lastNDays", () => {
  it("ends today and runs oldest-first", () => {
    const days = lastNDays(new Date("2026-03-10T12:00:00Z"), 7);
    expect(days).toHaveLength(7);
    expect(days[6]).toBe("2026-03-10");
    expect(days[0]).toBe("2026-03-04");
  });

  it("crosses a month boundary", () => {
    expect(lastNDays(new Date("2026-03-02T00:00:00Z"), 3)).toEqual([
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
  });
});

describe("toDaySeries", () => {
  it("fills days with no traffic as explicit zeros so a chart has no gaps", () => {
    const days = ["2026-03-08", "2026-03-09", "2026-03-10"];
    const series = toDaySeries([{ day: "2026-03-09", views: 5, waClicks: 2 }], days);
    expect(series).toEqual([
      { day: "2026-03-08", views: 0, waClicks: 0 },
      { day: "2026-03-09", views: 5, waClicks: 2 },
      { day: "2026-03-10", views: 0, waClicks: 0 },
    ]);
  });

  it("ignores rows outside the requested window", () => {
    const series = toDaySeries([{ day: "2026-01-01", views: 99, waClicks: 99 }], ["2026-03-10"]);
    expect(series).toEqual([{ day: "2026-03-10", views: 0, waClicks: 0 }]);
  });
});

describe("applyLiveToday", () => {
  const days = ["2026-03-09", "2026-03-10"];

  it("adds unattributed movement to today only", () => {
    const series = toDaySeries([{ day: "2026-03-09", views: 5, waClicks: 2 }], days);
    const merged = applyLiveToday(series, "2026-03-10", { views: 3, waClicks: 1 });
    expect(merged).toEqual([
      { day: "2026-03-09", views: 5, waClicks: 2 },
      { day: "2026-03-10", views: 3, waClicks: 1 },
    ]);
  });

  it("stacks on top of a day the rollup has already partly written", () => {
    const series = toDaySeries([{ day: "2026-03-10", views: 4, waClicks: 1 }], days);
    const merged = applyLiveToday(series, "2026-03-10", { views: 2, waClicks: 0 });
    expect(merged[1]).toEqual({ day: "2026-03-10", views: 6, waClicks: 1 });
  });

  it("leaves the series alone when today is outside it", () => {
    const series = toDaySeries([], days);
    expect(applyLiveToday(series, "2026-03-11", { views: 7, waClicks: 7 })).toEqual(series);
  });
});

describe("sumSeries", () => {
  it("totals the window", () => {
    expect(
      sumSeries([
        { day: "a", views: 1, waClicks: 2 },
        { day: "b", views: 3, waClicks: 0 },
      ]),
    ).toEqual({ views: 4, waClicks: 2 });
  });

  it("totals an empty window as zero", () => {
    expect(sumSeries([])).toEqual({ views: 0, waClicks: 0 });
  });
});
