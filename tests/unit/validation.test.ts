import { describe, expect, it } from "vitest";
import { z } from "zod";
import { slugify } from "~/lib/domain/slug";

/** Mirrors the product payload contract (plan §7) — shared Zod schema. */
const productInput = z.object({
  name: z.string().min(2).max(200),
  priceMinor: z.number().int().positive(),
  currency: z.string().length(3),
  stockStatus: z.enum(["in_stock", "out_of_stock"]),
});

describe("product validation schema", () => {
  it("accepts a valid quick-post payload", () => {
    const result = productInput.safeParse({
      name: "Ladies Leather Handbag",
      priceMinor: 3500000,
      currency: "NGN",
      stockStatus: "in_stock",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a negative price", () => {
    const result = productInput.safeParse({
      name: "Ladies Leather Handbag",
      priceMinor: -100,
      currency: "NGN",
      stockStatus: "in_stock",
    });
    expect(result.success).toBe(false);
  });

  it("derives a slug from the name", () => {
    expect(slugify("Ladies Leather Handbag")).toBe("ladies-leather-handbag");
  });
});
