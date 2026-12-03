import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import {
  emptySitemapResponse,
  listProductImageEntries,
  MAX_IMAGE_ROWS,
  xmlResponse,
} from "~/modules/seo/service";
import { buildUrlSet } from "~/modules/seo/sitemap";

/**
 * Image sitemap: every published product photo, attributed to the page that
 * shows it.
 *
 * Google does not discover images from a URL sitemap, and it does not index an
 * image it only finds by crawling `<img>` tags unless the page is prominent.
 * This file is how a vendor's photo becomes eligible for Image Search results —
 * `image:title` and `image:caption` are the words that appear under the
 * thumbnail, which is the difference between a click and a scroll.
 *
 * Only the first four images per product are advertised. The extension has no
 * per-URL cap, but the fifth photo of a listing is not what someone searching
 * for the item wants, and keeping the document small keeps the recrawl cheap.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const origin = new URL(request.url).origin;
  const entries = await listProductImageEntries(db);

  // Products with no photo contribute nothing to an *image* sitemap; advertising
  // the page anyway would be a URL this file has no business listing.
  const withImages = entries.filter((entry) => entry.images.length > 0).slice(0, MAX_IMAGE_ROWS);

  // An empty <urlset> is a schema error in Search Console, not a valid empty file.
  if (withImages.length === 0) return emptySitemapResponse();

  return xmlResponse(
    buildUrlSet(
      origin,
      withImages.map((entry) => ({
        loc: entry.loc,
        lastmod: entry.lastmod,
        images: entry.images.slice(0, 4),
      })),
    ),
  );
}
