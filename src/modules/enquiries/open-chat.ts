import type { Database } from "~/lib/db";
import {
  readEnquiryCookie,
  serializeEnquiryCookie,
  withEnquiredProduct,
} from "~/modules/reviews/service";
import { isBot, referrerHost } from "~/modules/storefront/analytics";
import { buyerContactFromUrl } from "./contact";
import { resolveWhatsAppRedirect } from "./service";
import { classifyEnquirySource, parseEnquirySource } from "./source";

/**
 * The whole of `GET /go/whatsapp/:token`, for both servers that answer it: the
 * React Router route and the edge Worker (`workers/edge/`). Throws `ApiError`
 * for a link that cannot be opened.
 */
export async function openWhatsAppChat(
  db: Database,
  request: Request,
  token: string,
  secret: string,
  onCounted: (key: string) => void,
): Promise<Response> {
  const { headers } = request;
  const { protocol, origin, searchParams } = new URL(request.url);
  const referrer = headers.get("Referer");

  const result = await resolveWhatsAppRedirect(
    db,
    {
      token,
      secret,
      origin,
      clickNonce: searchParams.get("n"),
      // Where the shopper was before the page they clicked on. The referrer
      // of this request is only ever that page itself.
      source:
        parseEnquirySource(searchParams.get("src") ?? undefined) ??
        classifyEnquirySource(referrer, origin),
      referrerHost: referrerHost(referrer),
      count: !isBot(headers.get("User-Agent")),
      // The picker appends `?variant=` to this link as a shopper changes size,
      // so the message the vendor receives names the combination. Validated
      // against the product's real rows inside the service.
      variantHandle: searchParams.get("variant"),
      // Quantity and destination, when the buyer filled them in before
      // tapping. Clamped inside the service — this is a URL, not a payload.
      quantity: searchParams.get("qty"),
      deliverTo: searchParams.get("to"),
      contact: buyerContactFromUrl(request.url),
    },
    onCounted,
  );

  // This redirect is the only proof the platform has that a real person
  // opened the chat about this product — the `enquiries` row is written
  // moments before. Leaving a note in the browser here is what lets the
  // review form ask a buyer who actually enquired, and nobody else.
  //
  // Only on a counted click: a bot's link preview is not a buyer, and giving
  // it the cookie would hand review rights to a crawler's cookie jar.
  const response = new Response(null, { status: 302, headers: { Location: result.url } });
  if (result.counted) {
    const existing = readEnquiryCookie(headers.get("cookie"));
    // Only rewrite when the list actually changed: a repeat tap should not
    // refresh a 90-day cookie into a 180-day one.
    if (!existing.includes(result.productId)) {
      response.headers.append(
        "Set-Cookie",
        serializeEnquiryCookie(withEnquiredProduct(existing, result.productId), {
          secure: protocol === "https:",
        }),
      );
    }
  }
  return response;
}
