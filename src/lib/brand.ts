/**
 * The brand. Decided 2026-12-01 and revised the same day: **Bizz**, launching
 * on `bizz.name.ng` as a
 * deliberate experiment (the founder accepted the two documented caveats:
 * `.name.ng` is NiRA's natural-persons zone, and the "MyBiz" string is shared
 * with an existing Nigerian marketplace — see docs/launch-checklist.md).
 * Every user-visible string, page title, og:site_name, the web manifest and
 * the WhatsApp message template read from here, so renaming stays a one-line
 * change. `public/og-image.png` is wordmark-free on purpose and survives it.
 */
export const BRAND_NAME = "Bizz";

/**
 * The launch domain, for the one place copy needs to show a link the way a
 * shopper will see it inside a WhatsApp chat (`bizz.name.ng/store/mary-fashion`)
 * rather than as an href. Kept separate from `BRAND_NAME` because the display
 * name and the registered domain can legitimately diverge — see the caveats
 * recorded in docs/launch-checklist.md.
 */
export const BRAND_DOMAIN = "bizz.name.ng";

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
