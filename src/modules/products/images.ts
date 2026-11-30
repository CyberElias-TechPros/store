/**
 * Product image variant conventions (plan D7):
 * one logical image = three WebP files sharing a base key:
 *   products/<uuid>-thumb.webp   (320w)
 *   products/<uuid>-medium.webp  (800w)
 *   products/<uuid>-large.webp   (1400w)
 * product_images.r2_key stores the BASE key.
 */

export const VARIANTS = ["thumb", "medium", "large"] as const;
export type Variant = (typeof VARIANTS)[number];

export const VARIANT_WIDTHS: Record<Variant, number> = {
  thumb: 320,
  medium: 800,
  large: 1400,
};

/** Medium variant must stay under 80 KB (plan M2 AC). */
export const MEDIUM_MAX_BYTES = 80_000;

export function variantKey(baseKey: string, variant: Variant): string {
  return `${baseKey}-${variant}.webp`;
}

export function variantUrl(baseKey: string, variant: Variant): string {
  return `/media/${variantKey(baseKey, variant)}`;
}

export function isImageBaseKey(key: string): boolean {
  return /^products\/[0-9a-f-]{16,}$/.test(key);
}
