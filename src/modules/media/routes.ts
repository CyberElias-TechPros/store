import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { checkLimit } from "~/modules/security/rate-limit";
import { uuidv7 } from "~/lib/domain/ids";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB for M1 (logos); product pipeline arrives in M2
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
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
    const ext = ALLOWED_TYPES[file.type];
    if (!ext) {
      throw new ApiError(415, "UNSUPPORTED_TYPE", "Use JPEG, PNG, WebP or AVIF images.");
    }
    if (file.size > MAX_BYTES) {
      throw new ApiError(413, "FILE_TOO_LARGE", "Image must be 2 MB or smaller.");
    }

    const key = `${scope}/${uuidv7()}.${ext}`;
    await c.env.MEDIA.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type },
    });

    return c.json(ok({ key }), 201);
  },
);

/**
 * Upload the three WebP size variants for one logical product image.
 * Client (src/ui/image-pipeline.ts) does the resizing/compression.
 * Returns the base key used in product_images.r2_key.
 */
mediaRoutes.post("/product-images", async (c) => {
  const db = getDb(c.env);
  await requireUserFromRequest(db, c.req.raw);

  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(400, "INVALID_FORM", "Expected multipart form data.");

  const files: Record<string, File> = {};
  for (const variant of ["thumb", "medium", "large"]) {
    const file = form.get(variant);
    if (!(file instanceof File)) {
      throw new ApiError(400, "FILE_REQUIRED", `Missing ${variant} variant.`);
    }
    if (file.type !== "image/webp") {
      throw new ApiError(415, "UNSUPPORTED_TYPE", `${variant} must be WebP.`);
    }
    if (file.size > 1_500_000) {
      throw new ApiError(413, "FILE_TOO_LARGE", `${variant} variant is too large.`);
    }
    files[variant] = file;
  }

  const baseKey = `products/${uuidv7()}`;
  await Promise.all(
    (["thumb", "medium", "large"] as const).map((variant) =>
      c.env.MEDIA.put(`${baseKey}-${variant}.webp`, files[variant], {
        httpMetadata: { contentType: "image/webp" },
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
