import { z } from "zod";

/** International phone number in E.164 (plan global standards). */
export const e164Schema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, "Use international format, e.g. +2348012345678");

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens");

export const createStoreSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  slug: slugSchema,
  address: z.string().trim().max(300).optional(),
  /** A canonical place id from /api/v1/locations — the preferred way to say
   *  where the store is. `city`/`state` text is resolved against the same data
   *  and only kept as typed when nothing matches. */
  cityId: z.number().int().positive().optional(),
  stateId: z.number().int().positive().optional(),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().max(80).optional(),
  country: z.string().trim().length(2).toUpperCase().default("NG"),
  postalCode: z.string().trim().max(20).optional(),
  currency: z.string().trim().length(3).default("NGN"),
  whatsappE164: e164Schema,
  categoryId: z.string().min(1).max(64).optional(),
  description: z.string().trim().max(1000).optional(),
  logoKey: z.string().min(1).max(300).optional(),
  // Clickwrap. `literal(true)` means absent, false and "true" as a string all
  // fail: a store cannot exist without a recorded assent to the merchant
  // rules, and the timestamp lands in stores.rules_accepted_at.
  rulesAccepted: z.literal(true, {
    error: "You must accept the merchant rules to open a store.",
  }),
  deliveryTerms: z.string().trim().max(400).optional(),
  paymentTerms: z.string().trim().max(400).optional(),
});

export type CreateStoreInput = z.infer<typeof createStoreSchema>;

export const checkSlugSchema = z.object({
  slug: slugSchema,
});
