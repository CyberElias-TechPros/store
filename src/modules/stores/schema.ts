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
  city: z.string().trim().min(2).max(80).optional(),
  country: z.string().trim().length(2).default("NG"),
  whatsappE164: e164Schema,
  categoryId: z.string().min(1).max(64).optional(),
  description: z.string().trim().max(1000).optional(),
  logoKey: z.string().min(1).max(300).optional(),
});

export type CreateStoreInput = z.infer<typeof createStoreSchema>;

export const checkSlugSchema = z.object({
  slug: slugSchema,
});
