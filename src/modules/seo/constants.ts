/**
 * Site-wide social/SEO constants. Deliberately import-free (no db, no brand
 * data modules) so it is safe to import from `app/root.tsx` and from route
 * `meta` functions without dragging data-loading code into the client bundle.
 *
 * The default share image is name-agnostic on purpose: `BRAND_NAME` is still
 * undecided, and an OG card carrying a wordmark would have to be regenerated
 * the day the brand is named. Product and store pages override this with the
 * item's own photo, which is the case that matters most for WhatsApp shares.
 */

/** Absolute path (relative to origin) of the default Open Graph image. */
export const OG_IMAGE_PATH = "/og-image.png";

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/** Alt text for the default share image. */
export const OG_IMAGE_ALT =
  "A paper shopping bag with a WhatsApp-green handle on a dark green background — a permanent online store for WhatsApp vendors.";

/** Nigeria is the only target market; a single locale keeps hreflang out of it. */
export const OG_LOCALE = "en_NG";

/** Browser chrome / PWA theme colour, matching the ink token in the design system. */
export const SITE_THEME_COLOR = "#131b2e";
