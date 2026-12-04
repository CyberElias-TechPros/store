# Milestone 2 — Merchant core: products + media

Status: **implemented and verified locally**. Plan reference: `docs/implementation-plan.md` §9 (M2).

## What shipped

**API (all under `/api/v1`, session-guarded, tenant-isolated)**

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/products` | Publish a product (name, priceMinor, categoryId, stockStatus, status, images[]) |
| `GET` | `/products/mine` | Vendor's catalogue with image base keys |
| `GET` | `/products/:id` | Single product (404 unless owned) |
| `PATCH` | `/products/:id` | Partial update incl. quick stock toggle, publish/unpublish, image diff |
| `POST` | `/products/:id/duplicate` | Copy a product (rows + images) as a **draft** |
| `POST` | `/media/product-images` | Multipart upload of 3 WebP variants → returns `baseKey` |
| `PATCH` | `/stores/:id` | Store settings: title, description, city, whatsappE164, logoKey |

Tenant isolation: every product route resolves `products → stores → merchants` through
`requireOwnedProduct`, which 404s (never 403s) so existence is not leaked. `PATCH /stores/:id`
exercises the same pattern via `requireOwnedStore`.

**Image model (plan D7).** One logical photo = three WebP objects sharing a base key:
`products/<uuid>-{thumb,medium,large}.webp`. `product_images.r2_key` stores the base key
`products/<uuid>`. The server only stores what the client sends — no server-side transcoding.

**Client pipeline** (`src/ui/image-pipeline.ts`): `createImageBitmap(file, {imageOrientation:
"from-image"})` → canvas → 320 / 800 / 1400 px, never upscaling (`pickTargetWidth`).
Medium and large walk a quality ladder (0.82 → 0.70 → 0.58 → 0.46) until they fit their byte
budget (medium 80 KB, large 400 KB).

**Orientation.** A phone stores a portrait photo as landscape pixels plus an EXIF
Orientation tag, and the canvas re-encode drops the tag — so the pipeline reads tag
0x0112 (`src/ui/exif-orientation.ts`), rotates the pixels upright once, and scales
from the *displayed* size (a 320w thumb of a 3:4 portrait is 320×427). It also
detects when the browser already applied the tag (WebKit does) and skips a second
rotation, which would store the photo on its side.

**WebP is preferred, not required (fixed after launch feedback).** `canvas.toBlob(type)`
returns PNG for any type the browser cannot encode instead of throwing, so asking for WebP
is a request, not a guarantee — Safari and every iOS browser answer with PNG. The pipeline
now probes the encoder once, falls back to JPEG where WebP is unavailable, and reports the
encoding it actually produced; the upload is named from that (`.webp`, `.jpg` or `.png`), and
`POST /api/v1/media/product-images` accepts all three. Previously every iPhone upload was
converted to PNG bytes under a `.webp` filename and then rejected with "must be WebP", and
`accept="image/webp"` on the picker hid the whole camera roll on iOS.

**Pages.** `dashboard.products.tsx` (section layout + `<Outlet/>`), `.​_index` (list with stock
switch, publish/unpublish, duplicate, edit), `.new` (the 30-second form), `.$id` (edit),
`dashboard.settings.tsx` (store profile + share link + client-rendered QR). The dashboard AppBar
now has Overview / Products / Settings, and the overview shows a real product count.

**Draft autosave.** The create form persists to `localStorage` (`store:draft:product`, debounced
500 ms) and restores after hydration; publishing clears it. The last-used category is remembered
(`store:lastCategory`) so repeat posts need one less tap.

## Verification

Gates: `typecheck` 0 errors · `eslint .` clean · `vitest` 11 files / **57 passed** · `vite build` ✓.

`scripts/smoke-m2.sh` — **57/57 checks pass** against the local dev server. Covers the full vendor
journey plus: variant upload/serve/content-type, missing-variant and auth rejection, slug
derivation, duplicate → `-2` suffix + draft status + copied price/category/images, stock toggle,
unpublish/republish, `hidden` status rejected (moderation-reserved), negative price rejected, empty
patch rejected, image diff (clear + re-add), emoji-only names slugifying to `product` /
`product-2`, cross-tenant 404s on GET/PATCH/duplicate and on the edit page, and SSR of every new
route.

`scripts/measure-publish.sh` — server round trips for the acceptance journey:

```
magic-link issued          :  31 ms
link verified → session    :  64 ms
categories + store created :  54 ms   (first run only)
photo: 3 variants uploaded :  41 ms   (468 KB total)
product published          :  25 ms
-------------------------------------------
TOTAL (repeat vendor, photo → published): 66–78 ms
TOTAL (cold, login → published)         : 254–278 ms
```

**Medium-variant budget (80 KB).** Measured with libwebp on 4000×3000 sources resized to 800 px —
the same encoder family Chrome's canvas uses:

| Source | q=0.82 | q=0.70 | q=0.58 | q=0.46 |
| --- | --- | --- | --- | --- |
| Typical detailed product photo | **20.3 KB** ✓ | 11.2 KB | 9.4 KB | 7.7 KB |
| Pathological noise-heavy frame | 116.1 KB ✗ | **66.6 KB** ✓ | 46.3 KB | 31.7 KB |

A normal photo clears the budget on the first attempt; a worst-case frame is rescued by exactly one
ladder step. Thumb 320 px lands at 2–4 KB.

## Still open (blocked on the user, not on code)

- **The `< 30 s` on a mid-range Android phone is not yet measured on real hardware.** The form now
  reports it: on publish it logs `[publish-timing] seconds <n> media ms <n>` and the toast shows
  "Published in X.Xs". Server time is ~70 ms, so the budget is dominated by typing and on-device
  WebP encoding — both need a real phone (or staging) to measure.
- **Gmail App Password** not provided → magic links still log to the console in dev; no real email.
- **Staging deploy** blocked on Cloudflare auth → D1/R2/Workers are still local-only.
- Removed product images leave their R2 objects behind (rows are deleted). Orphan cleanup is M5.
