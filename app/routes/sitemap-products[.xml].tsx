import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { emptySitemapResponse, listProductEntries, xmlResponse } from "~/modules/seo/service";
import { buildUrlSet } from "~/modules/seo/sitemap";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const origin = new URL(request.url).origin;
  const entries = await listProductEntries(db);
  // An empty <urlset> is a schema error in Search Console, not a valid empty file.
  if (entries.length === 0) return emptySitemapResponse();

  return xmlResponse(
    buildUrlSet(
      origin,
      entries.map((entry) => ({
        loc: entry.loc,
        lastmod: entry.lastmod,
        changefreq: "weekly" as const,
        priority: 0.9,
      })),
    ),
  );
}
