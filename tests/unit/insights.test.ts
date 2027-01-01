import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "~/lib/db";
import { dailyStats, products } from "~/lib/db/schema";
import {
  getVendorInsights,
  renderInsightsReport,
  reportFromDay,
  reportMonthLabel,
  sendMonthlyInsights,
} from "~/modules/analytics/insights";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

/**
 * The monthly insights report (docs/jiji-feature-gap-analysis.md §2.6 #40).
 *
 * Jiji sells a "Seller Insights" report as a paid extra. The numbers behind it
 * are not new here — the daily rollup already attributes every view and every
 * WhatsApp click to a UTC day — but a dashboard a vendor has to remember to
 * open is a dashboard most vendors never open.
 *
 * The rule these cases pin: every figure is one the platform recorded. Nothing
 * is estimated, extrapolated or modelled, because a report that invents a
 * "reach" number a vendor cannot check against their WhatsApp is worse than no
 * report at all.
 */

const MARY_STORE = "00000000-0000-4000-8000-000000000021";

async function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), "insights-"));
  const raw = (await openPreviewDatabase(join(dir, "store.db"))) as D1Database;
  const db = getDb({ DB: raw } as CloudflareEnvironment);
  return { db, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Record views and WhatsApp clicks for one listing on one UTC day. */
async function record(
  db: ReturnType<typeof getDb>,
  day: string,
  views: number,
  waClicks: number,
  productId: string,
) {
  await db.insert(dailyStats).values({
    day,
    productId,
    storeId: MARY_STORE,
    views,
    waClicks,
  });
}

async function publishedProduct(db: ReturnType<typeof getDb>) {
  const [product] = await db
    .select()
    .from(products)
    .where(eq(products.storeId, MARY_STORE))
    .limit(1);
  return product!;
}

describe("the report window", () => {
  it("covers the month that just closed, not the one that is hours old", () => {
    // A report sent on the 1st covers the month that ended yesterday.
    expect(reportMonthLabel(new Date("2026-12-01T06:00:00Z"))).toBe("November 2026");
    expect(reportFromDay(new Date("2026-12-01T06:00:00Z"))).toBe("2026-11-01");
  });

  it("handles January without rolling back to December of the same year", () => {
    expect(reportMonthLabel(new Date("2027-01-01T00:00:00Z"))).toBe("December 2026");
    expect(reportFromDay(new Date("2027-01-01T00:00:00Z"))).toBe("2026-12-01");
  });
});

describe("getVendorInsights", () => {
  it("totals the month's views and messages from the rollup", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await publishedProduct(db);
      await record(db, "2026-11-03", 40, 6, product.id);
      await record(db, "2026-11-17", 25, 2, product.id);

      const insights = await getVendorInsights(db, MARY_STORE, new Date("2026-12-01T06:00:00Z"));
      expect(insights).not.toBeNull();
      expect(insights!.views).toBe(65);
      expect(insights!.waClicks).toBe(8);
      expect(insights!.chatRate).toBeCloseTo((8 / 65) * 100, 5);
    } finally {
      cleanup();
    }
  });

  it("names the busiest day, with clicks breaking a tie", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const product = await publishedProduct(db);
      await record(db, "2026-11-05", 10, 1, product.id);
      await record(db, "2026-11-06", 10, 4, product.id);

      const insights = await getVendorInsights(db, MARY_STORE, new Date("2026-12-01T06:00:00Z"));
      // Equal views, so the day with more messages wins — otherwise the report
      // would pick a different "busiest day" between sends.
      expect(insights!.bestDay?.day).toBe("2026-11-06");
    } finally {
      cleanup();
    }
  });

  it("counts listings with no views at all, which is the actionable number", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const [seen] = await db
        .select()
        .from(products)
        .where(eq(products.storeId, MARY_STORE))
        .limit(1);
      const [unseen] = await db
        .select()
        .from(products)
        .where(eq(products.storeId, MARY_STORE))
        .limit(2)
        .then((rows) => [rows[1]!]);
      await record(db, "2026-11-10", 12, 3, seen!.id);

      const insights = await getVendorInsights(db, MARY_STORE, new Date("2026-12-01T06:00:00Z"));
      // `unseen` has no row at all, which is exactly what the rollup records for
      // a listing nobody looked at — and it must not be offered as a "most
      // viewed" listing just because it exists.
      expect(insights!.quietListings).toBeGreaterThanOrEqual(1);
      expect(insights!.topListings.some((l) => l.id === seen!.id)).toBe(true);
      expect(insights!.topListings.some((l) => l.id === unseen!.id)).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("reports a zero month honestly rather than inventing a baseline", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const insights = await getVendorInsights(db, MARY_STORE, new Date("2026-12-01T06:00:00Z"));
      expect(insights!.views).toBe(0);
      expect(insights!.chatRate).toBeNull();
      expect(insights!.bestDay).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("returns null for a store that does not exist", async () => {
    const { db, cleanup } = await freshDb();
    try {
      expect(
        await getVendorInsights(db, "00000000-0000-4000-8000-0000000000ff", new Date()),
      ).toBeNull();
    } finally {
      cleanup();
    }
  });
});

describe("renderInsightsReport", () => {
  const base = {
    storeId: "s1",
    storeTitle: "Mary Fashion",
    storeSlug: "mary-fashion",
    monthLabel: "November 2026",
    fromDay: "2026-11-01",
    views: 120,
    waClicks: 9,
    chatRate: 7.5,
    bestDay: { day: "2026-11-12", views: 20, waClicks: 2 },
    topListings: [{ id: "p1", name: "Ankara tote", slug: "ankara-tote", views: 80, waClicks: 6 }],
    quietListings: 3,
    previousViews: 100,
  };

  it("states the month, the views and the messages", () => {
    const text = renderInsightsReport(base, "https://bizz.name.ng");
    expect(text).toContain("November 2026 for Mary Fashion");
    expect(text).toMatch(/120 views/);
    expect(text).toMatch(/9 WhatsApp messages/);
  });

  it("says what the no-commission rule means, because that is the pitch", () => {
    const text = renderInsightsReport(base, "https://bizz.name.ng");
    expect(text).toMatch(/no commission/i);
  });

  it("tells a vendor with no views what to do about it", () => {
    const text = renderInsightsReport(
      { ...base, views: 0, waClicks: 0, chatRate: null, bestDay: null, topListings: [] },
      "https://bizz.name.ng",
    );
    expect(text).toMatch(/no views this month/i);
    expect(text).toMatch(/posting one/i);
  });
});

describe("sendMonthlyInsights", () => {
  it("does nothing on a day that is not the 1st", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const outcome = await sendMonthlyInsights(db, undefined, new Date("2026-12-15T06:00:00Z"));
      expect(outcome.sent).toBe(0);
      expect(outcome.skipped).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("sends one report per store on the 1st, and not twice", async () => {
    const { db, cleanup } = await freshDb();
    try {
      const outcome = await sendMonthlyInsights(db, undefined, new Date("2026-12-01T06:00:00Z"));
      expect(outcome.sent).toBeGreaterThan(0);

      // The dedupe key is per month, so a retried run cannot mail twice.
      const second = await sendMonthlyInsights(db, undefined, new Date("2026-12-01T07:00:00Z"));
      expect(second.sent).toBe(0);
    } finally {
      cleanup();
    }
  });
});
