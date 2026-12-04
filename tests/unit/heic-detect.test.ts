import { describe, expect, it } from "vitest";
import { hasHeicSignature, looksLikeHeic } from "~/ui/heic-detect";

/** Bytes 0–3 are the box size; 4–7 must be "ftyp"; 8–11 are the major brand. */
function ftyp(brand: string, extra = ""): Uint8Array {
  const bytes: number[] = [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70];
  for (const ch of brand) bytes.push(ch.charCodeAt(0));
  for (const ch of extra) bytes.push(ch.charCodeAt(0));
  return new Uint8Array(bytes);
}

describe("looksLikeHeic (type or name)", () => {
  it("trusts a HEIC MIME type", () => {
    expect(looksLikeHeic({ type: "image/heic", name: "IMG_0001" })).toBe(true);
    expect(looksLikeHeic({ type: "image/heif", name: "x" })).toBe(true);
    expect(looksLikeHeic({ type: "IMAGE/HEIC", name: "x" })).toBe(true);
  });

  it("trusts the extension, because some systems send no type at all", () => {
    expect(looksLikeHeic({ type: "", name: "IMG_0001.HEIC" })).toBe(true);
    expect(looksLikeHeic({ type: "application/octet-stream", name: "a.heif" })).toBe(true);
  });

  it("does not claim ordinary photos", () => {
    for (const file of [
      { type: "image/jpeg", name: "photo.jpg" },
      { type: "image/png", name: "Screenshot.png" },
      { type: "image/webp", name: "a.webp" },
      { type: "image/avif", name: "a.avif" },
    ]) {
      expect(looksLikeHeic(file)).toBe(false);
    }
  });
});

describe("hasHeicSignature (magic bytes, not labels)", () => {
  it("recognises the HEVC brands an iPhone writes", () => {
    for (const brand of ["heic", "heix", "hevc", "hevx", "mif1", "msf1"]) {
      expect(hasHeicSignature(ftyp(brand, "mif1heic"))).toBe(true);
    }
  });

  it("does not treat AVIF as HEIC just because it shares the HEIF container", () => {
    // AVIF is HEIF with AV1 inside; every current browser paints it, and
    // sending it to the wasm decoder would be wasted work.
    expect(hasHeicSignature(ftyp("avif", "mif1miaf"))).toBe(false);
    expect(hasHeicSignature(ftyp("avis"))).toBe(false);
  });

  it("requires the ftyp box, not just any bytes", () => {
    expect(hasHeicSignature(ftyp("heic"))).toBe(true);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
    expect(hasHeicSignature(jpeg)).toBe(false);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(hasHeicSignature(png)).toBe(false);
    expect(hasHeicSignature(new Uint8Array(4))).toBe(false);
    expect(hasHeicSignature(new Uint8Array())).toBe(false);
  });
});
