import { and, count, eq, isNotNull } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { categories, products, stores } from "~/lib/db/schema";
import { listCitiesWithProducts, type CitySummary } from "./cities";

export type NavCategory = { slug: string; name: string };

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
  const publishedWithProducts = and(
    eq(products.status, "published"),
    eq(stores.status, "published"),
    isNotNull(stores.city),
  );

  const rows = await db
    .select({
      slug: categories.slug,
      name: categories.name,
      productCount: count(products.id),
    })
    .from(categories)
    .innerJoin(products, eq(products.categoryId, categories.id))
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(publishedWithProducts)
    .groupBy(categories.slug, categories.name)
    .orderBy(categories.name);

  return {
    categories: rows.map((r) => ({ slug: r.slug, name: r.name })),
    cities: await listCitiesWithProducts(db),
  };
}
