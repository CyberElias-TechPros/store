import { z } from "zod";

export const requestMagicLinkSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  turnstileToken: z.string().max(2048).optional(),
});

export const verifyMagicLinkSchema = z.object({
  token: z.string().min(10).max(512),
});
