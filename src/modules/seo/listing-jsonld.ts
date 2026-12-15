import {
  displayAttributes,
  kindCopy,
  type Attributes,
  type ListingKind,
  type PricePeriod,
  type PriceType,
} from "~/modules/listings/kinds";

/**
 * schema.org markup for one listing, by kind.
 *
 * A handbag is a `Product`; a vacancy is a `JobPosting`; a plumber's call-out
 * is a `Service`; a flat is a `RealEstateListing`. Marking a job up as a
 * Product with "InStock" availability is not a harmless simplification — it is
 * a misdescription that Google's merchant-listing review treats as spam. So
 * the type follows the kind, and every field below is derived from a column:
 * nothing is invented to make a rich result more likely.
 */

/**
 * One published buyer review, as the storefront already reads it.
 *
 * Only `published` rows reach here — the reviews service recomputes the rating
 * summary from published rows alone, and this type mirrors that. Emitting a
 * `review` node is not an SEO decoration: Google shows the author and a snippet
 * of the text beside the listing, so an unpublished or invented review becomes
 * a published claim about a real shop.
 */
export type ListingReview = {
  authorName: string;
  rating: number;
  title?: string | null;
  body?: string | null;
  createdAt: Date | string;
  /** Absolute URL of the review (the product page), when known. */
  url?: string | null;
};

export type ListingJsonLdInput = {
  kind: ListingKind;
  name: string;
  /** The platform's own identifier — a stable key for crawlers. */
  id: string;
  description: string;
  url: string;
  images: string[];
  priceMinor: number;
  currency: string;
  priceType: PriceType;
  pricePeriod: PricePeriod | null;
  /** Pre-discount price, for the ListPrice/SalePrice pair. Optional. */
  compareAtPriceMinor?: number | null;
  available: boolean;
  attributes: Attributes;
  categoryName: string | null;
  publishedAt: Date | string | null;
  store: {
    title: string;
    url: string;
    city: string | null;
    state: string | null;
    country: string;
  };
  rating: { average: number | null; count: number } | null;
  /**
   * Published reviews, newest first as the page shows them. The `review` nodes
   * are emitted from these and nothing else; an empty list means the markup has
   * an `aggregateRating` at most, never a review that a person did not write.
   */
  reviews?: ListingReview[];
  /**
   * Brand and GTIN, already resolved from seller answers by
   * `resolveProductIdentity`. Passing it in keeps this module a pure function of
   * declarations — it cannot look at a store name and decide to call it a brand.
   */
  identity?: {
    brand: string | null;
    gtin: { key: "gtin8" | "gtin12" | "gtin13" | "gtin14"; value: string } | null;
  } | null;
  /**
   * What the seller declared about getting the item to a buyer. Every field is
   * optional because most shops have said nothing, and silence must publish
   * nothing: a shipping rate nobody quoted is a promise in a search result.
   */
  shipping?: {
    /** Flat fee in minor units. 0 is a real answer and means free. */
    feeMinor: number;
    /** Typical days, when the seller gave one. */
    etaDays?: number | null;
    scope: "nationwide" | "local";
    /** ISO country of the destination (the store's country). */
    country: string;
    /** The state, when the seller narrowed delivery to their area. */
    region?: string | null;
  } | null;
  /**
   * `hasMerchantReturnPolicy` input. 0 means no returns; null/undefined means
   * the seller was never asked, which is not the same statement.
   */
  returns?: { days: number; country: string } | null;
  /** Goods variations, each its own `Offer`. */
  variants?: Array<{
    name: string;
    sku: string;
    image?: string | null;
    priceMinor: number;
    available: boolean;
  }>;
};

type JsonLd = Record<string, unknown>;

/** UN/CEFACT codes schema.org uses for a price per period. */
const UNIT_CODES: Record<PricePeriod, string> = {
  hour: "HUR",
  day: "DAY",
  week: "WEE",
  month: "MON",
  year: "ANN",
};

const AVAILABILITY = {
  yes: "https://schema.org/InStock",
  no: "https://schema.org/OutOfStock",
} as const;

function iso(date: Date | string | null | undefined): string | null {
  if (!date) return null;
  const value = typeof date === "string" ? new Date(date) : date;
  return Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

function priceString(priceMinor: number): string {
  return (priceMinor / 100).toFixed(2);
}

/**
 * The offer a listing makes. A negotiable listing without an asking price has
 * no number to publish, so it has no `Offer` at all — an offer with a price of
 * 0.00 would be read as "free", which it is not.
 */
function offer(input: ListingJsonLdInput): JsonLd | null {
  if (!(input.priceMinor > 0)) return null;
  const seller = { "@type": "Organization", name: input.store.title, url: input.store.url };
  const base: JsonLd = {
    url: input.url,
    priceCurrency: input.currency,
    availability: input.available ? AVAILABILITY.yes : AVAILABILITY.no,
    seller,
  };
  if (input.pricePeriod) {
    return {
      "@type": "Offer",
      ...base,
      price: priceString(input.priceMinor),
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: priceString(input.priceMinor),
        priceCurrency: input.currency,
        unitCode: UNIT_CODES[input.pricePeriod],
        ...(input.priceType === "from" ? { minPrice: priceString(input.priceMinor) } : {}),
      },
    };
  }
  if (input.priceType === "from") {
    return {
      "@type": "AggregateOffer",
      ...base,
      lowPrice: priceString(input.priceMinor),
      offerCount: 1,
    };
  }
  return {
    "@type": "Offer",
    ...base,
    price: priceString(input.priceMinor),
    ...saleSpec(input),
  };
}

/**
 * A struck-through price, for the search result.
 *
 * schema.org models this as two specifications on one Offer: a `ListPrice`
 * (what it used to cost) and a `SalePrice` (what it costs now). Google renders
 * the pair as an old price beside the new one, which is the whole point of
 * running a sale — and it is free here because the vendor already entered both
 * numbers.
 *
 * Only for a fixed, non-zero price that is genuinely lower. An "from ₦5,000"
 * AggregateOffer has no single price to discount, and a "was" figure that is
 * not strictly higher is stale data, not a promotion.
 */
function saleSpec(input: ListingJsonLdInput): JsonLd {
  const was = input.compareAtPriceMinor;
  if (input.priceType !== "fixed") return {};
  if (was === null || was === undefined) return {};
  if (!(was > input.priceMinor) || !(input.priceMinor > 0)) return {};
  return {
    priceSpecification: [
      {
        "@type": "UnitPriceSpecification",
        priceType: "https://schema.org/SalePrice",
        price: priceString(input.priceMinor),
        priceCurrency: input.currency,
      },
      {
        "@type": "UnitPriceSpecification",
        priceType: "https://schema.org/ListPrice",
        price: priceString(was),
        priceCurrency: input.currency,
      },
    ],
  };
}

/**
 * Merchant terms on the `Offer`: shipping and returns, as the seller declared
 * them.
 *
 * Google lists both as optional, and the Rich Results Test shows them as
 * missing fields on every listing. They stay missing until a vendor says
 * something, because the alternative is inventing a delivery price or a return
 * window — a manual-action risk and, worse, a false promise to a buyer who
 * then argues with a seller who never made it.
 *
 * Only goods and vehicles get these: a service, a job and a flat-for-rent are
 * not shipped and the fields would be meaningless noise.
 */
function merchantTerms(input: ListingJsonLdInput): JsonLd {
  const out: JsonLd = {};

  const shipping = input.shipping;
  if (shipping && shipping.feeMinor >= 0) {
    const destination: JsonLd = {
      "@type": "DefinedRegion",
      addressCountry: shipping.country,
    };
    // Only when the seller narrowed delivery: "nationwide" has no region to name.
    if (shipping.scope === "local" && shipping.region) {
      destination.addressRegion = shipping.region;
    }
    out.shippingDetails = {
      "@type": "OfferShippingDetails",
      shippingRate: {
        "@type": "MonetaryAmount",
        // 0 is how Google spells "free shipping"; it is not a missing value.
        value: priceString(shipping.feeMinor),
        currency: input.currency,
      },
      shippingDestination: destination,
      ...(shipping.etaDays && shipping.etaDays > 0
        ? {
            deliveryTime: {
              "@type": "ShippingDeliveryTime",
              transitTime: {
                "@type": "QuantitativeValue",
                minValue: shipping.etaDays,
                maxValue: shipping.etaDays,
                unitCode: "DAY",
              },
            },
          }
        : {}),
    };
  }

  const returns = input.returns;
  if (returns && returns.days >= 0) {
    out.hasMerchantReturnPolicy = {
      "@type": "MerchantReturnPolicy",
      applicableCountry: returns.country,
      ...(returns.days === 0
        ? { returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted" }
        : {
            returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
            merchantReturnDays: returns.days,
          }),
    };
  }

  return out;
}

function aggregateRating(input: ListingJsonLdInput): JsonLd {
  const rating = input.rating;
  if (!rating || rating.count <= 0 || rating.average === null) return {};
  return {
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: rating.average.toFixed(1),
      reviewCount: rating.count,
      bestRating: 5,
      worstRating: 1,
    },
  };
}

/** Google renders at most a handful; more markup than a shopper can read is weight. */
const MAX_REVIEW_NODES = 5;
const REVIEW_BODY_LIMIT = 1_200;

/**
 * `review` nodes from published buyer reviews — the field Rich Results asks for
 * next to `aggregateRating`.
 *
 * Every value is copied from a row a moderator published: the author's own name,
 * their stars, their words, and the date they wrote it. A review without a date
 * or a rating is skipped rather than repaired with today's date, because a
 * fabricated date changes where the review sorts and how current it looks.
 */
function reviewNodes(input: ListingJsonLdInput): JsonLd {
  const rows = (input.reviews ?? [])
    .map((review) => {
      const published = iso(review.createdAt);
      const rating = Number(review.rating);
      const author = (review.authorName ?? "").replace(/\s+/g, " ").trim();
      if (!published || !author) return null;
      if (!Number.isFinite(rating) || rating < 1 || rating > 5) return null;
      const body = review.body?.replace(/\s+/g, " ").trim() ?? "";
      const title = review.title?.replace(/\s+/g, " ").trim() ?? "";
      return {
        at: published,
        node: {
          "@type": "Review",
          author: { "@type": "Person", name: author },
          datePublished: published,
          reviewRating: {
            "@type": "Rating",
            ratingValue: String(rating),
            bestRating: 5,
            worstRating: 1,
          },
          ...(title ? { name: title } : {}),
          ...(body
            ? {
                reviewBody:
                  body.length > REVIEW_BODY_LIMIT
                    ? `${body.slice(0, REVIEW_BODY_LIMIT - 1)}…`
                    : body,
              }
            : {}),
          ...(review.url ? { url: review.url } : {}),
        } as JsonLd,
      };
    })
    .filter((row): row is { at: string; node: JsonLd } => row !== null)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_REVIEW_NODES);
  return rows.length > 0 ? { review: rows.map((row) => row.node) } : {};
}

/**
 * `brand` and a validated `gtin`, from the identity the seller declared.
 *
 * A GTIN names one product in one package size, so it belongs on the Product —
 * variants carry their own `sku` and would need their own barcodes before they
 * could carry their own GTIN. The platform's own id stays `sku`.
 */
function identityFields(input: ListingJsonLdInput): JsonLd {
  const out: JsonLd = {};
  const brand = input.identity ? input.identity.brand : input.attributes.brand?.trim();
  if (brand) out.brand = { "@type": "Brand", name: brand };
  const gtin = input.identity?.gtin;
  if (gtin) out[gtin.key] = gtin.value;
  return out;
}

/** `additionalProperty` rows for the kind's details — the labels a buyer sees. */
function additionalProperty(input: ListingJsonLdInput): JsonLd {
  const rows = displayAttributes(input.kind, input.attributes).filter((row) => row.key !== "brand");
  if (rows.length === 0) return {};
  return {
    additionalProperty: rows.map((row) => ({
      "@type": "PropertyValue",
      name: row.label,
      value: row.value,
    })),
  };
}

/**
 * Only when the vendor said so. Every condition option other than "new" —
 * "used_good", "foreign_used", "nigerian_used" — is a used item.
 */
function itemCondition(attributes: Attributes): JsonLd {
  const condition = attributes.condition;
  if (!condition) return {};
  return {
    itemCondition:
      condition === "new" ? "https://schema.org/NewCondition" : "https://schema.org/UsedCondition",
  };
}

function place(input: ListingJsonLdInput, locality?: string | null): JsonLd {
  return {
    "@type": "Place",
    address: {
      "@type": "PostalAddress",
      ...(locality || input.store.city ? { addressLocality: locality || input.store.city } : {}),
      ...(input.store.state ? { addressRegion: input.store.state } : {}),
      addressCountry: input.store.country,
    },
  };
}

function productJsonLd(input: ListingJsonLdInput): JsonLd {
  const offers = offer(input);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    sku: input.id,
    description: input.description,
    ...(input.images.length > 0 ? { image: input.images } : {}),
    ...identityFields(input),
    seller: { "@type": "Store", name: input.store.title, url: input.store.url },
    ...aggregateRating(input),
    ...reviewNodes(input),
    ...(input.categoryName ? { category: input.categoryName } : {}),
    ...additionalProperty(input),
    ...(offers
      ? { offers: { ...offers, ...itemCondition(input.attributes), ...merchantTerms(input) } }
      : {}),
    ...(input.variants && input.variants.length > 0
      ? {
          hasVariant: input.variants.slice(0, 200).map((variant) => ({
            "@type": "Product",
            name: variant.name,
            sku: variant.sku,
            ...(variant.image ? { image: variant.image } : {}),
            offers: {
              "@type": "Offer",
              url: input.url,
              price: priceString(variant.priceMinor),
              priceCurrency: input.currency,
              availability: variant.available ? AVAILABILITY.yes : AVAILABILITY.no,
            },
          })),
        }
      : {}),
  };
}

/** A vehicle is a Product too — the same merchant markup, with the car's facts. */
function vehicleJsonLd(input: ListingJsonLdInput): JsonLd {
  const offers = offer(input);
  const year = input.attributes.year;
  return {
    "@context": "https://schema.org",
    "@type": ["Product", "Vehicle"],
    name: input.name,
    sku: input.id,
    description: input.description,
    ...(input.images.length > 0 ? { image: input.images } : {}),
    seller: { "@type": "Organization", name: input.store.title, url: input.store.url },
    ...identityFields(input),
    ...(year ? { vehicleModelDate: year } : {}),
    ...(input.attributes.transmission
      ? { vehicleTransmission: input.attributes.transmission }
      : {}),
    ...(input.attributes.fuel ? { fuelType: input.attributes.fuel } : {}),
    ...(input.attributes.mileage
      ? {
          mileageFromOdometer: {
            "@type": "QuantitativeValue",
            value: Number(input.attributes.mileage),
            unitCode: "KMT",
          },
        }
      : {}),
    ...aggregateRating(input),
    ...reviewNodes(input),
    ...additionalProperty(input),
    ...(offers
      ? { offers: { ...offers, ...itemCondition(input.attributes), ...merchantTerms(input) } }
      : {}),
  };
}

function propertyJsonLd(input: ListingJsonLdInput): JsonLd {
  const offers = offer(input);
  const posted = iso(input.publishedAt);
  return {
    "@context": "https://schema.org",
    "@type": "RealEstateListing",
    name: input.name,
    url: input.url,
    description: input.description,
    ...(input.images.length > 0 ? { image: input.images } : {}),
    ...(posted ? { datePosted: posted } : {}),
    ...(input.attributes.area ? { contentLocation: place(input, input.attributes.area) } : {}),
    provider: { "@type": "Organization", name: input.store.title, url: input.store.url },
    ...additionalProperty(input),
    ...(offers ? { offers } : {}),
    about: {
      "@type": "Accommodation",
      name: input.name,
      ...(input.attributes.bedrooms ? { numberOfBedrooms: Number(input.attributes.bedrooms) } : {}),
      ...(input.attributes.bathrooms
        ? { numberOfBathroomsTotal: Number(input.attributes.bathrooms) }
        : {}),
      ...(input.attributes.size
        ? { floorSize: { "@type": "QuantitativeValue", name: input.attributes.size } }
        : {}),
    },
  };
}

function serviceJsonLd(input: ListingJsonLdInput): JsonLd {
  const offers = offer(input);
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: input.name,
    url: input.url,
    description: input.description,
    ...(input.images.length > 0 ? { image: input.images } : {}),
    ...(input.categoryName ? { serviceType: input.categoryName } : {}),
    provider: {
      "@type": "LocalBusiness",
      name: input.store.title,
      url: input.store.url,
      address: place(input).address,
    },
    areaServed: input.attributes.coverage
      ? input.attributes.coverage
      : (input.store.city ?? input.store.country),
    ...aggregateRating(input),
    ...additionalProperty(input),
    ...(offers ? { offers } : {}),
  };
}

const EMPLOYMENT_TYPES: Record<string, string> = {
  full_time: "FULL_TIME",
  part_time: "PART_TIME",
  contract: "CONTRACTOR",
  gig: "TEMPORARY",
  internship: "INTERN",
  volunteer: "VOLUNTEER",
};

const SALARY_UNITS: Record<PricePeriod, string> = {
  hour: "HOUR",
  day: "DAY",
  week: "WEEK",
  month: "MONTH",
  year: "YEAR",
};

function jobJsonLd(input: ListingJsonLdInput): JsonLd {
  const posted = iso(input.publishedAt);
  const deadline = input.attributes.deadline;
  const employment = input.attributes.employment_type;
  const remote = input.attributes.work_mode === "remote";
  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: input.name,
    description: input.description,
    url: input.url,
    identifier: { "@type": "PropertyValue", name: input.store.title, value: input.id },
    ...(posted ? { datePosted: posted } : {}),
    ...(deadline ? { validThrough: `${deadline}T23:59:59` } : {}),
    hiringOrganization: {
      "@type": "Organization",
      name: input.store.title,
      sameAs: input.store.url,
    },
    jobLocation: place(input, input.attributes.location),
    ...(remote ? { jobLocationType: "TELECOMMUTE" } : {}),
    ...(employment && EMPLOYMENT_TYPES[employment]
      ? { employmentType: EMPLOYMENT_TYPES[employment] }
      : {}),
    ...(input.priceMinor > 0
      ? {
          baseSalary: {
            "@type": "MonetaryAmount",
            currency: input.currency,
            value: {
              "@type": "QuantitativeValue",
              ...(input.priceType === "from"
                ? { minValue: input.priceMinor / 100 }
                : { value: input.priceMinor / 100 }),
              unitText: SALARY_UNITS[input.pricePeriod ?? "month"],
            },
          },
        }
      : {}),
    // Google requires the posting to be removed or expired once filled; the
    // honest signal while the row is still public is the date the vendor set.
    ...(input.available ? {} : { validThrough: posted ?? new Date(0).toISOString() }),
  };
}

export function listingJsonLd(input: ListingJsonLdInput): JsonLd {
  switch (input.kind) {
    case "vehicle":
      return vehicleJsonLd(input);
    case "property":
      return propertyJsonLd(input);
    case "service":
      return serviceJsonLd(input);
    case "job":
      return jobJsonLd(input);
    default:
      return productJsonLd(input);
  }
}

/** Lead with listing-specific facts, even if seller copy is empty or very short. */
export function listingMetaDescription(input: {
  kind: ListingKind;
  name: string;
  priceLabel: string;
  storeTitle: string;
  city: string | null;
  description?: string | null;
}): string {
  const where = input.city ? ` in ${input.city}` : "";
  const intro = `${input.name} — ${input.priceLabel}, from ${input.storeTitle}${where}.`;
  const detail = input.description?.replace(/\s+/g, " ").trim();
  const normalized = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const extra =
    detail && normalized(detail) && !normalized(input.name).includes(normalized(detail))
      ? detail
      : `${kindCopy(input.kind).cta}.`;
  const text = `${intro} ${extra}`;
  if (text.length <= 160) return text;
  const clipped = text.slice(0, 159);
  const end = /\s/.test(text[159]) ? clipped : clipped.replace(/\s+\S*$/, "");
  return `${(end || clipped).trimEnd()}…`;
}
