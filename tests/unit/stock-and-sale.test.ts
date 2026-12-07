import { describe, expect, it } from "vitest";
import {
  applyStock,
  canEnquire,
  LOW_STOCK_THRESHOLD,
  normalizeCompareAt,
  saleDisplay,
  stockBadge,
} from "~/modules/products/stock";

/**
 * `stock_status` was a two-state flag: available, or not. It could not answer
 * "how many are left", which is the first question a buyer asks and the first
 * requirement in every store checklist. These pin the rules that make a number
 * safe to add — in particular the combinations that must not be publishable.
 */
describe("applyStock", () => {
  it("keeps a counted positive quantity as in stock", () => {
    expect(applyStock({ stockStatus: "in_stock", stockQuantity: 12 })).toEqual({
      stockStatus: "in_stock",
      stockQuantity: 12,
    });
  });

  it("treats a counted zero as sold out whatever the toggle said", () => {
    // The vendor typed 0 and left the toggle on "In stock". Publishing that as
    // available sells something that is not there.
    expect(applyStock({ stockStatus: "in_stock", stockQuantity: 0 })).toEqual({
      stockStatus: "out_of_stock",
      stockQuantity: 0,
    });
  });

  it("infers availability when only a quantity is given", () => {
    expect(applyStock({ stockQuantity: 4 }).stockStatus).toBe("in_stock");
    expect(applyStock({ stockQuantity: 0 }).stockStatus).toBe("out_of_stock");
  });

  it("leaves an uncounted listing uncounted", () => {
    // NULL means "not counting", which is every listing that exists today and
    // every job, service and property listing forever. It must not become 0.
    expect(applyStock({ stockStatus: "in_stock" })).toEqual({
      stockStatus: "in_stock",
      stockQuantity: null,
    });
    expect(applyStock({ stockStatus: "in_stock", stockQuantity: null })).toEqual({
      stockStatus: "in_stock",
      stockQuantity: null,
    });
  });

  it("never stores a negative quantity", () => {
    expect(applyStock({ stockQuantity: -5 }).stockQuantity).toBe(0);
  });

  it("truncates a fractional quantity rather than storing one", () => {
    expect(applyStock({ stockQuantity: 3.9 }).stockQuantity).toBe(3);
  });

  it("keeps an explicit out-of-stock even when a quantity is present", () => {
    // The vendor marked it sold out but left the old count of 10 in the field.
    // Availability follows the toggle; the count is just retained for a restock.
    expect(applyStock({ stockStatus: "out_of_stock", stockQuantity: 10 })).toEqual({
      stockStatus: "out_of_stock",
      stockQuantity: 10,
    });
  });
});

describe("stockBadge", () => {
  const copy = { availableLabel: "In stock", unavailableLabel: "Out of stock" };

  it("shows the count when it is low enough to matter", () => {
    expect(stockBadge({ stockStatus: "in_stock", stockQuantity: 3 }, copy).label).toBe(
      "Only 3 left",
    );
    expect(stockBadge({ stockStatus: "in_stock", stockQuantity: 3 }, copy).tone).toBe("low");
  });

  it("says it in words when there is exactly one", () => {
    expect(stockBadge({ stockStatus: "in_stock", stockQuantity: 1 }, copy).label).toBe(
      "Only 1 left",
    );
  });

  it("does not manufacture urgency for a healthy count", () => {
    const badge = stockBadge(
      { stockStatus: "in_stock", stockQuantity: LOW_STOCK_THRESHOLD + 1 },
      copy,
    );
    expect(badge.label).toBe("In stock");
    expect(badge.tone).toBe("in_stock");
  });

  it("never invents a count for a listing nobody counted", () => {
    // "Only 3 left!" on an uncounted listing is a dark pattern.
    const badge = stockBadge({ stockStatus: "in_stock", stockQuantity: null }, copy);
    expect(badge.label).toBe("In stock");
  });

  it("uses the kind's own words when unavailable", () => {
    expect(
      stockBadge(
        { stockStatus: "out_of_stock", stockQuantity: 0 },
        { availableLabel: "Available", unavailableLabel: "Sold" },
      ).label,
    ).toBe("Sold");
  });
});

describe("canEnquire", () => {
  it("still allows contact when sold out — it is a restock question", () => {
    expect(canEnquire({ stockStatus: "out_of_stock", stockQuantity: 0 })).toEqual({
      allowed: true,
      restockOnly: true,
    });
  });

  it("allows an ordinary enquiry when in stock", () => {
    expect(canEnquire({ stockStatus: "in_stock", stockQuantity: null })).toEqual({
      allowed: true,
      restockOnly: false,
    });
  });
});

describe("saleDisplay", () => {
  it("shows a real discount", () => {
    expect(
      saleDisplay({ priceMinor: 4_000_000, compareAtPriceMinor: 5_000_000, currency: "NGN" }),
    ).toEqual({
      priceMinor: 4_000_000,
      wasMinor: 5_000_000,
      percentOff: 20,
    });
  });

  it("floors the percentage instead of rounding it up", () => {
    // 19.6% must read 19, never 20 — a shopper can check the arithmetic.
    expect(
      saleDisplay({ priceMinor: 4_020_000, compareAtPriceMinor: 5_000_000, currency: "NGN" })
        .percentOff,
    ).toBe(19);
  });

  it("ignores a 'was' price that is not higher than the price", () => {
    // A vendor raised the price and left the old figure behind. Advertising
    // "-20%" there would be a discount that is really an increase.
    expect(
      saleDisplay({ priceMinor: 6_000_000, compareAtPriceMinor: 5_000_000, currency: "NGN" }),
    ).toEqual({
      priceMinor: 6_000_000,
      wasMinor: null,
      percentOff: null,
    });
  });

  it("ignores an equal 'was' price", () => {
    expect(
      saleDisplay({ priceMinor: 5_000_000, compareAtPriceMinor: 5_000_000, currency: "NGN" })
        .wasMinor,
    ).toBe(null);
  });

  it("ignores a discount under one percent", () => {
    expect(
      saleDisplay({ priceMinor: 4_999_000, compareAtPriceMinor: 5_000_000, currency: "NGN" })
        .wasMinor,
    ).toBe(null);
  });

  it("does not discount a 'from' price", () => {
    // "From ₦5,000" is a range, not a number to strike through.
    expect(
      saleDisplay({
        priceMinor: 4_000_000,
        compareAtPriceMinor: 5_000_000,
        currency: "NGN",
        priceType: "from",
      }).wasMinor,
    ).toBe(null);
  });

  it("does not discount a negotiable price", () => {
    expect(
      saleDisplay({
        priceMinor: 4_000_000,
        compareAtPriceMinor: 5_000_000,
        currency: "NGN",
        priceType: "negotiable",
      }).wasMinor,
    ).toBe(null);
  });

  it("has nothing to show for a free listing", () => {
    expect(
      saleDisplay({ priceMinor: 0, compareAtPriceMinor: 5_000_000, currency: "NGN" }).wasMinor,
    ).toBe(null);
  });
});

describe("normalizeCompareAt", () => {
  it("keeps a genuine higher price", () => {
    expect(normalizeCompareAt(4_000_000, 5_000_000)).toBe(5_000_000);
  });

  it("drops a stale or inverted one at write time", () => {
    // Belt and braces: the bad value never reaches the database, so no read
    // path has to defend against it.
    expect(normalizeCompareAt(5_000_000, 4_000_000)).toBe(null);
    expect(normalizeCompareAt(5_000_000, 5_000_000)).toBe(null);
    expect(normalizeCompareAt(5_000_000, null)).toBe(null);
    expect(normalizeCompareAt(5_000_000, 0)).toBe(null);
    expect(normalizeCompareAt(5_000_000, -1)).toBe(null);
  });
});

describe("sale price in structured data", () => {
  const base = {
    kind: "goods" as const,
    name: "Ankara tote",
    id: "p1",
    description: "A bag.",
    url: "https://bizz.name.ng/product/ankara-tote",
    images: [],
    priceMinor: 4_000_000,
    currency: "NGN",
    priceType: "fixed" as const,
    pricePeriod: null,
    available: true,
    attributes: {},
    categoryName: "Bags",
    publishedAt: null,
    store: {
      title: "Mary Fashion",
      url: "https://bizz.name.ng/store/mary-fashion",
      city: "Lagos",
      state: "Lagos",
      country: "NG",
    },
    rating: null,
  };

  it("emits a ListPrice/SalePrice pair so Google can show the old price", async () => {
    const { listingJsonLd } = await import("~/modules/seo/listing-jsonld");
    const ld = listingJsonLd({ ...base, compareAtPriceMinor: 5_000_000 });
    const offer = ld.offers as Record<string, unknown>;
    expect(offer.price).toBe("40000.00");
    const specs = offer.priceSpecification as Array<Record<string, unknown>>;
    expect(specs).toHaveLength(2);
    expect(specs[0].price).toBe("40000.00");
    expect(specs[0].priceType).toBe("https://schema.org/SalePrice");
    expect(specs[1].price).toBe("50000.00");
    expect(specs[1].priceType).toBe("https://schema.org/ListPrice");
  });

  it("stays a plain Offer when there is no sale", async () => {
    const { listingJsonLd } = await import("~/modules/seo/listing-jsonld");
    const ld = listingJsonLd({ ...base, compareAtPriceMinor: null });
    expect((ld.offers as Record<string, unknown>).priceSpecification).toBeUndefined();
  });

  it("refuses a stale 'was' price that is not higher than the price", async () => {
    // The vendor raised the price and left the old figure behind. Publishing
    // that as a discount would be a lie told to Google as well as to the buyer.
    const { listingJsonLd } = await import("~/modules/seo/listing-jsonld");
    const ld = listingJsonLd({ ...base, compareAtPriceMinor: 3_000_000 });
    expect((ld.offers as Record<string, unknown>).priceSpecification).toBeUndefined();
  });

  it("gives an 'from' listing no struck-through price", async () => {
    const { listingJsonLd } = await import("~/modules/seo/listing-jsonld");
    const ld = listingJsonLd({ ...base, priceType: "from", compareAtPriceMinor: 5_000_000 });
    const offer = ld.offers as Record<string, unknown>;
    expect(offer["@type"]).toBe("AggregateOffer");
    expect(offer.priceSpecification).toBeUndefined();
  });
});

describe("a buyer's message that already knows what they want", () => {
  const base = {
    productName: "Ankara tote",
    priceLabel: "₦40,000",
    productUrl: "https://bizz.name.ng/product/ankara-tote",
    brand: "Bizz",
    kind: "goods" as const,
  };

  it("leaves the ordinary message exactly as it was", async () => {
    const { buildWhatsAppMessage } = await import("~/modules/enquiries/message");
    const message = buildWhatsAppMessage(base);
    // No stray blank lines from the optional fields: the template's shape is
    // what the unit tests and the vendor's eyes are both used to.
    expect(message).not.toContain("Qty:");
    expect(message).not.toContain("Deliver to:");
    // Two blank lines: one under the greeting, one before the closing question.
    expect(message.split("\n").filter((line) => line === "")).toHaveLength(2);
  });

  it("states quantity and destination when the buyer gave them", async () => {
    const { buildWhatsAppMessage } = await import("~/modules/enquiries/message");
    const message = buildWhatsAppMessage({ ...base, quantity: 12, deliverTo: "Enugu" });
    expect(message).toContain("Qty: 12");
    expect(message).toContain("Deliver to: Enugu");
    // Both sit above the link, so the vendor reads the specifics first.
    expect(message.indexOf("Qty: 12")).toBeLessThan(message.indexOf(base.productUrl));
  });

  it("does not say 'Qty: 1' — that is the shop's voice, not the buyer's", async () => {
    const { buildWhatsAppMessage } = await import("~/modules/enquiries/message");
    expect(buildWhatsAppMessage({ ...base, quantity: 1 })).not.toContain("Qty:");
  });
});

/**
 * Web and Android must not be able to disagree about whether a listing can be
 * ordered, and the one case that can bend them apart is a count reaching zero
 * while the flag still says in-stock. The card normalises through `canEnquire`;
 * the mobile payload now does too, because the app's own `inStock` is a plain
 * `stockStatus == "in_stock"` and cannot be changed on a client already
 * installed. This asserts the shared rule those two now sit on.
 */
describe("availability, once", () => {
  it("treats a zero count as sold out even when the flag disagrees", () => {
    // The contradiction: a row saying in-stock with nothing behind it.
    expect(canEnquire({ stockStatus: "in_stock", stockQuantity: 0 })).toEqual({
      allowed: true,
      restockOnly: true,
    });
  });

  it("treats an uncounted listing as available", () => {
    // "Not counting" is not "out". Most vendors never count, and reading null
    // as zero would empty the whole market.
    expect(canEnquire({ stockStatus: "in_stock", stockQuantity: null }).restockOnly).toBe(false);
  });

  it("keeps the number when it is the only signal", () => {
    expect(canEnquire({ stockStatus: "in_stock", stockQuantity: 4 }).restockOnly).toBe(false);
  });
});
