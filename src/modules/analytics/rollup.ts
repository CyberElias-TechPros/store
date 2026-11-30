import { eq, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { dailyStats, products, statsCursors, stores } from "~/lib/db/schema";

/**
 * Daily analytics rollup (plan M4), driven by the Cron in workers/app.ts.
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

/** Two statements per product; D1 allows 100 per batch. */
const PRODUCTS_PER_BATCH = 40;

function chunked<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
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

  const rows = await db
    .select({
      productId: products.id,
      storeId: products.storeId,
      viewCount: products.viewCount,
      waClicks: products.waClicks,
      viewsSeen: statsCursors.viewsSeen,
      waClicksSeen: statsCursors.waClicksSeen,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .leftJoin(statsCursors, eq(statsCursors.productId, products.id));

  const moved = rows
    .map((row) => ({ row, movement: computeMovement(row) }))
    .filter(({ movement }) => movement.views > 0 || movement.waClicks > 0);

  const totals = moved.reduce<Movement>(
    (acc, { movement }) => ({
      views: acc.views + movement.views,
      waClicks: acc.waClicks + movement.waClicks,
    }),
    { views: 0, waClicks: 0 },
  );

  // Both statements for a product must land together: advancing a cursor
  // without writing the day would lose the traffic, and writing the day without
  // advancing the cursor would double count it on the next run.
  //
  // `db.transaction()` is NOT an option here — drizzle's D1 session implements
  // it by issuing `BEGIN`, which D1 rejects ("use the batch API instead"). D1's
  // own atomic primitive is `.batch()`, so the work is chunked to stay under
  // its 100-statement limit. Each chunk is all-or-nothing, which preserves the
  // per-product invariant; if a later chunk fails, the committed chunks stay
  // consistent and a re-run simply continues from their cursors.
  for (const chunk of chunked(moved, PRODUCTS_PER_BATCH)) {
    const statements = chunk.flatMap(({ row, movement }) => [
      db
        .insert(dailyStats)
        .values({
          day,
          productId: row.productId,
          storeId: row.storeId,
          views: movement.views,
          waClicks: movement.waClicks,
        })
        .onConflictDoUpdate({
          target: [dailyStats.day, dailyStats.productId],
          set: {
            views: sql`${dailyStats.views} + ${movement.views}`,
            waClicks: sql`${dailyStats.waClicks} + ${movement.waClicks}`,
          },
        }),
      db
        .insert(statsCursors)
        .values({
          productId: row.productId,
          viewsSeen: row.viewCount,
          waClicksSeen: row.waClicks,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: statsCursors.productId,
          set: {
            viewsSeen: row.viewCount,
            waClicksSeen: row.waClicks,
            updatedAt: now,
          },
        }),
    ]);

    // drizzle types batch() as a non-empty tuple; this array is built after the
    // length check above, so the cast is sound.
    await db.batch(statements as unknown as Parameters<Database["batch"]>[0]);
  }

  return {
    day,
    products: moved.length,
    views: totals.views,
    waClicks: totals.waClicks,
    ranAt: now.toISOString(),
  };
}
