import { describe, expect, it } from "vitest";
import { createProductSchema, patchProductSchema, toggleStock } from "~/modules/products/schema";

describe("product schemas", () => {
  const valid = {
    name: "Ladies Leather Handbag",
    priceMinor: 3500000,
    categoryId: "0199b000000000000000000000000001",
    stockStatus: "in_stock",
    status: "published",
    images: ["products/0199b000-0000-7000-8000-000000000001"],
  };

  it("accepts a full create payload", () => {
    const result = createProductSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.currency).toBe("NGN");
  });

  it("rejects non-integer or negative prices", () => {
    expect(createProductSchema.safeParse({ ...valid, priceMinor: -1 }).success).toBe(false);
    expect(createProductSchema.safeParse({ ...valid, priceMinor: 99.5 }).success).toBe(false);
  });

  it("rejects vendors setting hidden status on create", () => {
    expect(createProductSchema.safeParse({ ...valid, status: "hidden" }).success).toBe(false);
  });

  it("rejects more than 4 images", () => {
    const images = Array.from(
      { length: 5 },
      (_, i) => `products/0199b000-0000-7000-8000-00000000000${i}`,
    );
    expect(createProductSchema.safeParse({ ...valid, images }).success).toBe(false);
  });

  it("allows partial patches", () => {
    expect(patchProductSchema.safeParse({ stockStatus: "out_of_stock" }).success).toBe(true);
    expect(patchProductSchema.safeParse({ status: "draft" }).success).toBe(true);
    expect(patchProductSchema.safeParse({}).success).toBe(true); // service rejects empty
  });

  it("blocks hidden via patch too", () => {
    expect(patchProductSchema.safeParse({ status: "hidden" }).success).toBe(false);
  });
});

describe("toggleStock", () => {
  it("flips in_stock → out_of_stock and back", () => {
    expect(toggleStock("in_stock")).toBe("out_of_stock");
    expect(toggleStock("out_of_stock")).toBe("in_stock");
  });
});

describe("image references from browsers without WebP", () => {
  const valid = {
    name: "Ladies Leather Handbag",
    priceMinor: 3500000,
    categoryId: "0199b000000000000000000000000001",
    stockStatus: "in_stock",
    status: "published",
  };

  it("accepts a JPEG base key written by the Safari/iOS fallback", () => {
    const parsed = createProductSchema.safeParse({
      ...valid,
      images: ["products/0199b000-0000-7000-8000-000000000001.jpg"],
    });
    expect(parsed.success).toBe(true);
  });

  it("still rejects keys that are not product images", () => {
    for (const bad of [
      "https://evil.example/x.jpg",
      "products/0199b000-0000-7000-8000-000000000001.gif",
      "products/../etc/passwd",
    ]) {
      expect(createProductSchema.safeParse({ ...valid, images: [bad] }).success).toBe(false);
    }
  });
});
