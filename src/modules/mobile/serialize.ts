import { variantSlug } from "~/modules/products/variants";
import {
  availabilityLabel,
  displayAttributes,
  formatListingPrice,
  kindCopy,
  type ListingKind,
  type PricePeriod,
  type PriceType,
} from "~/modules/listings/kinds";
import { isVariantKey, variantUrl, videoUrl } from "~/modules/products/images";
import { deliverySummary } from "~/modules/stores/delivery";
import { canEnquire, saleDisplay, stockBadge } from "~/modules/products/stock";
import { mobileChannelLinks, type MobileChannel } from "~/modules/channels";
import { formatMoney } from "~/lib/domain/money";
import type {
  PublicProduct,
  PublicProductSummary,
  PublicStore,
} from "~/modules/storefront/service";

/**
 * JSON shapes for the native Android app (`android/`) — `GET /api/v1/mobile/*`.
 *
 * The web storefront renders server-side and knows how to turn an R2 base key
 * into a `/media/...` URL; a phone on a mobile network does not. So every
 * payload here is *self-contained*: absolute `https://bizz.name.ng/...` URLs
 * for images and links, pre-formatted prices, and no database keys the client
 * would have to understand. The same functions are what the unit tests pin,
 * which is why they are pure — no `env`, no clock, no I/O.
 */

/** The three WebP variants of one logical product image (see products/images.ts). */
export type ApiImageUrls = { thumb: string | null; medium: string | null; large: string | null };

export type ApiProductCard = {
  promoted: boolean;
  id: string;
  slug: string;
  name: string;
  /** Integer minor units — the app formats from these when it needs to. */
  priceMinor: number;
  currency: string;
  /** Server-formatted price for direct display: "₦35,000", "From ₦5,000",
   *  "₦150,000/month" or "Negotiable". Already says everything the kind needs. */
  priceLabel: string;
  priceType: PriceType;
  pricePeriod: PricePeriod | null;
  stockStatus: "in_stock" | "out_of_stock";
  /** How many are left, or null when the vendor is not counting. */
  stockQuantity: number | null;
  /**
   * The struck-through original price and the discount percentage, only when
   * there is a genuine sale. Both null is the ordinary case.
   */
  compareAtPriceLabel: string | null;
  percentOff: number | null;
  /**
   * The listing's condition, as one of the kind's own option values, or null
   * when the vendor has not said. The app shows the buyer-facing label for it;
   * the raw value is what the app filters on, so it travels in the payload
   * rather than being derived from a label it cannot trust.
   */
  condition: string | null;
  /** What the listing is — goods, vehicle, property, service or job. */
  listingType: ListingKind;
  /** The availability flag in the kind's own words ("In stock", "Open", "Taken"…). */
  availabilityLabel: string;
  /** The chat button label for this kind ("Chat to buy", "Chat to apply"…). */
  ctaLabel: string;
  image: ApiImageUrls;
  store: {
    slug: string;
    title: string;
    city: string | null;
    state: string | null;
    country: string;
  };
};

export type ApiStoreCard = {
  slug: string;
  title: string;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  logoUrl: string | null;
  productCount: number;
  webUrl: string;
};

export type ApiStoreDetail = ApiStoreCard & {
  id: string;
  description: string | null;
  currency: string;
  whatsappE164: string;
  viewCount: number;
  deliveryTerms: string | null;
  paymentTerms: string | null;
  /**
   * The delivery badge, already worded — "Delivers nationwide · ₦2,500 · in 3
   * days" — and null when the vendor has said nothing. Pre-wording it here is
   * the same decision as prices: the sentence is a rule, and two clients each
   * building it from parts would eventually word it differently.
   */
  delivery: { headline: string; areas: string | null; scope: string | null } | null;
  /**
   * The store's declared contact channels, display-ready and self-contained:
   * a link that opens on a phone, a label, and whether it is a chat channel
   * (the vendor answers it) or a presence link (a page they already run).
   * Empty when the vendor declared nothing — the app then leads with its
   * WhatsApp button only. Additive: a build released before this field
   * simply does not read it, and the WhatsApp spine above it is unchanged.
   */
  channels: MobileChannel[];
  createdAt: string;
};

/**
 * One size/colour combination.
 *
 * `available` is already resolved against the product *and* the combination —
 * a product marked out of stock makes every variant unavailable, and a client
 * that only looked at `variant.stockStatus` would offer "Chat to buy" on a size
 * it cannot sell.
 */
export type ApiVariant = {
  id: string;
  handle: string;
  sku: string | null;
  /** Display-ready pairs, in the order the vendor defined the axes. */
  options: Array<{ name: string; value: string }>;
  /** Its own price, or the product's — already resolved, already formatted. */
  priceMinor: number;
  priceLabel: string;
  available: boolean;
  image: ApiImageUrls | null;
};

export type ApiProductDetail = ApiProductCard & {
  description: string | null;
  /** Empty for a product without variations, which is most of them. */
  variants: ApiVariant[];
  /** The kind's details, display-ready: [{ key, label, value }]. */
  details: Array<{ key: string; label: string; value: string }>;
  category: { slug: string; name: string } | null;
  images: ApiImageUrls[];
  /**
   * The listing's clip as an absolute URL, or null when there is none. Absolute
   * because the app has no origin of its own to resolve a path against — the
   * same reason every image URL here is absolutised.
   */
  videoUrl: string | null;
  viewCount: number;
  publishedAt: string | null;
  store: ApiStoreDetail;
  /** The same listing on the web — for sharing. */
  webUrl: string;
  /**
   * Where "Chat on WhatsApp" should go. `tracked` is true for the server's
   * `/go/whatsapp/<token>` redirect (which attributes the enquiry to the
   * vendor) and false for a direct `wa.me` fallback when no signing key is
   * configured — the app shows the link either way, as the website does.
   */
  whatsapp: { url: string | null; tracked: boolean };
};

export type ApiCategory = {
  id: string;
  slug: string;
  name: string;
  productCount: number;
  kind: ListingKind;
  group: { slug: string; name: string };
};

export type ApiCity = { slug: string; city: string; productCount: number; storeCount: number };

export type ApiPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** True when a full-text query was applied (so "no results" copy can say so). */
  hasQuery: boolean;
};

/** Make a site-relative path absolute against the request origin. */
export function absoluteUrl(origin: string, path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

export function imageUrls(origin: string, baseKey: string | null | undefined): ApiImageUrls {
  if (!baseKey) return { thumb: null, medium: null, large: null };
  // A key synced from another catalogue is an absolute HTML-sourced URL, and a
  // key that already names one size must not be expanded again — rebuilding
  // either through `variantKey` would return `…-medium.webp-thumb.webp`. Both
  // resolve to the same picture for all three slots.
  if (/^https?:\/\//i.test(baseKey) || isVariantKey(baseKey)) {
    const one = absoluteUrl(origin, /^https?:\/\//i.test(baseKey) ? baseKey : `/media/${baseKey}`);
    return { thumb: one, medium: one, large: one };
  }
  return {
    thumb: absoluteUrl(origin, variantUrl(baseKey, "thumb")),
    medium: absoluteUrl(origin, variantUrl(baseKey, "medium")),
    large: absoluteUrl(origin, variantUrl(baseKey, "large")),
  };
}

export function productWebUrl(origin: string, slug: string): string {
  return `${origin}/product/${slug}`;
}

export function storeWebUrl(origin: string, slug: string): string {
  return `${origin}/store/${slug}`;
}

export function toProductCard(origin: string, product: PublicProductSummary): ApiProductCard {
  // One calculation, so the struck-through price and the percentage can never
  // disagree with each other or with the price they sit next to.
  const sale = saleDisplay({
    priceMinor: product.priceMinor,
    compareAtPriceMinor: product.compareAtPriceMinor,
    currency: product.currency,
    priceType: product.priceType,
  });
  return {
    id: product.id,
    promoted: product.promoted === true,
    slug: product.slug,
    name: product.name,
    priceMinor: product.priceMinor,
    currency: product.currency,
    priceLabel: formatListingPrice(product),
    priceType: product.priceType,
    pricePeriod: product.pricePeriod,
    // One availability decision, made once, server-side — the same
    // `canEnquire` the web card uses. A row that says "in stock" while its count
    // is zero used to leave `availabilityLabel` reading "Sold out" beside a
    // `ctaLabel` reading "Chat to buy", in the same JSON object; and the app's
    // own `inStock` reads this field, so normalising here fixes the button on a
    // client that has not shipped yet.
    stockStatus: canEnquire({
      stockStatus: product.stockStatus,
      stockQuantity: product.stockQuantity,
    }).restockOnly
      ? "out_of_stock"
      : "in_stock",
    stockQuantity: product.stockQuantity,
    compareAtPriceLabel:
      sale.wasMinor === null ? null : formatMoney(sale.wasMinor, product.currency),
    percentOff: sale.percentOff,
    condition: product.condition,
    listingType: product.listingType,
    availabilityLabel: stockBadge(
      { stockStatus: product.stockStatus, stockQuantity: product.stockQuantity },
      {
        availableLabel: availabilityLabel(product.listingType, true),
        unavailableLabel: availabilityLabel(product.listingType, false),
      },
    ).label,
    ctaLabel: canEnquire({
      stockStatus: product.stockStatus,
      stockQuantity: product.stockQuantity,
    }).restockOnly
      ? kindCopy(product.listingType).unavailableCta
      : kindCopy(product.listingType).shortCta,
    image: imageUrls(origin, product.image),
    store: {
      slug: product.storeSlug,
      title: product.storeTitle,
      city: product.storeCity,
      state: product.storeState,
      country: product.storeCountry,
    },
  };
}

export function toStoreDetail(
  origin: string,
  store: PublicStore,
  productCount: number,
): ApiStoreDetail {
  return {
    id: store.id,
    slug: store.slug,
    title: store.title,
    description: store.description,
    address: store.address,
    city: store.city,
    state: store.state,
    country: store.country,
    postalCode: store.postalCode,
    currency: store.currency,
    whatsappE164: store.whatsappE164,
    logoUrl: absoluteUrl(origin, store.logoKey ? `/media/${store.logoKey}` : null),
    viewCount: store.viewCount,
    deliveryTerms: store.deliveryTerms,
    paymentTerms: store.paymentTerms,
    delivery: deliverySummary(store),
    channels: mobileChannelLinks(store.channels),
    createdAt: store.createdAt.toISOString(),
    productCount,
    webUrl: storeWebUrl(origin, store.slug),
  };
}

export function toProductDetail(
  origin: string,
  product: PublicProduct,
  store: PublicStore | null,
  opts: {
    storeProductCount: number;
    whatsappUrl: string | null;
    whatsappTracked: boolean;
    /** From `listStorefrontVariants` — the same rows the website renders. */
    variants?: Array<{
      id: string;
      sku: string | null;
      options: Array<{ name: string; value: string }>;
      priceMinor: number | null;
      stockStatus: "in_stock" | "out_of_stock";
      imageKey: string | null;
    }>;
  },
): ApiProductDetail {
  const card = toProductCard(origin, product);
  const webUrl = productWebUrl(origin, product.slug);
  const base: ApiProductDetail = {
    ...card,
    description: product.description,
    // A variant's own price only exists when the vendor set one; otherwise the
    // combination costs what the product costs, which is what most shops do.
    variants: (opts.variants ?? []).map((variant) => {
      const priceMinor = variant.priceMinor ?? product.priceMinor;
      return {
        id: variant.id,
        handle: variantSlug(variant),
        sku: variant.sku,
        options: variant.options,
        priceMinor,
        priceLabel: formatMoney(priceMinor, product.currency),
        available: product.stockStatus === "in_stock" && variant.stockStatus === "in_stock",
        image: variant.imageKey ? imageUrls(origin, variant.imageKey) : null,
      };
    }),
    details: displayAttributes(product.listingType, product.attributes),
    category: product.categorySlug
      ? { slug: product.categorySlug, name: product.categoryName ?? product.categorySlug }
      : null,
    images: product.images.map((key) => imageUrls(origin, key)),
    videoUrl: product.videoKey ? absoluteUrl(origin, videoUrl(product.videoKey)) : null,
    viewCount: product.viewCount,
    publishedAt: product.publishedAt ? product.publishedAt.toISOString() : null,
    store: store
      ? toStoreDetail(origin, store, opts.storeProductCount)
      : {
          // A published product always has a published store (PUBLISHED joins
          // on both), so this branch is a type-level completeness guard only.
          id: product.storeId,
          slug: product.storeSlug,
          title: product.storeTitle,
          description: null,
          address: null,
          city: product.storeCity,
          state: null,
          country: "NG",
          postalCode: null,
          currency: product.currency,
          whatsappE164: product.storeWhatsappE164,
          logoUrl: absoluteUrl(
            origin,
            product.storeLogoKey ? `/media/${product.storeLogoKey}` : null,
          ),
          viewCount: 0,
          deliveryTerms: null,
          delivery: null,
          paymentTerms: null,
          channels: [],
          createdAt: new Date(0).toISOString(),
          productCount: opts.storeProductCount,
          webUrl: storeWebUrl(origin, product.storeSlug),
        },
    webUrl,
    whatsapp: { url: opts.whatsappUrl, tracked: opts.whatsappTracked },
  };
  return base;
}

export function toProductPage(
  origin: string,
  page: {
    items: PublicProductSummary[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
    hasQuery: boolean;
  },
): ApiPage<ApiProductCard> {
  return {
    items: page.items.map((item) => toProductCard(origin, item)),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
    pageCount: page.pageCount,
    hasQuery: page.hasQuery,
  };
}
