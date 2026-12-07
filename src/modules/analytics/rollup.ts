import type { Database } from "~/lib/db";

/**
 * Daily analytics rollup (plan M4), run by the Worker and Vercel schedules.
 *
 * `products.view_count` and `wa_clicks` are cumulative, which answers "how
 * popular is this?" but never "how did this week go?". The job attributes the
 * movement since it last ran to today's row, and `stats_cursors` records what
 * has already been attributed — that cursor is what makes the job safe to run
 * twice in a day, or to catch up after an outage, without double counting.
 */

/** UTC calendar day, `YYYY-MM-DD`. UTC keeps the day boundary stable. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export type CounterSnapshot = {
  productId: string;
  storeId: string;
  viewCount: number;
  waClicks: number;
  viewsSeen: number | null;
  waClicksSeen: number | null;
};

export type Movement = { views: number; waClicks: number };

/**
 * Movement since the cursor was last advanced, clamped at zero.
 *
 * Counters only rise in this schema, but a restored backup can present a lower
 * value than the cursor remembers. Attributing that as a negative day would
 * quietly subtract from a vendor's history, so it is reported as no movement.
 */
export function computeMovement(row: CounterSnapshot): Movement {
  return {
    views: Math.max(0, row.viewCount - (row.viewsSeen ?? 0)),
    waClicks: Math.max(0, row.waClicks - (row.waClicksSeen ?? 0)),
  };
}

export type RollupSummary = {
  day: string;
  products: number;
  views: number;
  waClicks: number;
  ranAt: string;
};

export async function runDailyRollup(db: Database, now = new Date()): Promise<RollupSummary> {
  const day = utcDay(now);

  const client = db.$client;
  // Measure and book the movement inside the same transaction, not from a
  // read performed before it. Overlapping schedulers/admin retries then see
  // each other's committed cursor and do not double count.
  const movement = `SELECT p.id, p.store_id, max(0, p.view_count - coalesce(c.views_seen, 0)) AS views,
    max(0, p.wa_clicks - coalesce(c.wa_clicks_seen, 0)) AS clicks
    FROM products p LEFT JOIN stats_cursors c ON c.product_id = p.id`;
  const [totals] = await client.batch<{ products: number; views: number; clicks: number }>([
    client.prepare(`SELECT count(*) AS products, coalesce(sum(views), 0) AS views,
      coalesce(sum(clicks), 0) AS clicks FROM (${movement}) WHERE views > 0 OR clicks > 0`),
    client
      .prepare(
        `INSERT INTO daily_stats (day, product_id, store_id, views, wa_clicks)
      SELECT ?, id, store_id, views, clicks FROM (${movement}) WHERE views > 0 OR clicks > 0
      ON CONFLICT (day, product_id) DO UPDATE SET views = daily_stats.views + excluded.views,
        wa_clicks = daily_stats.wa_clicks + excluded.wa_clicks`,
      )
      .bind(day),
    client
      .prepare(
        `INSERT INTO stats_cursors (product_id, views_seen, wa_clicks_seen, updated_at)
      SELECT p.id, p.view_count, p.wa_clicks, ? FROM products p
      LEFT JOIN stats_cursors c ON c.product_id = p.id
      WHERE p.view_count > coalesce(c.views_seen, 0) OR p.wa_clicks > coalesce(c.wa_clicks_seen, 0)
      ON CONFLICT (product_id) DO UPDATE SET views_seen = max(stats_cursors.views_seen, excluded.views_seen),
        wa_clicks_seen = max(stats_cursors.wa_clicks_seen, excluded.wa_clicks_seen), updated_at = excluded.updated_at`,
      )
      .bind(now.getTime()),
    client
      .prepare(
        `INSERT INTO analytics_rollup_health (id, last_run_ms) VALUES (1, ?)
      ON CONFLICT (id) DO UPDATE SET last_run_ms = max(analytics_rollup_health.last_run_ms, excluded.last_run_ms)`,
      )
      .bind(now.getTime()),
  ]);
  const total = totals.results[0];
  return {
    day,
    products: total?.products ?? 0,
    views: total?.views ?? 0,
    waClicks: total?.clicks ?? 0,
    ranAt: now.toISOString(),
  };
}
