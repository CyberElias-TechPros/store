/**
 * Brand placeholder. The marketplace has no agreed name yet, so every
 * user-visible string and the WhatsApp message template read from here.
 * Change this one constant when the name is decided.
 */
export const BRAND_NAME = "Store";

/**
 * Public contact address, printed on the policy pages and in moderation replies.
 *
 * A privacy policy that names an address nobody reads is worse than no policy,
 * so `auditConfig` warns while this is still a placeholder. Replace it in the
 * same commit that replaces the brand name.
 */
export const SUPPORT_EMAIL = "hello@store.test";

/** True while {@link SUPPORT_EMAIL} is a placeholder that cannot receive mail. */
export function isPlaceholderSupportEmail(email: string = SUPPORT_EMAIL): boolean {
  return /@(store\.test|example\.(com|org)|.*\.invalid)$/.test(email.trim().toLowerCase());
}
