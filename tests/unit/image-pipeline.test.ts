/**
 * The exact regression vendors reported: on a browser that cannot encode WebP
 * (Safari, and every browser on iOS), `canvas.toBlob(..., "image/webp")` hands
 * back a PNG *without throwing* — so the old pipeline uploaded PNG bytes under a
 * `.webp` name and the server answered "must be WebP".
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProductImageVariants } from "~/ui/image-pipeline";

/** A canvas whose encoder behaves like the given browser family. */
function installCanvas(opts: { canEncode: (type: string) => boolean }) {
  const requested: string[] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: () => {} }),
    toBlob(callback: (blob: Blob | null) => void, type = "image/png") {
      requested.push(type);
      // Silent fallback, exactly as the spec requires: PNG when the type is
      // not supported. Nothing throws.
      const produced = opts.canEncode(type) ? type : "image/png";
      callback(new Blob([new Uint8Array(64)], { type: produced }));
    },
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("createImageBitmap", async () => ({
    width: 4000,
    height: 3000,
    close: () => {},
  }));
  return requested;
}

const photo = () => new File([new Uint8Array(8)], "IMG_0001.heic");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createProductImageVariants", () => {
  it("keeps WebP on a browser that encodes it", async () => {
    const requested = installCanvas({ canEncode: (type) => type === "image/webp" });
    const variants = await createProductImageVariants(photo());

    expect(variants.mimeType).toBe("image/webp");
    expect(variants.extension).toBe("webp");
    expect(requested.every((type) => type === "image/webp")).toBe(true);
  });

  it("falls back to JPEG and says so when the browser cannot encode WebP", async () => {
    // Safari/WebKit: WebP is refused, JPEG and PNG are fine.
    const requested = installCanvas({ canEncode: (type) => type !== "image/webp" });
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
