import { describe, expect, it } from "vitest";
import { parseBearerToken } from "~/modules/auth/guards";
import {
  absoluteUrl,
  imageUrls,
  productWebUrl,
  storeWebUrl,
  toProductCard,
  toProductDetail,
  toProductPage,
  toStoreDetail,
} from "~/modules/mobile/serialize";
import type { PublicProductSummary, PublicStore } from "~/modules/storefront/service";

const ORIGIN = "https://bizz.name.ng";

const summary: PublicProductSummary = {
  id: "p-1",
  slug: "ankara-tote",
  name: "Ankara tote bag",
  priceMinor: 3500000,
  currency: "NGN",
  priceType: "fixed",
  pricePeriod: null,
  stockStatus: "in_stock",
  stockQuantity: null,
  compareAtPriceMinor: null,
  condition: "used_good",
  topSlot: false,
  publishedAt: new Date("2026-01-01T00:00:00Z"),
  moq: null,
  wholesalePriceMinor: null,
  listingType: "goods",
  storeSlug: "mary-fashion",
  storeTitle: "Mary Fashion",
  storeCity: "Lagos",
  storeState: "Lagos",
  storeCountry: "NG",
  image: "products/0199b000-0000-7000-8000-000000000001",
};

describe("absoluteUrl", () => {
  it("resolves site-relative paths against the origin", () => {
    expect(absoluteUrl(ORIGIN, "/media/products/x-thumb.webp")).toBe(
      "https://bizz.name.ng/media/products/x-thumb.webp",
    );
    expect(absoluteUrl("https://bizz.name.ng/", "media/x.webp")).toBe(
      "https://bizz.name.ng/media/x.webp",
    );
  });

  it("passes absolute URLs through and maps missing paths to null", () => {
    expect(absoluteUrl(ORIGIN, "https://wa.me/234/message")).toBe("https://wa.me/234/message");
    expect(absoluteUrl(ORIGIN, null)).toBeNull();
    expect(absoluteUrl(ORIGIN, undefined)).toBeNull();
    expect(absoluteUrl(ORIGIN, "")).toBeNull();
  });
});

describe("imageUrls", () => {
  it("expands one base key into the three absolute variant URLs", () => {
    expect(imageUrls(ORIGIN, "products/abc")).toEqual({
      thumb: "https://bizz.name.ng/media/products/abc-thumb.webp",
      medium: "https://bizz.name.ng/media/products/abc-medium.webp",
      large: "https://bizz.name.ng/media/products/abc-large.webp",
    });
  });

  it("returns nulls when a product has no photo", () => {
    expect(imageUrls(ORIGIN, null)).toEqual({ thumb: null, medium: null, large: null });
  });

  it("serves JPEG variants for photos uploaded from a browser without WebP", () => {
    expect(imageUrls(ORIGIN, "products/abc.jpg")).toEqual({
      thumb: "https://bizz.name.ng/media/products/abc-thumb.jpg",
      medium: "https://bizz.name.ng/media/products/abc-medium.jpg",
      large: "https://bizz.name.ng/media/products/abc-large.jpg",
    });
  });

  it("resolves a synced absolute image URL without mangling it", () => {
    const one = "https://afkit.ng/img/tea.jpg";
    expect(imageUrls(ORIGIN, one)).toEqual({ thumb: one, medium: one, large: one });
  });
});

describe("toProductCard", () => {
  it("is self-contained: absolute images, formatted price, store summary", () => {
    const card = toProductCard(ORIGIN, summary);
    expect(card.id).toBe("p-1");
    expect(card.priceMinor).toBe(3500000);
    expect(card.priceLabel).toContain("35,000");
    expect(card.image.thumb).toBe(
      "https://bizz.name.ng/media/products/0199b000-0000-7000-8000-000000000001-thumb.webp",
    );
    expect(card.store).toEqual({
      slug: "mary-fashion",
      title: "Mary Fashion",
      city: "Lagos",
      state: "Lagos",
      country: "NG",
    });
    expect(card.stockStatus).toBe("in_stock");
  });

  it("keeps pagination metadata and the hasQuery flag intact", () => {
    const page = toProductPage(ORIGIN, {
      items: [summary],
      total: 60,
      page: 2,
      pageSize: 24,
      pageCount: 3,
      hasQuery: true,
    });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(60);
    expect(page.pageCount).toBe(3);
    expect(page.hasQuery).toBe(true);
  });
});

describe("toStoreDetail", () => {
  it("turns a logo key into an absolute media URL and dates into ISO strings", () => {
    const store: PublicStore = {
      id: "s-1",
      slug: "mary-fashion",
      title: "Mary Fashion",
      description: null,
      address: null,
      city: "Lagos",
      state: "Lagos",
      country: "NG",
      postalCode: null,
      currency: "NGN",
      whatsappE164: "+2348012345678",
      logoKey: "logos/abc.jpg",
      viewCount: 12,
      createdAt: new Date("2026-12-01T10:00:00Z"),
      deliveryTerms: null,
      paymentTerms: null,
      payOnDelivery: null,
      tradingHours: null,
      mapUrl: null,
      kingschatUserId: null,
      deliversTo: null,
      deliveryFeeMinor: null,
      deliveryEtaDays: null,
      deliveryAreas: null,
      returnDays: null,
      phoneE164: null,
      paymentMethods: "unknown",
      channels: [],
    };
    const detail = toStoreDetail(ORIGIN, store, 7);
    expect(detail.logoUrl).toBe("https://bizz.name.ng/media/logos/abc.jpg");
    expect(detail.createdAt).toBe("2026-12-01T10:00:00.000Z");
    expect(detail.productCount).toBe(7);
    expect(detail.webUrl).toBe(storeWebUrl(ORIGIN, "mary-fashion"));
  });
});

describe("web URLs", () => {
  it("mirror the site's routes so shares open the same page", () => {
    expect(productWebUrl(ORIGIN, "ankara-tote")).toBe("https://bizz.name.ng/product/ankara-tote");
    expect(storeWebUrl(ORIGIN, "mary-fashion")).toBe("https://bizz.name.ng/store/mary-fashion");
  });
});

describe("parseBearerToken (Android app sessions)", () => {
  it("extracts the token from a Bearer header, case-insensitively", () => {
    expect(parseBearerToken("Bearer abc123")).toBe("abc123");
    expect(parseBearerToken("bearer abc123")).toBe("abc123");
    expect(parseBearerToken("  Bearer   abc123  ")).toBe("abc123");
  });

  it("rejects anything that is not exactly one Bearer token", () => {
    expect(parseBearerToken("Bearer")).toBeNull();
    expect(parseBearerToken("Bearer a b")).toBeNull();
    expect(parseBearerToken("Basic abc123")).toBeNull();
    expect(parseBearerToken("abc123")).toBeNull();
    expect(parseBearerToken("")).toBeNull();
    expect(parseBearerToken(null)).toBeNull();
    expect(parseBearerToken(undefined)).toBeNull();
  });
});

describe("variations in the mobile payload", () => {
  /*
   * The bug this closes: a product page offered "Chat to buy" on a size that
   * was sold out, because nothing resolved the *combination's* stock against
   * the product's. The website had the picker; the app had nothing at all.
   *
   * The rule is one sentence — a combination is available only when the
   * product is *and* the combination is — and it now lives in one place, so
   * the two clients cannot disagree about whether a size exists.
   */
  async function detail(
    overrides: Partial<Parameters<typeof toProductDetail>[1]> = {},
    variants: NonNullable<Parameters<typeof toProductDetail>[3]["variants"]> = [
      {
        id: "v-1",
        sku: "TOTE-IND",
        options: [{ name: "Colour", value: "Indigo" }],
        priceMinor: null,
        stockStatus: "in_stock",
        imageKey: null,
      },
      {
        id: "v-2",
        sku: "TOTE-OCH",
        options: [{ name: "Colour", value: "Ochre" }],
        priceMinor: 4_000_000,
        stockStatus: "out_of_stock",
        imageKey: null,
      },
    ],
  ) {
    const { toProductDetail } = await import("~/modules/mobile/serialize");
    return toProductDetail(
      ORIGIN,
      {
        ...summary,
        description: null,
        images: [],
        videoKey: null,
        storePayOnDelivery: null,
        attributes: {},
        categoryName: null,
        categorySlug: null,
        storeId: "s-1",
        storeLogoKey: null,
        storeWhatsappE164: "+2348012345678",
        storeDeliversTo: null,
        storeDeliveryFeeMinor: null,
        storeDeliveryEtaDays: null,
        storeDeliveryAreas: null,
        storeReturnDays: null,
        viewCount: 0,
        waClicks: 0,
        publishedAt: null,
        ...overrides,
      },
      null,
      {
        storeProductCount: 0,
        whatsappUrl: null,
        whatsappTracked: false,
        variants,
      },
    );
  }

  it("carries each combination, its own price, and its availability", async () => {
    const payload = await detail();
    expect(payload.variants).toHaveLength(2);
    const [indigo, ochre] = payload.variants;
    // No own price means the product's price — not zero, and not null.
    expect(indigo.priceMinor).toBe(3500000);
    expect(indigo.priceLabel).toContain("35,000");
    expect(indigo.available).toBe(true);
    expect(ochre.available).toBe(false);
    expect(ochre.priceMinor).toBe(4_000_000);
  });

  it("makes every combination unavailable when the product is", async () => {
    // A sold-out product with one combination still marked in stock is the
    // exact disagreement this closes: the shop cannot sell it whatever the
    // row says.
    const payload = await detail({ stockStatus: "out_of_stock" });
    expect(payload.variants.every((variant) => !variant.available)).toBe(true);
  });

  it("is empty — not missing — for a listing without variations", async () => {
    // No variation rows, which is every listing that does not vary: the key
    // must still be present and empty, so a client never has to tell
    // `undefined` from `[]`.
    const payload = await detail({}, []);
    // `[]` rather than `undefined`: the Kotlin DTO defaults to `emptyList()`,
    // and a client should not have to tell those two apart.
    expect(payload.variants).toEqual([]);
  });
});
