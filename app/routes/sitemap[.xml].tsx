import type { LoaderFunctionArgs } from "react-router";
import { CHILD_SITEMAPS, newestPublishedAt, xmlResponse } from "~/modules/seo/service";
import { buildSitemapIndex } from "~/modules/seo/sitemap";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";

/** Sitemap index: one entry per section, so no single file approaches 50k URLs. */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const origin = new URL(request.url).origin;
  const lastmod = await newestPublishedAt(db);

  return xmlResponse(
    buildSitemapIndex(
      origin,
      CHILD_SITEMAPS.map((loc) => ({ loc, lastmod })),
    ),
  );
}
