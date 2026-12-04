import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { checkLimit } from "~/modules/security/rate-limit";
import { uuidv7 } from "~/lib/domain/ids";
import { variantKey } from "~/modules/products/images";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB for M1 (logos); product pipeline arrives in M2
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  // Some browsers hand a picked file over with no type at all. The bytes are
  // still the image the picker selected, so take it and store it as JPEG —
  // rejecting the upload because the browser forgot to label it is exactly the
  // "nothing is wrong with my picture" failure vendors complained about.
  "": "jpg",
  "application/octet-stream": "jpg",
};

/** Formats a phone can attribute to a camera original but no browser can paint. */
const UNUSABLE_TYPES: Record<string, string> = {
  "image/heic": "HEIC",
  "image/heif": "HEIF",
};
const ALLOWED_SCOPES = new Set(["logos", "products"]);

/**
 * Same-origin upload endpoint (MVP approach for D7): the browser posts the
 * (already client-compressed) file here and the Worker writes it to R2 via
 * the binding. Move to presigned direct-to-R2 when S3 credentials exist.
 */
export const mediaRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().post(
  "/uploads",
  async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);

    // An upload is the most expensive authenticated action in the app: a write
    // to R2 plus three image encodes on the Worker's CPU budget.
    const uploadLimit = checkLimit("uploadPerUser", user.id);
    if (!uploadLimit.ok) {
      throw new ApiError(
        429,
        "RATE_LIMITED",
        `Too many uploads. Try again in ${uploadLimit.retryAfter}s.`,
      );
    }

    const form = await c.req.formData().catch(() => null);
    if (!form) throw new ApiError(400, "INVALID_FORM", "Expected multipart form data.");

    const file = form.get("file");
    const scope = String(form.get("scope") ?? "products");
    if (!(file instanceof File)) throw new ApiError(400, "FILE_REQUIRED", "Missing file.");
    if (!ALLOWED_SCOPES.has(scope)) {
      throw new ApiError(400, "INVALID_SCOPE", "Unknown upload scope.");
    }
    const type = file.type.toLowerCase();
    const ext = ALLOWED_TYPES[type];
    if (!ext) {
      const unusable = UNUSABLE_TYPES[type];
      throw new ApiError(
        415,
        "UNSUPPORTED_TYPE",
        unusable
          ? `iPhones save photos as ${unusable}. Pick the photo again and choose "Most Compatible", or switch High Efficiency off in your camera settings.`
          : "Use JPEG, PNG, WebP or AVIF images.",
      );
    }
    if (file.size > MAX_BYTES) {
      throw new ApiError(413, "FILE_TOO_LARGE", "Image must be 2 MB or smaller.");
    }

    const key = `${scope}/${uuidv7()}.${ext}`;
    await c.env.MEDIA.put(key, await file.arrayBuffer(), {
      // An empty type is a lie the storage layer should not repeat: fall back to
      // the type the extension implies so `/media/*` serves it correctly.
      httpMetadata: { contentType: file.type || `image/${ext === "jpg" ? "jpeg" : ext}` },
    });

    return c.json(ok({ key }), 201);
  },
);

/**
 * Upload the three size variants for one logical product image.
 * Client (src/ui/image-pipeline.ts) does the resizing/compression.
 * Returns the base key used in product_images.r2_key.
 *
 * WebP is what the pipeline prefers, but it is chosen by the device, not by us:
 * `canvas.toBlob("image/webp")` silently returns a PNG on browsers that cannot
 * encode WebP (Safari, and every browser on iOS), and the pipeline re-encodes
 * those as JPEG. Rejecting anything that is not WebP therefore rejected every
 * iPhone upload over a format the client had already handled — so this route
 * accepts the same web formats as the logo endpoint and stores the one the
 * bytes actually are. The extension in the object key follows the MIME type;
 * `products/images.ts` builds variant URLs from wherever `product_images`
 * points, so the serving route and the sitemaps keep working unchanged.
 */
const VARIANT_MAX_BYTES = 1_500_000;
const VARIANT_TYPES = ["image/webp", "image/jpeg", "image/png"] as const;

mediaRoutes.post("/product-images", async (c) => {
  const db = getDb(c.env);
  await requireUserFromRequest(db, c.req.raw);

  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(400, "INVALID_FORM", "Expected multipart form data.");

  // One extension for the whole set: R2 key stability matters more than saving
  // a byte on a name, and the three variants are written by one pipeline run.
  const files: Record<string, File> = {};
  let ext: string | null = null;
  for (const variant of ["thumb", "medium", "large"]) {
    const file = form.get(variant);
    if (!(file instanceof File)) {
      throw new ApiError(400, "FILE_REQUIRED", `Missing ${variant} variant.`);
    }
    const type = file.type.toLowerCase();
    const variantExt = ALLOWED_TYPES[type];
    if (!variantExt) {
      throw new ApiError(
        415,
        "UNSUPPORTED_TYPE",
        `Use JPEG, PNG or WebP images — the ${variant} variant arrived as ${file.type || "an unknown type"}.`,
      );
    }
    if (ext && ext !== variantExt) {
      throw new ApiError(400, "MIXED_TYPES", "All three variants must use the same image format.");
    }
    ext = variantExt;
    if (file.size > VARIANT_MAX_BYTES) {
      throw new ApiError(413, "FILE_TOO_LARGE", `${variant} variant is too large.`);
    }
    files[variant] = file;
  }

  if (!ext) throw new ApiError(400, "FILE_REQUIRED", "Missing image variants.");
  if (!VARIANT_TYPES.some((type) => ALLOWED_TYPES[type] === ext)) {
    // AVIF/whatever else the logo endpoint allows: valid there, not here — a
    // product grid in three sizes needs a format every phone can paint.
    throw new ApiError(415, "UNSUPPORTED_TYPE", "Product photos must be WebP, JPEG or PNG.");
  }

  // The base key carries the extension (`products/<uuid>.jpg`), and the three
  // objects are derived from it with the shared helper so that `variantUrl()`,
  // `/media/*`, the sitemaps and the account-deletion cleanup all agree on the
  // name — a mismatch here is a product photo that 404s.
  const baseKey = `products/${uuidv7()}.${ext}`;
  await Promise.all(
    (["thumb", "medium", "large"] as const).map((variant) =>
      c.env.MEDIA.put(variantKey(baseKey, variant), files[variant], {
        httpMetadata: { contentType: files[variant].type },
      }),
    ),
  );

  return c.json(ok({ baseKey }), 201);
});

mediaRoutes.onError((err, c) => {
  if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
  console.error("Media API error:", err);
  return c.json(fail("INTERNAL", "Something went wrong."), 500);
});
