/**
 * `accept` values for image file inputs, and the classification the upload code
 * needs to explain a failure.
 *
 * Getting this wrong is what the "must be WebP" reports were really made of, so
 * the reasoning is worth writing down — every rule below comes from a specific
 * misbehaviour on a phone:
 *
 * 1. **Never list `image/heic` or `image/heif`.** A vendor's iPhone shoots HEIC,
 *    and it is tempting to say so, but naming HEIC in `accept` makes **Safari 17+
 *    stop transcoding** — it hands the page the original HEIC for *every* pick,
 *    including PNGs and JPEGs. Chrome and Firefox on Android cannot decode HEIC
 *    at all (no HEVC decoder), so that converts a working upload into "could not
 *    read that photo". Left to itself, iOS converts a Photos pick to JPEG and
 *    every browser can read it.
 * 2. **`image/*` must be there.** It is what makes the iOS photo library
 *    selectable at all; an `accept` of only `image/jpeg,image/png,…` still works
 *    because iOS transcodes, but it is needlessly fragile on other platforms.
 * 3. **Real extensions must be there too.** Some Android pickers ignore MIME
 *    wildcards and match only extensions, so a list of MIME types alone greys
 *    out files the phone can perfectly well hand over.
 * 4. **Do not list `image/webp` as if it were required.** It made iOS grey out
 *    the whole camera roll before — the library holds JPEG and HEIC, not WebP.
 *    The client pipeline converts to WebP itself where the browser can.
 *
 * HEIC is still *accepted* if it arrives (Safari 17+ can decode it); the
 * producer side, `src/ui/image-pipeline.ts`, re-encodes whatever it decodes.
 */

/** Broad wildcard plus real extensions — what a photo picker on a phone needs. */
export const IMAGE_FILE_ACCEPT = "image/*,.jpg,.jpeg,.png,.webp,.avif";

/**
 * The same value for a store logo. Logos are stored as-is rather than
 * re-encoded, so the server checks the bytes and rejects a format no browser can
 * paint; the picker should not be *narrower* than that, or it greys out files
 * the server would have accepted.
 */
export const LOGO_FILE_ACCEPT = IMAGE_FILE_ACCEPT;

/**
 * True when the file is a HEIC/HEIF image: by MIME type, or by name, because an
 * OS without a HEIC codec reports no type at all for those files.
 *
 * Used only to explain a failure. Chromium and Firefox have no HEVC decoder, so
 * a HEIC that reaches them cannot be decoded by `createImageBitmap` or by an
 * `<img>` either — the bytes are simply unreadable in that browser, and the
 * vendor needs to be told which switch to flip rather than that their photo is
 * invalid.
 */
export function isHeicLike(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

/** The guidance shown when a HEIC could not be decoded in this browser. */
export const HEIC_DECODE_MESSAGE =
  "iPhones save photos as HEIC, and this browser cannot open them. On iPhone: Settings → Camera → Formats → Most Compatible, or pick the photo with Format set to Most Compatible.";
