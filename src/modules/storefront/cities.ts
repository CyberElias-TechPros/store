import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { products, stores } from "~/lib/db/schema";
import { slugify } from "~/lib/domain/slug";
import { PUBLISHED } from "./service";

/**
 * City pages (plan M4: "only cities that contain products — no thin pages").
 *
 * `stores.city` is free text, so a city's URL slug is derived rather than
 * stored. That keeps vendors from having to pick a canonical spelling, at the
 * cost of resolving slug → city in application code. Cities are a small,
 * bounded set (tens, not millions), so loading them all to find one is cheap
 * and needs no extra column or index.
 */

export type CitySummary = {
  city: string;
  slug: string;
  storeCount: number;
  productCount: number;
};

/** Reachable rows that also have a city to be listed under. */
const PUBLISHED_WITH_PRODUCTS = and(PUBLISHED, isNotNull(stores.city));

/** Cities that have at least one published product, richest first. */
export async function listCitiesWithProducts(db: Database): Promise<CitySummary[]> {
  const rows = await db
    .select({
      city: stores.city,
      productCount: count(products.id),
      storeCount: sql<number>`count(DISTINCT ${stores.id})`,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(PUBLISHED_WITH_PRODUCTS)
    .groupBy(stores.city)
    .orderBy(desc(count(products.id)), sql`lower(${stores.city}) ASC`);

  // "Lagos" and "lagos " are one city to a shopper, so merge on the slug.
  const merged = new Map<string, CitySummary>();
  for (const row of rows) {
    const city = row.city?.trim();
    if (!city) continue;
    const slug = slugify(city);
    if (!slug) continue;
    const existing = merged.get(slug);
    if (existing) {
      existing.productCount += row.productCount;
      existing.storeCount += Number(row.storeCount);
      if (city.length > existing.city.length) existing.city = city;
    } else {
      merged.set(slug, {
        city,
        slug,
        productCount: row.productCount,
        storeCount: Number(row.storeCount),
      });
    }
  }

  return [...merged.values()];
}

/** Resolve a `/city/:slug` request, or null when the city is empty/unknown. */
export function findCityBySlug(cities: CitySummary[], slug: string): CitySummary | null {
  const wanted = slug.trim().toLowerCase();
  if (!wanted) return null;
  return cities.find((city) => city.slug === wanted) ?? null;
}

export type CityStore = {
  slug: string;
  title: string;
  logoKey: string | null;
  productCount: number;
};

/**
 * Published stores in a city, richest catalogue first. Matching is
 * case-insensitive because vendors type their own city name.
 */
export async function listStoresInCity(
  db: Database,
  city: string,
  limit = 24,
): Promise<CityStore[]> {
  const rows = await db
    .select({
      slug: stores.slug,
      title: stores.title,
      logoKey: stores.logoKey,
      productCount: sql<number>`count(${products.id})`,
    })
    .from(stores)
    .leftJoin(products, and(eq(products.storeId, stores.id), eq(products.status, "published")))
    .where(
      sql`${stores.status} = 'published' AND lower(trim(${stores.city})) = lower(trim(${city}))`,
    )
    .groupBy(stores.id)
    .orderBy(desc(count(products.id)), sql`lower(${stores.title}) ASC`)
    .limit(limit);

  return rows.map((row) => ({
    slug: row.slug,
    title: row.title,
    logoKey: row.logoKey,
    productCount: Number(row.productCount),
  }));
}
