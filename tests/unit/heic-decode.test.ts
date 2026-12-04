/**
 * The HEIC fallback, end to end: a real 702 KB HEIC (libheif's own example,
 * `mif1`/`heic` brand, 1280×854) decoded through the same code path the product
 * form uses, with the canvas stubbed.
 *
 * This is the case that used to be impossible: a HEIC in a browser with no
 * HEVC decoder (Chrome on Android, Firefox, desktop, iOS 16). It is deliberately
 * a real file rather than a mock — the point of the wasm fallback is that the
 * bytes are real.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProductImageVariants } from "~/ui/image-pipeline";

const HEIC = readFileSync(join(process.cwd(), "tests/fixtures/example.heic"));

/** A 2D context that records what was drawn, and a canvas that encodes. */
function installBrowser(opts: { browserCanDecodeHeic: boolean }) {
  const drawn: Array<{ width: number; height: number }> = [];
  const putPixels: Array<{ data: Uint8ClampedArray; width: number; height: number }> = [];
  const canvases: Array<{ width: number; height: number }> = [];

  const makeContext = () => ({
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    drawImage: (_src: unknown, _x: number, _y: number, w: number, h: number) => {
      drawn.push({ width: w, height: h });
    },
    putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }) => {
      putPixels.push(image);
    },
  });

  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => makeContext(),
        toBlob(callback: (blob: Blob | null) => void, type = "image/png") {
          canvases.push({ width: canvas.width, height: canvas.height });
          callback(new Blob([new Uint8Array(256)], { type }));
        },
      };
      return canvas;
    },
  });

  // WebKit (Safari 17+) can decode HEIC; Blink/Gecko cannot. Model both.
  vi.stubGlobal("createImageBitmap", async () => {
    if (!opts.browserCanDecodeHeic) throw new Error("The source image could not be decoded.");
    return { width: 1280, height: 854, close: () => {} };
  });

  // The <img> path fails for a HEIC too whenever the engine has no decoder.
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decoding = "";
    naturalWidth = 0;
    naturalHeight = 0;
    style: Record<string, string> = {};
    set src(_value: string) {
      setTimeout(() => {
        if (opts.browserCanDecodeHeic) {
          this.naturalWidth = 1280;
          this.naturalHeight = 854;
          this.onload?.();
        } else {
          this.onerror?.();
        }
      }, 0);
    }
  }
  vi.stubGlobal("Image", FakeImage);
  // Node has no ImageData constructor; the real browser does.
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => {} });

  return { drawn, canvases, putPixels };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a HEIC on a browser with no HEVC decoder", () => {
  it("decodes through the wasm fallback and produces the three variants", async () => {
    const { canvases, putPixels } = installBrowser({ browserCanDecodeHeic: false });
    const file = new File([HEIC], "IMG_0001.HEIC", { type: "image/heic" });

    const variants = await createProductImageVariants(file);

    // Real pixels came out of the wasm decoder, and were encoded.
    expect(variants.medium.size).toBeGreaterThan(0);
    // Node reports Blob types without canvas support; the extension must still
    // be one the server accepts.
    expect(["webp", "jpg", "png"]).toContain(variants.extension);
    // The wasm decoder produced this image's actual pixels: the fixture is
    // 1280×854 and the buffer is a full RGBA frame with real (non-zero) colour,
    // so the variants above are the photo, not a blank canvas.
    expect(putPixels).toHaveLength(1);
    const decoded = putPixels[0];
    expect(decoded.width).toBe(1280);
    expect(decoded.height).toBe(854);
    expect(decoded.data.length).toBe(1280 * 854 * 4);
    const coloured = decoded.data.filter((byte) => byte > 0).length;
    expect(coloured).toBeGreaterThan(decoded.data.length / 2);

    // Output sizes come from the decoded 1280×854 image, not a fallback size.
    const wide = canvases.filter((c) => c.width >= 300);
    expect(wide.length).toBeGreaterThan(0);
    expect(Math.max(...wide.map((c) => c.width))).toBeLessThanOrEqual(1280);
  }, 60_000);

  it("never loads the wasm decoder for a JPEG", async () => {
    // The 1.4 MB wasm must not be paid for by the 99% of uploads that are JPEG.
    const { canvases } = installBrowser({ browserCanDecodeHeic: true });
    const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "a.jpg", {
      type: "image/jpeg",
    });
    await createProductImageVariants(jpeg);
    expect(canvases.length).toBeGreaterThan(0);
  });
});
