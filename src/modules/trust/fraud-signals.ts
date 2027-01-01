import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { productImages, products, reports, stores } from "~/lib/db/schema";

/**
 * Listing risk signals — a triage queue, not a verdict (docs/jiji-feature-gap-analysis.md #23).
 *
 * The spec asked for AI-powered fraud detection. The honest version of that
 * today is arithmetic over data the platform already holds: how many people
 * reported a listing, how many enquiries it drew, how new the account is. Those
 * are the signals a fraudster cannot easily fake and a moderator cannot hold in
 * their head across a thousand listings.
 *
 * ### Why this is not a model, and must not be described as one
 *
 * A model trained on Nigerian marketplace fraud would need labelled fraud cases
 * Bizz does not have, and a confidence score with no training data behind it is
 * a number that looks like evidence. So this is a set of named, auditable
 * signals with published weights. A moderator can read why a listing surfaced,
 * which is the property that matters: an opaque score nobody can argue with is
 * worse than no score, because it cannot be appealed.
 *
 * ### Why it never acts on its own
 *
 * Every signal here is a reason to look, not a reason to suspend. A listing with
 * a high score is *queued*, and a human decides. Automated suspension of a real
 * seller on a heuristic is the failure mode this whole design avoids.
 */

/** One signal, and why it fired. */
export type RiskSignal = {
  id: string;
  label: string;
  weight: number;
  detail: string;
};

export type RiskAssessment = {
  productId: string;
  score: number;
  /** What to do with it. Nothing here is a punishment. */
  action: "none" | "review" | "queue";
  signals: RiskSignal[];
};

/**
 * A report that was dismissed is evidence about the reporter, not the listing —
 * so only unresolved reports count. This is the same distinction the moderation
 * queue already draws, and reusing it keeps one rule rather than two.
 */
export async function assessListing(db: Database, productId: string): Promise<RiskAssessment> {
  const signals: RiskSignal[] = [];

  const [row] = await db
    .select({
      id: products.id,
      storeId: products.storeId,
      createdAt: products.createdAt,
      priceMinor: products.priceMinor,
      waClicks: products.waClicks,
      viewCount: products.viewCount,
      status: products.status,
    })
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  if (!row) {
    return { productId, score: 0, action: "none", signals: [] };
  }

  // 1. Unresolved reports. The strongest signal the platform has, because it is
  // a human being who saw something wrong.
  const unresolved = await unresolvedReports(db, productId);
  if (unresolved > 0) {
    signals.push({
      id: "reports",
      label: `${unresolved} unresolved report${unresolved === 1 ? "" : "s"}`,
      weight: Math.min(60, 25 * unresolved),
      detail: "A buyer or another vendor flagged this listing and no moderator has ruled on it.",
    });
  }

  // 2. A price far below its own category's median. The classic advance-fee
  // pattern: a laptop at a tenth of the market price exists to collect a
  // deposit, not to be sold.
  const below = await priceBelowMedian(db, productId, row.priceMinor);
  if (below !== null && below >= 0.8) {
    signals.push({
      id: "price_far_below_median",
      label: `Price is ${Math.round(below * 100)}% below the category median`,
      weight: 35,
      detail:
        "A price far under the market is how an advance-fee listing gets attention. It may also be a genuine clearance, which is why this queues rather than suspends.",
    });
  }

  // 3. A brand-new store with a high-click listing. A fraudster's whole window
  // is the time between the first click and the first report.
  const [store] = await db
    .select({ id: stores.id, createdAt: stores.createdAt, viewCount: stores.viewCount })
    .from(stores)
    .where(eq(stores.id, row.storeId))
    .limit(1);
  if (store) {
    const ageDays = (Date.now() - new Date(store.createdAt).getTime()) / 86_400_000;
    if (ageDays < 7 && row.waClicks >= 25) {
      signals.push({
        id: "new_store_many_clicks",
        label: `${row.waClicks} clicks on a ${ageDays < 1 ? "new" : `${Math.floor(ageDays)}-day-old`} store`,
        weight: 20,
        detail:
          "A new store drawing clicks fast is normal for a real opening and is also the pattern an advance-fee listing follows.",
      });
    }
  }

  // 4. The same photo across several listings. Duplicate images are the cheapest
  // thing to check and the most common thing a relisted scam shares.
  const duplicates = await duplicateImageListings(db, productId);
  if (duplicates > 1) {
    signals.push({
      id: "duplicate_image",
      label: `Photo used on ${duplicates} listings`,
      weight: 20,
      detail:
        "The same photo on several listings is how a seller reposts a popular item — and how a scam keeps one picture in front of many buyers.",
    });
  }

  // 5. No store views at all but enquiries arriving. A listing that is being
  // contacted without ever being seen is being reached some other way, which is
  // worth a moderator's eye.
  if (store && row.waClicks > 0 && store.viewCount === 0) {
    signals.push({
      id: "enquiries_without_store_views",
      label: "Enquiries but no store views",
      weight: 15,
      detail: "Buyers are contacting this listing without ever opening its store page.",
    });
  }

  const score = signals.reduce((sum, signal) => sum + signal.weight, 0);
  return {
    productId,
    score,
    action: score >= 60 ? "queue" : score >= 30 ? "review" : "none",
    signals,
  };
}

/** Unresolved reports against a listing. Dismissed ones do not count. */
export async function unresolvedReports(db: Database, productId: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)` })
    .from(reports)
    .where(
      and(
        eq(reports.targetType, "product"),
        eq(reports.targetId, productId),
        eq(reports.status, "open"),
      ),
    );
  return rows[0]?.count ?? 0;
}

/**
 * How far below its category's median this listing is priced, as a fraction.
 *
 * Returns null when the listing has no category or the category is too thin to
 * have a median worth comparing against — five listings is not a market, and
 * comparing against it would flag every cheap item in a small category.
 */
export async function priceBelowMedian(
  db: Database,
  productId: string,
  priceMinor: number,
): Promise<number | null> {
  const [product] = await db
    .select({ categoryId: products.categoryId })
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  if (!product?.categoryId) return null;

  const rows = await db
    .select({ priceMinor: products.priceMinor })
    .from(products)
    .where(
      and(
        eq(products.categoryId, product.categoryId),
        eq(products.status, "published"),
        sql`${products.priceMinor} > 0`,
      ),
    )
    .orderBy(products.priceMinor)
    .limit(200);
  if (rows.length < 5) return null;

  const middle = Math.floor(rows.length / 2);
  const median =
    rows.length % 2 === 0
      ? (rows[middle - 1]!.priceMinor + rows[middle]!.priceMinor) / 2
      : rows[middle]!.priceMinor;
  if (median <= 0) return null;

  const fraction = (median - priceMinor) / median;
  return fraction > 0 ? fraction : null;
}

/** How many published listings share this listing's first photo. */
export async function duplicateImageListings(db: Database, productId: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)` })
    .from(productImages)
    .innerJoin(products, eq(productImages.productId, products.id))
    .where(
      and(
        eq(products.status, "published"),
        sql`${productImages.r2Key} = (SELECT pi.r2_key FROM product_images pi WHERE pi.product_id = ${productId} ORDER BY pi.sort_order LIMIT 1)`,
      ),
    );
  return rows[0]?.count ?? 0;
}

/**
 * The listings worth a moderator's attention, highest score first.
 *
 * Capped rather than "everything above a threshold": a queue that returns four
 * thousand rows is not a queue, and the admin page that renders it would be
 * unusable.
 */
export async function riskQueue(
  db: Database,
  limit = 25,
): Promise<{ productId: string; storeTitle: string; name: string; score: number }[]> {
  // Signals are cheap to compute in SQL; the per-listing detail is fetched for
  // the shortlist only. Filtering in the database keeps the queue fast while
  // `assessListing` stays the one place the weights are written down.
  const candidates = await db
    .select({
      id: products.id,
      name: products.name,
      storeTitle: stores.title,
      openReports: sql<number>`(SELECT count(*) FROM reports r WHERE r.target_type = 'product' AND r.target_id = ${products.id} AND r.status = 'open')`,
      clicks: products.waClicks,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(eq(products.status, "published"))
    .orderBy(desc(products.waClicks))
    .limit(500);

  const scored = await Promise.all(
    candidates.map(async (candidate) => {
      const assessment = await assessListing(db, candidate.id);
      return { ...candidate, score: assessment.score };
    }),
  );

  return scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => ({
      productId: row.id,
      storeTitle: row.storeTitle,
      name: row.name,
      score: row.score,
    }));
}
