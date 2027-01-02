import { redirect } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { ApiError } from "~/lib/http";
import {
  resolveChannelRedirect,
  TRACKED_CHAT_CHANNELS,
  type ChatChannelKind,
} from "~/modules/channels/redirect";
import { buyerContactFromUrl } from "~/modules/enquiries/contact";
import { classifyEnquirySource, parseEnquirySource } from "~/modules/enquiries/source";
import { getSigningKey } from "~/modules/enquiries/token";
import {
  readEnquiryCookie,
  serializeEnquiryCookie,
  withEnquiredProduct,
} from "~/modules/reviews/service";
import { isBot, referrerHost } from "~/modules/storefront/analytics";

/**
 * Tracked click-to-chat redirect for the non-WhatsApp chat channels
 * (`/go/email/<token>`, `/go/telegram/<token>`, `/go/phone/<token>`), the
 * exact shape of `go.whatsapp.$token.tsx`: no auth, bots still get redirected
 * but are not counted, and the cookie that grants a review form is only set
 * on a counted click.
 *
 * The token is channel-agnostic — it proves *which product* was asked about
 * and that this server minted the link. The channel is the route segment,
 * validated against the closed list here; a deep link to a kind the store
 * has not declared is a 404, not a handoff to a wrong address.
 */
export async function loader({ request, params, context }: LoaderFunctionArgs) {
  const { env, ctx } = context.get(cloudflareContext);
  const db = getDb(env);
  const headers = request.headers;
  const { protocol, origin } = new URL(request.url);
  const url = new URL(request.url);

  const channel = params.channel as ChatChannelKind | undefined;
  if (!channel || !(TRACKED_CHAT_CHANNELS as readonly string[]).includes(channel)) {
    throw new ApiError(404, "UNKNOWN_CHANNEL", "This contact link is not supported.");
  }

  try {
    const result = await resolveChannelRedirect(
      db,
      {
        token: params.token ?? "",
        secret: getSigningKey(env),
        origin,
        clickNonce: url.searchParams.get("n"),
        // Where the shopper was before the page they clicked on. The referrer
        // of this request is only ever that page itself.
        source:
          parseEnquirySource(url.searchParams.get("src") ?? undefined) ??
          classifyEnquirySource(headers.get("Referer"), origin),
        referrerHost: referrerHost(headers.get("Referer")),
        count: !isBot(headers.get("User-Agent")),
        // The picker appends `?variant=` to any tracked link, same as WhatsApp.
        variantHandle: url.searchParams.get("variant"),
        quantity: url.searchParams.get("qty"),
        deliverTo: url.searchParams.get("to"),
        contact: buyerContactFromUrl(request.url),
      },
      channel,
      env,
      (work) => ctx.waitUntil(work),
    );

    // Same review-gating as the WhatsApp hop: only a counted click leaves a
    // note in the browser, and only for a real buyer, not a crawler's jar.
    const responseHeaders = new Headers();
    if (result.counted) {
      const existing = readEnquiryCookie(headers.get("cookie"));
      const next = withEnquiredProduct(existing, result.productId);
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
export default function GoChannel() {
  return null;
}
