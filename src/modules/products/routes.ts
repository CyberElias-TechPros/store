import { z } from "zod";
import { createAppeal, latestAppealStatus } from "~/modules/moderation/appeals";
import { Hono } from "hono";
import { BRAND_DOMAIN } from "~/lib/brand";
import { suggestListingCopy, type ListingAiEnv } from "~/modules/seo/listing-ai.server";
import { getPublishedProductBySlug } from "~/modules/storefront/service";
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
  requireOwnedProduct,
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
    const key = c.req.header("Idempotency-Key");
    if (key !== undefined && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) {
      throw new ApiError(400, "INVALID_IDEMPOTENCY_KEY", "Invalid listing request ID.");
    }
    const product = await createProduct(db, user.id, parsed.data, key?.toLowerCase());
    return c.json(ok({ product }), 201);
  })

  .get("/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const product = await getProductForUser(db, user.id, c.req.param("id"));
    const owned = await requireOwnedProduct(db, user.id, product.id);
    const appealStatus = await latestAppealStatus(db, owned.storeId, "product", product.id);
    return c.json(ok({ product, appealStatus }));
  })

  .post("/:id/appeal", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const target = await requireOwnedProduct(db, user.id, c.req.param("id"));
    const parsed = z
      .object({ message: z.string().trim().min(20).max(2000) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Explain the appeal in 20–2,000 characters.");
    const appeal = await createAppeal(db, {
      storeId: target.storeId,
      targetType: "product",
      targetId: target.id,
      message: parsed.data.message,
    });
    return c.json(ok({ appeal }), 201);
  })

  .post("/:id/seo-draft", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const product = await getProductForUser(db, user.id, c.req.param("id"));
    const input = await c.req
      .json<{ includePhotos?: boolean; includeVisualSearch?: boolean }>()
      .catch(() => null);
    const env = c.env as CloudflareEnvironment & ListingAiEnv;
    const publicProduct =
      env.LISTING_AI_KEYLESS_KILO === "true" &&
      !env.LISTING_AI_KEY &&
      input?.includePhotos !== true &&
      product.status === "published"
        ? await getPublishedProductBySlug(db, product.slug)
        : null;
    const draft = await suggestListingCopy(env, user.id, product, {
      publicEvidence: publicProduct ?? undefined,
      includePhotos: input?.includePhotos === true,
      includeVisualSearch: input?.includeVisualSearch === true,
      mediaOrigin: `https://${BRAND_DOMAIN}`,
    });
    return c.json(ok({ draft }));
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

// ── Variations ───────────────────────────────────────────────────────────────
//
// Mounted under the product router because a variation has no meaning without
// its product, and because every route here needs the same ownership check the
// product routes already do. `PUT` rather than `POST/PATCH/DELETE` per row: the
// vendor's editor submits the whole set, and replacing a small ordered list
// wholesale is the only way to keep `sort_order` unambiguous when rows are
// reordered, added and removed in one save.

import { productVariants } from "~/lib/db/schema";
import { eq } from "drizzle-orm";
import { validateVariants, serializeOptions } from "./variants";
import { uuidv7 } from "~/lib/domain/ids";

export const variantRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .put("/:id/variants", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    // Ownership is proven by loading the product as this user; a variation is
    // only ever written underneath a product the caller can already see.
    const product = await getProductForUser(db, user.id, c.req.param("id"));

    const body = (await c.req.json().catch(() => null)) as { variants?: unknown } | null;
    const parsed = validateVariants(body?.variants);
    if (!parsed.ok) {
      const first = parsed.errors[0];
      throw new ApiError(
        422,
        "INVALID_VARIANTS",
        first?.message ?? "Those variations are not valid.",
      );
    }

    // Replace-then-insert atomically. `db.transaction()` is *not* the tool here:
    // D1 refuses `BEGIN TRANSACTION` (the runtime routes it to Durable Object
    // storage), which is why every multi-write in this codebase goes through
    // `db.batch()`. A batch is all-or-nothing, so a failed insert cannot leave
    // the product advertising combinations that were just deleted.
    const statements = [
      db.delete(productVariants).where(eq(productVariants.productId, product.id)),
      ...(parsed.variants.length > 0
        ? [
            db.insert(productVariants).values(
              parsed.variants.map((variant) => ({
                id: uuidv7(),
                productId: product.id,
                sku: variant.sku,
                optionsJson: serializeOptions(variant.options),
                priceMinor: variant.priceMinor,
                stockStatus: variant.stockStatus,
                imageId: variant.imageId,
                sortOrder: variant.sortOrder,
              })),
            ),
          ]
        : []),
    ];
    await db.batch(statements as unknown as Parameters<typeof db.batch>[0]);

    return c.json(ok({ count: parsed.variants.length }));
  })

  .get("/:id/variants", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const product = await getProductForUser(db, user.id, c.req.param("id"));
    const rows = await db
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, product.id))
      .orderBy(productVariants.sortOrder);
    return c.json(
      ok({
        variants: rows.map((row) => ({
          id: row.id,
          sku: row.sku,
          options: JSON.parse(row.optionsJson) as unknown,
          priceMinor: row.priceMinor,
          stockStatus: row.stockStatus,
          imageId: row.imageId,
          sortOrder: row.sortOrder,
        })),
      }),
    );
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    // The unique SKU index is the last line of defence behind validation; if it
    // fires it means two saves raced, which the vendor should simply retry.
    if (String(err).includes("UNIQUE constraint failed: product_variants")) {
      return c.json(
        fail("DUPLICATE_SKU", "Two variations use the same SKU. Change one and save again."),
        409,
      );
    }
    console.error("Variants API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
