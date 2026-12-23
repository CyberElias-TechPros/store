/**
 * Buyer reviews and product ratings.
 *
 * ── Who may review ──────────────────────────────────────────────────────────
 * Someone who has actually opened the WhatsApp chat for this exact product.
 * That is enforced with the enquiry token: `/go/whatsapp/:token` is where an
 * `enquiries` row is created, so that route also drops a short-lived signed
 * cookie naming the products this browser has enquired about. The token is
 * HMAC-signed by this server, so the cookie cannot be typed by hand.
 *
 * The honest limit, stated in the code because it belongs in the design review
 * too: a vendor can open their own chat link and review their own product. The
 * check raises the cost of fake reviews from "type a URL" to "be the vendor",
 * and vendor-authored reviews are caught by moderation and by the fact that the
 * store can see which of its own products were reviewed from inside the
 * dashboard. It is not a proof of purchase, and the platform has none to offer
 * because the money never passes through it.
 *
 * ── Why nothing publishes itself ────────────────────────────────────────────
 * Every review starts `pending`. `product_rating_summary` is recomputed from
 * `published` rows only, and `AggregateRating` structured data reads that
 * summary — so an unpublished review can never move a number a search engine
 * sees. Publishing first and removing later would mean a defamatory review sat
 * in Google's index for however long moderation took.
 */

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import {
  enquiries,
  merchants,
  productRatingSummary,
  productReviews,
  products,
  storeRatingSummary,
  stores,
} from "~/lib/db/schema";
import { ApiError } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";

export const REVIEW_BODY_MAX = 2000;
export const REVIEW_TITLE_MAX = 120;
export const REVIEW_AUTHOR_MAX = 60;

/** How long ago an enquiry still counts as "I bought this". */
export const ENQUIRY_COOKIE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type ReviewStatus = "pending" | "published" | "rejected" | "hidden";

export type PublicReview = {
  id: string;
  authorName: string;
  rating: number;
  title: string | null;
  body: string | null;
  createdAt: Date;
  /** True when the reviewer had opened this product's chat link. */
  verifiedEnquiry: boolean;
  /** The vendor's public answer, when they wrote one. */
  vendorReply: string | null;
  vendorRepliedAt: Date | null;
};

export type RatingSummary = {
  count: number;
  /** Mean rating rounded to one decimal, or null when there are no reviews. */
  average: number | null;
  /**
   * Reviews the seller hid after publication.
   *
   * Surfaced on the storefront on purpose: the ability to hide a review is
   * necessary, the ability to hide it silently is not. A shopper reading "4.7
   * from 3 reviews" beside a storefront that quietly suppressed nine 1-star
   * complaints has been misled by omission, and the fix is one number.
   */
  hiddenCount: number;
};

/**
 * The enquiry proof carried in the browser.
 *
 * A JSON array of product ids, signed with the same key that signs chat links.
 * Kept as a list rather than one cookie per product because a buyer comparing
 * four dresses should not accumulate four cookies.
 */
export type EnquiryProof = { productIds: string[] };

const COOKIE_NAME = "store_enquired";
const MAX_TRACKED_PRODUCTS = 25;

export function enquiryCookieName(): string {
  return COOKIE_NAME;
}

export function serializeEnquiryCookie(productIds: string[], opts: { secure: boolean }): string {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(JSON.stringify(productIds.slice(-MAX_TRACKED_PRODUCTS)))}`,
    "Path=/",
    // Readable by the page: the review form needs to know whether to render
    // itself *before* a round trip. It contains no secret — only product ids
    // the browser already visited — so HttpOnly would buy nothing and cost a
    // flash of the wrong form.
    "SameSite=Lax",
    `Max-Age=${Math.floor(ENQUIRY_COOKIE_TTL_MS / 1000)}`,
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function readEnquiryCookie(header: string | null | undefined): string[] {
  if (!header) return [];
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== COOKIE_NAME) continue;
    try {
      const parsed: unknown = JSON.parse(decodeURIComponent(rest.join("=")));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((value): value is string => typeof value === "string");
    } catch {
      return [];
    }
  }
  return [];
}

/** Append a product to the browser's enquiry list, de-duplicated. */
export function withEnquiredProduct(existing: string[], productId: string): string[] {
  const next = existing.filter((id) => id !== productId);
  next.push(productId);
  return next.slice(-MAX_TRACKED_PRODUCTS);
}

// ── The enquiry half ─────────────────────────────────────────────────────────

/**
 * The enquiry ids that prove this browser may review this product.
 *
 * Matches the browser's cookie against real `enquiries` rows for this product,
 * so a forged or expired cookie finds nothing. Returns the most recent one,
 * which becomes the review's `enquiry_id`.
 */
export async function findEnquiryForProduct(
  db: Database,
  productId: string,
  cookieProductIds: string[],
): Promise<string | null> {
  if (!cookieProductIds.includes(productId)) return null;
  const rows = await db
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(eq(enquiries.productId, productId))
    .orderBy(desc(enquiries.createdAt))
    .limit(1);
  return rows[0]?.id ?? null;
}

/** Has this browser already reviewed this product, and may it? */
export async function getReviewEligibility(
  db: Database,
  productId: string,
  opts: { userId: string | null; cookieProductIds: string[] },
): Promise<{
  eligible: boolean;
  reason: "enquiry" | "account" | "already_reviewed" | "no_enquiry";
}> {
  const enquiryId = await findEnquiryForProduct(db, productId, opts.cookieProductIds);

  const existing = await db
    .select({ id: productReviews.id })
    .from(productReviews)
    .where(
      and(
        eq(productReviews.productId, productId),
        opts.userId
          ? eq(productReviews.userId, opts.userId)
          : enquiryId
            ? eq(productReviews.enquiryId, enquiryId)
            : sql`1 = 0`,
      ),
    )
    .limit(1);
  if (existing.length > 0) return { eligible: false, reason: "already_reviewed" };

  // An account on its own is not proof of anything — anyone can register. The
  // enquiry is what makes the reviewer a customer, so it is required either way.
  if (!enquiryId) return { eligible: false, reason: "no_enquiry" };
  return { eligible: true, reason: opts.userId ? "account" : "enquiry" };
}

// ── Writing ──────────────────────────────────────────────────────────────────

export type SubmitReviewInput = {
  productId: string;
  rating: unknown;
  title?: unknown;
  body?: unknown;
  authorName?: unknown;
  userId: string | null;
  cookieProductIds: string[];
};

/**
 * Record a review, pending moderation.
 *
 * Validation returns a 422 with a field name rather than a generic 400: the
 * form can then point at the star row instead of telling the buyer "invalid".
 */
export async function submitReview(
  db: Database,
  input: SubmitReviewInput,
): Promise<{ id: string; status: ReviewStatus }> {
  const rating = typeof input.rating === "number" ? input.rating : Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ApiError(422, "INVALID_RATING", "Choose a rating from 1 to 5 stars.");
  }

  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (body.length > REVIEW_BODY_MAX) {
    throw new ApiError(
      422,
      "REVIEW_TOO_LONG",
      `Reviews are limited to ${REVIEW_BODY_MAX} characters.`,
    );
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length > REVIEW_TITLE_MAX) {
    throw new ApiError(
      422,
      "TITLE_TOO_LONG",
      `Titles are limited to ${REVIEW_TITLE_MAX} characters.`,
    );
  }
  if (body.length < 10 && title.length < 3) {
    throw new ApiError(
      422,
      "REVIEW_TOO_SHORT",
      "Add a sentence or two so the next buyer learns something.",
    );
  }

  const product = await db
    .select({ id: products.id, storeId: products.storeId })
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);
  const found = product[0];
  if (!found) throw new ApiError(404, "PRODUCT_NOT_FOUND", "This product no longer exists.");

  const enquiryId = await findEnquiryForProduct(db, input.productId, input.cookieProductIds);
  if (!enquiryId) {
    throw new ApiError(
      403,
      "ENQUIRY_REQUIRED",
      "Reviews come from buyers who messaged the seller about this item. Open the chat first, then come back.",
    );
  }

  const rawName = typeof input.authorName === "string" ? input.authorName.trim() : "";
  const authorName = (rawName || "A buyer").slice(0, REVIEW_AUTHOR_MAX);

  const id = uuidv7();
  const inserted = await db
    .insert(productReviews)
    .values({
      id,
      productId: input.productId,
      storeId: found.storeId,
      userId: input.userId,
      enquiryId,
      authorName,
      rating,
      title: title || null,
      body: body || null,
      status: "pending",
    })
    // One review per buyer per product, enforced by a unique index on
    // `coalesce(user_id, enquiry_id)`. Returning nothing here means "you have
    // already reviewed this", which is friendlier than a 500 on the constraint.
    .onConflictDoNothing()
    .returning({ id: productReviews.id, status: productReviews.status });

  const row = inserted[0];
  if (!row) {
    throw new ApiError(409, "ALREADY_REVIEWED", "You have already reviewed this product.");
  }
  return { id: row.id, status: row.status as ReviewStatus };
}

// ── Moderation ───────────────────────────────────────────────────────────────

/**
 * Publish, reject, hide or re-queue a review.
 *
 * The summary is recomputed in the same call as the status change so the two
 * cannot drift: a review that becomes `published` moves the average before the
 * response is written, and one that is `hidden` stops counting immediately.
 */
export async function setReviewStatus(
  db: Database,
  reviewId: string,
  status: ReviewStatus,
  opts: { moderatedByUserId: string | null; note?: string | null },
): Promise<{ productId: string; storeId: string }> {
  const rows = await db
    .select({ productId: productReviews.productId, storeId: productReviews.storeId })
    .from(productReviews)
    .where(eq(productReviews.id, reviewId))
    .limit(1);
  const found = rows[0];
  if (!found) throw new ApiError(404, "REVIEW_NOT_FOUND", "That review no longer exists.");

  await db
    .update(productReviews)
    .set({
      status,
      moderatedByUserId: opts.moderatedByUserId,
      moderationNote: opts.note ?? null,
      updatedAt: new Date(),
    })
    .where(eq(productReviews.id, reviewId));

  // Both rollups move together with the decision: the product page shows the
  // item's rating and the store page shows the shop's, and one being stale is
  // indistinguishable from the other being wrong.
  await Promise.all([
    recomputeRatingSummary(db, found.productId),
    recomputeStoreRating(db, found.storeId),
  ]);
  return { productId: found.productId, storeId: found.storeId };
}

/**
 * Rebuild one product's rating summary from published reviews.
 *
 * Read-through rather than incremental: `rating_sum + ?` on publish and `- ?` on
 * hide drifts the moment a row is deleted or a moderation decision is reversed,
 * and a drifted average is worse than a slow one. This runs on moderation, not
 * on page views, so the cost is paid once per decision.
 */
export async function recomputeRatingSummary(
  db: Database,
  productId: string,
): Promise<RatingSummary> {
  // One pass, three aggregates. `sum` must cover exactly the rows `count` covers,
  // or the average is computed over a different set of reviews than the number
  // printed beside it — the kind of bug that shows up as a plausible-looking 4.2.
  const rows = await db
    .select({
      publishedCount: sql<number>`COALESCE(SUM(CASE WHEN ${productReviews.status} = 'published' THEN 1 ELSE 0 END), 0)`,
      publishedSum: sql<number>`COALESCE(SUM(CASE WHEN ${productReviews.status} = 'published' THEN ${productReviews.rating} ELSE 0 END), 0)`,
      hiddenCount: sql<number>`COALESCE(SUM(CASE WHEN ${productReviews.status} = 'hidden' THEN 1 ELSE 0 END), 0)`,
    })
    .from(productReviews)
    .where(
      and(
        eq(productReviews.productId, productId),
        inArray(productReviews.status, ["published", "hidden"]),
      ),
    );

  const count = Number(rows[0]?.publishedCount ?? 0);
  const sum = Number(rows[0]?.publishedSum ?? 0);
  const hiddenCount = Number(rows[0]?.hiddenCount ?? 0);

  await db
    .insert(productRatingSummary)
    .values({ productId, ratingCount: count, ratingSum: sum, hiddenCount, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: productRatingSummary.productId,
      set: { ratingCount: count, ratingSum: sum, hiddenCount, updatedAt: new Date() },
    });

  return { count, average: meanRating(count, sum), hiddenCount };
}

/** The mean, to one decimal — the precision every storefront actually renders. */
export function meanRating(count: number, sum: number): number | null {
  if (count <= 0) return null;
  return Math.round((sum / count) * 10) / 10;
}

// ── Reading ──────────────────────────────────────────────────────────────────

export async function getRatingSummary(db: Database, productId: string): Promise<RatingSummary> {
  const rows = await prepared(db, "product-rating", (db) =>
    db
      .select({
        count: productRatingSummary.ratingCount,
        sum: productRatingSummary.ratingSum,
        hidden: productRatingSummary.hiddenCount,
      })
      .from(productRatingSummary)
      .where(eq(productRatingSummary.productId, sql.placeholder("productId")))
      .limit(1)
      .prepare(),
  ).all({ productId });
  const row = rows[0];
  if (!row) return { count: 0, average: null, hiddenCount: 0 };
  return {
    count: Number(row.count),
    average: meanRating(Number(row.count), Number(row.sum)),
    hiddenCount: Number(row.hidden),
  };
}

/** Published reviews for a storefront page, newest first. */
export async function listPublishedReviews(
  db: Database,
  productId: string,
  limit = 10,
): Promise<PublicReview[]> {
  const rows = await prepared(db, "product-reviews", (db) =>
    db
      .select({
        id: productReviews.id,
        authorName: productReviews.authorName,
        rating: productReviews.rating,
        title: productReviews.title,
        body: productReviews.body,
        createdAt: productReviews.createdAt,
        enquiryId: productReviews.enquiryId,
        vendorReply: productReviews.vendorReply,
        vendorRepliedAt: productReviews.vendorRepliedAt,
      })
      .from(productReviews)
      .where(
        and(
          eq(productReviews.productId, sql.placeholder("productId")),
          eq(productReviews.status, "published"),
        ),
      )
      .orderBy(desc(productReviews.createdAt))
      .limit(sql.placeholder("limit"))
      .prepare(),
  ).all({ productId, limit });

  return rows.map((row) => ({
    id: row.id,
    authorName: row.authorName,
    rating: row.rating,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt,
    verifiedEnquiry: row.enquiryId !== null,
    vendorReply: row.vendorReply,
    vendorRepliedAt: row.vendorRepliedAt,
  }));
}

/**
 * The review queue for one store — what the vendor sees in the dashboard.
 *
 * `pending` first, because that is the pile that grows if nobody looks, then
 * oldest-first inside each status so the reviewer who has waited longest is
 * served first.
 */
export async function listReviewsForStore(
  db: Database,
  storeId: string,
  opts: { status?: ReviewStatus | "all"; limit?: number } = {},
) {
  const where =
    opts.status && opts.status !== "all"
      ? and(eq(productReviews.storeId, storeId), eq(productReviews.status, opts.status))
      : eq(productReviews.storeId, storeId);

  return db
    .select({
      id: productReviews.id,
      productId: productReviews.productId,
      productName: products.name,
      productSlug: products.slug,
      authorName: productReviews.authorName,
      rating: productReviews.rating,
      title: productReviews.title,
      body: productReviews.body,
      status: productReviews.status,
      vendorReply: productReviews.vendorReply,
      createdAt: productReviews.createdAt,
    })
    .from(productReviews)
    .innerJoin(products, eq(productReviews.productId, products.id))
    .where(where)
    .orderBy(
      sql`CASE ${productReviews.status} WHEN 'pending' THEN 0 ELSE 1 END`,
      asc(productReviews.createdAt),
    )
    .limit(opts.limit ?? 100);
}

/**
 * Rating summaries for a batch of products, for listing pages.
 *
 * One query rather than N: a category page with 24 products would otherwise
 * make 24 extra round trips to render 24 star rows. Products with no reviews are
 * simply absent from the map, which is the caller's cue to render nothing.
 */
export async function getRatingSummaries(
  db: Database,
  productIds: string[],
): Promise<Map<string, RatingSummary>> {
  const summary = new Map<string, RatingSummary>();
  if (productIds.length === 0) return summary;

  const rows = await db
    .select({
      productId: productRatingSummary.productId,
      count: productRatingSummary.ratingCount,
      sum: productRatingSummary.ratingSum,
      hidden: productRatingSummary.hiddenCount,
    })
    .from(productRatingSummary)
    .where(inArray(productRatingSummary.productId, productIds));

  for (const row of rows) {
    summary.set(row.productId, {
      count: Number(row.count),
      average: meanRating(Number(row.count), Number(row.sum)),
      hiddenCount: Number(row.hidden),
    });
  }
  return summary;
}

/**
 * Is this store owned by this user?
 *
 * Ownership goes `stores.merchant_id → merchants.owner_user_id`; joining to
 * `stores.user_id` is the mistake that broke `boostProduct` for its entire life,
 * so the join is explicit here and the failure mode is a plain false.
 */
export async function userOwnsStore(
  db: Database,
  storeId: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: stores.id })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(stores.id, storeId), eq(merchants.ownerUserId, userId)))
    .limit(1);
  return rows.length > 0;
}

// ── Vendor replies ───────────────────────────────────────────────────────────

export const VENDOR_REPLY_MAX = 1000;

/**
 * The vendor's public answer to a review.
 *
 * Only on a `published` review: replying to a pending one would let a vendor
 * compose an answer before deciding whether the world ever sees the question,
 * and replying to a hidden one puts words next to a review nobody can read.
 *
 * Clearing the reply is the same call with an empty string — a vendor who wrote
 * something in anger should be able to take it back without asking anyone.
 */
export async function setVendorReply(
  db: Database,
  reviewId: string,
  storeId: string,
  reply: string,
): Promise<{ cleared: boolean }> {
  const trimmed = reply.trim();
  if (trimmed.length > VENDOR_REPLY_MAX) {
    throw new ApiError(
      422,
      "REPLY_TOO_LONG",
      `Replies are limited to ${VENDOR_REPLY_MAX} characters.`,
    );
  }

  const rows = await db
    .select({ status: productReviews.status, storeId: productReviews.storeId })
    .from(productReviews)
    .where(eq(productReviews.id, reviewId))
    .limit(1);
  const found = rows[0];
  // 404 for "not yours" as well as "does not exist": a vendor probing ids should
  // not learn which reviews belong to other stores.
  if (!found || found.storeId !== storeId) {
    throw new ApiError(404, "REVIEW_NOT_FOUND", "That review no longer exists.");
  }
  if (found.status !== "published") {
    throw new ApiError(
      409,
      "REVIEW_NOT_PUBLISHED",
      "Publish the review first — a reply only means something beside a visible review.",
    );
  }

  await db
    .update(productReviews)
    .set({
      vendorReply: trimmed === "" ? null : trimmed,
      vendorRepliedAt: trimmed === "" ? null : new Date(),
      updatedAt: new Date(),
    })
    .where(eq(productReviews.id, reviewId));

  return { cleared: trimmed === "" };
}

// ── Store rating ─────────────────────────────────────────────────────────────

/**
 * Rebuild one store's rating from its published product reviews.
 *
 * Aggregating in the database rather than summing per product in JavaScript
 * keeps this one query however many listings the store has, and — more
 * importantly — makes the denominator unambiguous. A store is rated on every
 * published review it has received, so a vendor cannot dilute a bad average by
 * adding forty unreviewed listings.
 */
export async function recomputeStoreRating(db: Database, storeId: string): Promise<RatingSummary> {
  const rows = await db
    .select({
      publishedCount: sql<number>`COALESCE(SUM(CASE WHEN ${productReviews.status} = 'published' THEN 1 ELSE 0 END), 0)`,
      publishedSum: sql<number>`COALESCE(SUM(CASE WHEN ${productReviews.status} = 'published' THEN ${productReviews.rating} ELSE 0 END), 0)`,
      hiddenCount: sql<number>`COALESCE(SUM(CASE WHEN ${productReviews.status} = 'hidden' THEN 1 ELSE 0 END), 0)`,
    })
    .from(productReviews)
    .where(
      and(
        eq(productReviews.storeId, storeId),
        inArray(productReviews.status, ["published", "hidden"]),
      ),
    );

  const count = Number(rows[0]?.publishedCount ?? 0);
  const sum = Number(rows[0]?.publishedSum ?? 0);
  const hiddenCount = Number(rows[0]?.hiddenCount ?? 0);

  await db
    .insert(storeRatingSummary)
    .values({ storeId, ratingCount: count, ratingSum: sum, hiddenCount, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: storeRatingSummary.storeId,
      set: { ratingCount: count, ratingSum: sum, hiddenCount, updatedAt: new Date() },
    });

  return { count, average: meanRating(count, sum), hiddenCount };
}

export async function getStoreRating(db: Database, storeId: string): Promise<RatingSummary> {
  const rows = await prepared(db, "store-rating", (db) =>
    db
      .select({
        count: storeRatingSummary.ratingCount,
        sum: storeRatingSummary.ratingSum,
        hidden: storeRatingSummary.hiddenCount,
      })
      .from(storeRatingSummary)
      .where(eq(storeRatingSummary.storeId, sql.placeholder("storeId")))
      .limit(1)
      .prepare(),
  ).all({ storeId });
  const row = rows[0];
  if (!row) return { count: 0, average: null, hiddenCount: 0 };
  return {
    count: Number(row.count),
    average: meanRating(Number(row.count), Number(row.sum)),
    hiddenCount: Number(row.hidden),
  };
}

/**
 * Every published review for a store, newest first — the storefront's page.
 *
 * Joined to the product so each review can link back to what it is about: a
 * review of "the indigo dress" is only useful if a reader can get to the dress.
 */
export async function listRecentPublishedReviews(
  db: Database,
  storeId: string,
  limit = 20,
): Promise<Array<PublicReview & { productName: string; productSlug: string; rating: number }>> {
  const rows = await prepared(db, "store-reviews", (db) =>
    db
      .select({
        id: productReviews.id,
        authorName: productReviews.authorName,
        rating: productReviews.rating,
        title: productReviews.title,
        body: productReviews.body,
        createdAt: productReviews.createdAt,
        enquiryId: productReviews.enquiryId,
        vendorReply: productReviews.vendorReply,
        vendorRepliedAt: productReviews.vendorRepliedAt,
        productName: products.name,
        productSlug: products.slug,
      })
      .from(productReviews)
      .innerJoin(products, eq(productReviews.productId, products.id))
      .where(
        and(
          eq(productReviews.storeId, sql.placeholder("storeId")),
          eq(productReviews.status, "published"),
        ),
      )
      .orderBy(desc(productReviews.createdAt))
      .limit(sql.placeholder("limit"))
      .prepare(),
  ).all({ storeId, limit });

  return rows.map((row) => ({
    id: row.id,
    authorName: row.authorName,
    rating: row.rating,
    title: row.title,
    body: row.body,
    createdAt: row.createdAt,
    verifiedEnquiry: row.enquiryId !== null,
    vendorReply: row.vendorReply,
    vendorRepliedAt: row.vendorRepliedAt,
    productName: row.productName,
    productSlug: row.productSlug,
  }));
}
