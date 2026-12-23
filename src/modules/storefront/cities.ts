import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import { cities, products, stores } from "~/lib/db/schema";
import { slugify } from "~/lib/domain/slug";
import { findPlaceBySlug, placeScopeSql, type Place } from "~/modules/locations/service";
import { PUBLISHED } from "./service";

/**
 * City pages (plan M4: "only cities that contain products — no thin pages").
 *
 * A store points at a canonical place (`stores.city_id`, see
 * `modules/locations`), and a place can be part of a metro — Lekki, Ikeja and
 * Yaba are all Lagos. City pages are built at the metro level: one Lagos page
 * carrying every Lagos area, with the areas listed on it, rather than forty
 * thin pages. A store whose city the dataset does not know yet (city_id NULL)
 * still gets a page under its own text, as before, so nothing disappears.
 */

export type CitySummary = {
  city: string;
  slug: string;
  storeCount: number;
  productCount: number;
  /** Canonical place id — null for a legacy free-text city. */
  cityId?: number | null;
};

/** Reachable rows that also have a city to be listed under. */
const PUBLISHED_WITH_PRODUCTS = and(PUBLISHED, isNotNull(stores.city));

const place = alias(cities, "place");
const metro = alias(cities, "metro");

/** Cities that have at least one published product, richest first. */
export async function listCitiesWithProducts(db: Database): Promise<CitySummary[]> {
  const rows = await prepared(db, "cities", (db) =>
    db
      .select({
        city: stores.city,
        cityId: sql<number | null>`COALESCE(${metro.id}, ${place.id})`,
        canonicalName: sql<string | null>`COALESCE(${metro.name}, ${place.name})`,
        canonicalSlug: sql<string | null>`COALESCE(${metro.slug}, ${place.slug})`,
        productCount: count(products.id),
        storeCount: sql<number>`count(DISTINCT ${stores.id})`,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .leftJoin(place, eq(place.id, stores.cityId))
      .leftJoin(metro, eq(metro.id, place.metroId))
      .where(PUBLISHED_WITH_PRODUCTS)
      .groupBy(sql`COALESCE(${metro.id}, ${place.id}, lower(trim(${stores.city})))`)
      .orderBy(
        desc(count(products.id)),
        sql`lower(COALESCE(${metro.name}, ${place.name}, ${stores.city})) ASC`,
      )
      .prepare(),
  ).all();

  // Legacy free-text rows: "Lagos" and "lagos " are one city to a shopper, so
  // merge on the slug. Canonical rows are already one per place.
  const merged = new Map<string, CitySummary>();
  for (const row of rows) {
    const city = (row.canonicalName ?? row.city)?.trim();
    if (!city) continue;
    const slug = row.canonicalSlug ?? slugify(city);
    if (!slug) continue;
    const existing = merged.get(slug);
    if (existing) {
      existing.productCount += row.productCount;
      existing.storeCount += Number(row.storeCount);
      if (!existing.cityId && city.length > existing.city.length) existing.city = city;
    } else {
      merged.set(slug, {
        city,
        slug,
        productCount: row.productCount,
        storeCount: Number(row.storeCount),
        cityId: row.cityId ?? null,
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

/**
 * The page for `/city/:slug`: the metro-level summary when the slug is one of
 * those, otherwise an area inside a metro (`/city/lekki`) counted on its own.
 * Null when there is nothing published there — the route 404s rather than
 * rendering an empty page.
 */
export async function findCityPage(
  db: Database,
  summaries: CitySummary[],
  slug: string,
): Promise<{ summary: CitySummary; place: Place | null } | null> {
  const summary = findCityBySlug(summaries, slug);
  if (summary) {
    return { summary, place: summary.cityId ? await findPlaceBySlug(db, summary.slug) : null };
  }
  const area = await findPlaceBySlug(db, slug);
  if (!area) return null;
  const [counts] = await db
    .select({
      productCount: count(products.id),
      storeCount: sql<number>`count(DISTINCT ${stores.id})`,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(and(PUBLISHED, placeScopeSql(sql`${stores.cityId}`, area.id)));
  if (!counts || counts.productCount === 0) return null;
  return {
    summary: {
      city: area.name,
      slug: area.slug,
      productCount: counts.productCount,
      storeCount: Number(counts.storeCount),
      cityId: area.id,
    },
    place: area,
  };
}

export type CityArea = { name: string; slug: string; storeCount: number; productCount: number };

/** The areas of a metro that have something published, richest first. */
export async function listAreasWithProducts(db: Database, metroId: number): Promise<CityArea[]> {
  const rows = await db
    .select({
      name: place.name,
      slug: place.slug,
      productCount: count(products.id),
      storeCount: sql<number>`count(DISTINCT ${stores.id})`,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .innerJoin(place, eq(place.id, stores.cityId))
    .where(and(PUBLISHED, eq(place.metroId, metroId)))
    .groupBy(place.id)
    .orderBy(desc(count(products.id)), sql`lower(${place.name}) ASC`);
  return rows.map((r) => ({
    name: r.name,
    slug: r.slug,
    productCount: r.productCount,
    storeCount: Number(r.storeCount),
  }));
}

export type CityStore = {
  slug: string;
  title: string;
  logoKey: string | null;
  productCount: number;
};

/**
 * Published stores in a city, richest catalogue first. A canonical city
 * includes the areas that are part of it; a legacy free-text city matches on
 * its own text, case-insensitively.
 */
export async function listStoresInCity(
  db: Database,
  city: Pick<CitySummary, "city" | "cityId">,
  limit = 24,
): Promise<CityStore[]> {
  const where = city.cityId
    ? placeScopeSql(sql`${stores.cityId}`, city.cityId)
    : sql`lower(trim(${stores.city})) = lower(trim(${city.city}))`;
  const rows = await db
    .select({
      slug: stores.slug,
      title: stores.title,
      logoKey: stores.logoKey,
      productCount: sql<number>`count(${products.id})`,
    })
    .from(stores)
    .leftJoin(products, and(eq(products.storeId, stores.id), eq(products.status, "published")))
    .where(sql`${stores.status} = 'published' AND ${where}`)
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
