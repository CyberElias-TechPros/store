import { appealInputSchema, createAppeal, latestAppealStatus } from "~/modules/moderation/appeals";
import { Hono } from "hono";
import { BRAND_DOMAIN } from "~/lib/brand";
import { suggestListingCopy, type ListingAiEnv } from "~/modules/seo/listing-ai.server";
import { getPublishedProductBySlug } from "~/modules/storefront/service";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { parseBulkFile, bulkTemplate } from "./bulk";
import { bulkEditProducts, isBulkAction } from "./bulk-edit";
import { readFlag } from "~/modules/platform/flags";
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

  /**
   * Multi-select publish, pause and price edit
   * (docs/jiji-feature-gap-analysis.md #12).
   *
   * The import gets a catalogue in; this gets it managed. Every selected id is
   * validated and ownership-checked individually, and failures are reported per
   * row so one moderation-hidden listing does not stop twenty-nine legitimate
   * ones.
   */
  .post("/bulk-edit", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    if (!(await readFlag(db, "bulk_listing_tools"))) {
      throw new ApiError(404, "NOT_FOUND", "That feature is not enabled.");
    }
    const body = (await c.req.json().catch(() => null)) as {
      action?: unknown;
      productIds?: unknown;
      pricePercent?: unknown;
    } | null;
    const action = String(body?.action ?? "");
    if (!isBulkAction(action)) throw new ApiError(400, "VALIDATION_ERROR", "Unknown action.");
    const rawIds = Array.isArray(body?.productIds) ? body.productIds : [];
    const productIds = rawIds.filter((id): id is string => typeof id === "string").slice(0, 200);
    if (productIds.length === 0) {
      throw new ApiError(400, "VALIDATION_ERROR", "Select at least one listing.");
    }
    const outcome = await bulkEditProducts(db, user.id, {
      action,
      productIds,
      pricePercent: typeof body?.pricePercent === "number" ? body.pricePercent : undefined,
    });
    return c.json(ok(outcome));
  })

  /**
   * Bulk import (docs/jiji-feature-gap-analysis.md §2.2 #17).
   *
   * Accepts the raw CSV body rather than JSON: the file arrives from a file
   * input, and asking a vendor to base64 it into JSON is asking them to do the
   * work the import was meant to save.
   *
   * Rows that fail are reported per row and the rest still import. A vendor
   * with 300 rows must not lose the whole file to one typo.
   */
  .post("/import", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = await c.req.text();
    if (body.length > 1_000_000)
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", "That file is too large.");
    const parsed = parseBulkFile(body);
    if (parsed.fileErrors.length > 0) {
      return c.json(fail("VALIDATION_ERROR", parsed.fileErrors.join(" ")), 400);
    }

    const valid = parsed.rows.filter((row) => row.errors.length === 0);
    const created: { row: number; slug: string }[] = [];
    const failures = parsed.rows
      .filter((row) => row.errors.length > 0)
      .map((row) => ({ row: row.row, errors: row.errors.map((error) => error.message) }));

    for (const row of valid) {
      // One validator governs both paths. The bulk row is shaped into the
      // create schema and run through it, so a field the schema rejects cannot
      // reach the service through the import and nowhere else — the import is
      // not a second, looser door into the same table.
      const parsedRow = createProductSchema.safeParse({
        listingType: "product",
        name: row.name,
        description: row.description ?? undefined,
        priceMinor: row.priceMinor ?? undefined,
        categoryId: row.categorySlug ?? undefined,
        stockQuantity: row.stockQuantity ?? undefined,
        condition: row.condition ?? undefined,
      });
      if (!parsedRow.success) {
        failures.push({
          row: row.row,
          errors: parsedRow.error.issues.map(
            (issue) => `${issue.path.join(".")}: ${issue.message}`,
          ),
        });
        continue;
      }
      try {
        const product = await createProduct(db, user.id, parsedRow.data);
        created.push({ row: row.row, slug: product.slug });
      } catch (error) {
        // A duplicate name, an unpublished category and a moderation block all
        // fail one row. Recording it per row is the whole point: the vendor
        // fixes the two bad rows instead of re-uploading 300 good ones.
        failures.push({
          row: row.row,
          errors: [error instanceof Error ? error.message : "That listing could not be created."],
        });
      }
    }
    return c.json(ok({ created, failures, total: parsed.rows.length }), 201);
  })

  /** The template a vendor fills in, so the columns are never a guess. */
  .get(
    "/import/template.csv",
    () =>
      new Response(bulkTemplate(), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="bizz-listings-template.csv"',
          "Cache-Control": "no-store",
        },
      }),
  )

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
    const owned = await requireOwnedProduct(db, user.id, product.id);
    const appealStatus = await latestAppealStatus(db, owned.storeId, "product", product.id);
    return c.json(ok({ product, appealStatus }));
  })

  .post("/:id/appeal", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const target = await requireOwnedProduct(db, user.id, c.req.param("id"));
    const parsed = appealInputSchema.safeParse(await c.req.json().catch(() => null));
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
    // The version the draft describes. A client applying it sends this back as
    // `expectedUpdatedAt`; a mismatch is refused rather than reverting an edit
    // made on another device (`modules/seo/draft-guard.ts`).
    return c.json(ok({ draft, generatedFor: { updatedAt: product.updatedAt } }));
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
    await patchProduct(db, user.id, c.req.param("id"), parsed.data, c.env);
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
