/**
 * Client-side image pipeline (plan D7 / M2 AC):
 * original photo → three web-friendly variants (thumb 320w, medium 800w, large 1400w).
 *
 * Two things were assumed that a phone does not guarantee, and both used to end
 * in "this image must be WebP" for a perfectly ordinary photo:
 *
 * 1. **WebP encoding.** `canvas.toBlob()` does not throw when the browser cannot
 *    encode the requested type — the spec says it silently hands back a PNG.
 *    Chrome, Edge and Firefox encode WebP; Safari, and therefore every browser
 *    on iOS, does not. So the pipeline records the encoding it actually got
 *    (`Variants` carries the MIME type and file extension) and the upload is
 *    named after that, never after the format we asked for.
 * 2. **Decoding.** `createImageBitmap` is the fast path, but it refuses some
 *    files a phone produces (HEIC above all, notably in Chrome on Android,
 *    which has no HEIC decoder). Anything that cannot be decoded contributes no
 *    pixels, so there is no honest fallback here: the vendor is told to re-pick
 *    the photo, and the message names the action instead of the MIME type.
 *
 * The medium variant (what grids and product pages load on mobile data) is
 * re-encoded down a quality ladder until it fits the 80 KB budget; the large
 * variant gets the same treatment against a looser budget.
 *
 * Browser-only (createImageBitmap / Image + canvas). Pure helpers are unit-tested.
 */

import { MEDIUM_MAX_BYTES, VARIANT_WIDTHS } from "~/modules/products/images";
import { orientationPlan, readExifOrientation } from "./exif-orientation";
import { hasHeicSignature, looksLikeHeic } from "./heic-detect";
import { decodeHeic } from "./heic-decoder";

/** Hard ceiling for the large/detail variant (full-screen zoom on the PDP). */
export const LARGE_MAX_BYTES = 400_000;

/** Quality ladder: first attempt, then step down while over budget. */
export const QUALITY_START = 0.82;
export const QUALITY_STEP = 0.12;
export const QUALITY_FLOOR = 0.45;

/** What we ask the canvas for, and what we fall back to when it says no. */
export const PREFERRED_ENCODING = "image/webp";
export const FALLBACK_ENCODING = "image/jpeg";

const EXTENSIONS: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * Pure: normalise the type a canvas actually produced.
 *
 * `toBlob` returns `image/png` for any type it cannot encode (the HTML spec
 * mandates that silent fallback), and some engines report an empty type. The
 * blob's own type is the only evidence of what the bytes are, so anything we do
 * not recognise becomes `image/jpeg` — the format every browser produces and
 * the server accepts — rather than the type we asked for.
 */
export function normaliseEncoding(blobType: string): string {
  const normalised = blobType.trim().toLowerCase();
  return EXTENSIONS[normalised] ? normalised : FALLBACK_ENCODING;
}

/** Pure: the file extension the server should use for an accepted MIME type. */
export function extensionFor(mimeType: string, fallback = "jpg"): string {
  return EXTENSIONS[mimeType] ?? fallback;
}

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

export type Variants = {
  thumb: Blob;
  medium: Blob;
  large: Blob;
  /** The encoding the device actually produced — `image/webp` where supported. */
  mimeType: string;
  /** File extension matching `mimeType` (`webp`, `jpg` or `png`). */
  extension: string;
};

/**
 * Whatever we managed to decode the photo into, plus how to release it.
 *
 * `orientationBaked` records whether the decoded pixels are already upright.
 * WebKit applies EXIF orientation when decoding but *does not* tell
 * `createImageBitmap` to do it (`imageOrientation: "from-image"` is ignored),
 * and it can disagree with what `drawImage` then does — so the only reliable
 * answer comes from the file itself: a phone photo whose pixels are landscape
 * but whose EXIF tag says "rotate 90°" is exactly the case that comes out
 * sideways. `image-orientation: none` pins the decode to stored pixels and the
 * orientation is applied once, below.
 */
export type Decoded = {
  source: CanvasImageSource;
  width: number;
  height: number;
  orientationBaked: boolean;
  close: () => void;
};

/**
 * Decode with the pixels in storage order, so orientation is applied exactly
 * once and by us. `image-orientation: none` is honoured by every engine that
 * applies orientation at decode time; where it is ignored, `bakeOrientation`
 * detects the already-rotated dimensions and leaves the pixels alone.
 */
async function decodeWithImageBitmap(file: File): Promise<Decoded> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  return {
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    orientationBaked: false,
    close: () => bitmap.close(),
  };
}

async function decodeWithImgElement(file: File): Promise<Decoded> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.style.imageOrientation = "none";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Image could not be decoded"));
      img.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      orientationBaked: false,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * Decode the picked file, in three stages:
 *
 *  1. `createImageBitmap` — fastest, and the spec-correct path.
 *  2. an `<img>` element — for files the bitmap decoder refuses but the
 *     browser's own image loader can paint.
 *  3. the bundled wasm HEIC decoder — only when the file really is HEIC and
 *     neither of the above could open it (iOS 16, any Chromium/Firefox).
 *
 * Stage 3 is what makes an iPhone photo work regardless of browser or iOS
 * version; it is loaded on demand, so JPEG uploads never fetch it.
 */
async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      return await decodeWithImageBitmap(file);
    } catch {
      // fall through — the browser may still be able to paint it
    }
  }
  try {
    return await decodeWithImgElement(file);
  } catch (error) {
    if (looksLikeHeic(file) && (await isHevcImage(file))) {
      // Decoding HEIC needs WebAssembly; the CSP allows it (see
      // src/modules/security/headers.ts). A browser with wasm disabled throws
      // here, and the caller turns that into the "switch camera format" message.
      return decodeHeic(file);
    }
    throw error;
  }
}

/**
 * Distinguish a real HEVC-coded HEIF from an AVIF that merely describes itself
 * as HEIF (`mif1` is used by both). Only HEVC needs the wasm decoder; AVIF is
 * painted by every current browser already.
 */
async function isHevcImage(file: File): Promise<boolean> {
  try {
    const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    return hasHeicSignature(head);
  } catch {
    return false;
  }
}

/**
 * Draw the photo upright, at the target size, applying the EXIF orientation
 * exactly once.
 *
 * The plan is computed from the bytes and the decoded dimensions (see
 * `exif-orientation.ts`); this function is only the canvas half — a rotation
 * about the canvas centre, plus a mirror for the four orientations that are
 * mirrored rather than merely rotated.
 */
function drawOriented(
  ctx: CanvasRenderingContext2D,
  image: Decoded,
  width: number,
  height: number,
  orientation: number,
): void {
  const plan = orientationPlan({
    orientation,
    width: image.width,
    height: image.height,
    alreadyUpright: image.orientationBaked,
  });
  const rotates = plan.rotation === 90 || plan.rotation === 270;
  // After a 90°/270° turn the drawing surface is the other way round, so draw
  // at the swapped size and let the transform put it back.
  const drawWidth = rotates ? height : width;
  const drawHeight = rotates ? width : height;

  ctx.save();
  ctx.translate(width / 2, height / 2);
  if (plan.rotation) ctx.rotate((plan.rotation * Math.PI) / 180);
  if (plan.mirror) ctx.scale(-1, 1);
  ctx.drawImage(image.source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  ctx.restore();
}

/**
 * The photo's EXIF orientation, or 0 when it has none we can act on.
 *
 * Reading is best-effort and must never block an upload: a malformed header, a
 * file the browser handed over with no bytes readable, or a format whose
 * orientation lives outside EXIF all mean "no tag", and the dimension check in
 * `orientationPlan` still catches a rotated decode.
 */
async function readOrientation(file: File): Promise<number> {
  try {
    // The Exif block sits at the front of a JPEG; 64 KB is far more than any
    // camera writes and keeps a pathological file from being read whole.
    const head = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
    return readExifOrientation(head);
  } catch {
    return 0;
  }
}

async function encodeAt(
  image: Decoded,
  width: number,
  quality: number,
  type: string,
  orientation: number,
): Promise<Blob> {
  const plan = orientationPlan({
    orientation,
    width: image.width,
    height: image.height,
    alreadyUpright: image.orientationBaked,
  });
  // Scale the *displayed* image (so a portrait photo gets 320px on its long
  // edge, not 320px of stored landscape).
  const scale = width / plan.displayWidth;
  const w = Math.max(1, Math.round(plan.displayWidth * scale));
  const h = Math.max(1, Math.round(plan.displayHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  drawOriented(ctx, image, w, h, orientation);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error("Image encoding failed");
  return blob;
}

/**
 * Probe once per photo: which encoding can this browser actually produce?
 *
 * `toBlob("image/webp")` does not fail on Safari, it quietly returns a PNG, so
 * the only way to know is to encode something tiny and read the blob's type.
 * Probing once means the three variants and every ladder step then encode in
 * the format that works instead of paying for a failed attempt each time —
 * which matters on the mid-range phone this form is built for.
 */
async function probeEncoding(image: Decoded, orientation: number): Promise<string> {
  try {
    const probe = await encodeAt(
      image,
      Math.min(32, Math.max(image.width, image.height)),
      QUALITY_START,
      PREFERRED_ENCODING,
      orientation,
    );
    return normaliseEncoding(probe.type) === PREFERRED_ENCODING
      ? PREFERRED_ENCODING
      : FALLBACK_ENCODING;
  } catch {
    // A browser that cannot even hand back a blob will fail loudly on the real
    // encode, where the error message is more useful than a guess made here.
    return FALLBACK_ENCODING;
  }
}

/** Encode one variant at the encoding the probe chose. */
async function encodeVariant(
  image: Decoded,
  width: number,
  quality: number,
  encoding: string,
  orientation: number,
): Promise<Blob> {
  return encodeAt(image, width, quality, encoding, orientation);
}

/** Walk the quality ladder, keeping the last attempt even if still over budget. */
async function encodeWithinBudget(
  image: Decoded,
  width: number,
  maxBytes: number,
  encoding: string,
  orientation: number,
): Promise<Blob> {
  const ladder = qualityLadder();
  let blob = await encodeVariant(image, width, ladder[0], encoding, orientation);
  for (const quality of ladder.slice(1)) {
    if (blob.size <= maxBytes) break;
    blob = await encodeVariant(image, width, quality, encoding, orientation);
  }
  return blob;
}

export async function createProductImageVariants(file: File): Promise<Variants> {
  // Read the tag before decoding: the decoder may drop the metadata (a canvas
  // re-encode certainly does), and it is the only record of how the stored
  // pixels are meant to be turned.
  const orientation = await readOrientation(file);
  const image = await decode(file);
  try {
    const encoding = await probeEncoding(image, orientation);
    const [thumb, medium, large] = await Promise.all([
      // Thumbnails are tiny by construction; a single pass is enough.
      encodeVariant(
        image,
        pickTargetWidth(Math.max(image.width, image.height), [VARIANT_WIDTHS.thumb]),
        QUALITY_START,
        encoding,
        orientation,
      ),
      encodeWithinBudget(
        image,
        pickTargetWidth(Math.max(image.width, image.height), [VARIANT_WIDTHS.medium]),
        MEDIUM_MAX_BYTES,
        encoding,
        orientation,
      ),
      encodeWithinBudget(
        image,
        pickTargetWidth(Math.max(image.width, image.height), [VARIANT_WIDTHS.large]),
        LARGE_MAX_BYTES,
        encoding,
        orientation,
      ),
    ]);
    // All three went through the same encoder on the same browser, so the large
    // variant speaks for the set.
    const mimeType = normaliseEncoding(large.type);
    return { thumb, medium, large, mimeType, extension: extensionFor(mimeType) };
  } finally {
    image.close();
  }
}
