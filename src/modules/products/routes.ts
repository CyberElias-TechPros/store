import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { createProductSchema, patchProductSchema } from "./schema";
import {
  createProduct,
  duplicateProduct,
  getProductForUser,
  listProductsForUser,
  patchProduct,
} from "./service";

export const productRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/mine", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const items = await listProductsForUser(db, user.id);
    return c.json(ok({ products: items }));
  })

  .post("/", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const parsed = createProductSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid product data.",
      );
    }
    const product = await createProduct(db, user.id, parsed.data);
    return c.json(ok({ product }), 201);
  })

  .get("/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const product = await getProductForUser(db, user.id, c.req.param("id"));
    return c.json(ok({ product }));
  })

  .patch("/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const parsed = patchProductSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid product data.",
      );
    }
    if (Object.keys(parsed.data).length === 0) {
      throw new ApiError(400, "EMPTY_PATCH", "Nothing to update.");
    }
    await patchProduct(db, user.id, c.req.param("id"), parsed.data);
    return c.json(ok({ updated: true }));
  })

  .post("/:id/duplicate", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const product = await duplicateProduct(db, user.id, c.req.param("id"));
    return c.json(ok({ product }), 201);
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Products API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
