import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { productReviews } from "~/lib/db/schema";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest, sessionTokenFromRequest } from "~/modules/auth/guards";
import { getUserForSession } from "~/modules/auth/session";
import { getPublishedProductBySlug } from "~/modules/storefront/service";
import {
  getReviewEligibility,
  listReviewsForStore,
  readEnquiryCookie,
  setReviewStatus,
  setVendorReply,
  submitReview,
  userOwnsStore,
} from "./service";

/**
 * Reviews API.
 *
 * Three audiences share one router because they share one table and one set of
 * rules:
 *
 *   - **Buyers** (unauthenticated is fine) submit by product *slug*, because the
 *     form lives on a public product page and has no product id to send.
 *   - **Vendors** moderate their own store's queue, authorised by the merchant
 *     ownership join — never by a store id in the URL alone.
 *   - **Admins** see every pending review, because a marketplace-wide queue is
 *     what catches a vendor who approves their own five-star reviews.
 *
 * The vendor route deliberately cannot set `status: published` on a review of a
 * store the caller does not own; `setReviewStatus` re-reads the product id and
 * the ownership check happens here before it is called.
 */
export const reviewRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  /**
   * Can this browser review this product?
   *
   * Read by the product page so it renders either the form or a plain "message
   * the seller first" line, without the buyer discovering the rule by failing.
   */
  .get("/products/:slug/eligibility", async (c) => {
    const db = getDb(c.env);
    const product = await getPublishedProductBySlug(db, c.req.param("slug"));
    if (!product) throw new ApiError(404, "PRODUCT_NOT_FOUND", "This product no longer exists.");

    const user = await getUserForSession(db, sessionTokenFromRequest(c.req.raw));
    const eligibility = await getReviewEligibility(db, product.id, {
      userId: user?.id ?? null,
      cookieProductIds: readEnquiryCookie(c.req.raw.headers.get("cookie")),
    });
    return c.json(ok(eligibility));
  })

  /** Submit a review. Pending until a human publishes it. */
  .post("/products/:slug/reviews", async (c) => {
    const db = getDb(c.env);
    const product = await getPublishedProductBySlug(db, c.req.param("slug"));
    if (!product) throw new ApiError(404, "PRODUCT_NOT_FOUND", "This product no longer exists.");

    // Optional auth: a signed-in buyer gets their review tied to their user id
    // (so it survives a cleared cookie jar), an anonymous one is tied to the
    // enquiry that got them here.
    const user = await getUserForSession(db, sessionTokenFromRequest(c.req.raw));
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) throw new ApiError(400, "VALIDATION_ERROR", "Send a JSON body.");

    const review = await submitReview(db, {
      productId: product.id,
      rating: body.rating,
      title: body.title,
      body: body.body,
      authorName: body.authorName,
      userId: user?.id ?? null,
      cookieProductIds: readEnquiryCookie(c.req.raw.headers.get("cookie")),
    });

    return c.json(
      ok({
        review,
        message:
          "Thank you — your review is waiting for approval. It will appear here once it has been checked.",
      }),
      201,
    );
  })

  /** A store's own review queue, for the dashboard. Pending first. */
  .get("/stores/:storeId/reviews", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    if (!(await userOwnsStore(db, c.req.param("storeId"), user.id))) {
      throw new ApiError(403, "NOT_STORE_OWNER", "That store is not yours.");
    }

    const status = c.req.query("status");
    const allowed = ["pending", "published", "rejected", "hidden", "all"] as const;
    const filter = (allowed as readonly string[]).includes(status ?? "")
      ? (status as (typeof allowed)[number])
      : "all";

    const reviews = await listReviewsForStore(db, c.req.param("storeId"), { status: filter });
    return c.json(ok({ reviews }));
  })

  /** Publish / reject / hide one review of a store the caller owns. */
  .patch("/reviews/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const reviewId = c.req.param("id");

    const rows = await db
      .select({ storeId: productReviews.storeId })
      .from(productReviews)
      .where(eq(productReviews.id, reviewId))
      .limit(1);
    const found = rows[0];
    if (!found) throw new ApiError(404, "REVIEW_NOT_FOUND", "That review no longer exists.");
    if (!(await userOwnsStore(db, found.storeId, user.id))) {
      throw new ApiError(403, "NOT_STORE_OWNER", "That store is not yours.");
    }

    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const status = body?.status;
    if (
      status !== "published" &&
      status !== "rejected" &&
      status !== "hidden" &&
      status !== "pending"
    ) {
      throw new ApiError(
        422,
        "INVALID_STATUS",
        "Status must be one of: pending, published, rejected, hidden.",
      );
    }
    // A vendor may hide a review but may not delete it. Hiding keeps the record
    // (and the buyer's words) available to a moderator; deleting is how a
    // marketplace loses the evidence in a dispute.
    const note = typeof body?.note === "string" ? body.note.slice(0, 500) : null;

    await setReviewStatus(db, reviewId, status, {
      moderatedByUserId: user.id,
      note,
    });
    return c.json(ok({ updated: true }));
  })

  /**
   * The vendor's public reply to a published review.
   *
   * `PUT` with `{ reply: "" }` clears it, so the editor has one control and no
   * separate delete verb to get wrong.
   */
  .put("/reviews/:id/reply", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);

    const rows = await db
      .select({ storeId: productReviews.storeId })
      .from(productReviews)
      .where(eq(productReviews.id, c.req.param("id")))
      .limit(1);
    const found = rows[0];
    if (!found) throw new ApiError(404, "REVIEW_NOT_FOUND", "That review no longer exists.");
    if (!(await userOwnsStore(db, found.storeId, user.id))) {
      throw new ApiError(403, "NOT_STORE_OWNER", "That store is not yours.");
    }

    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.reply !== "string") {
      throw new ApiError(422, "REPLY_REQUIRED", "Send the reply as text.");
    }

    const result = await setVendorReply(db, c.req.param("id"), found.storeId, body.reply);
    return c.json(ok(result));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    if (String(err).includes("UNIQUE constraint failed: product_reviews")) {
      return c.json(fail("ALREADY_REVIEWED", "You have already reviewed this product."), 409);
    }
    console.error("Reviews API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
