/**
 * `accept` values for image file inputs.
 *
 * Three separate failures came from getting this wrong, all of them on a phone:
 *
 * 1. `accept="image/webp"` makes iOS Photos grey out every photo, because an
 *    iPhone library holds JPEG and HEIC, not WebP. The picker cannot offer a
 *    format the phone does not shoot.
 * 2. `accept="image/*"` excludes HEIC on iOS — its MIME type is not under
 *    `image/` in WebKit — so a vendor whose camera is set to High Efficiency
 *    sees only the "Take Photo" option and cannot pick an existing picture.
 * 3. Some Android pickers ignore MIME wildcards altogether and only match real
 *    file extensions, so the extension list has to be there too.
 *
 * Listing extensions *and* broad MIME wildcards is the combination every mobile
 * browser we care about filters usefully with, and the server validates the
 * bytes that actually arrive regardless of what the picker offered.
 */

/** Broad wildcards plus extensions — what a photo picker on a phone needs. */
export const IMAGE_FILE_ACCEPT = "image/*,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif";

/**
 * Same list for a store logo, which is stored as-is rather than re-encoded.
 * HEIC is deliberately absent: the server cannot store a format no browser can
 * paint, and offering it would produce a picker selection that then fails.
 */
export const LOGO_FILE_ACCEPT =
  "image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif";
