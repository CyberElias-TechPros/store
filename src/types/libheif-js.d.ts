/**
 * Minimal typings for `libheif-js` (which ships none usable from ESM).
 *
 * Only the surface this app calls is declared — the package exports a very
 * large emscripten build, and pretending to type all of it would be worse than
 * declaring the four methods we use.
 */
declare module "libheif-js/libheif-wasm/libheif-bundle.js" {
  export interface HeifImage {
    get_width(): number;
    get_height(): number;
    has_alpha_channel(): boolean;
    /** Optional: present in some builds of the library, absent in others. */
    is_primary_image?(): boolean;
    free(): void;
    display(
      target: { data: Uint8ClampedArray; width: number; height: number },
      callback: (result: unknown) => void,
    ): void;
  }

  export class HeifDecoder {
    decode(bytes: Uint8Array): HeifImage[];
  }

  const factory: unknown;
  export default factory;
}
