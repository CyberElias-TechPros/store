import { describe, expect, it } from "vitest";
import { BRAND_NAME } from "~/lib/brand";
import {
  buildStatusText,
  buildStoreWhatsAppMessage,
  buildWaMeUrl,
  buildWhatsAppMessage,
  normalizeWhatsAppNumber,
} from "~/modules/enquiries/message";

describe("buildWhatsAppMessage (plan §7 template)", () => {
  const message = buildWhatsAppMessage({
    productName: "Ladies Leather Tote",
    priceLabel: "₦35,000",
    productUrl: "https://market.test/product/ladies-leather-tote",
  });

  it("matches the v1 template exactly", () => {
    expect(message).toBe(
      [
        `Hello! I found this on ${BRAND_NAME}:`,
        "",
        "Ladies Leather Tote",
        "₦35,000",
        "https://market.test/product/ladies-leather-tote",
        "",
        "Is it still available?",
      ].join("\n"),
    );
  });

  it("carries name, price and URL (the AC's prefilled content)", () => {
    expect(message).toContain("Ladies Leather Tote");
    expect(message).toContain("₦35,000");
    expect(message).toContain("https://market.test/product/ladies-leather-tote");
  });

  it("honours a rebrand via the brand argument", () => {
    expect(
      buildWhatsAppMessage({
        productName: "X",
        priceLabel: "₦1",
        productUrl: "u",
        brand: "Naija Market",
      }),
    ).toContain("I found this on Naija Market:");
  });
});

describe("normalizeWhatsAppNumber", () => {
  it("strips the + and any formatting", () => {
    expect(normalizeWhatsAppNumber("+234 801-234-5678")).toBe("2348012345678");
    expect(normalizeWhatsAppNumber("2348012345678")).toBe("2348012345678");
  });

  it("rejects numbers that cannot be international", () => {
    expect(normalizeWhatsAppNumber("12345")).toBeNull();
    expect(normalizeWhatsAppNumber("")).toBeNull();
    expect(normalizeWhatsAppNumber("1".repeat(16))).toBeNull();
  });
});

describe("buildWaMeUrl", () => {
  it("builds a wa.me deep link with encoded text", () => {
    const url = buildWaMeUrl("+2348012345678", "Hello there\n₦35,000");
    expect(url).toBe("https://wa.me/2348012345678?text=Hello%20there%0A%E2%82%A635%2C000");
  });

  it("round-trips the message through the query string", () => {
    const message = buildWhatsAppMessage({
      productName: "Ankara Gown",
      priceLabel: "₦18,500",
      productUrl: "https://market.test/product/ankara-gown",
    });
    const url = buildWaMeUrl("+2348033334444", message);
    expect(url).not.toBeNull();
    const decoded = decodeURIComponent(new URL(url as string).searchParams.get("text") as string);
    expect(decoded).toBe(message);
  });

  it("returns null for an unusable number", () => {
    expect(buildWaMeUrl("nope", "hi")).toBeNull();
  });
});

describe("store-level messages", () => {
  it("names the store and links it", () => {
    const message = buildStoreWhatsAppMessage({
      storeTitle: "Mary Fashion",
      storeUrl: "https://market.test/store/mary-fashion",
    });
    expect(message).toContain("Mary Fashion");
    expect(message).toContain("https://market.test/store/mary-fashion");
  });

  it("builds paste-ready Status text", () => {
    const text = buildStatusText({
      storeTitle: "Mary Fashion",
      storeUrl: "https://market.test/store/mary-fashion",
    });
    expect(text).toContain("Mary Fashion");
    expect(text).toContain("https://market.test/store/mary-fashion");
    expect(text.length).toBeLessThan(200); // WhatsApp Status caption room
  });
});

describe("buildWhatsAppMessage — variations", () => {
  const base = {
    productName: "Ankara Wrap Dress",
    priceLabel: "₦42,000",
    productUrl: "https://bizz.example/product/ankara-wrap-dress",
  };

  it("names the combination so the vendor does not have to ask", () => {
    const message = buildWhatsAppMessage({ ...base, variantLabel: "XL, Indigo" });
    expect(message).toContain("Ankara Wrap Dress (XL, Indigo)");
    // The price sent is the *combination's* price, so the two never disagree.
    expect(message).toContain("₦42,000");
  });

  it("leaves the name untouched when there is no variation", () => {
    const message = buildWhatsAppMessage(base);
    expect(message).toContain("\nAnkara Wrap Dress\n");
    expect(message).not.toContain("(");
  });

  it("treats an empty label as no variation", () => {
    expect(buildWhatsAppMessage({ ...base, variantLabel: "" })).not.toContain("()");
  });
});
