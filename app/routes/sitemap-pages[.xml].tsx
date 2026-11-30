import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { listCategoryEntries, xmlResponse } from "~/modules/seo/service";
import { buildUrlSet } from "~/modules/seo/sitemap";

/** The homepage plus every category that has something to buy. */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const categories = await listCategoryEntries(db);

  return xmlResponse(
    buildUrlSet(new URL(request.url).origin, [
      { loc: "/", changefreq: "daily", priority: 1.0 },
      ...categories.map((entry) => ({
        loc: entry.loc,
        changefreq: "daily" as const,
        priority: 0.8,
      })),
    ]),
  );
}
