/**
 * HEIC → pixels, in the browser, with libheif compiled to WebAssembly.
 *
 * Why this exists: an iPhone shoots HEIC, and no other browser can decode it.
 * WebKit can (Safari 17+), so most uploads never reach this file — the pipeline
 * decodes them directly. This is the last line, for the cases that do:
 *
 *   - an iPhone on iOS 16 or older, where WebKit's HEIC decoder does not exist;
 *   - a HEIC that reaches Chrome or Firefox on Android/desktop, which have no
 *     HEVC decoder at all;
 *   - a HEIC that arrives despite the picker having been asked for JPEG.
 *
 * It is **lazily loaded**: the 1.4 MB wasm and its ~90 KB glue are only fetched
 * the first time a HEIC actually needs decoding, so a vendor uploading a JPEG
 * never pays for it. The browser then caches it like any other asset.
 *
 * Licensing: libheif-js is LGPL-3.0. It is used as an unmodified npm dependency
 * (not vendored or patched), which is the usual arrangement for LGPL libraries
 * in a web app — see `docs/image-pipeline.md`.
 *
 * Browser-only. The pure decision helpers in `./heic-detect.ts` are unit-tested;
 * this module is the part that needs wasm.
 */

import type { Decoded } from "./image-pipeline";
import type { HeifDecoder } from "libheif-js/libheif-wasm/libheif-bundle.js";

/** How long we wait for the wasm to arrive before giving up on this attempt. */
const LOAD_TIMEOUT_MS = 20_000;

type HeifModule = { HeifDecoder: typeof HeifDecoder };

let modulePromise: Promise<HeifModule> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("HEIC decoder took too long to load")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Load the decoder, once. The dynamic import is what keeps the wasm out of the
 * main bundle; a failed load is not cached, so a flaky connection gets a retry
 * on the next photo rather than a permanently broken form.
 */
async function loadModule(): Promise<HeifModule> {
  if (!modulePromise) {
    // The bundle build, not `wasm.js`: `wasm.js` is Node-only (it reads the
    // `.wasm` off disk with `fs`), while the bundle carries the binary inline
    // and boots the same way in a browser and in a test.
    modulePromise = withTimeout(
      import("libheif-js/libheif-wasm/libheif-bundle.js").then(async (mod) => {
        const factory = (mod as unknown as { default?: unknown }).default ?? mod;
        // The emscripten factory is a *function* that boots the runtime and
        // returns the module (a thenable) — calling it is what initialises wasm.
        if (typeof factory !== "function") throw new Error("HEIC decoder failed to load");
        return (await (factory as () => unknown)()) as HeifModule;
      }),
      LOAD_TIMEOUT_MS,
    ).catch((error) => {
      // Do not cache a failure: a flaky connection should be able to retry.
      modulePromise = null;
      throw error;
    });
  }
  return modulePromise;
}

/** Decode a HEIC/HEIF file into RGBA pixels the canvas can draw. */
async function decodeHeicToBitmap(file: File): Promise<Decoded> {
  const { HeifDecoder } = await loadModule();
  const bytes = new Uint8Array(await file.arrayBuffer());

  const images = new HeifDecoder().decode(bytes);
  if (images.length === 0) throw new Error("Not a HEIC image we can decode");

  // The primary image, or the first one: a burst/Live Photo holds several and
  // the vendor means the one the phone shows.
  const primary = images.find((image) => image.is_primary_image?.() === true) ?? images[0];
  const width = primary.get_width();
  const height = primary.get_height();
  if (!width || !height) throw new Error("HEIC has no pixels");

  // libheif is told to apply the HEIF container's own rotation (`irot`/`imir`)
  // when it builds the display buffer, so the pixels arrive upright and the
  // EXIF path must not rotate them again.
  const rgba = new Uint8ClampedArray(width * height * 4);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("HEIC decode timed out")), LOAD_TIMEOUT_MS);
    try {
      primary.display({ data: rgba, width, height }, (result) => {
        clearTimeout(timer);
        if (!result) reject(new Error("HEIC decode failed"));
        else resolve();
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });

  // Draw the pixels onto a canvas once, so the result is the same kind of
  // source the other decode paths produce (and `ImageData` itself is not a
  // `CanvasImageSource`).
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  for (const image of images) image.free();

  return {
    source: canvas,
    width,
    height,
    // libheif applies the HEIF container's own rotation while building the
    // display buffer, so these pixels are already upright — the EXIF path must
    // not rotate them a second time.
    orientationBaked: true,
    close: () => {},
  };
}

/** Decode a HEIC file, or throw the reason it could not be decoded. */
export async function decodeHeic(file: File): Promise<Decoded> {
  return decodeHeicToBitmap(file);
}
