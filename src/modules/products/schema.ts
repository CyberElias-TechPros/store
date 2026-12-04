import { z } from "zod";
import { isImageBaseKey } from "./images";

/**
 * Base key for a logical product image: `products/<uuid>`, optionally with the
 * encoding suffix the upload route writes (`products/<uuid>.jpg` when the
 * vendor's browser cannot encode WebP). Both shapes are valid references to the
 * same three size variants, and the check lives beside `variantUrl` so a key
 * that passes here is one that resolves there.
 */
export const imageBaseKeySchema = z.string().refine(isImageBaseKey, "Invalid image reference");

export const stockStatusSchema = z.enum(["in_stock", "out_of_stock"]);
export const productStatusSchema = z.enum(["draft", "published", "hidden"]);
export const listingTypeSchema = z.enum(["goods", "service", "job"]);

export const createProductSchema = z.object({
  name: z.string().trim().min(2).max(200),
  priceMinor: z.number().int().positive().max(1_000_000_000_00),
  currency: z.string().length(3).default("NGN"),
  categoryId: z.string().min(1).max(64).optional(),
  stockStatus: stockStatusSchema.default("in_stock"),
  status: productStatusSchema.extract(["draft", "published"]).default("published"),
  listingType: listingTypeSchema.default("goods"),
  description: z.string().trim().max(4000).optional(),
  images: z.array(imageBaseKeySchema).max(4).default([]),
});

export const patchProductSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    priceMinor: z.number().int().positive().max(1_000_000_000_00),
    categoryId: z.string().min(1).max(64).nullable(),
    stockStatus: stockStatusSchema,
    // Vendors may publish/unpublish only — "hidden" is moderation-reserved.
    status: productStatusSchema.extract(["draft", "published"]),
    listingType: listingTypeSchema,
    description: z.string().trim().max(4000).nullable(),
    images: z.array(imageBaseKeySchema).max(4),
  })
  .partial();

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type PatchProductInput = z.infer<typeof patchProductSchema>;

/** Quick stock toggle (unit-tested). */
export function toggleStock(current: "in_stock" | "out_of_stock"): "in_stock" | "out_of_stock" {
  return current === "in_stock" ? "out_of_stock" : "in_stock";
}
