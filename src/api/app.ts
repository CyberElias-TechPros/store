import { Hono } from "hono";
import { fail } from "~/lib/http";
import { announceRoutes } from "~/modules/enquiries/announce";
import { enquiryContactRoutes } from "~/modules/enquiries/contact";
import { viewRoutes } from "~/modules/storefront/view-routes";
import { analyticsRoutes } from "~/modules/analytics/routes";
import { authRoutes } from "~/modules/auth/routes";
import { storeRoutes } from "~/modules/stores/routes";
import { categoryRoutes } from "~/modules/categories/routes";
import { mediaRoutes } from "~/modules/media/routes";
import { opsRoutes } from "~/modules/ops/routes";
import { productRoutes, variantRoutes } from "~/modules/products/routes";
import { chatRoutes } from "~/modules/chat/routes";
import { mobileConfigRoutes } from "~/modules/config/routes";
import { mobileRoutes } from "~/modules/mobile/routes";
import { monetizationRoutes } from "~/modules/monetization/routes";
import { locationsRoutes } from "~/modules/locations/routes";
import { reviewRoutes } from "~/modules/reviews/routes";
import { notificationRoutes } from "~/modules/notifications/routes";
import { inboxRoutes } from "~/modules/inbox/routes";
import { recordRoutes } from "~/modules/records/routes";
import { requestRoutes } from "~/modules/requests/routes";
import { bookingRoutes } from "~/modules/bookings/routes";
import { trustRoutes } from "~/modules/trust/routes";
import { skillRoutes } from "~/modules/skills/routes";
import { merchantReadinessRoutes } from "~/modules/seo/merchant-routes";
import { accountRoutes } from "~/modules/account/routes";
import { catalogueSweepRoutes } from "~/modules/seo/sweep-routes";
import { searchAnalyticsRoutes } from "~/modules/analytics/search-routes";

/** REST API, versioned under /api/v1 (plan §7). */
export const api = new Hono<{ Bindings: CloudflareEnvironment }>()
  .route("/api/v1/auth", authRoutes)
  .route("/api/v1/stores", storeRoutes)
  .route("/api/v1/categories", categoryRoutes)
  .route("/api/v1/locations", locationsRoutes)
  .route("/api/v1/media", mediaRoutes)
  .route("/api/v1/products", productRoutes)
  // Behind the `platform_chat` flag: every route 404s while it is off, so an
  // operator flipping the switch takes the feature away everywhere at once.
  .route("/api/v1/chat", chatRoutes)
  // `/:id/variants` is additive on the same prefix; Hono tries `productRoutes`
  // first and falls through, so an existing `/api/v1/products/:id` keeps working.
  .route("/api/v1/products", variantRoutes)
  .route("/api/v1", viewRoutes)
  .route("/api/v1", announceRoutes)
  .route("/api/v1", enquiryContactRoutes)
  .route("/api/v1", reviewRoutes)
  // Expansion spine: notifications and saved items, the seller inbox, receipts,
  // the request board, service bookings and the Trust Passport.
  .route("/api/v1", notificationRoutes)
  .route("/api/v1", inboxRoutes)
  .route("/api/v1", recordRoutes)
  .route("/api/v1", requestRoutes)
  .route("/api/v1", bookingRoutes)
  .route("/api/v1", trustRoutes)
  // JSON for the native Android app (android/). Public reads + bearer sessions.
  .route("/api/v1/mobile", mobileRoutes)
  .route("/api/v1/mobile/config", mobileConfigRoutes)
  // Sellers' search-listing health (the Rich Results warnings as tasks) and the
  // AI feature register: every skill pack, its fences and its citations.
  .route("/api/v1/merchant", merchantReadinessRoutes)
  // The buyer's own data right, and the operator's catalogue sweep (propose only).
  .route("/api/v1/account", accountRoutes)
  .route("/api/v1/admin", catalogueSweepRoutes)
  .route("/api/v1/admin", searchAnalyticsRoutes)
  .route("/api/v1/skills", skillRoutes)
  .route("/api/v1/monetization", monetizationRoutes)
  .route("/api/v1/admin/analytics", analyticsRoutes)
  // `/api/v1/admin/health`: the private half of `/healthz` (see ops/routes.ts).
  .route("/api/v1/admin", opsRoutes);

api.notFound((c) => c.json(fail("NOT_FOUND", "Endpoint not found."), 404));
api.onError((err, c) => {
  console.error("Unhandled API error:", err);
  return c.json(fail("INTERNAL", "Something went wrong."), 500);
});
