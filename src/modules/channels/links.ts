import { mintNonce, mintTrackedChannelLink } from "~/modules/enquiries/token";
import type { EnquirySource } from "~/modules/enquiries/source";
import {
  CHANNEL_LABELS,
  channelHref,
  isChatChannel,
  type StoreChannelRow,
} from "./index";

/**
 * A renderable contact link for the storefront contact sheet.
 *
 * `grouped` decides which row it lands in ("Or reach the seller on" vs "Also
 * find them at"). `href` is the one to render: for a *chat* channel that is
 * the tracked `/go/<kind>/<token>` hop (which is what counts the enquiry),
 * or the direct link when attribution is off; for a *presence* link it is
 * always the plain URL the vendor declared. `target` is `"_blank"` for
 * external pages (Telegram, Instagram, Facebook, website) and omitted for
 * `mailto:`/`tel:` so the OS handler opens in place.
 */
export type ContactLink = {
  kind: string;
  label: string;
  href: string;
  target: "_blank" | undefined;
  grouped: "chat" | "presence";
};

function targetFor(kind: string): "_blank" | undefined {
  switch (kind) {
    case "email":
    case "phone":
      return undefined;
    default:
      return "_blank";
  }
}

/**
 * Build the contact sheet's links from a store's active channel rows.
 *
 * Chat channels (email, Telegram, phone) each mint their *own* tracked token,
 * so a tap on "Telegram" attributes a distinct enquiry from a tap on
 * "WhatsApp" — one product, one token per channel it offers. Presence
 * channels are never tracked: they point at a page the vendor already
 * maintains, and counting a profile visit would be noise, not a lead.
 *
 * The token is channel-agnostic (see `mintTrackedChannelLink`): it proves
 * which product was asked about, and the route segment says *which* channel
 * the buyer chose. A missing signing key degrades every chat link to its
 * direct form — the storefront never 500s over a lost secret, it just stops
 * attributing.
 */
export async function buildStoreChannelLinks(
  channels: StoreChannelRow[],
  opts: {
    env: { TOKEN_SIGNING_KEY?: string };
    productId: string;
    /** Passed through to the token so the resolver can record the source. */
    source?: EnquirySource;
  },
): Promise<ContactLink[]> {
  const links: ContactLink[] = [];
  for (const row of channels) {
    if (!row.active) continue;
    const direct = channelHref(row);
    const label = CHANNEL_LABELS[row.kind].title;

    if (isChatChannel(row.kind)) {
      const tracked = await mintTrackedChannelLink(opts.env, row.kind, {
        productId: opts.productId,
        nonce: mintNonce(),
        ...(opts.source ? { source: opts.source } : {}),
      });
      if (tracked.tracked) {
        links.push({
          kind: row.kind,
          label,
          href: tracked.href,
          target: targetFor(row.kind),
          grouped: "chat",
        });
      } else if (direct) {
        // Untracked: hand the buyer the direct link so the channel still
        // works, we just lose the click count.
        links.push({
          kind: row.kind,
          label,
          href: direct,
          target: targetFor(row.kind),
          grouped: "chat",
        });
      }
    } else if (direct) {
      links.push({
        kind: row.kind,
        label,
        href: direct,
        target: targetFor(row.kind),
        grouped: "presence",
      });
    }
  }
  return links;
}

/**
 * The store-level variant of `buildStoreChannelLinks` for the store page, whose
 * spine (the "Message the store" button) is a *direct* `wa.me` link, not a
 * tracked one: store-level enquiries have no product to attribute to, so the
 * chat channels here are direct links too. Presence links are identical to the
 * product-page form. This is what the store page renders under its spine CTA.
 */
export function directStoreChannelLinks(channels: StoreChannelRow[]): ContactLink[] {
  const links: ContactLink[] = [];
  for (const row of channels) {
    if (!row.active) continue;
    const direct = channelHref(row);
    if (!direct) continue;
    const label = CHANNEL_LABELS[row.kind].title;
    links.push({
      kind: row.kind,
      label,
      href: direct,
      target: targetFor(row.kind),
      grouped: isChatChannel(row.kind) ? "chat" : "presence",
    });
  }
  return links;
}
