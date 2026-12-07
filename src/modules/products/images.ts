/**
 * Product image variant conventions (plan D7):
 * one logical image = three files sharing a base key:
 *   products/<uuid>-thumb.webp   (320w)
 *   products/<uuid>-medium.webp  (800w)
 *   products/<uuid>-large.webp   (1400w)
 * product_images.r2_key stores the BASE key.
 *
 * WebP is the encoding the pipeline prefers, but the browser chooses: Safari —
 * and every iPhone browser, since they are all WebKit — cannot encode WebP from
 * a canvas and the pipeline falls back to JPEG for those uploads. So the
 * extension is part of the key rather than a constant, and it rides on the base
 * key: `products/<uuid>.jpg`. `variantUrl` reads it back from there, which is
 * the only place that knows what was actually written.
 */

export const VARIANTS = ["thumb", "medium", "large"] as const;
export type Variant = (typeof VARIANTS)[number];

/**
 * Target width *of the displayed image* for each variant (a portrait photo is
 * 320 wide by ~427 tall, not 320 tall — the target is the width, and the height
 * follows the aspect ratio).
 *
 * This is applied to the upright image. A phone stores a portrait photo as
 * landscape pixels plus an EXIF rotation tag, so the pipeline decodes, turns it
 * upright, and only then scales — otherwise a portrait photo would be sized by
 * its stored width and the height would run away.
 */
export const VARIANT_WIDTHS: Record<Variant, number> = {
  thumb: 320,
  medium: 800,
  large: 1400,
};

/** Medium variant must stay under 80 KB (plan M2 AC). */
export const MEDIUM_MAX_BYTES = 80_000;

/** Encodings the product pipeline may produce, best first. */
export const ENCODINGS = ["webp", "jpg", "png"] as const;
export type Encoding = (typeof ENCODINGS)[number];

/**
 * The extension used when a key carries none. Every variant written before the
 * fallback existed is WebP, so a bare `products/<uuid>` must keep resolving.
 */
export const DEFAULT_ENCODING: Encoding = "webp";

const BASE_RE = /^products\/[0-9a-f-]{16,}(?:-(?:thumb|medium|large))?(?:\.(?:webp|jpg|png))?$/;
const SUFFIX_RE = /(?:-(?:thumb|medium|large))?\.(?:webp|jpg|png)$/;
const VARIANT_SUFFIX_RE = /-(?:thumb|medium|large)\.(?:webp|jpg|png)$/;

/**
 * The encoding a stored base key (or full variant key) is written in.
 * `products/0199…` → `webp` (legacy rows are all WebP).
 */
export function encodingOf(baseKey: string): Encoding {
  const match = /\.(webp|jpg|png)$/.exec(baseKey);
  return (match?.[1] as Encoding | undefined) ?? DEFAULT_ENCODING;
}

/**
 * Strip a size suffix or a bare extension so the three sizes can be derived
 * from either a base key (`products/x.jpg`) or a key that already names one
 * size (`products/x-medium.jpg`, which a synced catalogue can produce).
 */
export function baseOf(baseKey: string): string {
  return baseKey.replace(SUFFIX_RE, "");
}

export function variantKey(baseKey: string, variant: Variant, encoding?: Encoding): string {
  const ext = encoding ?? encodingOf(baseKey);
  return `${baseOf(baseKey)}-${variant}.${ext}`;
}

export function variantUrl(baseKey: string, variant: Variant, encoding?: Encoding): string {
  return `/media/${variantKey(baseKey, variant, encoding)}`;
}

/** Public catalogue photos may be an uploaded base key, an existing size, or a remote URL. */
export function cataloguePhotoUrl(key: string, variant: Variant): string {
  if (/^https?:\/\//i.test(key)) return key;
  return isVariantKey(key) ? `/media/${key}` : variantUrl(key, variant);
}

/** True when the key already names one size (`…-thumb.webp`), not a base key. */
export function isVariantKey(key: string): boolean {
  return VARIANT_SUFFIX_RE.test(key);
}

export function isImageBaseKey(key: string): boolean {
  return BASE_RE.test(key);
}
