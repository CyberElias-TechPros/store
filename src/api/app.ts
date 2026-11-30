import { Hono } from "hono";
import { fail } from "~/lib/http";
import { analyticsRoutes } from "~/modules/analytics/routes";
import { authRoutes } from "~/modules/auth/routes";
import { storeRoutes } from "~/modules/stores/routes";
import { categoryRoutes } from "~/modules/categories/routes";
import { mediaRoutes } from "~/modules/media/routes";
import { productRoutes } from "~/modules/products/routes";

/** REST API, versioned under /api/v1 (plan §7). */
export const api = new Hono<{ Bindings: CloudflareEnvironment }>()
  .route("/api/v1/auth", authRoutes)
  .route("/api/v1/stores", storeRoutes)
  .route("/api/v1/categories", categoryRoutes)
  .route("/api/v1/media", mediaRoutes)
  .route("/api/v1/products", productRoutes)
  .route("/api/v1/admin/analytics", analyticsRoutes);

api.notFound((c) => c.json(fail("NOT_FOUND", "Endpoint not found."), 404));
api.onError((err, c) => {
  console.error("Unhandled API error:", err);
  return c.json(fail("INTERNAL", "Something went wrong."), 500);
});
