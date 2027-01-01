import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { dailyStats, merchants, products, stores, users } from "~/lib/db/schema";
import { utcDay } from "./rollup";
import { notify } from "~/modules/notifications/service";

/**
 * The monthly insights report (docs/jiji-feature-gap-analysis.md §2.6 #40).
 *
 * Jiji sells a "Seller Insights" report as a paid extra. The numbers behind it
 * are not new here: `analytics/rollup.ts` already attributes every view and
 * every WhatsApp click to a UTC day, and `series.ts` already turns that into a
 * 7-day chart for the dashboard. What is missing is the *monthly* view and the
 * fact that nobody looks at a dashboard they have to remember to open.
 *
 * The report exists because of that last part. A vendor who checks their stats
 * twice a week learns what is working; a vendor who never opens the dashboard
 * concludes the platform does nothing for them and leaves. An email on the 1st
 * is the cheapest possible answer, and it costs one query.
 *
 * Everything here is a number the platform actually recorded. Nothing is
 * estimated, extrapolated or modelled — a report that invents a "reach" figure
 * a vendor cannot check against their WhatsApp is worse than no report, and
 * this platform's whole credibility rests on never claiming a number it did not
 * measure.
 */

export type InsightListing = {
  id: string;
  name: string;
  slug: string;
  views: number;
  waClicks: number;
};

export type VendorInsights = {
  storeId: string;
  storeTitle: string;
  storeSlug: string;
  /** The month covered, as a label: "December 2026". */
  monthLabel: string;
  /** The UTC day the report window starts. */
  fromDay: string;
  views: number;
  waClicks: number;
  /** WhatsApp clicks per view, as a percentage. Null when there were no views. */
  chatRate: number | null;
  /** The single busiest day, or null when the vendor had no traffic at all. */
  bestDay: { day: string; views: number; waClicks: number } | null;
  /** The vendor's top listings by views in the window, at most 5. */
  topListings: InsightListing[];
  /** Listings with no views at all in the window — the ones worth a nudge. */
  quietListings: number;
  /** The previous month's views, for the "vs last month" line. */
  previousViews: number;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** The month label for a report generated on `now`: the month that just ended. */
export function reportMonthLabel(now: Date): string {
  // A report sent on the 1st covers the month that just closed, not the one
  // that is three hours old.
  const closed = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${MONTHS[closed.getUTCMonth()]} ${closed.getUTCFullYear()}`;
}

/** The UTC day the report window starts: the first of the month before `now`. */
export function reportFromDay(now: Date): string {
  return utcDay(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
}

/**
 * The vendor's month, as numbers.
 *
 * `storeId` is the store the report is about. A vendor with several stores gets
 * one report per store, because the numbers mean nothing pooled — "you had 400
 * views" is not actionable when two shops share the figure.
 */
export async function getVendorInsights(
  db: Database,
  storeId: string,
  now = new Date(),
): Promise<VendorInsights | null> {
  const fromDay = reportFromDay(now);
  // The month before that, for the comparison line.
  const previousFrom = utcDay(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)));

  const [storeRows, dayRows, listingRows, previousRows] = await Promise.all([
    db
      .select({ title: stores.title, slug: stores.slug })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1),
    // Daily traffic for the window, oldest first.
    db
      .select({
        day: dailyStats.day,
        views: sql<number>`sum(${dailyStats.views})`,
        waClicks: sql<number>`sum(${dailyStats.waClicks})`,
      })
      .from(dailyStats)
      .where(and(eq(dailyStats.storeId, storeId), gte(dailyStats.day, fromDay)))
      .groupBy(dailyStats.day)
      .orderBy(dailyStats.day),
    // Per-listing movement inside the window, from the same rollup. A listing
    // with no row had no traffic at all, which is the point of the list.
    db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        views: sql<number>`coalesce(sum(${dailyStats.views}), 0)`,
        waClicks: sql<number>`coalesce(sum(${dailyStats.waClicks}), 0)`,
      })
      .from(products)
      .leftJoin(dailyStats, eq(dailyStats.productId, products.id))
      .where(
        and(
          eq(products.storeId, storeId),
          eq(products.status, "published"),
          sql`(${dailyStats.day} IS NULL OR ${dailyStats.day} >= ${fromDay})`,
        ),
      )
      .groupBy(products.id)
      .orderBy(desc(sql`coalesce(sum(${dailyStats.views}), 0)`)),
    db
      .select({ views: sql<number>`coalesce(sum(${dailyStats.views}), 0)` })
      .from(dailyStats)
      .where(
        and(
          eq(dailyStats.storeId, storeId),
          gte(dailyStats.day, previousFrom),
          sql`${dailyStats.day} < ${fromDay}`,
        ),
      ),
  ]);

  const store = storeRows[0];
  if (!store) return null;

  const views = dayRows.reduce((sum, row) => sum + Number(row.views ?? 0), 0);
  const waClicks = dayRows.reduce((sum, row) => sum + Number(row.waClicks ?? 0), 0);

  // The busiest day by views, with clicks as the tiebreak so two equal days
  // are not ordered arbitrarily between sends.
  const bestDay =
    dayRows.length === 0
      ? null
      : dayRows.reduce((best, row) =>
          Number(row.views ?? 0) > Number(best.views ?? 0) ||
          (Number(row.views ?? 0) === Number(best.views ?? 0) &&
            Number(row.waClicks ?? 0) > Number(best.waClicks ?? 0))
            ? row
            : best,
        );

  return {
    storeId,
    storeTitle: store.title,
    storeSlug: store.slug,
    monthLabel: reportMonthLabel(now),
    fromDay,
    views,
    waClicks,
    chatRate: views > 0 ? (waClicks / views) * 100 : null,
    bestDay: bestDay
      ? {
          day: bestDay.day,
          views: Number(bestDay.views ?? 0),
          waClicks: Number(bestDay.waClicks ?? 0),
        }
      : null,
    topListings: listingRows.slice(0, 5).map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      views: Number(row.views ?? 0),
      waClicks: Number(row.waClicks ?? 0),
    })),
    quietListings: listingRows.filter((row) => Number(row.views ?? 0) === 0).length,
    previousViews: Number(previousRows[0]?.views ?? 0),
  };
}

/** The stores a vendor owns, for the job that sends one report each. */
export async function listStoresForInsights(db: Database, userId: string) {
  return db
    .select({ id: stores.id, title: stores.title, slug: stores.slug })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
}

/**
 * The report as plain text.
 *
 * Plain text rather than HTML on purpose: a vendor reading this on a phone in
 * a market should get the numbers without a layout to load, and a plain-text
 * email is the one a WhatsApp-forwarded screenshot reads correctly.
 */
export function renderInsightsReport(insights: VendorInsights, origin: string): string {
  const lines: string[] = [
    `${insights.monthLabel} for ${insights.storeTitle}`,
    "",
    `${insights.views.toLocaleString("en-NG")} views`,
    `${insights.waClicks.toLocaleString("en-NG")} WhatsApp ${insights.waClicks === 1 ? "message" : "messages"}`,
  ];

  if (insights.chatRate !== null) {
    lines.push(`${insights.chatRate.toFixed(1)}% of viewers messaged you`);
  }

  if (insights.previousViews > 0 && insights.views > 0) {
    const change = ((insights.views - insights.previousViews) / insights.previousViews) * 100;
    const direction = change >= 0 ? "up" : "down";
    lines.push(`${Math.abs(change).toFixed(0)}% ${direction} on last month`);
  }

  if (insights.bestDay) {
    lines.push("", `Busiest day: ${insights.bestDay.day} (${insights.bestDay.views} views)`);
  }

  if (insights.topListings.length > 0) {
    lines.push("", "Most viewed listings:");
    for (const listing of insights.topListings) {
      const clicks = listing.waClicks === 1 ? "1 message" : `${listing.waClicks} messages`;
      lines.push(`- ${listing.name} (${listing.views} views, ${clicks})`);
    }
  }

  if (insights.quietListings > 0) {
    lines.push(
      "",
      `${insights.quietListings} ${insights.quietListings === 1 ? "listing had" : "listings had"} no views this month. A clearer photo or a more specific title usually fixes that.`,
    );
  }

  if (insights.views === 0) {
    lines.push(
      "",
      "No views this month. New listings get a fresh position in the newest-first feed — posting one is the fastest way to be seen.",
    );
  }

  lines.push(
    "",
    `${origin}/dashboard/insights`,
    "",
    "Bizz takes no commission and never holds your money. Every message here went to your own WhatsApp.",
  );

  return lines.join("\n");
}

/**
 * Send the monthly report to every vendor with a store, on the 1st.
 *
 * The cron fires daily, so this decides for itself whether today is the day —
 * a separate monthly schedule would be a second thing to configure and a
 * second thing to forget. The dedupe is by month, not by day: a retried run
 * on the same day cannot mail twice, and a run that failed on the 1st and
 * succeeded on the 2nd still sends exactly one report for that month.
 *
 * A vendor with no traffic still gets the report. "You had no views" is the
 * sentence that makes someone post a listing; silence is the sentence that
 * makes someone leave.
 */
export async function sendMonthlyInsights(
  db: Database,
  env: unknown,
  now = new Date(),
): Promise<{ sent: number; skipped: number }> {
  // The 1st of the month, in UTC, so the job does not depend on where the
  // Worker happens to be running.
  if (now.getUTCDate() !== 1) return { sent: 0, skipped: 0 };

  const month = utcDay(now).slice(0, 7);

  const vendors = await db
    .selectDistinct({ userId: merchants.ownerUserId, email: users.email })
    .from(merchants)
    .innerJoin(users, eq(users.id, merchants.ownerUserId))
    .where(sql`EXISTS (SELECT 1 FROM stores s WHERE s.merchant_id = ${merchants.id})`);

  let sent = 0;
  let skipped = 0;
  for (const vendor of vendors) {
    const storeRows = await listStoresForInsights(db, vendor.userId);
    for (const store of storeRows) {
      const insights = await getVendorInsights(db, store.id, now);
      if (!insights) {
        skipped++;
        continue;
      }

      const delivered = await notify(db, env, {
        userId: vendor.userId,
        kind: "system",
        title: `Your ${insights.monthLabel} insights are ready`,
        body: `${insights.views} views and ${insights.waClicks} WhatsApp messages for ${insights.storeTitle}.`,
        href: "/dashboard/insights",
        // One report per store per month, whatever happens to the cron.
        dedupeKey: `insights:${insights.storeId}:${month}`,
      });
      if (delivered.created) sent++;
      else skipped++;
    }
  }

  return { sent, skipped };
}
