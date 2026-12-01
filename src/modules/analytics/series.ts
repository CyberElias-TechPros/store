import { eq, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { dailyStats, merchants, products, statsCursors, stores } from "~/lib/db/schema";
import { utcDay, type Movement } from "./rollup";

/**
 * "Last 7 days" for the vendor dashboard (plan M4).
 *
 * The rollup Cron runs once a day, so today's row is missing until it fires.
 * Rather than show a vendor a zero for the day they are actually working, the
 * movement still sitting between the counters and the cursor is added to today
 * live. Once the Cron runs, the cursor advances and the live part becomes zero
 * — so the two never double count.
 */

export type DayPoint = Movement & { day: string };

/** The last `days` UTC days, oldest first, ending today. */
export function lastNDays(now: Date, days: number): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 86_400_000);
    out.push(utcDay(date));
  }
  return out;
}

/** Fill days with no traffic as explicit zeros so a chart has no gaps. */
export function toDaySeries(
  rows: Array<{ day: string; views: number; waClicks: number }>,
  days: string[],
): DayPoint[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  return days.map((day) => {
    const row = byDay.get(day);
    return { day, views: row?.views ?? 0, waClicks: row?.waClicks ?? 0 };
  });
}

/** Add unattributed movement to today's point. */
export function applyLiveToday(series: DayPoint[], today: string, live: Movement): DayPoint[] {
  return series.map((point) =>
    point.day === today
      ? { ...point, views: point.views + live.views, waClicks: point.waClicks + live.waClicks }
      : point,
  );
}

export function sumSeries(series: DayPoint[]): Movement {
  return series.reduce<Movement>(
    (acc, point) => ({
      views: acc.views + point.views,
      waClicks: acc.waClicks + point.waClicks,
    }),
    { views: 0, waClicks: 0 },
  );
}

export type VendorRange = {
  days: DayPoint[];
  totals: Movement;
  rangeLabel: string;
};

export async function getVendorRange(
  db: Database,
  userId: string,
  now = new Date(),
  days = 7,
): Promise<VendorRange> {
  const window = lastNDays(now, days);
  const today = utcDay(now);

  const [rows, liveRows] = await Promise.all([
    db
      .select({
        day: dailyStats.day,
        views: sql<number>`sum(${dailyStats.views})`,
        waClicks: sql<number>`sum(${dailyStats.waClicks})`,
      })
      .from(dailyStats)
      .innerJoin(stores, eq(dailyStats.storeId, stores.id))
      .innerJoin(merchants, eq(stores.merchantId, merchants.id))
      .where(sql`${merchants.ownerUserId} = ${userId} AND ${dailyStats.day} >= ${window[0]}`)
      .groupBy(dailyStats.day),
    db
      .select({
        views: sql<number>`sum(max(0, ${products.viewCount} - coalesce(${statsCursors.viewsSeen}, 0)))`,
        waClicks: sql<number>`sum(max(0, ${products.waClicks} - coalesce(${statsCursors.waClicksSeen}, 0)))`,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .innerJoin(merchants, eq(stores.merchantId, merchants.id))
      .leftJoin(statsCursors, eq(statsCursors.productId, products.id))
      .where(eq(merchants.ownerUserId, userId)),
  ]);

  // SUM returns NULL for a vendor with no products yet.
  const live: Movement = {
    views: Math.max(0, liveRows[0]?.views ?? 0),
    waClicks: Math.max(0, liveRows[0]?.waClicks ?? 0),
  };

  const series = applyLiveToday(toDaySeries(rows, window), today, live);

  return {
    days: series,
    totals: sumSeries(series),
    rangeLabel: `Last ${days} days`,
  };
}
