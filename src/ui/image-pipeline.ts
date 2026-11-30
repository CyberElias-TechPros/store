/**
 * Client-side image pipeline (plan D7 / M2 AC):
 * original photo → three WebP variants (thumb 320w, medium 800w, large 1400w).
 *
 * The medium variant (what grids and product pages load on mobile data) is
 * re-encoded down a quality ladder until it fits the 80 KB budget; the large
 * variant gets the same treatment against a looser budget.
 *
 * Browser-only (createImageBitmap + canvas). Pure helpers are unit-tested.
 */

import { MEDIUM_MAX_BYTES, VARIANT_WIDTHS } from "~/modules/products/images";

/** Hard ceiling for the large/detail variant (full-screen zoom on the PDP). */
export const LARGE_MAX_BYTES = 400_000;

/** Quality ladder: first attempt, then step down while over budget. */
export const QUALITY_START = 0.82;
export const QUALITY_STEP = 0.12;
export const QUALITY_FLOOR = 0.45;

/** Never upscale: pick the largest target ≤ original, else the original width. */
export function pickTargetWidth(originalWidth: number, targets: readonly number[]): number {
  if (originalWidth < targets[0]) return originalWidth;
  let chosen = targets[0];
  for (const t of targets) {
    if (t <= originalWidth) chosen = t;
  }
  return chosen;
}

/**
 * Ordered quality attempts for one variant (pure — unit tested).
 * A detail-heavy photo needs 2–3 attempts to clear the medium budget;
 * a typical one clears it on the first.
 */
export function qualityLadder(maxAttempts = 4): number[] {
  const ladder: number[] = [];
  for (let i = 0; i < maxAttempts; i++) {
    const q = QUALITY_START - i * QUALITY_STEP;
    if (q < QUALITY_FLOOR) break;
    ladder.push(Number(q.toFixed(2)));
  }
  return ladder;
}

export type Variants = { thumb: Blob; medium: Blob; large: Blob };

async function decode(file: File): Promise<ImageBitmap> {
  return createImageBitmap(file, { imageOrientation: "from-image" });
}

async function encodeAt(bitmap: ImageBitmap, width: number, quality: number): Promise<Blob> {
  const scale = width / bitmap.width;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, w, h);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality),
  );
  if (!blob) throw new Error("Image encoding failed");
  return blob;
}

/** Walk the quality ladder, keeping the last attempt even if still over budget. */
async function encodeWithinBudget(
  bitmap: ImageBitmap,
  width: number,
  maxBytes: number,
): Promise<Blob> {
  const ladder = qualityLadder();
  let blob = await encodeAt(bitmap, width, ladder[0]);
  for (const quality of ladder.slice(1)) {
    if (blob.size <= maxBytes) break;
    blob = await encodeAt(bitmap, width, quality);
  }
  return blob;
}

export async function createProductImageVariants(file: File): Promise<Variants> {
  const bitmap = await decode(file);
  try {
    const [thumb, medium, large] = await Promise.all([
      // Thumbnails are tiny by construction; a single pass is enough.
      encodeAt(bitmap, pickTargetWidth(bitmap.width, [VARIANT_WIDTHS.thumb]), QUALITY_START),
      encodeWithinBudget(
        bitmap,
        pickTargetWidth(bitmap.width, [VARIANT_WIDTHS.medium]),
        MEDIUM_MAX_BYTES,
      ),
      encodeWithinBudget(
        bitmap,
        pickTargetWidth(bitmap.width, [VARIANT_WIDTHS.large]),
        LARGE_MAX_BYTES,
      ),
    ]);
    return { thumb, medium, large };
  } finally {
    bitmap.close();
  }
}
