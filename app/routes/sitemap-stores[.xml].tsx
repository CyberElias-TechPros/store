import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { listStoreEntries, xmlResponse } from "~/modules/seo/service";
import { buildUrlSet } from "~/modules/seo/sitemap";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const origin = new URL(request.url).origin;
  const entries = await listStoreEntries(db);

  return xmlResponse(
    buildUrlSet(
      origin,
      entries.map((entry) => ({
        loc: entry.loc,
        lastmod: entry.lastmod,
        changefreq: "weekly" as const,
        priority: 0.7,
      })),
    ),
  );
}
