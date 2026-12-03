import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { categories, products, stores } from "~/lib/db/schema";
import { listCitiesWithProducts } from "~/modules/storefront/cities";
import { buildRobotsTxt } from "./sitemap";

/**
 * Sitemap data + response plumbing.
 *
 * Sitemaps are generated per request rather than "regenerated on publish" as
 * the plan sketched: a generated file can go stale the moment a vendor
 * unpublishes, and stale sitemaps are how you get soft-404s indexed. Reading
 * from D1 on demand cannot drift, and the edge cache does the rest.
 */

export const SITEMAP_INDEX_PATH = "/sitemap.xml";

export const CHILD_SITEMAPS = [
  "/sitemap-pages.xml",
  "/sitemap-products.xml",
  "/sitemap-stores.xml",
  "/sitemap-cities.xml",
] as const;

export const SITEMAP_PATHS: string[] = [SITEMAP_INDEX_PATH, ...CHILD_SITEMAPS];

/** Protocol limit is 50,000 URLs; leave headroom for the XML overhead. */
export const MAX_URLS_PER_SITEMAP = 45_000;

export type SitemapEntry = { loc: string; lastmod: Date | null };

/**
 * A `sql<>` projection bypasses drizzle's `timestamp_ms` mapping, so D1 hands
 * back epoch milliseconds rather than a Date. Normalise at the boundary.
 */
function toDate(value: unknown): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const date = new Date(value as number | string);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function listProductEntries(db: Database): Promise<SitemapEntry[]> {
  const rows = await db
    .select({
      slug: products.slug,
      // `max`, not `coalesce`: `published_at` is written once, on first
      // publish, and never again. A vendor who re-prices an item an hour later
      // bumps `updated_at` only — so coalescing the two (the previous
      // behaviour) froze every product's `lastmod` at its first publish and
      // told Google a busy catalogue had not changed.
      //
      // `coalesce` inside `max`: SQLite's scalar max() returns NULL when *any*
      // argument is NULL, and a published row can legitimately have a null
      // published_at (imported rows predating the column). Those are precisely
      // the rows with no other freshness signal, so they are the last ones that
      // should lose their lastmod.
      lastmod: sql<unknown>`max(coalesce(${products.publishedAt}, 0), ${products.updatedAt})`,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(sql`${products.status} = 'published' AND ${stores.status} = 'published'`)
    .orderBy(desc(sql`max(coalesce(${products.publishedAt}, 0), ${products.updatedAt})`))
    .limit(MAX_URLS_PER_SITEMAP);

  return rows.map((row) => ({ loc: `/product/${row.slug}`, lastmod: toDate(row.lastmod) }));
}

export async function listStoreEntries(db: Database): Promise<SitemapEntry[]> {
  const rows = await db
    .select({ slug: stores.slug, lastmod: stores.updatedAt })
    .from(stores)
    .where(sql`${stores.status} = 'published'`)
    .orderBy(desc(stores.updatedAt))
    .limit(MAX_URLS_PER_SITEMAP);

  return rows.map((row) => ({ loc: `/store/${row.slug}`, lastmod: row.lastmod }));
}

/** City pages only exist where there is something to buy (no thin pages). */
export async function listCityEntries(db: Database): Promise<SitemapEntry[]> {
  const cities = await listCitiesWithProducts(db);
  return cities.slice(0, MAX_URLS_PER_SITEMAP).map((city) => ({
    loc: `/city/${city.slug}`,
    lastmod: null,
  }));
}

/**
 * Newest published product timestamp.
 *
 * Kept for callers that only want "when did the catalogue last change"; the
 * sitemap index uses the per-section dates from `sectionLastModified` instead,
 * because stamping all four children with the product date told Google that
 * `/sitemap-stores.xml` had changed every time a vendor edited a price.
 */
export async function newestPublishedAt(db: Database): Promise<Date | null> {
  const rows = await db
    .select({ latest: sql<unknown>`max(${products.publishedAt})` })
    .from(products)
    .where(sql`${products.status} = 'published'`)
    .limit(1);
  return toDate(rows[0]?.latest);
}

/**
 * One `lastmod` per child sitemap, from the table behind that child.
 *
 * A sitemap index is a claim about *four different files*: Google re-fetches
 * only the children whose `lastmod` moved. Using one global "newest product"
 * date for all of them (the previous behaviour) meant every product edit
 * announced that the cities and stores files had changed too — wasted crawl
 * budget on the two smallest sections, and no signal at all for a vendor that
 * edited their store description without touching a product.
 *
 * The buckets are read in one round trip; each is a cheap `MAX()` over an
 * indexed column.
 */
export type SitemapSectionDates = {
  pages: Date | null;
  products: Date | null;
  stores: Date | null;
  cities: Date | null;
};

export async function sectionLastModified(db: Database): Promise<SitemapSectionDates> {
  // `pages` carries the homepage, the categories and the policy pages; of those
  // only the categories move, and only when a product is added to one — so the
  // newest published product dates that section too.
  const rows = await db.all<{ products: unknown; stores: unknown }>(sql`SELECT
      (SELECT max(max(coalesce(published_at, 0), updated_at)) FROM products WHERE status = 'published') AS products,
      (SELECT max(updated_at) FROM stores WHERE status = 'published') AS stores`);
  const row = rows[0];

  const productsDate = toDate(row?.products);

  // Cities have no stored timestamp (they are derived from `stores.city`), so
  // the section's date is the newest store edit — the only write that can add
  // or remove a city page.
  const storesDate = toDate(row?.stores);

  return {
    pages: productsDate,
    products: productsDate,
    stores: storesDate,
    cities: storesDate,
  };
}

/**
 * A `<urlset>` with no `<url>` children is *invalid* under the sitemap schema,
 * and Search Console reports it as an error with zero discovered URLs — not as
 * an empty-but-fine sitemap. That is what happened here: on the first read of
 * this deployment `sitemap-pages.xml` had static URLs and reported success,
 * while products, stores and cities were empty and each reported the same one
 * error.
 *
 * Empty sections will happen again — a fresh database, every listing hidden
 * during a moderation sweep, a new market before its first vendor. Rather than
 * emit a document that is guaranteed to fail, answer 404 so the crawler is told
 * plainly "there is nothing here yet" and leaves the error state behind. The
 * index deliberately keeps listing the child: a 404 child is re-fetched, and
 * the section starts contributing the moment it has a row.
 */
export function emptySitemapResponse(): Response {
  return new Response("This sitemap has no URLs yet.\n", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // Never cached: the whole point is that the next crawl sees the change.
      "Cache-Control": "no-store",
    },
  });
}

export function xmlResponse(body: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
    },
  });
}

export function textResponse(body: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
    },
  });
}

/**
 * Categories are indexable through `/category/:slug`, so they belong in the
 * sitemap. INNER JOINs mean a category only appears once it has something to
 * buy: an empty category page is a thin page, and thin pages are what get a
 * marketplace deindexed.
 */
export async function listCategoryEntries(db: Database): Promise<SitemapEntry[]> {
  const rows = await db
    .select({ slug: categories.slug })
    .from(categories)
    .innerJoin(
      products,
      and(eq(products.categoryId, categories.id), eq(products.status, "published")),
    )
    .innerJoin(stores, and(eq(stores.id, products.storeId), eq(stores.status, "published")))
    .groupBy(categories.id)
    .orderBy(desc(categories.sortOrder));

  return rows.map((row) => ({ loc: `/category/${row.slug}`, lastmod: null }));
}

export { buildRobotsTxt };
