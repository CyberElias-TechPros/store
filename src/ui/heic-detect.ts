/**
 * Pure detection helpers for phone image formats.
 *
 * Split from the decoder so the decision — "is this a HEIC that needs the wasm
 * fallback?" — is testable without a wasm runtime, and so the answer does not
 * depend on the MIME type alone: an OS without a HEVC codec reports HEIC files
 * as `application/octet-stream` or with no type at all.
 */

/** True when the file looks like HEIC/HEIF, by MIME type, name or magic bytes. */
export function looksLikeHeic(file: { type: string; name: string }): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

/**
 * ISO-BMFF brands that mean "HEVC-coded image" — i.e. a file only a HEVC
 * decoder can open. `mif1`/`msf1` are generic HEIF brands; AVIF files carry
 * `avif`/`avis` and are decoded by every current browser, so they are excluded.
 */
const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
]);

/**
 * Sniff the file signature — `....ftyp<brand>` — so detection does not rely on
 * the picker having labelled the file. Returns true only for HEVC images.
 */
export function hasHeicSignature(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  // Bytes 4–7 are "ftyp"; 8–11 are the major brand.
  if (head[4] !== 0x66 || head[5] !== 0x74 || head[6] !== 0x79 || head[7] !== 0x70) return false;
  const brand = String.fromCharCode(head[8], head[9], head[10], head[11]).toLowerCase();
  if (brand === "avif" || brand === "avis") return false;
  return HEIC_BRANDS.has(brand);
}
