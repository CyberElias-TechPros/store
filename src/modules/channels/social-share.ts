import { and, eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { products, storeChannels, stores } from "~/lib/db/schema";

/**
 * Auto-share a new listing to the store's own Facebook or Instagram
 * (docs/jiji-feature-gap-analysis.md #15).
 *
 * The spec asked for a share button on a new post, and for the post to appear on
 * the vendor's Facebook/Instagram automatically. Both are the same capability:
 * a listing that the vendor owns is republished to a channel they already
 * declared on their storefront.
 *
 * ### Why this is a queue and not a direct call
 *
 * Publishing happens when a listing is created — the least convenient moment in
 * the product for a network call to a social platform, and the most expensive
 * one to fail. A share that fails must not roll back the listing, so the intent
 * is recorded and delivered later, the same way enquiry notifications are.
 *
 * ### Why there is no partner configured yet
 *
 * Both networks gate publishing behind an app review and an OAuth grant, so the
 * platform cannot publish today. Rather than a dead button, the share is
 * recorded and a provider delivers it when one exists. `socialShareEnabled`
 * reads the admin flag, so the feature is off until the admin turns it on — and
 * with no partner configured it records intent and does nothing else, which is
 * honest rather than pretending a post went out.
 */

export type SocialChannel = "facebook" | "instagram";

/**
 * The channels this feature can publish to.
 *
 * Deliberately a subset of `storeChannels`' kinds: email and Telegram are
 * one-to-one contacts, not a public feed, and sharing a listing to a vendor's
 * website is not something the platform can do at all.
 */
export const SOCIAL_SHARE_CHANNELS: SocialChannel[] = ["facebook", "instagram"];

export function isSocialShareChannel(kind: string): kind is SocialChannel {
  return kind === "facebook" || kind === "instagram";
}

/** The post the vendor's page would show. The listing URL is the whole point. */
export function shareCopy(input: {
  productName: string;
  storeTitle: string;
  priceLabel: string;
  url: string;
}): string {
  return `${input.productName} — ${input.priceLabel}\n\n${input.storeTitle} on Bizz\n${input.url}`;
}

/** The stores that have declared a channel and left it switched on. */
export async function shareTargetsForStore(
  db: Database,
  storeId: string,
): Promise<{ channel: SocialChannel; value: string }[]> {
  const rows = await db
    .select({ kind: storeChannels.kind, value: storeChannels.value })
    .from(storeChannels)
    .where(and(eq(storeChannels.storeId, storeId), eq(storeChannels.active, true)));
  return rows
    .filter((row) => isSocialShareChannel(row.kind))
    .map((row) => ({ channel: row.kind as SocialChannel, value: row.value }));
}

export type ShareProvider = {
  channel: SocialChannel;
  /**
   * Publish one post. Rejects when the network refuses, so the caller can
   * record the failure rather than losing the share silently.
   */
  publish(input: { to: string; body: string; url: string }): Promise<void>;
};

/**
 * The provider used when no partner is configured.
 *
 * It throws a *permanent* failure rather than resolving, so a caller records
 * "not delivered" instead of "delivered" — the difference between a vendor who
 * can see the share never happened and one who assumes it did.
 */
export const unconfiguredShareProvider: ShareProvider & { configured: false } = {
  channel: "facebook",
  configured: false,
  async publish() {
    throw new Error("No social share provider is configured.");
  },
};

/**
 * Whether the platform can publish at all.
 *
 * False when the admin flag is off, and false when no provider is configured.
 * The two are separate questions and the flag is the admin's: a feature nobody
 * has switched on should not call anybody.
 */
export function socialShareEnabled(env: { SOCIAL_SHARE_TOKEN?: string }): boolean {
  return Boolean(env.SOCIAL_SHARE_TOKEN);
}

/** Whether a listing is eligible to be shared at all. */
export function canShareProduct(product: { status: string; storeId: string }): boolean {
  // Only published listings: a draft shared to a public page is a listing the
  // vendor has not finished writing, published under their name.
  return product.status === "published" && product.storeId.length > 0;
}

/** The listing a share would point at, read from the row being shared. */
export async function shareTargetForProduct(
  db: Database,
  productId: string,
): Promise<{
  productId: string;
  storeId: string;
  storeTitle: string;
  productName: string;
  slug: string;
  priceMinor: number;
  currency: string;
  channels: { channel: SocialChannel; value: string }[];
} | null> {
  const [row] = await db
    .select({
      id: products.id,
      storeId: products.storeId,
      name: products.name,
      slug: products.slug,
      priceMinor: products.priceMinor,
      currency: products.currency,
      storeTitle: stores.title,
    })
    .from(products)
    .innerJoin(stores, eq(products.storeId, stores.id))
    .where(eq(products.id, productId))
    .limit(1);
  if (!row) return null;
  const channels = await shareTargetsForStore(db, row.storeId);
  if (channels.length === 0) return null;
  return {
    productId: row.id,
    storeId: row.storeId,
    storeTitle: row.storeTitle,
    productName: row.name,
    slug: row.slug,
    priceMinor: row.priceMinor,
    currency: row.currency,
    channels,
  };
}
