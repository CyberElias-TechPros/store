import { describe, expect, it } from "vitest";
import {
  gtinCheckDigit,
  normalizeBrand,
  parseGtin,
  resolveProductIdentity,
} from "~/modules/seo/product-identity";

/**
 * The identity fields are the ones a mistake makes *worse*, not merely less
 * complete: a barcode with one wrong digit points a shopper at a different
 * product, and a store name published as a product brand claims a
 * manufacturer relationship the seller never claimed.
 */
describe("GTIN validation", () => {
  // Real, check-digit-valid numbers, one per length.
  it("accepts a valid EAN-8, UPC-12, EAN-13 and GTIN-14", () => {
    expect(parseGtin("96385074")).toEqual({ key: "gtin8", value: "96385074" });
    expect(parseGtin("036000291452")).toEqual({ key: "gtin12", value: "036000291452" });
    expect(parseGtin("4006381333931")).toEqual({ key: "gtin13", value: "4006381333931" });
    expect(parseGtin("10012345678902")).toEqual({ key: "gtin14", value: "10012345678902" });
  });

  it("rejects a mistyped digit instead of publishing a wrong identifier", () => {
    expect(parseGtin("4006381333932")).toBeNull();
    expect(parseGtin("400638133393")).toBeNull();
  });

  it("strips spaces and dashes people copy from an invoice", () => {
    expect(parseGtin(" 4006-3813 33931 ")).toEqual({
      key: "gtin13",
      value: "4006381333931",
    });
  });

  it("rejects anything that is not digits of a supported length", () => {
    for (const bad of ["", "ABC", "40063813339O1", "123", "40063813339311", null, 4006381333931]) {
      expect(parseGtin(bad as unknown)).toBeNull();
    }
  });

  it("computes the GS1 check digit the same way for every length", () => {
    expect(gtinCheckDigit("400638133393")).toBe(1);
    expect(gtinCheckDigit("9638507")).toBe(4);
    expect(gtinCheckDigit("03600029145")).toBe(2);
  });
});

describe("brand resolution", () => {
  it("uses a brand the seller typed", () => {
    const identity = resolveProductIdentity({
      attributes: { brand: " Dangote " },
      storeTitle: "Grace Hub",
    });
    expect(identity).toEqual({ brand: "Dangote", gtin: null, brandIsOwn: false });
  });

  it("falls back to the shop name only when the seller said it is their own brand", () => {
    const own = resolveProductIdentity({
      attributes: { own_brand: "yes" },
      storeTitle: "Adaeze Stitches",
    });
    expect(own.brand).toBe("Adaeze Stitches");
    expect(own.brandIsOwn).toBe(true);
  });

  it("publishes no brand when the seller said it is another company's", () => {
    const other = resolveProductIdentity({
      attributes: { own_brand: "no" },
      storeTitle: "Assorted Kicks",
    });
    expect(other.brand).toBeNull();
  });

  it("publishes no brand when the seller said nothing at all", () => {
    expect(resolveProductIdentity({ attributes: {}, storeTitle: "Shop" }).brand).toBeNull();
    expect(resolveProductIdentity({ attributes: null, storeTitle: "Shop" }).brand).toBeNull();
  });

  it("keeps the typed brand and the barcode independent", () => {
    const identity = resolveProductIdentity({
      attributes: { brand: "Nasco", barcode: "4006381333931" },
      storeTitle: "Shop",
    });
    expect(identity.brand).toBe("Nasco");
    expect(identity.gtin).toEqual({ key: "gtin13", value: "4006381333931" });
  });
});

describe("brand text", () => {
  it("collapses whitespace, drops control characters and caps the length", () => {
    expect(normalizeBrand("  Peak\n\tMilk ")).toBe("Peak Milk");
    expect(normalizeBrand("x".repeat(400))).toHaveLength(100);
    expect(normalizeBrand("   ")).toBeNull();
    expect(normalizeBrand(42)).toBeNull();
  });
});
