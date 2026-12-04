# Product images — how a phone photo becomes three sizes

One reference for the whole path, because every bug in it has looked like
"the upload doesn't work" from the vendor's side.

## The flow

```
camera / library
   │  (iOS may transcode to JPEG — see "the picker")
   ▼
decode ─────────► 1. createImageBitmap
   │              2. <img> element
   │              3. bundled wasm HEIC decoder   ← only if 1 and 2 fail
   ▼
orientation ────► EXIF 0x0112 read from the bytes, applied once
   ▼
encode ─────────► 320 / 800 / 1400 px wide, WebP where the browser can,
   │              JPEG where it cannot (WebKit), 80 KB budget on medium
   ▼
POST /api/v1/media/product-images   (three parts, named after the real format)
   ▼
R2: products/<uuid>.{webp,jpg,png}  ← the extension rides on the base key
   ▼
/media/<key>-{thumb,medium,large}.<ext>   → storefront, sitemaps, mobile API
```

## Why each step exists

**WebP is requested, not guaranteed.** `canvas.toBlob(…, "image/webp")` silently
returns PNG when the browser cannot encode WebP (the HTML spec mandates the
fallback). WebKit cannot encode WebP at all, so every iPhone upload lands as
JPEG. The pipeline probes the encoder once and names the upload after what it
actually got; the server accepts JPEG, PNG and WebP and stores the extension the
bytes really are. This is what the original "must be WebP" reports were.

**Orientation is baked in.** A portrait photo is landscape pixels plus an EXIF
tag, and re-encoding drops the tag. The tag is read before decoding
(`src/ui/exif-orientation.ts`) and applied once; when the decoder already rotated
the pixels (the decoded dimensions show it), the rotation is skipped.

**HEIC images may be decoded by us.** iOS 16 cannot decode HEIC in any browser,
and Chromium/Firefox never can. A 1.4 MB wasm build of libheif
(`src/ui/heic-decoder.ts`) is loaded **only** when the first two decode attempts
fail on a file whose signature says HEVC, so JPEG uploads never pay for it. It is
a separate, lazily-imported chunk in the client build.

## The picker (`src/ui/components/accept.ts`)

`accept` is not just a filter on iOS — it is the switch that decides whether the
phone converts a photo before handing it over:

- **Named image types** → iOS transcodes a HEIC library pick to JPEG natively.
  This is the fast, universally readable path, and it is what we want.
- **Bare `image/*`** → the unrestricted case: the original HEIC is handed over.
- **`image/heic` listed** → transcoding is switched off for *every* pick, including
  JPEGs and PNGs. Never do this.

Camera capture always arrives as `image.jpg`; "Take Photo" is unaffected.

## HEIC decoder licence (LGPL-3.0)

`libheif-js` is **LGPL-3.0**. It is used as an unmodified npm dependency — not
patched, not vendored into our source — and it is served as a separate file that
the app fetches at runtime (a lazily imported chunk), which is what the licence
requires to let a user replace the library version. Consequences:

- Do not fork or inline `libheif-js` source into `src/`.
- Do not add it to a bundle that would make it inseparable from our code.
- Keep `node_modules/libheif-js/LICENSE` reachable in distribution builds (it is
  included in the npm package and the deployed bundle).

The rest of libheif's transitive licence obligations are satisfied by attribution:
it is a direct, unmodified dependency recorded in `package.json` and the lockfile.

## Measuring a regression

- "Must be WebP" → the client sent a type the server would not take. Check which
  extension the pipeline reports for that browser.
- Portrait photos sideways → EXIF read failed, or the rotation was applied twice.
  The unit tests in `tests/unit/orientation.test.ts` cover both directions.
- A HEIC that still fails → the wasm chunk did not load (check the network tab
  for `libheif-bundle-*.js`) or the CSP lost `'wasm-unsafe-eval'`.
