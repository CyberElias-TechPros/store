import { z } from "zod";

export const requestMagicLinkSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  turnstileToken: z.string().max(2048).optional(),
});

export const verifyMagicLinkSchema = z.object({
  token: z.string().min(10).max(512),
});

/**
 * An FCM registration token. Firebase's are 150–200 characters of URL-safe
 * base64, but the bound is what matters: it stops a hostile body from being
 * used to fill `fcm_tokens` with megabytes per row.
 */
export const fcmRegisterSchema = z.object({
  token: z.string().trim().min(20).max(512),
});
