import { redirect } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { ApiError } from "~/lib/http";
import { resolveWhatsAppRedirect } from "~/modules/enquiries/service";
import { classifyEnquirySource, parseEnquirySource } from "~/modules/enquiries/source";
import { getSigningKey } from "~/modules/enquiries/token";
import {
  readEnquiryCookie,
  serializeEnquiryCookie,
  withEnquiredProduct,
} from "~/modules/reviews/service";
import { isBot, referrerHost } from "~/modules/storefront/analytics";

/**
 * Tracked click-to-chat redirect (plan D8, §8: "Edge — 302 redirect").
 * No auth. Bots and link previews still get redirected but are not counted.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env, ctx } = context.get(cloudflareContext);
  const db = getDb(env);
  const headers = request.headers;
  const { protocol, origin } = new URL(request.url);

  try {
    const result = await resolveWhatsAppRedirect(
      db,
      {
        token: params.token ?? "",
        secret: getSigningKey(env),
        origin,
        clickNonce: new URL(request.url).searchParams.get("n"),
        // Where the shopper was before the page they clicked on. The referrer
        // of this request is only ever that page itself.
        source:
          parseEnquirySource(new URL(request.url).searchParams.get("src") ?? undefined) ??
          classifyEnquirySource(headers.get("Referer"), origin),
        referrerHost: referrerHost(headers.get("Referer")),
        count: !isBot(headers.get("User-Agent")),
        // The picker appends `?variant=` to this link as a shopper changes size,
        // so the message the vendor receives names the combination. Validated
        // against the product's real rows inside the service.
        variantHandle: new URL(request.url).searchParams.get("variant"),
        // Quantity and destination, when the buyer filled them in before
        // tapping. Clamped inside the service — this is a URL, not a payload.
        quantity: new URL(request.url).searchParams.get("qty"),
        deliverTo: new URL(request.url).searchParams.get("to"),
      },
      // The env reaches the service so a counted enquiry can notify the store
      // owner, and `waitUntil` makes that work outlive the redirect without
      // ever delaying it.
      env,
      (work) => ctx.waitUntil(work),
    );

    // This redirect is the only proof the platform has that a real person
    // opened the chat about this product — the `enquiries` row is written
    // moments before. Leaving a note in the browser here is what lets the
    // review form ask a buyer who actually enquired, and nobody else.
    //
    // Only on a counted click: a bot's link preview is not a buyer, and giving
    // it the cookie would hand review rights to a crawler's cookie jar.
    const responseHeaders = new Headers();
    if (result.counted) {
      const existing = readEnquiryCookie(headers.get("cookie"));
      const next = withEnquiredProduct(existing, result.productId);
      // Only rewrite when the list actually changed: a repeat tap should not
      // refresh a 90-day cookie into a 180-day one.
      if (next.length !== existing.length || !existing.includes(result.productId)) {
        responseHeaders.append(
          "Set-Cookie",
          serializeEnquiryCookie(next, { secure: protocol === "https:" }),
        );
      }
    }
    return redirect(result.url, { status: 302, headers: responseHeaders });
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
