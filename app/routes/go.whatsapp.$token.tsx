import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { ApiError } from "~/lib/http";
import { announceEnquiry } from "~/modules/enquiries/announce";
import { openWhatsAppChat } from "~/modules/enquiries/open-chat";
import { getSigningKey } from "~/modules/enquiries/token";

/**
 * Tracked click-to-chat redirect (plan D8, §8: "Edge — 302 redirect").
 * No auth. Bots and link previews still get redirected but are not counted.
 *
 * In production the edge Worker (`workers/edge/`) usually answers this path with
 * the same code, and sends here only what it could not handle.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env, ctx } = context.get(cloudflareContext);
  const db = getDb(env);
  try {
    return await openWhatsAppChat(db, request, params.token ?? "", getSigningKey(env), (key) =>
      // `waitUntil` makes the alert outlive the redirect without ever delaying it.
      ctx.waitUntil(announceEnquiry(db, env, key, new URL(request.url).origin)),
    );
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
