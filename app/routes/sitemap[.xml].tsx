import type { LoaderFunctionArgs } from "react-router";
import { CHILD_SITEMAPS, sectionLastModified, xmlResponse } from "~/modules/seo/service";
import { buildSitemapIndex } from "~/modules/seo/sitemap";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";

/**
 * Sitemap index: one entry per section, so no single file approaches 50k URLs.
 *
 * Each child gets its own `lastmod`. Search Console re-fetches only the children
 * whose date moved, so a single shared date would either make every vendor price
 * edit look like a change to the cities and stores files too (wasted crawl
 * budget) or hide a store-description edit that touched no product at all.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const origin = new URL(request.url).origin;
  const dates = await sectionLastModified(db);

  return xmlResponse(
    buildSitemapIndex(
      origin,
      CHILD_SITEMAPS.map((loc) => ({
        loc,
        // Child file names are fixed, so switch on the file rather than on
        // order — reordering CHILD_SITEMAPS must not silently mislabel a date.
        // `images` is tested before `products` because both appear in
        // "/sitemap-images.xml" vs "/sitemap-products.xml" — neither contains
        // the other's name, but keeping the image check first documents that.
        lastmod: loc.includes("images")
          ? dates.images
          : loc.includes("products")
            ? dates.products
            : loc.includes("stores")
              ? dates.stores
              : loc.includes("cities")
                ? dates.cities
                : dates.pages,
      })),
    ),
  );
}
