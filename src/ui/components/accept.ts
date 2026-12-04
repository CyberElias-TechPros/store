/**
 * `accept` values for image file inputs, and the classification the upload code
 * needs to explain a failure.
 *
 * Getting this wrong is what the "must be WebP" reports were really made of, so
 * the reasoning is worth writing down — every rule below comes from a specific
 * misbehaviour on a phone.
 *
 * 1. **List concrete types and let the phone convert; do not use a bare
 *    `image/*`.** WebKit changed this on purpose (bug 267277, March 2024): the
 *    iOS picker only transcodes a Photos selection to a compatible format when
 *    `accept` *restricts* the set of image types, and hands over the original
 *    (often HEIC) when the set is unrestricted. Its engineers say so in the
 *    commit: "Sites that want a compatible representation are expected to use
 *    the accept attribute to indicate their need." A restricted list makes the
 *    phone do the conversion natively — fast, and the bytes are decodable in
 *    every browser afterwards.
 * 2. **Never list `image/heic` or `image/heif`.** Naming HEIC is read as "the
 *    original is fine", so Safari 17+ stops transcoding for *every* pick,
 *    including JPEGs and PNGs. Chromium and Firefox have no HEVC decoder, so a
 *    HEIC that reaches them cannot be decoded at all — that turns a working
 *    upload into "could not read that photo".
 * 3. **Include real extensions as well as MIME types.** Some Android pickers
 *    ignore MIME wildcards and match only extensions, so MIME types alone grey
 *    out files the phone can perfectly well hand over.
 * 4. **Do not list `image/webp` alone.** It made iOS grey out the whole camera
 *    roll: the library holds JPEG and HEIC, and the picker cannot transcode to a
 *    format it does not treat as compatible. WebP is here beside JPEG because
 *    the *client* pipeline produces WebP where the browser can encode it.
 *
 * HEIC is still *accepted* if it arrives anyway (drag-and-drop ignores `accept`,
 * and the Files app or a "Current" format setting bypasses transcoding) — on
 * iOS every browser is WebKit and can decode it. See `src/ui/image-pipeline.ts`.
 */

/**
 * Types the server accepts for a product photo, with extensions for the pickers
 * that only match those.
 *
 * Restricted on purpose: naming the image types is what tells WebKit to
 * transcode a HEIC library pick to JPEG before the page sees it. The extensions
 * beside each MIME type keep pickers that only filter on names (some Androids)
 * permissive, without widening the set enough to look unrestricted.
 */
export const IMAGE_FILE_ACCEPT =
  "image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif";

/**
 * The same value for a store logo. Logos are stored as-is rather than
 * re-encoded, so the server checks the bytes; the picker should not offer a
 * format the server would then reject.
 */
export const LOGO_FILE_ACCEPT = IMAGE_FILE_ACCEPT;

/**
 * True when the file is a HEIC/HEIF image: by MIME type, or by name, because an
 * OS without a HEIC codec reports no type at all for those files.
 *
 * Used only to explain a failure. On iOS a HEIC reaches WebKit, which decodes
 * it (Safari 17+) and the pipeline re-encodes it; in Chromium and Firefox there
 * is no HEVC decoder, so the bytes are unreadable there and the vendor needs to
 * be told which switch to flip rather than that their photo is invalid.
 */
export function isHeicLike(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

/** The guidance shown when a HEIC could not be decoded in this browser. */
export const HEIC_DECODE_MESSAGE =
  "iPhones save photos as HEIC, and this browser cannot open them. On iPhone: Settings → Camera → Formats → Most Compatible, or pick the photo with Format set to Most Compatible.";
