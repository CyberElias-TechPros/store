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
      lastmod: sql<unknown>`coalesce(${products.publishedAt}, ${products.updatedAt})`,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(sql`${products.status} = 'published' AND ${stores.status} = 'published'`)
    .orderBy(desc(products.publishedAt))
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

/** Newest published timestamp — the sitemap index's own `lastmod`. */
export async function newestPublishedAt(db: Database): Promise<Date | null> {
  const rows = await db
    .select({ latest: sql<unknown>`max(${products.publishedAt})` })
    .from(products)
    .where(sql`${products.status} = 'published'`)
    .limit(1);
  return toDate(rows[0]?.latest);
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
