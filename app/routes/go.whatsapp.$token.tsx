import { redirect } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { ApiError } from "~/lib/http";
import { resolveWhatsAppRedirect } from "~/modules/enquiries/service";
import { getSigningKey } from "~/modules/enquiries/token";
import { isBot, referrerHost } from "~/modules/storefront/analytics";

/**
 * Tracked click-to-chat redirect (plan D8, §8: "Edge — 302 redirect").
 * No auth. Bots and link previews still get redirected but are not counted.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const headers = request.headers;

  try {
    const result = await resolveWhatsAppRedirect(db, {
      token: params.token ?? "",
      secret: getSigningKey(env),
      origin: new URL(request.url).origin,
      referrerHost: referrerHost(headers.get("Referer")),
      count: !isBot(headers.get("User-Agent")),
    });
    return redirect(result.url, 302);
  } catch (err) {
    if (err instanceof ApiError) {
      throw new Response(err.message, { status: err.status, statusText: err.code });
    }
    throw err;
  }
}

/** Never rendered — the loader always redirects or throws. */
export default function GoWhatsApp() {
  return null;
}
