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
 * so `auditConfig` warns while this is still a placeholder. This is now a real,
 * working inbox: the four policy pages were signed off directing data-subject
 * requests and abuse appeals here, and `.test` is a reserved TLD that cannot
 * receive mail.
 *
 * Production can still override it with `wrangler vars put SUPPORT_EMAIL …` —
 * `resolveConfig` prefers the env value and only falls back to this default.
 * A business address on the brand's own domain is the better end state; a Gmail
 * address is the one that works today.
 */
export const SUPPORT_EMAIL = "cyberelias.tk@gmail.com";

/** True while {@link SUPPORT_EMAIL} is a placeholder that cannot receive mail. */
export function isPlaceholderSupportEmail(email: string = SUPPORT_EMAIL): boolean {
  return /@(store\.test|example\.(com|org)|.*\.invalid)$/.test(email.trim().toLowerCase());
}
