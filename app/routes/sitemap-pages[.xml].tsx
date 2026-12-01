import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { POLICY_INDEX } from "~/modules/content/policy-index";
import { listCategoryEntries, xmlResponse } from "~/modules/seo/service";
import { buildUrlSet } from "~/modules/seo/sitemap";

/**
 * The homepage, every category that has something to buy, and the policy pages.
 *
 * The policies are in the sitemap even though they will never rank: a crawler
 * that can find them is a crawler that can tell what the marketplace's rules are,
 * `lastmod` is omitted while they are drafts with no effective date.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const categories = await listCategoryEntries(db);

  return xmlResponse(
    buildUrlSet(new URL(request.url).origin, [
      { loc: "/", changefreq: "daily", priority: 1.0 },
      // The explanation page is what a doubtful buyer searches for, so it is
      // submitted alongside the shelves rather than left to be crawled to.
      { loc: "/how-it-works", changefreq: "monthly", priority: 0.6 },
      ...categories.map((entry) => ({
        loc: entry.loc,
        changefreq: "daily" as const,
        priority: 0.8,
      })),
      ...POLICY_INDEX.map((policy) => ({
        loc: policy.path,
        changefreq: "yearly" as const,
        priority: 0.3,
      })),
    ]),
  );
}
