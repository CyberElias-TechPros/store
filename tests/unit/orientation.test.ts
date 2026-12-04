import { describe, expect, it } from "vitest";
import {
  isExifOrientation,
  orientationPlan,
  readExifOrientation,
  swapsAxes,
} from "~/ui/exif-orientation";

/**
 * A JPEG with an Exif APP1 block carrying an orientation tag.
 *
 * Built byte by byte rather than mocked, because the reading code's whole job
 * is to survive real headers: byte order marks, the TIFF magic, IFD offsets and
 * a tag we have to skip past.
 */
function jpegWithOrientation(orientation: number, opts: { littleEndian?: boolean } = {}) {
  const little = opts.littleEndian ?? false;
  // TIFF header (8) + entry count (2) + two 12-byte IFD entries + next-IFD (4)
  const tiff = new Uint8Array(8 + 2 + 2 * 12 + 4);
  const view = new DataView(tiff.buffer);
  const u16 = (offset: number, value: number) => view.setUint16(offset, value, little);
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, little);

  if (little) {
    tiff[0] = 0x49;
    tiff[1] = 0x49;
  } else {
    tiff[0] = 0x4d;
    tiff[1] = 0x4d;
  }
  u16(2, 42); // TIFF magic
  u32(4, 8); // IFD0 starts immediately after the header
  u16(8, 2); // two entries
  // Entry 1: ImageWidth (0x0100), so the orientation is not the first tag.
  u16(10, 0x0100);
  u16(12, 3); // SHORT
  u32(14, 1);
  u16(18, 4000);
  // Entry 2: Orientation (0x0112)
  u16(22, 0x0112);
  u16(24, 3);
  u32(26, 1);
  u16(30, orientation);
  u32(34, 0); // no next IFD

  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
  const payloadLength = exifHeader.length + tiff.length;
  const app1 = [
    0xff,
    0xe1,
    ((payloadLength + 2) >> 8) & 0xff,
    (payloadLength + 2) & 0xff,
    ...exifHeader,
    ...tiff,
  ];
  return new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);
}

describe("readExifOrientation", () => {
  it("reads the orientation tag out of a big-endian Exif block", () => {
    expect(readExifOrientation(jpegWithOrientation(6))).toBe(6);
    expect(readExifOrientation(jpegWithOrientation(1))).toBe(1);
    expect(readExifOrientation(jpegWithOrientation(8))).toBe(8);
  });

  it("handles little-endian ('II') Exif blocks, which Android writes", () => {
    expect(readExifOrientation(jpegWithOrientation(6, { littleEndian: true }))).toBe(6);
  });

  it("returns 0 rather than guessing for files with no Exif", () => {
    // A bare JPEG and a PNG: neither carries the tag this reads.
    expect(readExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(0);
    expect(readExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(0);
    expect(readExifOrientation(new Uint8Array())).toBe(0);
  });

  it("survives truncated and corrupt headers instead of throwing", () => {
    const full = jpegWithOrientation(6);
    expect(() => readExifOrientation(full.slice(0, 12))).not.toThrow();
    expect(readExifOrientation(full.slice(0, 12))).toBe(0);
    const corrupt = new Uint8Array(full);
    corrupt[4] = 0xff; // bogus segment length
    expect(() => readExifOrientation(corrupt)).not.toThrow();
    // An orientation value outside 1–8 is not a rotation we understand.
    expect(readExifOrientation(jpegWithOrientation(9))).toBe(0);
  });
});

describe("orientationPlan", () => {
  it("leaves an unrotated photo alone", () => {
    const plan = orientationPlan({ orientation: 1, width: 4000, height: 3000 });
    expect(plan).toEqual({
      displayWidth: 4000,
      displayHeight: 3000,
      rotation: 0,
      mirror: false,
    });
  });

  it("turns a stored-landscape photo that the camera tagged portrait", () => {
    // The classic case: 4032×3024 sensor frame, Orientation 6 ("rotate 90° CW").
    const plan = orientationPlan({ orientation: 6, width: 4032, height: 3024 });
    expect(plan.rotation).toBe(90);
    expect(plan.displayWidth).toBe(3024);
    expect(plan.displayHeight).toBe(4032);
  });

  it("does not rotate twice when the decoder already applied the tag", () => {
    // WebKit applies EXIF orientation at decode time; the bitmap is already
    // portrait, so rotating again would store the photo on its side.
    const plan = orientationPlan({ orientation: 6, width: 3024, height: 4032 });
    expect(plan.rotation).toBe(0);
    expect(plan.displayWidth).toBe(3024);
    expect(plan.displayHeight).toBe(4032);
  });

  it("honours an explicit already-upright assertion", () => {
    const plan = orientationPlan({
      orientation: 6,
      width: 4032,
      height: 3024,
      alreadyUpright: true,
    });
    expect(plan.rotation).toBe(0);
  });

  it("mirrors the four mirrored orientations and rotates the 180s", () => {
    expect(orientationPlan({ orientation: 2, width: 40, height: 30 }).mirror).toBe(true);
    expect(orientationPlan({ orientation: 3, width: 40, height: 30 }).rotation).toBe(180);
    expect(orientationPlan({ orientation: 4, width: 40, height: 30 })).toMatchObject({
      rotation: 180,
      mirror: true,
    });
    const seven = orientationPlan({ orientation: 7, width: 4032, height: 3024 });
    expect(seven).toMatchObject({ rotation: 270, mirror: true });
  });

  it("treats a square photo as needing nothing, and unknown tags as absent", () => {
    expect(orientationPlan({ orientation: 6, width: 100, height: 100 }).rotation).toBe(0);
    expect(orientationPlan({ orientation: 0, width: 40, height: 30 }).rotation).toBe(0);
  });
});

describe("helpers", () => {
  it("swapsAxes covers exactly the quarter turns", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].filter(swapsAxes)).toEqual([5, 6, 7, 8]);
  });

  it("isExifOrientation accepts only the eight documented values", () => {
    expect(isExifOrientation(1)).toBe(true);
    expect(isExifOrientation(8)).toBe(true);
    expect(isExifOrientation(0)).toBe(false);
    expect(isExifOrientation(9)).toBe(false);
    expect(isExifOrientation(1.5)).toBe(false);
  });
});

describe("HEIC classification (only used to explain a failure)", () => {
  it("recognises HEIC by type or by name, since some OSes report no type", async () => {
    const { isHeicLike } = await import("~/ui/components/accept");
    expect(isHeicLike({ type: "image/heic", name: "IMG_0001.JPG" })).toBe(true);
    expect(isHeicLike({ type: "", name: "tempImageHjyd3l.heic" })).toBe(true);
    expect(isHeicLike({ type: "application/octet-stream", name: "a.heif" })).toBe(true);
    expect(isHeicLike({ type: "image/jpeg", name: "photo.jpg" })).toBe(false);
  });

  it("never asks the picker for HEIC, because Safari then stops transcoding", async () => {
    // Listing image/heic makes Safari 17+ hand over the original HEIC for every
    // pick — including JPEGs — and Chromium/Firefox cannot decode it at all.
    const { IMAGE_FILE_ACCEPT, LOGO_FILE_ACCEPT } = await import("~/ui/components/accept");
    for (const accept of [IMAGE_FILE_ACCEPT, LOGO_FILE_ACCEPT]) {
      expect(accept).not.toMatch(/heic|heif/i);
      // Concrete types, not a bare wildcard: WebKit only transcodes a photo
      // library pick when `accept` restricts the image types (bug 267277), so a
      // bare `image/*` hands over the original HEIC instead of a JPEG.
      expect(accept).not.toContain("image/*");
      expect(accept).toContain("image/jpeg");
      // Extensions too — some Android pickers match only those.
      expect(accept).toContain(".jpg");
    }
  });

  it("offers the same list to the logo picker, which stores bytes as-is", async () => {
    const { IMAGE_FILE_ACCEPT, LOGO_FILE_ACCEPT } = await import("~/ui/components/accept");
    expect(LOGO_FILE_ACCEPT).toBe(IMAGE_FILE_ACCEPT);
  });
});
