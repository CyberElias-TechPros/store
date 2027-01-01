import { z } from "zod";
import { LISTING_KINDS, PRICE_PERIODS, PRICE_TYPES } from "~/modules/listings/kinds";
import { isImageBaseKey, isVideoBaseKey } from "./images";

/**
 * Base key for a logical product image: `products/<uuid>`, optionally with the
 * encoding suffix the upload route writes (`products/<uuid>.jpg` when the
 * vendor's browser cannot encode WebP). Both shapes are valid references to the
 * same three size variants, and the check lives beside `variantUrl` so a key
 * that passes here is one that resolves there.
 */
export const imageBaseKeySchema = z.string().refine(isImageBaseKey, "Invalid image reference");

/**
 * A stored clip's key. Validated separately from a photo because the two live
 * in the same `products/` prefix but are not interchangeable: a photo key may
 * carry no extension at all (`products/<uuid>`, resolved as WebP), and a clip
 * must name one of the playable encodings. Accepting an image key here would
 * store a JPEG the player cannot open.
 */
export const videoBaseKeySchema = z.string().refine(isVideoBaseKey, "Invalid video reference");

export const stockStatusSchema = z.enum(["in_stock", "out_of_stock"]);
export const productStatusSchema = z.enum(["draft", "published", "hidden"]);
export const listingTypeSchema = z.enum(LISTING_KINDS);
export const priceTypeSchema = z.enum(PRICE_TYPES);
export const pricePeriodSchema = z.enum(PRICE_PERIODS);

/**
 * A condition value, as one of the kind's own options. The vocabulary is not
 * a flat enum because a used phone and a tokunbo car are genuinely different
 * claims; `conditionValuesFor(kind)` is what validates a submitted value
 * against the listing's kind, so a vehicle's "foreign_used" cannot be stored
 * on a handbag and a goods listing cannot claim "tokunbo".
 *
 * The schema only bounds the *shape* here (a short slug); the kind check lives
 * in the service, where the kind is known.
 */
export const conditionSchema = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{1,31}$/, "Unknown condition")
  .nullable();

/**
 * The kind's own details — a vehicle's year, a flat's bedrooms, a job's
 * employment type. Loosely typed here on purpose: the service sanitises it
 * against the category's kind (unknown keys and bad values are dropped), so a
 * client sending a vehicle's fields for a job is not an error, just ignored.
 */
export const attributesSchema = z.record(
  z.string().min(1).max(40),
  z.union([z.string().max(200), z.number(), z.boolean(), z.null()]),
);

/**
 * `priceMinor` may be 0 only for a negotiable listing. A zero elsewhere is
 * almost always a client that failed to parse the price, and it would publish
 * a ₦0 product.
 */
const PRICE_REQUIRED_UNLESS_NEGOTIABLE = {
  message: "Enter a price, or mark the price as negotiable.",
  path: ["priceMinor"],
};

export const createProductSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    priceMinor: z.number().int().nonnegative().max(1_000_000_000_00),
    priceType: priceTypeSchema.default("fixed"),
    pricePeriod: pricePeriodSchema.nullable().default(null),
    currency: z.string().length(3).default("NGN"),
    categoryId: z.string().min(1).max(64).optional(),
    stockStatus: stockStatusSchema.default("in_stock"),
    /**
     * How many are left, or null for "not counting" (every listing before this
     * existed, and every job, service and property listing forever). Capped so
     * a typo cannot store a number no shelf holds; `applyStock` reconciles it
     * with `stockStatus`.
     */
    stockQuantity: z.number().int().min(0).max(1_000_000).nullable().default(null),
    /** Pre-discount price. Ignored unless strictly greater than `priceMinor`. */
    compareAtPriceMinor: z.number().int().positive().max(1_000_000_000_00).nullable().default(null),
    status: productStatusSchema.extract(["draft", "published"]).default("published"),
    /** Advisory: when the category has a kind, the kind wins (see createProduct). */
    listingType: listingTypeSchema.default("goods"),
    description: z.string().trim().max(4000).optional(),
    attributes: attributesSchema.optional(),
    images: z.array(imageBaseKeySchema).max(4).default([]),
    /**
     * The condition, as one of the listing kind's own options (see
     * `listings/kinds.ts`). Optional: a vendor who has not said gets NULL, and
     * an unstated condition never becomes "new" by default. Validated against
     * the kind in the service, because only there is the kind known.
     */
    condition: conditionSchema.default(null),
    /**
     * A short clip's R2 base key, optional. The column has existed since
     * migration 0004; this is the first path that can write it.
     */
    videoKey: videoBaseKeySchema.nullable().default(null),
  })
  .refine(
    (p) => p.priceType === "negotiable" || p.priceMinor > 0,
    PRICE_REQUIRED_UNLESS_NEGOTIABLE,
  );

export const patchProductSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    priceMinor: z.number().int().nonnegative().max(1_000_000_000_00),
    priceType: priceTypeSchema,
    pricePeriod: pricePeriodSchema.nullable(),
    categoryId: z.string().min(1).max(64).nullable(),
    stockStatus: stockStatusSchema,
    stockQuantity: z.number().int().min(0).max(1_000_000).nullable(),
    compareAtPriceMinor: z.number().int().positive().max(1_000_000_000_00).nullable(),
    // Vendors may publish/unpublish only — "hidden" is moderation-reserved.
    status: productStatusSchema.extract(["draft", "published"]),
    listingType: listingTypeSchema,
    description: z.string().trim().max(4000).nullable(),
    attributes: attributesSchema.nullable(),
    images: z.array(imageBaseKeySchema).max(4),
    condition: conditionSchema,
    videoKey: videoBaseKeySchema.nullable(),
    /**
     * Optional precondition for edits that come from a generated draft: the
     * `updatedAt` the draft was written against. A mismatch is a 409, not a
     * silent overwrite (`modules/seo/draft-guard.ts`).
     */
    expectedUpdatedAt: z.string().trim().min(10).max(40),
  })
  .partial()
  .refine(
    // A patch that sets a zero price must say "negotiable" in the same request.
    (p) => p.priceMinor === undefined || p.priceMinor > 0 || p.priceType === "negotiable",
    PRICE_REQUIRED_UNLESS_NEGOTIABLE,
  );

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type PatchProductInput = z.infer<typeof patchProductSchema>;

/** Quick stock toggle (unit-tested). */
export function toggleStock(current: "in_stock" | "out_of_stock"): "in_stock" | "out_of_stock" {
  return current === "in_stock" ? "out_of_stock" : "in_stock";
}
