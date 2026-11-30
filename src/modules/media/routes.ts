import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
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
    await requireUserFromRequest(db, c.req.raw);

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

mediaRoutes.onError((err, c) => {
  if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
  console.error("Media API error:", err);
  return c.json(fail("INTERNAL", "Something went wrong."), 500);
});
