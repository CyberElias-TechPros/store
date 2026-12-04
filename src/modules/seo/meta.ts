import type { MetaDescriptor } from "react-router";
import { BRAND_NAME } from "~/lib/brand";
import {
  OG_IMAGE_ALT,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_PATH,
  OG_IMAGE_WIDTH,
  OG_LOCALE,
  SITE_THEME_COLOR,
} from "./constants";

export interface SiteMetaOptions {
  /** Absolute origin, e.g. `https://example.com.ng`. Used to absolutise the
   *  share image when the page has no better one; `og:image` MUST be absolute. */
  origin: string;
  /** Open Graph object type. Defaults to `website`; product pages pass
   *  `product` so WhatsApp/Facebook render the product card. */
  type?: string;
  /** Absolute URL of this page's share image. Falls back to the site-wide
   *  card. A route that passes an image here must NOT emit a second `og:image`
   *  or `twitter:image`: React Router 8 does not de-duplicate meta tags. */
  image?: string | null;
  /** Alt text for the share image; defaults to the site card's alt. */
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
}

/**
 * The site-level meta descriptors every *document* page ships.
 *
 * Why this helper exists: React Router 8 renders only the meta array of the
 * DEEPEST matched route that defines `meta` — a child's array replaces its
 * parents' instead of merging (a route without `meta` inherits the closest
 * parent's list). So "global" head tags cannot live in `app/root.tsx` alone:
 * any leaf that ships its own `meta` would silently drop them. Every route
 * with a `meta` export spreads this helper first and then appends its own
 * page-specific descriptors.
 *
 * Keep this module import-cheap (no db, no data loaders) so it stays safe for
 * `app/root.tsx` and for the client bundle.
 */
export function siteMeta({
  origin,
  type = "website",
  image,
  imageAlt = OG_IMAGE_ALT,
  imageWidth = OG_IMAGE_WIDTH,
  imageHeight = OG_IMAGE_HEIGHT,
}: SiteMetaOptions): MetaDescriptor[] {
  const imageUrl = image ?? `${origin}${OG_IMAGE_PATH}`;
  return [
    // Browser chrome + PWA theme colour (ink, per the design system).
    { name: "theme-color", content: SITE_THEME_COLOR },
    { property: "og:site_name", content: BRAND_NAME },
    // Single market, single language: one locale, no hreflang needed.
    { property: "og:locale", content: OG_LOCALE },
    { property: "og:type", content: type },
    { property: "og:image", content: imageUrl },
    { property: "og:image:width", content: String(imageWidth) },
    { property: "og:image:height", content: String(imageHeight) },
    { property: "og:image:alt", content: imageAlt },
    // Every page ships a 1200x630 card, so the large variant is always right.
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: imageUrl },
    { name: "twitter:image:alt", content: imageAlt },
    // Explicitly state the one language this site is in. It is what an
    // assistant uses to decide whether the content is worth quoting for an
    // English question, and it costs a single meta tag.
    { name: "content-language", content: "en-NG" },
  ];
}

/**
 * `speakable` — which parts of a page a screen reader or voice assistant should
 * read aloud. Google's spec is narrow (a JSON-LD `WebPage` with `speakable` and
 * CSS/XPath selectors), but the useful part for this site is the first one: it
 * marks the page as voice-friendly, which is what a smart speaker or Siri
 * shortcut consults when asked "what does this shop sell".
 *
 * `name` and `description` are the whole spoken answer for a storefront; the
 * price and the WhatsApp CTA follow from the page itself.
 */
export function speakableJsonLd(opts: { url: string; name: string; cssSelectors: string[] }) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    url: opts.url,
    name: opts.name,
    speakable: {
      "@type": "SpeakableSpecification",
      cssSelector: opts.cssSelectors,
    },
  };
}

/** BreadcrumbList structured data. Items are `[name, absoluteUrl]` pairs in
 *  root-first order; the last item is the current page (no trailing slash
 *  games: pass exactly what should appear in the SERP breadcrumb). */
export function breadcrumbJsonLd(items: Array<[name: string, url: string]>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, url], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: url,
    })),
  };
}
