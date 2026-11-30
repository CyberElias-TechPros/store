import type { LoaderFunctionArgs } from "react-router";
import { buildRobotsTxt, SITEMAP_PATHS, textResponse } from "~/modules/seo/service";

/** Resource route (no default export) — plain text, not a page. */
export async function loader({ request }: LoaderFunctionArgs) {
  const origin = new URL(request.url).origin;
  return textResponse(buildRobotsTxt(origin, SITEMAP_PATHS));
}
