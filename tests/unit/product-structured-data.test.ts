import { describe, expect, it } from "vitest";
import { listingJsonLd, type ListingJsonLdInput } from "~/modules/seo/listing-jsonld";

/**
 * One product page, as Google reads it.
 *
 * These pin the *deliberate silences* in the markup, because the Rich Results
 * Test reports them as warnings and the tempting fix is to invent the value:
 *
 *   - "Missing field review / aggregateRating" on a product nobody has reviewed
 *   - "Missing field shippingDetails / hasMerchantReturnPolicy" on a listing
 *     whose delivery and returns are agreed in a chat the platform never sees
 *
 * Both warnings are correct behaviour here. Fabricating a rating is a
 * structured-data manual action; fabricating a shipping rate or a return window
 * puts a promise in a search result that no seller made. So the tests assert the
 * fields are absent until real data exists, and appear the moment it does.
 */

const PRODUCT: ListingJsonLdInput = {
  kind: "goods",
  name: "Baobab powder",
  id: "01a24165-ad7d-7269-8ed3-8e5578b511f6",
  description: "1kg ₦12,000 · 500g ₦6,000 · 250g ₦3,000 · 100g ₦2,000",
  url: "https://bizz.name.ng/product/baobab-powder",
  images: ["https://bizz.name.ng/media/products/baobab-medium.webp"],
  priceMinor: 200_000,
  currency: "NGN",
  priceType: "fixed",
  pricePeriod: null,
  compareAtPriceMinor: null,
  available: true,
  attributes: {},
  categoryName: "Food, Drinks & Groceries",
  publishedAt: new Date("2026-12-04T10:00:00Z"),
  store: {
    title: "GRACEHUB FOODS",
    url: "https://bizz.name.ng/store/gracehub-foods",
    city: "Port Harcourt",
    state: "Rivers",
    country: "NG",
  },
  rating: { average: null, count: 0 },
};

const ld = (patch: Partial<ListingJsonLdInput> = {}) =>
  listingJsonLd({ ...PRODUCT, ...patch }) as Record<string, unknown>;

describe("product structured data", () => {
  it("marks the product up as a Product with an honest offer", () => {
    const json = ld();
    expect(json["@type"]).toBe("Product");
    expect(json.sku).toBe(PRODUCT.id);
    expect(json.name).toBe("Baobab powder");
    const offer = json.offers as Record<string, unknown>;
    expect(offer["@type"]).toBe("Offer");
    expect(offer.price).toBe("2000.00");
    expect(offer.priceCurrency).toBe("NGN");
    expect(offer.availability).toBe("https://schema.org/InStock");
  });

  it("says OutOfStock for a sold-out listing rather than omitting availability", () => {
    const offer = ld({ available: false }).offers as Record<string, unknown>;
    expect(offer.availability).toBe("https://schema.org/OutOfStock");
  });
});

describe("ratings are only published when somebody actually rated", () => {
  it("omits aggregateRating on an unreviewed product", () => {
    // This is the exact warning the Rich Results Test shows for /product/baobab-powder.
    // It is the correct output: the product has no approved reviews.
    expect(ld()).not.toHaveProperty("aggregateRating");
  });

  it("omits aggregateRating when a count exists but the average does not", () => {
    expect(ld({ rating: { average: null, count: 3 } })).not.toHaveProperty("aggregateRating");
  });

  it("publishes it once real approved reviews exist", () => {
    const rating = ld({ rating: { average: 4.25, count: 3 } }).aggregateRating as Record<
      string,
      unknown
    >;
    expect(rating.ratingValue).toBe("4.3");
    expect(rating.reviewCount).toBe(3);
    expect(rating.bestRating).toBe(5);
  });
});

describe("shipping and returns: only what the seller declared", () => {
  const NG = "NG";

  it("publishes a declared flat fee as OfferShippingDetails", () => {
    const offer = ld({
      shipping: { feeMinor: 250_000, etaDays: 2, scope: "nationwide", country: NG },
    }).offers as Record<string, unknown>;
    const shipping = offer.shippingDetails as Record<string, unknown>;
    expect(shipping["@type"]).toBe("OfferShippingDetails");
    expect(shipping.shippingRate).toEqual({
      "@type": "MonetaryAmount",
      value: "2500.00",
      currency: "NGN",
    });
    expect(shipping.shippingDestination).toEqual({
      "@type": "DefinedRegion",
      addressCountry: "NG",
    });
    expect(shipping.deliveryTime).toEqual({
      "@type": "ShippingDeliveryTime",
      transitTime: { "@type": "QuantitativeValue", minValue: 2, maxValue: 2, unitCode: "DAY" },
    });
  });

  it("treats a zero fee as free shipping rather than a missing value", () => {
    const offer = ld({
      shipping: { feeMinor: 0, scope: "nationwide", country: NG },
    }).offers as Record<string, unknown>;
    expect((offer.shippingDetails as Record<string, unknown>).shippingRate).toMatchObject({
      value: "0.00",
    });
  });

  it("names the state only when the seller narrowed delivery to their area", () => {
    const local = ld({
      shipping: { feeMinor: 150_000, scope: "local", country: NG, region: "Rivers" },
    }).offers as Record<string, unknown>;
    expect((local.shippingDetails as Record<string, unknown>).shippingDestination).toEqual({
      "@type": "DefinedRegion",
      addressCountry: "NG",
      addressRegion: "Rivers",
    });

    const nationwide = ld({
      shipping: { feeMinor: 150_000, scope: "nationwide", country: NG, region: "Rivers" },
    }).offers as Record<string, unknown>;
    expect(
      (nationwide.shippingDetails as Record<string, unknown>).shippingDestination,
    ).not.toHaveProperty("addressRegion");
  });

  it("says MerchantReturnNotPermitted when the seller declared no returns", () => {
    const offer = ld({ returns: { days: 0, country: NG } }).offers as Record<string, unknown>;
    const policy = offer.hasMerchantReturnPolicy as Record<string, unknown>;
    expect(policy["@type"]).toBe("MerchantReturnPolicy");
    expect(policy.applicableCountry).toBe("NG");
    expect(policy.returnPolicyCategory).toBe("https://schema.org/MerchantReturnNotPermitted");
    // "No returns" has no window to publish; a 0 there would read as "same day".
    expect(policy).not.toHaveProperty("merchantReturnDays");
  });

  it("says FiniteReturnWindow with the days the seller gave", () => {
    const offer = ld({ returns: { days: 7, country: NG } }).offers as Record<string, unknown>;
    const policy = offer.hasMerchantReturnPolicy as Record<string, unknown>;
    expect(policy.returnPolicyCategory).toBe("https://schema.org/MerchantReturnFiniteReturnWindow");
    expect(policy.merchantReturnDays).toBe(7);
  });

  it("ignores a pickup-only shop's fee: nothing is shipped", () => {
    // A pickup-only store should never carry shippingDetails; the caller passes
    // null for that scope, and this pins that the builder has no default.
    const offer = ld({ shipping: null }).offers as Record<string, unknown>;
    expect(offer).not.toHaveProperty("shippingDetails");
  });

  it("puts the terms on the offer, not on the product", () => {
    const json = ld({
      shipping: { feeMinor: 250_000, scope: "nationwide", country: NG },
      returns: { days: 7, country: NG },
    });
    const offer = json.offers as Record<string, unknown>;
    expect(offer.shippingDetails).toBeTruthy();
    expect(offer.hasMerchantReturnPolicy).toBeTruthy();
    expect(json).not.toHaveProperty("shippingDetails");
  });
});

describe("shipping and returns are never claimed by default", () => {
  // Bizz never ships a parcel and never takes a return. Delivery, payment and
  // returns are agreed between buyer and seller in their own chat, so any
  // OfferShippingDetails or MerchantReturnPolicy here would be a fabricated
  // promise in a search result — and Google treats invented merchant policies as
  // a policy violation, not a rounding error. The Rich Results warning is
  // therefore the correct, permanent state.
  it("emits no shippingDetails, hasMerchantReturnPolicy or shipping rate", () => {
    const offer = ld().offers as Record<string, unknown>;
    expect(offer).not.toHaveProperty("shippingDetails");
    expect(offer).not.toHaveProperty("hasMerchantReturnPolicy");
    expect(offer).not.toHaveProperty("shippingRate");
    expect(JSON.stringify(ld())).not.toMatch(/MerchantReturnPolicy|OfferShippingDetails/);
  });

  it("still carries the availability a buyer needs before starting a chat", () => {
    const offer = ld().offers as Record<string, unknown>;
    expect(offer.availability).toBeTruthy();
  });
});

describe("identifiers come from the seller, never from the listing title", () => {
  it("omits brand when the seller left it blank", () => {
    // "Baobab powder" has no brand in the name and none declared, so there is
    // nothing to publish. Google's "no global identifier" note is optional.
    expect(ld()).not.toHaveProperty("brand");
  });

  it("publishes the brand the seller declared", () => {
    const brand = ld({ attributes: { brand: "Goyard" } }).brand as Record<string, unknown>;
    expect(brand).toEqual({ "@type": "Brand", name: "Goyard" });
  });

  it("does not mine a brand out of the product name", () => {
    // "Glenfiddich 12" in the title is not a declaration. Guessing would put a
    // brand on the wrong product and is exactly the error `kinds.ts` warns about.
    expect(ld({ name: "Goyard bag", attributes: {} })).not.toHaveProperty("brand");
  });

  it("keeps the other declared details as additionalProperty", () => {
    const json = ld({ attributes: { brand: "Goyard", condition: "new" } });
    const props = json.additionalProperty as Array<{ name: string; value: string }>;
    expect(props.map((p) => p.name)).toContain("Condition");
    // Brand is a first-class field, so it must not be duplicated as a property.
    expect(props.map((p) => p.name)).not.toContain("Brand");
  });
});

/**
 * The two warnings that used to be permanent: "no global identifier" and
 * "missing review". Both are cleared here by real declarations — a brand or a
 * validated barcode the seller typed, and reviews a moderator published — never
 * by inventing a value to silence the report.
 */
describe("global identifiers come from the seller", () => {
  it("publishes no brand and no gtin when the seller declared neither", () => {
    const json = ld();
    expect(json).not.toHaveProperty("brand");
    expect(json).not.toHaveProperty("gtin8");
    expect(json).not.toHaveProperty("gtin12");
    expect(json).not.toHaveProperty("gtin13");
    expect(json).not.toHaveProperty("gtin14");
  });

  it("publishes the brand and validated barcode the seller declared", () => {
    const json = ld({
      identity: { brand: "Nasco", gtin: { key: "gtin13", value: "4006381333931" } },
    });
    expect(json.brand).toEqual({ "@type": "Brand", name: "Nasco" });
    expect(json.gtin13).toBe("4006381333931");
  });

  it("names the right gtin property for each barcode length", () => {
    expect(ld({ identity: { brand: null, gtin: { key: "gtin8", value: "96385074" } } }).gtin8).toBe(
      "96385074",
    );
    expect(
      ld({ identity: { brand: null, gtin: { key: "gtin12", value: "036000291452" } } }).gtin12,
    ).toBe("036000291452");
  });
});

describe("reviews are published only when a person wrote one", () => {
  const review = {
    authorName: "Chinedu O.",
    rating: 4,
    title: "Exactly as described",
    body: "Arrived in three days and the pouch was sealed.",
    createdAt: new Date("2026-12-10T09:00:00Z"),
    url: "https://bizz.name.ng/product/baobab-powder#reviews",
  };

  it("omits review nodes when nothing is published", () => {
    expect(ld()).not.toHaveProperty("review");
    expect(ld({ reviews: [] })).not.toHaveProperty("review");
  });

  it("emits a Review node with the author, date, stars and text", () => {
    const json = ld({ reviews: [review] });
    const [node] = json.review as Array<Record<string, unknown>>;
    expect(node["@type"]).toBe("Review");
    expect(node.author).toEqual({ "@type": "Person", name: "Chinedu O." });
    expect(node.datePublished).toBe("2026-12-10T09:00:00.000Z");
    expect(node.reviewRating).toMatchObject({ ratingValue: "4", bestRating: 5, worstRating: 1 });
    expect(node.reviewBody).toBe("Arrived in three days and the pouch was sealed.");
  });

  it("drops a review with no date or no valid rating rather than repairing it", () => {
    const json = ld({
      reviews: [
        { ...review, createdAt: "" },
        { ...review, rating: 0 },
        { ...review, rating: 6 },
        { ...review, authorName: "   " },
      ],
    });
    expect(json).not.toHaveProperty("review");
  });

  it("keeps the newest five", () => {
    const many = Array.from({ length: 7 }, (_, index) => ({
      ...review,
      body: `Review ${index}`,
      createdAt: new Date(`2026-12-0${index + 1}T09:00:00Z`),
    }));
    const nodes = ld({ reviews: many }).review as Array<Record<string, unknown>>;
    expect(nodes).toHaveLength(5);
    expect(nodes[0].datePublished).toBe("2026-12-07T09:00:00.000Z");
  });
});
