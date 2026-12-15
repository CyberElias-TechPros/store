import { Hono } from "hono";
import { inArray } from "drizzle-orm";
import { getDb } from "~/lib/db";
import { ok } from "~/lib/http";
import { productRatingSummary } from "~/lib/db/schema";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { listStoresForUser } from "~/modules/auth/session";
import { listProductsForUser, type ProductListItem } from "~/modules/products/service";
import { merchantReadiness, summarizeReadiness, type ReadinessReport } from "./merchant-readiness";

/**
 * The merchant-readiness report, for the Android app and any other client.
 *
 * Same function as `/dashboard/readiness` and the same publishing rules as the
 * product page, so a seller cannot be told "no brand" by the app while the web
 * publishes one. Read-only: the report never writes a delivery price, a return
 * window or a brand on the seller's behalf.
 */
export const merchantReadinessRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().get(
  "/readiness",
  async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const stores = await listStoresForUser(db, user.id);
    const products = await listProductsForUser(db, user.id);
    const storeById = new Map(stores.map((store) => [store.id, store]));

    const ids = products.map((product) => product.id);
    const ratings =
      ids.length > 0
        ? await db
            .select({
              productId: productRatingSummary.productId,
              count: productRatingSummary.ratingCount,
            })
            .from(productRatingSummary)
            .where(inArray(productRatingSummary.productId, ids))
        : [];
    const reviewCounts = new Map(ratings.map((row) => [row.productId, row.count]));

    // One report per listing, computed once and read twice. A listing owned by a
    // store the caller does not own is skipped by `listProductsForUser` already;
    // the map lookup is the belt, not the braces.
    const rows: Array<{ product: ProductListItem; report: ReadinessReport }> = [];
    for (const product of products) {
      const store = storeById.get(product.storeId);
      if (!store) continue;
      rows.push({
        product,
        report: merchantReadiness({
          kind: product.listingType,
          name: product.name,
          description: product.description,
          attributes: product.attributes,
          imageCount: product.images.length,
          store: {
            title: store.title,
            deliversTo: store.deliversTo,
            deliveryFeeMinor: store.deliveryFeeMinor,
            returnDays: store.returnDays,
          },
          reviewCount: reviewCounts.get(product.id) ?? 0,
        }),
      });
    }

    const published = rows.filter((row) => row.product.status === "published");
    return c.json(
      ok({
        summary: summarizeReadiness(published.map((row) => row.report)),
        publishedCount: published.length,
        listings: rows.map(({ product, report }) => ({
          id: product.id,
          name: product.name,
          slug: product.slug,
          status: product.status,
          score: report.score,
          issues: report.issues,
        })),
      }),
    );
  },
);
