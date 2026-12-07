import { describe, expect, it } from "vitest";
import { buildRestockMessage, buildWhatsAppMessage } from "~/modules/enquiries/message";
import {
  availabilityLabel,
  displayAttributes,
  formatListingPrice,
  groupCategories,
  kindCopy,
  listingPriceParts,
  parseAttributes,
  priceIsValid,
  sanitizeAttributes,
  toListingKind,
} from "~/modules/listings/kinds";
import { listingJsonLd } from "~/modules/seo/listing-jsonld";

const NGN = "NGN";

describe("listing price labels", () => {
  it("reads as a plain price for goods", () => {
    expect(formatListingPrice({ priceMinor: 3500000, currency: NGN })).toBe("₦35,000");
    expect(formatListingPrice({ priceMinor: 3500000, currency: NGN, priceType: "fixed" })).toBe(
      "₦35,000",
    );
  });

  it("prefixes a starting price and suffixes a period", () => {
    expect(formatListingPrice({ priceMinor: 500000, currency: NGN, priceType: "from" })).toBe(
      "From ₦5,000",
    );
    expect(
      formatListingPrice({
        priceMinor: 150000000,
        currency: NGN,
        priceType: "fixed",
        pricePeriod: "year",
      }),
    ).toBe("₦1,500,000/year");
    expect(
      formatListingPrice({
        priceMinor: 2000000,
        currency: NGN,
        priceType: "from",
        pricePeriod: "day",
      }),
    ).toBe("From ₦20,000/day");
  });

  it("keeps the asking price when negotiable, and says so", () => {
    const parts = listingPriceParts({
      priceMinor: 250000000,
      currency: NGN,
      priceType: "negotiable",
    });
    expect(parts).toMatchObject({
      amount: "₦2,500,000",
      prefix: null,
      suffix: null,
      negotiable: true,
      label: "₦2,500,000 · negotiable",
    });
    // A negotiable rent is still a yearly figure.
    expect(
      formatListingPrice({
        priceMinor: 350000000,
        currency: NGN,
        priceType: "negotiable",
        pricePeriod: "year",
      }),
    ).toBe("₦3,500,000/year · negotiable");
  });

  it("falls back to the bare word when there is no amount at all", () => {
    const parts = listingPriceParts({ priceMinor: 0, currency: NGN, priceType: "negotiable" });
    expect(parts.amount).toBeNull();
    expect(parts.label).toBe("Negotiable");
  });

  it("only lets a negotiable listing go without an amount", () => {
    expect(priceIsValid(0, "negotiable")).toBe(true);
    expect(priceIsValid(0, "fixed")).toBe(false);
    expect(priceIsValid(0, "from")).toBe(false);
    expect(priceIsValid(100, "fixed")).toBe(true);
  });
});

describe("kind copy", () => {
  it("defaults anything unknown to goods so legacy rows keep their wording", () => {
    expect(toListingKind(null)).toBe("goods");
    expect(toListingKind("sofa")).toBe("goods");
    expect(toListingKind("job")).toBe("job");
    expect(kindCopy("nonsense").cta).toBe(kindCopy("goods").cta);
  });

  it("uses the right availability words per kind", () => {
    expect(availabilityLabel("goods", true)).toBe("In stock");
    expect(availabilityLabel("goods", false)).toBe("Out of stock");
    expect(availabilityLabel("vehicle", false)).toBe("Sold");
    expect(availabilityLabel("property", false)).toBe("Taken");
    expect(availabilityLabel("service", true)).toBe("Taking bookings");
    expect(availabilityLabel("service", false)).toBe("Fully booked");
    expect(availabilityLabel("job", true)).toBe("Open");
    expect(availabilityLabel("job", false)).toBe("Filled");
  });

  it("offers no billing period for goods and the sensible ones elsewhere", () => {
    expect(kindCopy("goods").periods).toEqual([]);
    expect(kindCopy("property").periods).toContain("year");
    expect(kindCopy("job").periods).toContain("month");
    expect(kindCopy("service").periods).toContain("hour");
  });

  it("keeps the goods CTA the e2e suite and smoke script assert on", () => {
    expect(kindCopy("goods").cta).toMatch(/order on whatsapp/i);
    expect(kindCopy("goods").shortCta).toBe("Chat to buy");
    expect(kindCopy("job").cta).toMatch(/apply on whatsapp/i);
  });
});

describe("attributes", () => {
  it("drops unknown keys, bad selects and malformed numbers/dates", () => {
    expect(
      sanitizeAttributes("vehicle", {
        condition: "foreign_used",
        year: "2012",
        mileage: "98000",
        transmission: "hovercraft",
        colour: "red",
        deadline: "2027-01-31",
      }),
    ).toEqual({ condition: "foreign_used", year: "2012", mileage: "98000" });
    expect(sanitizeAttributes("job", { deadline: "31/01/2027" })).toEqual({});
    expect(sanitizeAttributes("job", { deadline: "2027-01-31" })).toEqual({
      deadline: "2027-01-31",
    });
    expect(sanitizeAttributes("goods", { year: "2012" })).toEqual({});
    expect(sanitizeAttributes("goods", null)).toEqual({});
    expect(sanitizeAttributes("goods", [1, 2])).toEqual({});
  });

  it("survives a corrupt JSON column", () => {
    expect(parseAttributes("vehicle", "{not json")).toEqual({});
    expect(parseAttributes("vehicle", null)).toEqual({});
    expect(parseAttributes("vehicle", '{"year":"2012"}')).toEqual({ year: "2012" });
  });

  it("renders human labels: years stay plain, mileage gets grouping and a unit, dates read naturally", () => {
    const rows = displayAttributes("vehicle", {
      condition: "foreign_used",
      year: "2012",
      mileage: "98000",
    });
    expect(rows).toEqual([
      { key: "condition", label: "Condition", value: "Foreign used (tokunbo)" },
      { key: "year", label: "Year", value: "2012" },
      { key: "mileage", label: "Mileage", value: "98,000 km" },
    ]);
    const job = displayAttributes("job", { deadline: "2027-01-31" });
    expect(job).toEqual([{ key: "deadline", label: "Application deadline", value: "31 Jan 2027" }]);
  });
});

describe("category groups", () => {
  it("arranges categories under their group in a fixed order and skips empty groups", () => {
    const grouped = groupCategories([
      { slug: "jobs-sales", name: "Sales Jobs", kind: "job", groupSlug: "jobs" },
      { slug: "fashion", name: "Fashion", kind: "goods", groupSlug: "shop" },
      { slug: "cars", name: "Cars", kind: "vehicle", groupSlug: "vehicles" },
      { slug: "legacy", name: "Legacy", kind: null, groupSlug: null },
    ]);
    expect(grouped.map((g) => g.group.slug)).toEqual(["shop", "vehicles", "jobs"]);
    // An ungrouped (legacy) category lands in Shop rather than vanishing.
    expect(grouped[0].categories.map((c) => c.slug)).toEqual(["fashion", "legacy"]);
  });
});

describe("kind-aware WhatsApp messages", () => {
  const base = { productName: "Toyota Corolla 2012 LE", productUrl: "https://m.test/product/x" };

  it("asks the question that fits the listing", () => {
    expect(
      buildWhatsAppMessage({ ...base, priceLabel: "₦4,500,000 · negotiable", kind: "vehicle" }),
    ).toContain("Is this vehicle still available? Can I come and inspect it?");
    expect(buildWhatsAppMessage({ ...base, priceLabel: "₦60,000/month", kind: "job" })).toContain(
      "How do I proceed?",
    );
    // Default stays the goods wording older callers relied on.
    expect(buildWhatsAppMessage({ ...base, priceLabel: "₦1" })).toContain("Is it still available?");
  });

  it("switches to an alternative/restock question once the listing is unavailable", () => {
    const sold = buildRestockMessage({ ...base, kind: "vehicle" });
    expect(sold).toContain(base.productName);
    expect(sold).toContain(base.productUrl);
    expect(sold).toContain("Do you have anything similar available?");
    expect(sold).not.toContain("₦");
    expect(buildRestockMessage({ ...base, kind: "job" })).toContain("similar openings");
    expect(buildRestockMessage({ ...base })).toContain("sold out");
  });
});

describe("listing JSON-LD", () => {
  const listing = {
    name: "Toyota Corolla 2012 LE",
    id: "01a2",
    description: "Clean",
    url: "https://m.test/product/toyota-corolla-2012-le",
    images: [] as string[],
    priceMinor: 450000000,
    currency: NGN,
    priceType: "negotiable" as const,
    pricePeriod: null,
    available: true,
    categoryName: "Cars",
    publishedAt: "2026-12-01T00:00:00.000Z",
    store: {
      title: "Emeka Autos",
      url: "https://m.test/store/emeka-autos",
      city: "Lagos",
      state: "Lagos",
      country: "NG",
    },
    rating: null,
  };

  it("uses a seller-supplied goods brand without inventing one from the storefront", () => {
    const base = { ...listing, kind: "goods" as const, priceType: "fixed" as const };
    const unbranded = listingJsonLd({ ...base, attributes: {} });
    expect(unbranded).not.toHaveProperty("brand");
    expect(unbranded.offers).toMatchObject({ seller: { name: listing.store.title } });
    const attributes = sanitizeAttributes("goods", { brand: " Ninja " });
    expect(displayAttributes("goods", attributes)).toContainEqual({
      key: "brand",
      label: "Brand",
      value: "Ninja",
    });
    expect(listingJsonLd({ ...base, attributes }).brand).toEqual({
      "@type": "Brand",
      name: "Ninja",
    });
  });

  it("marks a tokunbo car as a used Vehicle", () => {
    const ld = listingJsonLd({
      ...listing,
      kind: "vehicle",
      attributes: { condition: "foreign_used", year: "2012" },
    });
    expect(ld["@type"]).toEqual(["Product", "Vehicle"]);
    // Condition sits on the offer, which is where merchant-listing review reads it.
    expect((ld.offers as Record<string, unknown>).itemCondition).toBe(
      "https://schema.org/UsedCondition",
    );
  });

  it("emits a JobPosting with the pay period for a job", () => {
    const ld = listingJsonLd({
      ...listing,
      kind: "job",
      priceType: "fixed",
      pricePeriod: "month",
      priceMinor: 6000000,
      attributes: { employment_type: "full_time", deadline: "2027-01-31" },
    });
    expect(ld["@type"]).toBe("JobPosting");
    expect(JSON.stringify(ld)).toContain('"unitText":"MONTH"');
    expect(JSON.stringify(ld)).toContain('"employmentType":"FULL_TIME"');
  });
});
