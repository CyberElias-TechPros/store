import { and, asc, eq, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { deliveryProviders } from "~/lib/db/schema";

/**
 * The delivery provider directory (docs/jiji-feature-gap-analysis.md #31).
 *
 * The spec asked for "Jiji Delivery" — partner drop-off points with the fee paid
 * up front. That is fenced, and the reason is worth keeping: it would make Bizz a
 * logistics company, holding a vendor's money for a third party's service and
 * answerable for a parcel it never touched.
 *
 * This is the unbuilt middle ground, and it is deliberately shaped like the
 * storefront's channel list: it publishes what a provider has published, links
 * the buyer or vendor straight to them, and takes no fee and holds no money.
 */

export type DeliveryProviderRow = typeof deliveryProviders.$inferSelect;

/** What the storefront shows about one provider. */
export type PublicDeliveryProvider = {
  id: string;
  name: string;
  contact: string;
  contactKind: "phone" | "whatsapp" | "website";
  /** The link to render, or null when the value cannot make one. */
  href: string | null;
  feeLabel: string | null;
  etaLabel: string | null;
  coverageNote: string | null;
};

/**
 * Build the contact link for a provider's declared value.
 *
 * A phone number becomes `tel:`, a WhatsApp number becomes `wa.me`, a website is
 * used as given. Returns null rather than a guessed link: a dead link on a
 * directory is worse than no link, because it looks like a provider exists when
 * the address does not work.
 */
export function providerHref(
  kind: "phone" | "whatsapp" | "website",
  contact: string,
): string | null {
  const value = contact.trim();
  if (!value) return null;
  if (kind === "website") {
    return /^https?:\/\//i.test(value) ? value : null;
  }
  // A phone or WhatsApp number has to be dialable: digits, optional leading +.
  const digits = value.replace(/[^\d+]/g, "");
  if (!/^\+?\d{7,15}$/.test(digits)) return null;
  if (kind === "whatsapp") {
    return `https://wa.me/${digits.replace(/^\+/, "")}`;
  }
  return `tel:${digits}`;
}

/** The fee as a label, or null when the provider has not published one. */
export function providerFeeLabel(feeMinor: number | null): string | null {
  if (feeMinor === null) return null;
  // Naira, no kobo: a published delivery rate is a round figure, and showing
  // "₦1,500.00" invites a question about the 00.
  return `from ₦${Math.round(feeMinor / 100).toLocaleString("en-NG")}`;
}

/** The eta as a label, or null when unpublished. */
export function providerEtaLabel(etaDays: number | null): string | null {
  if (etaDays === null) return null;
  return etaDays === 1 ? "next day" : `${etaDays} days`;
}

function toPublic(row: DeliveryProviderRow): PublicDeliveryProvider {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    contactKind: row.contactKind,
    href: providerHref(row.contactKind, row.contact),
    feeLabel: providerFeeLabel(row.baseFeeMinor),
    etaLabel: providerEtaLabel(row.etaDays),
    coverageNote: row.coverageNote,
  };
}

/**
 * The directory for one metro, active providers only, cheapest first.
 *
 * Cheapest first because that is the only comparison the directory can make
 * honestly: a vendor choosing a courier wants to know who will take the parcel
 * for least. Providers with no published fee sort last rather than being assumed
 * cheap — "ask them" is not a price, and guessing would be inventing one.
 */
export async function listDeliveryProviders(
  db: Database,
  opts: { cityId?: number | null; city?: string | null; limit?: number } = {},
): Promise<PublicDeliveryProvider[]> {
  const conditions = [eq(deliveryProviders.active, true)];
  if (opts.cityId) conditions.push(eq(deliveryProviders.cityId, opts.cityId));
  else if (opts.city) conditions.push(eq(deliveryProviders.city, opts.city));

  const rows = await db
    .select()
    .from(deliveryProviders)
    .where(and(...conditions))
    .orderBy(
      // A provider with no published fee goes last, and that has to be said
      // out loud: SQLite sorts NULL *first* under ASC, so without this the one
      // company that publishes no rate would top a list sorted by rate — the
      // opposite of what a buyer reading "cheapest first" expects.
      sql`${deliveryProviders.baseFeeMinor} IS NULL`,
      asc(deliveryProviders.baseFeeMinor),
      asc(deliveryProviders.name),
    )
    .limit(opts.limit ?? 10);

  return rows.map(toPublic);
}

/**
 * One provider by id, for the detail view. Inactive providers are not returned.
 */
export async function getDeliveryProvider(
  db: Database,
  id: string,
): Promise<PublicDeliveryProvider | null> {
  const [row] = await db
    .select()
    .from(deliveryProviders)
    .where(and(eq(deliveryProviders.id, id), eq(deliveryProviders.active, true)))
    .limit(1);
  return row ? toPublic(row) : null;
}
