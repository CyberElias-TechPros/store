/**
 * The exact regression vendors reported: on a browser that cannot encode WebP
 * (Safari, and every browser on iOS), `canvas.toBlob(..., "image/webp")` hands
 * back a PNG *without throwing* — so the old pipeline uploaded PNG bytes under a
 * `.webp` name and the server answered "must be WebP".
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProductImageVariants } from "~/ui/image-pipeline";

type Draw = { rotation: number; mirrored: boolean; width: number; height: number };

/** A canvas whose encoder behaves like the given browser family. */
function installCanvas(opts: {
  canEncode: (type: string) => boolean;
  /** Decoded size the fake decoder hands back (stored orientation). */
  width?: number;
  height?: number;
}) {
  const requested: string[] = [];
  const sizes: Array<{ width: number; height: number }> = [];
  const draws: Draw[] = [];
  let rotation = 0;
  let mirrored = false;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      save: () => {},
      restore: () => {
        rotation = 0;
        mirrored = false;
      },
      translate: () => {},
      rotate: (rad: number) => {
        rotation = Math.round((rad * 180) / Math.PI);
      },
      scale: (x: number) => {
        if (x < 0) mirrored = true;
      },
      drawImage: (_src: unknown, _x: number, _y: number, w: number, h: number) => {
        draws.push({ rotation, mirrored, width: w, height: h });
      },
    }),
    toBlob(callback: (blob: Blob | null) => void, type = "image/png") {
      requested.push(type);
      sizes.push({ width: canvas.width, height: canvas.height });
      // Silent fallback, exactly as the spec requires: PNG when the type is
      // not supported. Nothing throws.
      const produced = opts.canEncode(type) ? type : "image/png";
      callback(new Blob([new Uint8Array(64)], { type: produced }));
    },
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("createImageBitmap", async () => ({
    width: opts.width ?? 4000,
    height: opts.height ?? 3000,
    close: () => {},
  }));
  return { requested, sizes, draws };
}

const photo = () => new File([new Uint8Array(8)], "IMG_0001.heic");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createProductImageVariants", () => {
  it("keeps WebP on a browser that encodes it", async () => {
    const { requested } = installCanvas({ canEncode: (type) => type === "image/webp" });
    const variants = await createProductImageVariants(photo());

    expect(variants.mimeType).toBe("image/webp");
    expect(variants.extension).toBe("webp");
    expect(requested.every((type) => type === "image/webp")).toBe(true);
  });

  it("falls back to JPEG and says so when the browser cannot encode WebP", async () => {
    // Safari/WebKit: WebP is refused, JPEG and PNG are fine.
    const { requested } = installCanvas({ canEncode: (type) => type !== "image/webp" });
    const variants = await createProductImageVariants(photo());

    expect(variants.mimeType).toBe("image/jpeg");
    expect(variants.extension).toBe("jpg");
    for (const blob of [variants.thumb, variants.medium, variants.large]) {
      expect(blob.type).toBe("image/jpeg");
    }
    // WebP is probed once, not once per variant per ladder step.
    expect(requested.filter((type) => type === "image/webp")).toHaveLength(1);
  });

  it("never labels bytes with a type the browser did not produce", async () => {
    // A browser that only does PNG still yields a key the server can serve.
    installCanvas({ canEncode: (type) => type === "image/png" });
    const variants = await createProductImageVariants(photo());

    expect(variants.mimeType).toBe("image/png");
    expect(variants.extension).toBe("png");
  });
});

describe("EXIF orientation (portrait photos from a phone)", () => {
  /** A JPEG whose Exif block says "rotate 90° clockwise" — a normal portrait shot. */
  function portraitTaggedJpeg() {
    const tiff = new Uint8Array(8 + 2 + 12 + 4);
    const view = new DataView(tiff.buffer);
    tiff[0] = 0x4d;
    tiff[1] = 0x4d;
    view.setUint16(2, 42, false);
    view.setUint32(4, 8, false);
    view.setUint16(8, 1, false);
    view.setUint16(10, 0x0112, false);
    view.setUint16(12, 3, false);
    view.setUint32(14, 1, false);
    view.setUint16(18, 6, false);
    view.setUint32(22, 0, false);
    const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    return new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      ((payload.length + 2) >> 8) & 0xff,
      (payload.length + 2) & 0xff,
      ...payload,
      0xff,
      0xd9,
    ]);
  }

  it("bakes the rotation in, and scales the upright image", async () => {
    const { sizes, draws } = installCanvas({
      canEncode: (type) => type === "image/webp",
      // Stored landscape: the decoder did NOT apply the tag (WebKit's habit).
      width: 4032,
      height: 3024,
    });
    const file = new File([portraitTaggedJpeg()], "IMG_0001.JPG", { type: "image/jpeg" });
    await createProductImageVariants(file);

    // Every real draw is a quarter turn…
    const real = draws.filter((d) => Math.max(d.width, d.height) >= 300);
    expect(real.length).toBeGreaterThan(0);
    for (const draw of real) expect([90, 270]).toContain(draw.rotation);

    // …and the encoded output is portrait, sized 320 / 800 / 1400 *wide* from
    // the displayed image — the height follows the aspect ratio, so the 320w
    // thumb of a 3:4 portrait is 320×427. (The first entry is the 32px probe.)
    const outputs = sizes.filter((size) => Math.min(size.width, size.height) >= 100);
    expect(outputs.length).toBe(3);
    for (const size of outputs) expect(size.height).toBeGreaterThan(size.width);
    expect(outputs.map((size) => size.width).sort((a, b) => a - b)).toEqual([320, 800, 1400]);
    // A 3:4 portrait, upright: height is width × 4/3, never the stored landscape.
    expect(outputs.some((size) => size.width === 320 && size.height === 427)).toBe(true);
  });

  it("trusts the decoded dimensions when the decoder already rotated", async () => {
    // WebKit applies the tag while decoding: the bitmap is portrait already, so
    // rotating again would store the photo on its side.
    const { sizes, draws } = installCanvas({
      canEncode: (type) => type === "image/webp",
      width: 3024,
      height: 4032,
    });
    const file = new File([portraitTaggedJpeg()], "IMG_0001.JPG", { type: "image/jpeg" });
    await createProductImageVariants(file);

    const real = draws.filter((d) => Math.max(d.width, d.height) >= 300);
    expect(real.length).toBeGreaterThan(0);
    for (const draw of real) expect(draw.rotation).toBe(0);
    // Output is portrait either way — the difference is that it is not turned twice.
    for (const size of sizes.filter((s) => Math.min(s.width, s.height) >= 100)) {
      expect(size.height).toBeGreaterThan(size.width);
    }
  });

  it("does not rotate a photo with no orientation tag", async () => {
    const { draws } = installCanvas({
      canEncode: (type) => type === "image/webp",
      width: 4000,
      height: 3000,
    });
    await createProductImageVariants(photo());
    expect(draws.every((draw) => draw.rotation === 0)).toBe(true);
  });
});
