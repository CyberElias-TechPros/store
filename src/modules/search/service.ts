import { catalogueDisplayName } from "~/modules/seo/catalogue-copy";
import { activePromotion, SQL_UTC_NOW } from "~/modules/monetization/promotion";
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
};

type SearchRow = {
  id: string;
  promoted: number;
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
  store_slug: string;
  store_title: string;
  store_city: string | null;
  store_state: string | null;
  store_country: string;
  image: string | null;
};

/** Sort orders are a closed whitelist mapped to literal SQL — nothing a visitor
 * types is ever concatenated into ORDER BY. */
const SORT_SQL: Record<Exclude<SortKey, "relevance">, SQL> = {
  newest: sql`p.published_at DESC, p.created_at DESC`,
  price_asc: sql`p.price_minor ASC, p.published_at DESC`,
  price_desc: sql`p.price_minor DESC, p.published_at DESC`,
};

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
const BOOST_RANK_SQL = sql`(${featured}) * 10 + (${planPriority})`;

/** Relevance needs a MATCH to rank against; fall back when there is none. */
export function effectiveSort(filters: SearchFilters): SortKey {
  if (filters.fts) return filters.sort;
  return filters.sort === "relevance" ? "newest" : filters.sort;
}

function orderClause(filters: SearchFilters): SQL {
  const sort = effectiveSort(filters);
  // Boost/priority rank leads every sort; within the same rank the chosen
  // ordering (relevance/newest/price) decides the tiebreak.
  return sql`${BOOST_RANK_SQL} DESC, ${sort === "relevance" ? RELEVANCE_SQL : SORT_SQL[sort]}`;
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
  if (filters.minPriceMinor != null)
    conditions.push(sql`p.price_minor >= ${filters.minPriceMinor}`);
  if (filters.maxPriceMinor != null)
    conditions.push(sql`p.price_minor <= ${filters.maxPriceMinor}`);

  return sql.join(conditions, sql` AND `);
}

function buildFromWhere(filters: SearchFilters): SQL {
  if (filters.fts) {
    return sql`
      FROM products_fts
      INNER JOIN products AS p ON p.rowid = products_fts.rowid
      INNER JOIN stores AS s ON s.id = p.store_id
      LEFT JOIN categories AS c ON c.id = p.category_id
      WHERE products_fts MATCH ${filters.fts} AND ${buildConditions(filters)}
    `;
  }
  return sql`
    FROM products AS p
    INNER JOIN stores AS s ON s.id = p.store_id
    LEFT JOIN categories AS c ON c.id = p.category_id
    WHERE ${buildConditions(filters)}
  `;
}

const SELECT_COLUMNS = sql`
  (${featured} OR ${planPriority}) AS promoted,
  p.id, p.slug, p.name, p.description, p.price_minor, p.currency, p.stock_status, p.listing_type,
  p.price_type, p.price_period, p.stock_quantity, p.compare_at_price_minor,
  p.moq, p.wholesale_price_minor,
  s.slug AS store_slug, s.title AS store_title, s.city AS store_city,
  s.state AS store_state, s.country AS store_country,
  (
    SELECT pi.r2_key FROM product_images AS pi
    WHERE pi.product_id = p.id
    ORDER BY pi.sort_order ASC LIMIT 1
  ) AS image
`;

export async function searchProducts(db: Database, filters: SearchFilters): Promise<SearchPage> {
  const pageSize = SEARCH_PAGE_SIZE;
  const offset = (filters.page - 1) * pageSize;
  const fromWhere = buildFromWhere(filters);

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

  return {
    items: rows.map((row) => ({
      id: row.id,
      promoted: Boolean(row.promoted),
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
  };
}
