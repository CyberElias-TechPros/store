import { count, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import { categories, products, stores } from "~/lib/db/schema";
import { listCitiesWithProducts, type CitySummary } from "./cities";
import { PUBLISHED } from "./service";

export type NavCategory = {
  slug: string;
  name: string;
  /** goods | vehicle | property | service | job. */
  kind: string;
  /** The market section the category sits under (Shop, Vehicles, Jobs & Gigs…). */
  groupSlug: string;
  groupName: string;
  /** Published products in this category. The rail shows it so a shopper can
   *  tell a busy shelf from a thin one before tapping — and so an empty
   *  category can never be offered (the inner join already forbids it). */
  productCount: number;
};

export type Navigation = {
  /** Categories with at least one published product — the same inner-join
   *  rule the category sitemap uses, so the nav never links to a page the
   *  sitemap omits (and never offers shoppers an empty shelf). */
  categories: NavCategory[];
  cities: CitySummary[];
};

/**
 * The site-wide browse navigation data: which categories and which cities
 * currently have something to look at.
 *
 * Lives in a data module on purpose: `SiteHeader`/`SiteFooter` stay
 * presentational (importing db code into a shared component once broke the
 * client bundle budget), so routes fetch this in their loaders and pass it
 * down as props. One extra indexed aggregate query per public page, SSR-side.
 *
 * Policy pages deliberately do NOT call this: their loaders must render with
 * the database unreachable (recorded decision), so they simply render the
 * chrome without the browse row.
 */
export async function listNavigation(db: Database): Promise<Navigation> {
  // Deliberately *not* `and(PUBLISHED, isNotNull(stores.city))`: the city
  // condition belongs to the cities rail (a city page needs a city). Adding it
  // here made the category rail count fewer products than the category shelf
  // renders, so the same number disagreed between the rail and the page it
  // opens. The count must mean exactly "what you will find".
  const publishedWithProducts = PUBLISHED;

  const categoryRows = prepared(db, "navigation", (db) =>
    db
      .select({
        slug: categories.slug,
        name: categories.name,
        kind: categories.kind,
        groupSlug: categories.groupSlug,
        groupName: categories.groupName,
        sortOrder: categories.sortOrder,
        productCount: count(products.id),
      })
      .from(categories)
      .innerJoin(products, eq(products.categoryId, categories.id))
      .innerJoin(stores, eq(products.storeId, stores.id))
      .where(publishedWithProducts)
      .groupBy(
        categories.slug,
        categories.name,
        categories.kind,
        categories.groupSlug,
        categories.groupName,
        categories.sortOrder,
      )
      // Market order (Shop, Vehicles, Property, Services, Digital, Jobs), not the
      // alphabet: a rail that reads "Agriculture, Baby, Buses…" tells a shopper
      // nothing about how the market is laid out.
      .orderBy(categories.sortOrder, categories.name)
      .prepare(),
  ).all();
  const [rows, cities] = await Promise.all([categoryRows, listCitiesWithProducts(db)]);

  return {
    categories: rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      kind: r.kind,
      groupSlug: r.groupSlug,
      groupName: r.groupName,
      productCount: r.productCount,
    })),
    cities,
  };
}
