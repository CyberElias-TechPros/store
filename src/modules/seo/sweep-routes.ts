import { Hono } from "hono";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { productImages, products } from "~/lib/db/schema";
import { requireAdmin, requireUserFromRequest } from "~/modules/auth/guards";
import { parseAttributes, toListingKind } from "~/modules/listings/kinds";
import { sweepCatalogue, sweepHeadline, type SweepRow } from "./catalogue-sweep";

/**
 * `GET /api/v1/admin/catalogue-sweep` — the weekly hygiene batch, admin only.
 *
 * Read-only by design: the response is a proposal list with evidence per row.
 * Nothing here rewrites a title, moves a category or merges a duplicate; those
 * are decisions a person makes and the docs describe why
 * (`src/modules/seo/catalogue-sweep.ts`).
 */
export const catalogueSweepRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/catalogue-sweep", async (c) => {
    const db = getDb(c.env);
    const admin = requireAdmin(await requireUserFromRequest(db, c.req.raw));

    const rows = await db
      .select({
        id: products.id,
        slug: products.slug,
        name: products.name,
        storeId: products.storeId,
        listingType: products.listingType,
        description: products.description,
        categoryId: products.categoryId,
        attributesJson: products.attributesJson,
        status: products.status,
        image: productImages.r2Key,
      })
      .from(products)
      .leftJoin(
        productImages,
        and(eq(productImages.productId, products.id), eq(productImages.sortOrder, 0)),
      )
      .orderBy(desc(products.updatedAt))
      .limit(500);

    const sweepRows: SweepRow[] = rows.map((row) => {
      const listingType = toListingKind(row.listingType);
      return {
        id: row.id,
        slug: row.slug,
        name: row.name,
        storeId: row.storeId,
        listingType,
        description: row.description,
        categoryId: row.categoryId,
        attributes: parseAttributes(listingType, row.attributesJson),
        image: row.image ?? null,
      };
    });

    const report = sweepCatalogue(sweepRows);
    return c.json(
      ok({
        requestedBy: admin.id,
        scanned: sweepRows.length,
        headline: sweepHeadline(report),
        ...report,
      }),
    );
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Catalogue sweep error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
