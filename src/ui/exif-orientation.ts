/**
 * EXIF orientation for phone photos — read from the file, applied exactly once.
 *
 * A phone camera almost always stores a photo in sensor order (landscape) and
 * records how to turn it with an EXIF Orientation tag. Anything that re-encodes
 * the pixels — which is what this app does, on purpose, to get three sizes under
 * a byte budget — has to bake that rotation in, because a re-encoded WebP/JPEG
 * carries no tag afterwards. Miss it and every portrait photo uploads sideways,
 * with no metadata left for a browser to correct.
 *
 * Two rules keep this from going wrong in the other direction (rotating a photo
 * that the decoder already turned):
 *
 * 1. The tag only matters for 5–8, which swap the axes.
 * 2. If the decoded bitmap is already portrait while the tag says the axes swap,
 *    the decoder applied it — so do nothing. `orientationBaked` short-circuits
 *    the same decision for callers that know better than the tag.
 *
 * Pure functions — unit tested in tests/unit/orientation.test.ts.
 */

/** EXIF Orientation values, 1–8, as stored in tag 0x0112. */
export type ExifOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** What has to be done to show the stored pixels the right way up. */
export type OrientationPlan = {
  /** Size of the image *as displayed* — swapped for the 90° orientations. */
  displayWidth: number;
  displayHeight: number;
  /** Clockwise rotation, in degrees, applied while drawing. */
  rotation: 0 | 90 | 180 | 270;
  /** Mirror across the vertical axis before rotating (orientations 2, 5, 7). */
  mirror: boolean;
};

/** Orientations whose display is the stored image turned by 90° or 270°. */
export function swapsAxes(orientation: number): boolean {
  return orientation >= 5 && orientation <= 8;
}

/** A tag value we can act on. Anything else (0, 9, garbage) means "no tag". */
export function isExifOrientation(value: number): value is ExifOrientation {
  return Number.isInteger(value) && value >= 1 && value <= 8;
}

/**
 * Decide how to draw a decoded bitmap.
 *
 * `alreadyUpright` is the caller's assertion that the decoder applied the tag.
 * When it is absent, the dimensions decide: a photo whose tag swaps the axes
 * but whose pixels are still wider than tall has not been rotated yet.
 */
export function orientationPlan(opts: {
  orientation: number;
  /** Decoded width, in stored orientation. */
  width: number;
  height: number;
  /** True when the pixels are known to be upright already. */
  alreadyUpright?: boolean;
}): OrientationPlan {
  const identity: OrientationPlan = {
    displayWidth: opts.width,
    displayHeight: opts.height,
    rotation: 0,
    mirror: false,
  };
  if (!isExifOrientation(opts.orientation)) return identity;
  if (opts.alreadyUpright) return identity;
  // Nothing to un-swap, and a square photo tells us nothing either way.
  if (!swapsAxes(opts.orientation)) {
    const mirror = opts.orientation === 2 || opts.orientation === 4;
    const rotation = opts.orientation === 3 || opts.orientation === 4 ? 180 : 0;
    return { ...identity, rotation: rotation as 0 | 180, mirror };
  }
  if (opts.width === opts.height) return identity;
  // The decoder rotated it: the axes we expected to swap are already swapped.
  if (opts.height > opts.width) return identity;

  return {
    displayWidth: opts.height,
    displayHeight: opts.width,
    rotation: opts.orientation <= 6 ? 90 : 270,
    mirror: opts.orientation === 5 || opts.orientation === 7,
  };
}

/** Just enough of a byte view to walk JPEG segments. */
function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * Read tag 0x0112 out of a JPEG's APP1/Exif block. Returns 0 when there is no
 * Exif data, no orientation tag, or the file is not a JPEG (PNG, WebP, AVIF and
 * HEIC are handled by the decoder instead — see `orientationPlan`'s dimension
 * check).
 */
export function readExifOrientation(bytes: Uint8Array): number {
  // JPEG SOI, then a chain of markers: FF xx, two-byte length, payload.
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 0;
  const data = view(bytes);
  let offset = 2;
  // Bounded loop: a malformed file cannot make this run forever.
  for (let guard = 0; guard < 64 && offset + 4 <= bytes.length; guard++) {
    if (bytes[offset] !== 0xff) return 0;
    const marker = bytes[offset + 1];
    const length = data.getUint16(offset + 2, false);
    if (length < 2) return 0;
    const payload = offset + 4;
    const payloadLength = length - 2;

    // APP1 carries "Exif\0\0" followed by a TIFF header.
    if (marker === 0xe1 && payload + 6 <= bytes.length) {
      const isExif =
        bytes[payload] === 0x45 && // E
        bytes[payload + 1] === 0x78 && // x
        bytes[payload + 2] === 0x69 && // i
        bytes[payload + 3] === 0x66 && // f
        bytes[payload + 4] === 0x00;
      if (isExif) return readTiffOrientation(data, payload + 6, payload + payloadLength);
    }

    // SOC/EOI and standalone markers have no payload to skip.
    if (marker === 0xda) return 0; // start of scan — image data begins
    offset = payload + payloadLength;
  }
  return 0;
}

/** Walk a TIFF (IFD0) structure looking for the orientation tag. */
function readTiffOrientation(data: DataView, start: number, end: number): number {
  const limit = Math.min(end, data.byteLength) - start;
  if (limit < 8) return 0;
  const byteOrder = data.getUint16(start, false);
  // "II" = little endian, "MM" = big endian.
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return 0;
  const little = byteOrder === 0x4949;
  if (data.getUint16(start + 2, little) !== 42) return 0;

  const ifdOffset = data.getUint32(start + 4, little);
  if (ifdOffset < 8 || ifdOffset + 2 > limit) return 0;
  const ifd = start + ifdOffset;
  const entries = data.getUint16(ifd, little);
  // An IFD with more entries than bytes left is corrupt; refuse rather than read.
  if (ifd + 2 + entries * 12 > start + limit) return 0;

  for (let i = 0; i < entries; i++) {
    const entry = ifd + 2 + i * 12;
    if (data.getUint16(entry, little) !== 0x0112) continue;
    // Orientation is a SHORT (type 3) with count 1, value in the first 2 bytes.
    const value = data.getUint16(entry + 8, little);
    return isExifOrientation(value) ? value : 0;
  }
  return 0;
}
