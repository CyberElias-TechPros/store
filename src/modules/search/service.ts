import { catalogueDisplayName } from "~/modules/seo/catalogue-copy";
import { activePromotion, SQL_UTC_NOW } from "~/modules/monetization/promotion";
import { TOP_RANK_TERM } from "~/modules/monetization/top-placements";
import { listSponsoredRows } from "~/modules/monetization/sponsored";
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Database } from "~/lib/db";
import type { PublicProductSummary } from "~/modules/storefront/service";
import { SEARCH_PAGE_SIZE, type SearchFilters, type SortKey } from "./query";
import { isPricePeriod, isPriceType, toListingKind } from "~/modules/listings/kinds";
import { cityFilterSql, stateFilterSql } from "~/modules/locations/service";

/**
 * Full-text product search over the FTS5 index (migrations/0002_products_fts.sql).
 *
 * The join direction is the whole performance story here. Writing this as
 * `FROM products LEFT JOIN (…MATCH…) f` — the obvious shape, and the one that
 * keeps a single code path — makes SQLite drive from `products` and probe the
 * FTS virtual table once per published row. Measured on a 572-product catalogue:
 *
 *   products-first :  14ms (ankara)   33ms (no match)   69ms (perf500)
 *   fts-first      :   0ms (ankara)    1ms (no match)    1ms (perf500)
 *
 * Note the no-match case was the *slowest* of all: every row still paid for a
 * probe that found nothing. So the two access paths are written separately,
 * because they genuinely are different — with a query the index must drive, and
 * without one there is nothing to drive from but `products`.
 */

export type SearchPage = {
  items: PublicProductSummary[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  hasQuery: boolean;
  /**
   * Sponsored rows shown above the results (#38). A separate list on purpose: a
   * sponsored row is not a search result, and merging it into `items` would let
   * a caller render it without the label the feature requires.
   */
  sponsored: Awaited<ReturnType<typeof listSponsoredRows>>;
};

type SearchRow = {
  id: string;
  promoted: number;
  /** Count of live TOP slots, so 0/1 rather than a boolean. */
  topSlot: number;
  slug: string;
  name: string;
  description: string | null;
  price_minor: number;
  currency: string;
  stock_status: "in_stock" | "out_of_stock";
  stock_quantity: number | null;
  compare_at_price_minor: number | null;
  moq: number | null;
  wholesale_price_minor: number | null;
  listing_type: string;
  price_type: string;
  price_period: string | null;
  condition: string | null;
  published_at: number | null;
  store_slug: string;
  store_title: string;
  store_city: string | null;
  store_state: string | null;
  store_country: string;
  image: string | null;
};

/** Sort orders are a closed whitelist mapped to literal SQL — nothing a visitor
 * types is ever concatenated into ORDER BY. */
const SORT_SQL: Record<Exclude<SortKey, "relevance" | "distance">, SQL> = {
  newest: sql`p.published_at DESC, p.created_at DESC`,
  price_asc: sql`p.price_minor ASC, p.published_at DESC`,
  price_desc: sql`p.price_minor DESC, p.published_at DESC`,
};

/**
 * Distance ordering from a buyer's chosen area (#2).
 *
 * The haversine in SQL, against the store's canonical city coordinates. Stores
 * with no coordinates sort last under `ASC` — a vendor whose city is not in the
 * dataset still appears, just after the ones we can place. Dropping them would
 * hide a real listing; treating them as zero would put them first.
 *
 * `min(1.0, …)` guards the `asin` argument: floating-point error can push it
 * just past 1, and `asin` of anything above 1 is NULL, which would drop a
 * listing for being *exactly* at the origin.
 */
function distanceSortSql(origin: { lat: number; lng: number }): SQL {
  return sql`6371 * 2 * asin(min(1.0, sqrt(
      pow(sin(radians(${origin.lat}) - c.latitude) / 2, 2)
      + cos(radians(${origin.lat})) * cos(radians(c.latitude))
        * pow(sin(radians(${origin.lng}) - c.longitude) / 2, 2)
    ))) ASC`;
}

/** Relevance, with genuine interest as the tiebreak so two equal matches are
 * not ordered arbitrarily between requests. */
const RELEVANCE_SQL = sql`bm25(products_fts) ASC, p.wa_clicks DESC, p.published_at DESC`;

/**
 * Active-promotion rank — the *leading* order key so paid boosts and priority
 * plans float to the top of every sort. A product currently under an active
 * `product_boosts` row ranks above one that is not; an active boost in a paid
 * (verified pro/business) store ranks above an active boost in a free store;
 * everything else sits below. The subquery is bounded (`product_boosts` is
 * small, and it only runs against the matched rows) so the cost is negligible.
 * Comparison uses ISO-8601 strings, matching how boosts are written.
 */
const featured = activePromotion(sql`p.id`, sql`s.id`, "featured");
const planPriority = sql`(s.plan IN ('pro', 'business') AND s.verified = 1
  AND (s.plan_expires_at IS NULL OR s.plan_expires_at > ${SQL_UTC_NOW}))`;
// A TOP slot (docs/jiji-feature-gap-analysis.md #36) outranks both an ordinary
// boost and a priority plan. It is weighted above `featured` so the ordering is
// top > featured > plan priority > organic, which is the order Jiji sells them
// in and the order a buyer reads a page in.
const topSlot = TOP_RANK_TERM(sql`p.id`);
const BOOST_RANK_SQL = sql`(${topSlot}) * 100 + (${featured}) * 10 + (${planPriority})`;

/** Relevance needs a MATCH to rank against; fall back when there is none. */
export function effectiveSort(filters: SearchFilters): SortKey {
  if (filters.fts) return filters.sort;
  return filters.sort === "relevance" ? "newest" : filters.sort;
}

function orderClause(filters: SearchFilters): SQL {
  const sort = effectiveSort(filters);
  // Boost/priority rank leads every sort; within the same rank the chosen
  // ordering (relevance/newest/price) decides the tiebreak.
  const tail =
    sort === "relevance"
      ? RELEVANCE_SQL
      : sort === "distance"
        ? // No origin means no distance to order by, so fall back to recency
          // rather than ordering every row by NULL — which is every row tied,
          // i.e. an arbitrary page that looks deliberate.
          filters.near
          ? distanceSortSql(filters.near)
          : SORT_SQL.newest
        : SORT_SQL[sort];
  return sql`${BOOST_RANK_SQL} DESC, ${tail}`;
}

/** Structured filters — identical on both paths, applied to the real columns. */
function buildConditions(filters: SearchFilters): SQL {
  const conditions: SQL[] = [sql`p.status = 'published'`, sql`s.status = 'published'`];

  if (filters.category) conditions.push(sql`c.slug = ${filters.category}`);
  if (filters.group) conditions.push(sql`c.group_slug = ${filters.group}`);
  // Place filters resolve through the canonical location tables, so "PH",
  // "port-harcourt" and "Port Harcourt" are one filter, and "Lagos" includes
  // Lekki, Ikeja and the rest of the metro.
  if (filters.city) {
    conditions.push(
      cityFilterSql(filters.city, { cityId: sql`s.city_id`, city: sql`s.city` }, filters.country),
    );
  }
  if (filters.state) {
    conditions.push(
      stateFilterSql(
        filters.state,
        { stateId: sql`s.state_id`, state: sql`s.state` },
        filters.country,
      ),
    );
  }
  if (filters.country) conditions.push(sql`s.country = ${filters.country}`);
  if (filters.inStockOnly) conditions.push(sql`p.stock_status = 'in_stock'`);
  // The condition filter. Applied to the promoted column (migration 0025), not
  // to `attributes_json`: filtering on JSON would be a per-row parse on every
  // search, and it cannot use the index. The value is already validated
  // against the kinds' own vocabulary by `parseConditionFilter`, so this is a
  // bound parameter and never a caller-supplied fragment.
  if (filters.condition) conditions.push(sql`p.condition = ${filters.condition}`);
  // Pay on delivery, from the vendor's declared answer (migration 0027). A shop
  // that never filled the field in is excluded rather than assumed either way —
  // the same rule that governs every other declared term.
  if (filters.payOnDeliveryOnly) conditions.push(sql`s.pay_on_delivery = 1`);
  // Deals (docs/jiji-feature-gap-analysis.md #5). The predicate is the same one
  // `discountFor` applies, so a listing appears here exactly when the product
  // page would render a saving for it: a vendor who typed the same number twice
  // has not made an offer, and a previous price below the current one is a price
  // rise rather than a discount.
  if (filters.dealsOnly)
    conditions.push(
      sql`p.compare_at_price_minor is not null and p.compare_at_price_minor > p.price_minor`,
    );
  if (filters.minPriceMinor != null)
    conditions.push(sql`p.price_minor >= ${filters.minPriceMinor}`);
  if (filters.maxPriceMinor != null)
    conditions.push(sql`p.price_minor <= ${filters.maxPriceMinor}`);

  return sql.join(conditions, sql` AND `);
}

function buildFromWhere(filters: SearchFilters, hiddenStoreIds: string[]): SQL {
  // A buyer who has hidden a store should not see it again on this page. The
  // filter is applied here rather than in JS so it survives paging: filtering
  // after the fact would return a short page and the buyer would think the
  // category had run out.
  const hidden =
    hiddenStoreIds.length > 0
      ? sql` AND s.id NOT IN (${sql.join(
          hiddenStoreIds.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql``;

  if (filters.fts) {
    return sql`
      FROM products_fts
      INNER JOIN products AS p ON p.rowid = products_fts.rowid
      INNER JOIN stores AS s ON s.id = p.store_id
      LEFT JOIN categories AS c ON c.id = p.category_id
      WHERE products_fts MATCH ${filters.fts} AND ${buildConditions(filters)}${hidden}
    `;
  }
  return sql`
    FROM products AS p
    INNER JOIN stores AS s ON s.id = p.store_id
    LEFT JOIN categories AS c ON c.id = p.category_id
    WHERE ${buildConditions(filters)}${hidden}
  `;
}

const SELECT_COLUMNS = sql`
  (${featured} OR ${planPriority}) AS promoted,
  (${topSlot}) AS top_slot,
  p.id, p.slug, p.name, p.description, p.price_minor, p.currency, p.stock_status, p.listing_type,
  p.price_type, p.price_period, p.stock_quantity, p.compare_at_price_minor,
  p.moq, p.wholesale_price_minor, p.condition, p.published_at,
  s.slug AS store_slug, s.title AS store_title, s.city AS store_city,
  s.state AS store_state, s.country AS store_country,
  (
    SELECT pi.r2_key FROM product_images AS pi
    WHERE pi.product_id = p.id
    ORDER BY pi.sort_order ASC LIMIT 1
  ) AS image
`;

export async function searchProducts(
  db: Database,
  filters: SearchFilters,
  /** Store ids this buyer has hidden (#22). Empty for a signed-out visitor. */
  hiddenStoreIds: string[] = [],
): Promise<SearchPage> {
  const pageSize = SEARCH_PAGE_SIZE;
  const offset = (filters.page - 1) * pageSize;
  const fromWhere = buildFromWhere(filters, hiddenStoreIds);

  const [rows, countRows] = await Promise.all([
    db.all<SearchRow>(sql`
      SELECT ${SELECT_COLUMNS}
      ${fromWhere}
      ORDER BY ${orderClause(filters)}
      LIMIT ${pageSize} OFFSET ${offset}
    `),
    db.all<{ total: number }>(sql`SELECT count(*) AS total ${fromWhere}`),
  ]);

  const total = countRows[0]?.total ?? 0;

  // Sponsored rows sit *above* the organic results, which is the whole product
  // (#38). They are fetched separately rather than mixed into the ranking
  // because a paid position is not a ranking decision — the auction decided it,
  // and blending the two would make the label a lie about how the row got there.
  const sponsored = await listSponsoredRows(db, { limit: 2 });

  return {
    items: rows.map((row) => ({
      id: row.id,
      promoted: Boolean(row.promoted),
      topSlot: Boolean(row.topSlot),
      slug: row.slug,
      name: catalogueDisplayName({
        slug: row.slug,
        name: row.name,
        storeSlug: row.store_slug,
        description: row.description,
        imageKey: row.image,
      }),
      priceMinor: row.price_minor,
      currency: row.currency,
      stockStatus: row.stock_status,
      stockQuantity: row.stock_quantity ?? null,
      compareAtPriceMinor: row.compare_at_price_minor ?? null,
      moq: row.moq ?? null,
      wholesalePriceMinor: row.wholesale_price_minor ?? null,
      condition: row.condition ?? null,
      publishedAt: row.published_at != null ? new Date(Number(row.published_at)) : null,
      listingType: toListingKind(row.listing_type),
      priceType: isPriceType(row.price_type) ? row.price_type : "fixed",
      pricePeriod: isPricePeriod(row.price_period) ? row.price_period : null,
      storeSlug: row.store_slug,
      storeTitle: row.store_title,
      storeCity: row.store_city,
      storeState: row.store_state,
      storeCountry: row.store_country,
      image: row.image,
    })),
    total,
    page: filters.page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    hasQuery: filters.fts != null,
    // Kept as its own list rather than merged into `items`: a sponsored row is
    // not a search result, and mixing them would make the label a lie about how
    // the row got there.
    sponsored,
  };
}
