import { and, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { enquiries, storeChannels } from "~/lib/db/schema";
import { notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { formatMoney } from "~/lib/domain/money";
import { formatListingPrice, toListingKind } from "~/modules/listings/kinds";
import { getPublishedProductById } from "~/modules/storefront/service";
import { buildEmailMessage } from "~/modules/enquiries/message";
import {
  hasBuyerContact,
  resolveCustomerIdForContact,
  type BuyerContact,
} from "~/modules/enquiries/contact";
import { enquiryKey, verifyEnquiryToken } from "~/modules/enquiries/token";
import { notifyStoreOwner } from "~/modules/notifications/service";
import { enqueueEnquiryForStore } from "~/modules/channels/outbox";
import { findVariantForProduct } from "~/modules/enquiries/service";
import type { EnquirySource } from "~/modules/enquiries/source";
import { buildTelegramUrl, buildPhoneUrl, buildEmailUrl, type ChatChannelKind } from "./index";

export type { ChatChannelKind } from "./index";

/**
 * The chat channels this resolver handles. WhatsApp is the spine and keeps its
 * own resolver (`resolveWhatsAppRedirect`) so the documented e2e contract and
 * the `wa_clicks` counter stay untouched; email, Telegram and phone are the
 * new deep-link channels, and each becomes a `/go/<channel>/<token>` route.
 *
 * The token itself is channel-agnostic: it still proves *which product* was
 * asked about and that this server minted the link. The channel is the route
 * segment, so one token can back the store's whole contact sheet, and a
 * tampered `?variant=` still only ever names a real combination.
 */
export const TRACKED_CHAT_CHANNELS = ["email", "telegram", "phone"] as const;

export type ChannelRedirect = {
  url: string;
  productId: string;
  storeId: string;
  /** False when the token had already been redeemed (replay) or was filtered. */
  counted: boolean;
};

export type ChannelClickContext = {
  token: string;
  /** `?n=` from the click; see `enquiryKey`. */
  clickNonce?: string | null;
  secret: string;
  origin: string;
  referrerHost: string | null;
  source?: EnquirySource;
  count: boolean;
  variantHandle?: string | null;
  quantity?: string | null;
  deliverTo?: string | null;
  /** Optional buyer contact, captured on the same optional terms as WhatsApp. */
  contact?: BuyerContact;
};

export async function resolveChannelRedirect(
  db: Database,
  ctx: ChannelClickContext,
  channel: ChatChannelKind,
  env?: unknown,
  defer?: (work: Promise<unknown>) => void,
): Promise<ChannelRedirect> {
  const payload = await verifyEnquiryToken(ctx.token, ctx.secret);
  const key = enquiryKey(ctx.token, payload, ctx.clickNonce, channel);
  const product = await getPublishedProductById(db, payload.productId);
  if (!product) throw notFound("This product is no longer available.");

  const variant = ctx.variantHandle
    ? await findVariantForProduct(db, product.productId, ctx.variantHandle)
    : null;

  const listingUrl = new URL(`/product/${product.productSlug}`, ctx.origin);
  if (variant && ctx.variantHandle) listingUrl.searchParams.set("variant", ctx.variantHandle);
  const productUrl = listingUrl.href;
  const variantLabel = variant ? variant.options.map((o) => o.value).join(", ") : null;
  const kind = toListingKind(product.listingType);
  const parsedQuantity = Number.parseInt((ctx.quantity ?? "").replace(/[^\d]/g, ""), 10);
  const quantity =
    Number.isFinite(parsedQuantity) && parsedQuantity > 1 ? Math.min(parsedQuantity, 999) : null;
  const deliverTo = (ctx.deliverTo ?? "").trim().slice(0, 80) || null;

  // Load the store's channel row for this kind. It must exist and be active;
  // a vendor who switched a channel off gets the same 404 as one who never
  // filled it in — the storefront simply does not render the button then, so
  // a stray deep link is a dead end, not a silent handoff to a wrong number.
  const [channelRow] = await db
    .select()
    .from(storeChannels)
    .where(and(eq(storeChannels.storeId, product.storeId), eq(storeChannels.kind, channel)))
    .limit(1);
  if (!channelRow || !channelRow.active) {
    throw notFound(`This store has no ${channel} contact yet.`);
  }

  const priceLabel =
    variant?.priceMinor != null
      ? formatMoney(variant.priceMinor, product.currency)
      : formatListingPrice(product);

  let url: string;
  if (channel === "email") {
    const { subject, body } = buildEmailMessage({
      productName: product.productName,
      priceLabel,
      productUrl,
      variantLabel,
      kind,
      quantity,
      deliverTo,
    });
    url = buildEmailUrl(channelRow.value, subject, body);
  } else if (channel === "telegram") {
    url = buildTelegramUrl(channelRow.value);
  } else {
    url = buildPhoneUrl(channelRow.value);
  }

  if (!ctx.count) {
    return { url, productId: product.productId, storeId: product.storeId, counted: false };
  }

  const contact = ctx.contact && hasBuyerContact(ctx.contact) ? ctx.contact : null;
  const customerId = contact
    ? await resolveCustomerIdForContact(db, {
        storeId: product.storeId,
        contact,
        at: new Date(),
      })
    : null;
  const inserted = await db
    .insert(enquiries)
    .values({
      id: uuidv7(),
      token: key,
      productId: product.productId,
      storeId: product.storeId,
      referrerHost: ctx.referrerHost,
      source: payload.source ?? ctx.source ?? null,
      channel,
      ...(contact ?? {}),
      customerId,
    })
    .onConflictDoNothing({ target: enquiries.token })
    .returning({ id: enquiries.id });

  if (inserted.length === 0) {
    return { url, productId: product.productId, storeId: product.storeId, counted: false };
  }

  // The enquiries row is the attribution: per-channel "how many leads" is a
  // COUNT over `enquiries.channel`, so no per-channel cumulative counter column
  // is needed. The store's bell still rings, same as a WhatsApp click.
  if (env != null) {
    const work = notifyStoreOwner(db, env, product.storeId, {
      kind: "enquiry",
      title: `New enquiry via ${channel}: ${product.productName}`,
      body: `Someone opened a chat about this listing. Reply while it is fresh.${
        ctx.contact?.buyerPhone
          ? ` Buyer left ${ctx.contact.buyerPhone} — call them back from your inbox.`
          : ""
      }`,
      href: "/dashboard/requests",
      dedupeKey: `enquiry:${key}`,
      origin: ctx.origin,
    }).catch((err) => {
      console.error("channel enquiry notification failed", err);
    });
    // Same server-sent half as the WhatsApp path: the KingsChat opt-in, if the
    // vendor has one, is enqueued so the drain can deliver it. Never blocks the
    // redirect; a store without an opt-in enqueues nothing.
    const outbox = enqueueEnquiryForStore(db, product.storeId, {
      id: inserted[0].id,
      body: `${product.productName}: a new ${channel} enquiry just landed.`,
    }).catch((err) => {
      console.error("channel enquiry outbox enqueue failed", err);
    });
    if (defer) {
      defer(work);
      defer(outbox);
    } else {
      void work;
      void outbox;
    }
  }

  return { url, productId: product.productId, storeId: product.storeId, counted: true };
}
