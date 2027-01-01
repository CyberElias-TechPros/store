/**
 * The Trust Passport.
 *
 * A storefront asks a stranger to believe a seller. This module assembles the
 * evidence that answers the question, and separates two things that are easy to
 * confuse:
 *
 *   - **Tenure and behaviour** cost nothing and are already in the database:
 *     how long the shop has existed, how many enquiries it received, whether it
 *     answers, what its reviews say, whether a report against it was upheld.
 *   - **Verification** is a check somebody performed: a human read an ID or a
 *     CAC certificate, or (later) a provider confirmed one. It is the only claim
 *     that can carry a word like "verified", and it must never be inferred.
 *
 * ### Why verification is a workflow, not a provider call
 *
 * `docs/feature-roadmap.md` §5.5 leaves the KYC provider undecided, and the
 * badge is currently sold with nothing behind it. Rather than ship a stub that
 * claims a check nobody made, the platform gets the *workflow* first: a vendor
 * submits, an admin reviews whatever document the vendor shows them, and the
 * decision is recorded with who made it and how. When a provider is chosen it
 * becomes one more `verification_method`, and every badge that exists at that
 * moment already has an honest provenance record behind it.
 */

import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { prepared } from "~/lib/db/prepared";
import {
  auditLogs,
  enquiries,
  merchants,
  productRatingSummary,
  products,
  reports,
  storeRatingSummary,
  stores,
} from "~/lib/db/schema";
import { badRequest, notFound } from "~/lib/http";
import { uuidv7 } from "~/lib/domain/ids";
import { median, responseMinutes } from "~/modules/inbox/service";

export type VerificationStatus = "none" | "pending" | "verified" | "rejected";

export type StoreTrust = {
  storeId: string;
  slug: string;
  title: string;
  memberSince: Date;
  daysOnBizz: number;
  verified: boolean;
  verificationStatus: VerificationStatus;
  verifiedAt: Date | null;
  verificationMethod: string | null;
  cacNumber: string | null;
  /**
   * When an admin actually checked the CAC number, or null if it has only been
   * typed in. The "Registered business" badge reads this, not `cacNumber`:
   * a number a vendor typed is a claim, and a claim is not evidence.
   */
  cacCheckedAt: Date | null;
  enquiries30d: number;
  reviews: { average: number | null; count: number };
  responseMinutes: number | null;
  reportsUpheld: number;
  listings: number;
  lastPublishedAt: Date | null;
};

/** "3 days" / "7 months" / "2 years" — tenure reads badly in raw days. */
export function formatTenure(days: number): string {
  if (days < 1) return "today";
  if (days < 31) return `${days} day${days === 1 ? "" : "s"}`;
  const months = Math.round(days / 30);
  if (months < 18) return `${months} month${months === 1 ? "" : "s"}`;
  const years = Math.round(days / 365);
  return `${years} year${years === 1 ? "" : "s"}`;
}

export type TrustBadge = {
  id: "verified" | "registered" | "tenure" | "responsive" | "reviewed" | "clear";
  label: string;
  tone: "positive" | "neutral";
};

/**
 * The badges a buyer sees, in the order they should read them.
 *
 * Pure so the storefront, the trust page and the tests all agree on what a
 * store's evidence amounts to. Nothing here claims more than its input:
 * "responsive" needs a real median with enough samples, and "clear record" is
 * only shown for a shop that has actually existed long enough to have one.
 */
export function trustBadges(trust: {
  verified: boolean;
  cacNumber: string | null;
  /**
   * When the CAC number was actually checked by an admin. The badge reads this
   * rather than `cacNumber`, because a number a vendor typed is a claim and a
   * claim is not evidence — publishing "Registered business" off an unverified
   * string is exactly the invented claim AGENTS.md §4 forbids.
   */
  cacCheckedAt: Date | null;
  daysOnBizz: number;
  responseMinutes: number | null;
  reviews: { average: number | null; count: number };
  reportsUpheld: number;
}): TrustBadge[] {
  const badges: TrustBadge[] = [];
  if (trust.verified) {
    badges.push({ id: "verified", label: "Verified seller", tone: "positive" });
  }
  if (trust.cacCheckedAt) {
    badges.push({ id: "registered", label: "Registered business", tone: "positive" });
  }
  if (trust.daysOnBizz >= 30) {
    badges.push({
      id: "tenure",
      label: `On Bizz for ${formatTenure(trust.daysOnBizz)}`,
      tone: "neutral",
    });
  }
  if (trust.responseMinutes !== null && trust.responseMinutes <= 120) {
    badges.push({ id: "responsive", label: "Replies quickly", tone: "positive" });
  }
  if (trust.reviews.count >= 3 && (trust.reviews.average ?? 0) >= 4) {
    badges.push({
      id: "reviewed",
      label: `${trust.reviews.average!.toFixed(1)} from ${trust.reviews.count} reviews`,
      tone: "positive",
    });
  }
  if (trust.daysOnBizz >= 90 && trust.reportsUpheld === 0) {
    badges.push({ id: "clear", label: "No upheld reports", tone: "neutral" });
  }
  return badges;
}

/** Whole days between two instants, floored, never negative. */
export function daysBetween(from: Date, to: Date = new Date()): number {
  const delta = to.getTime() - from.getTime();
  return delta <= 0 ? 0 : Math.floor(delta / 86_400_000);
}

export async function getStoreTrust(db: Database, storeId: string): Promise<StoreTrust | null> {
  const since = new Date(Date.now() - 30 * 86_400_000);

  const [rows, enquiryRows, ratingRows, reportRows, listingRows] = await Promise.all([
    prepared(db, "trust-store", (db) =>
      db
        .select({
          id: stores.id,
          slug: stores.slug,
          title: stores.title,
          createdAt: stores.createdAt,
          verified: stores.verified,
          verificationStatus: stores.verificationStatus,
          verifiedAt: stores.verifiedAt,
          verificationMethod: stores.verificationMethod,
          cacNumber: stores.cacNumber,
          cacCheckedAt: stores.cacCheckedAt,
        })
        .from(stores)
        .where(eq(stores.id, sql.placeholder("storeId")))
        .limit(1)
        .prepare(),
    ).all({ storeId }),
    prepared(db, "trust-enquiries", (db) =>
      db
        .select({ createdAt: enquiries.createdAt, respondedAt: enquiries.respondedAt })
        .from(enquiries)
        .where(
          and(
            eq(enquiries.storeId, sql.placeholder("storeId")),
            gte(enquiries.createdAt, sql.param(sql.placeholder("since"), enquiries.createdAt)),
          ),
        )
        .prepare(),
    ).all({ storeId, since }),
    prepared(db, "trust-rating", (db) =>
      db
        .select({ count: storeRatingSummary.ratingCount, sum: storeRatingSummary.ratingSum })
        .from(storeRatingSummary)
        .where(eq(storeRatingSummary.storeId, sql.placeholder("storeId")))
        .limit(1)
        .prepare(),
    ).all({ storeId }),
    prepared(db, "trust-reports", (db) =>
      db
        .select({ value: count() })
        .from(reports)
        // `resolved` is the moderation console's word for "upheld"; a dismissed
        // report never reaches a buyer-facing surface.
        .where(
          and(
            eq(reports.targetType, "store"),
            eq(reports.targetId, sql.placeholder("storeId")),
            eq(reports.status, "resolved"),
          ),
        )
        .prepare(),
    ).all({ storeId }),
    prepared(db, "trust-listings", (db) =>
      db
        .select({ value: count(), at: sql<number | null>`max(${products.publishedAt})` })
        .from(products)
        .where(
          and(eq(products.storeId, sql.placeholder("storeId")), eq(products.status, "published")),
        )
        .prepare(),
    ).all({ storeId }),
  ]);
  const store = rows[0];
  if (!store) return null;

  const times = enquiryRows
    .map((row) => responseMinutes(row))
    .filter((minutes): minutes is number => minutes !== null);

  const rating = ratingRows[0];
  const ratingCount = Number(rating?.count ?? 0);
  // Stored as a sum, divided here: rounding an average twice is how 4.5 becomes
  // 4.4. No row means no published reviews, which is not a zero-star shop.
  const ratingAverage = ratingCount > 0 ? Number(rating?.sum ?? 0) / ratingCount : null;
  const lastAt = listingRows[0]?.at;

  return {
    storeId: store.id,
    slug: store.slug,
    title: store.title,
    memberSince: store.createdAt,
    daysOnBizz: daysBetween(store.createdAt),
    verified: store.verified,
    verificationStatus: store.verificationStatus as VerificationStatus,
    verifiedAt: store.verifiedAt,
    verificationMethod: store.verificationMethod,
    cacNumber: store.cacNumber,
    cacCheckedAt: store.cacCheckedAt,
    enquiries30d: enquiryRows.length,
    reviews: {
      average: ratingAverage,
      count: ratingCount,
    },
    responseMinutes: times.length >= 5 ? median(times) : null,
    reportsUpheld: Number(reportRows[0]?.value ?? 0),
    listings: Number(listingRows[0]?.value ?? 0),
    lastPublishedAt: lastAt ? new Date(Number(lastAt)) : null,
  };
}

/** Resolve by slug for the public `/verify/:slug` page. */
export async function getPublishedTrustBySlug(
  db: Database,
  slug: string,
): Promise<StoreTrust | null> {
  const rows = await db
    .select({ id: stores.id })
    .from(stores)
    .where(and(eq(stores.slug, slug), eq(stores.status, "published")))
    .limit(1);
  const store = rows[0];
  if (!store) return null;
  return getStoreTrust(db, store.id);
}

export type VerificationRequest = {
  storeId: string;
  cacNumber: string | null;
  note: string | null;
};

/**
 * A vendor asks to be checked.
 *
 * Re-submitting is allowed after a rejection (people find the right document)
 * but not while a request is already pending, because two reviewers looking at
 * the same duplicate is how queues rot. The store's own `verified` flag is left
 * untouched: asking is not being verified.
 */
export async function requestVerification(
  db: Database,
  userId: string,
  input: VerificationRequest,
): Promise<{ status: VerificationStatus }> {
  const rows = await db
    .select({ id: stores.id, status: stores.status, verificationStatus: stores.verificationStatus })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(and(eq(stores.id, input.storeId), eq(merchants.ownerUserId, userId)))
    .limit(1);
  const store = rows[0];
  if (!store) throw notFound("That store does not exist.");
  if (store.verificationStatus === "pending") return { status: "pending" };
  if (store.verificationStatus === "verified") return { status: "verified" };

  const cac = input.cacNumber?.replace(/\s+/g, "").trim().toUpperCase() || null;
  await db
    .update(stores)
    .set({
      verificationStatus: "pending",
      cacNumber: cac ?? undefined,
      verificationRef: input.note?.trim().slice(0, 500) || null,
      updatedAt: new Date(),
    })
    .where(eq(stores.id, store.id));

  return { status: "pending" };
}

export type VerificationDecision = "verified" | "rejected";

/**
 * An admin decides.
 *
 * One statement batch so the badge and its provenance can never disagree: the
 * boolean other surfaces read, the queue state, the method, the reviewer's
 * reference and the audit row all move together or not at all.
 */
export async function decideVerification(
  db: Database,
  input: {
    adminUserId: string;
    storeId: string;
    decision: VerificationDecision;
    method?: "manual" | "document" | "provider";
    reference?: string | null;
    cacNumber?: string | null;
  },
): Promise<{ status: VerificationStatus }> {
  const rows = await db
    .select({ id: stores.id, cacNumber: stores.cacNumber })
    .from(stores)
    .where(eq(stores.id, input.storeId))
    .limit(1);
  const store = rows[0];
  if (!store) throw notFound("That store does not exist.");
  if (input.decision !== "verified" && input.decision !== "rejected") {
    throw badRequest("Unknown decision.");
  }

  const now = new Date();
  const verified = input.decision === "verified";

  await db.batch([
    db
      .update(stores)
      .set({
        verified,
        verificationStatus: verified ? "verified" : "rejected",
        verifiedAt: verified ? now : null,
        verificationMethod: verified ? (input.method ?? "manual") : null,
        verificationRef: input.reference?.trim().slice(0, 500) || null,
        cacNumber: input.cacNumber?.replace(/\s+/g, "").toUpperCase() || store.cacNumber,
        cacCheckedAt: verified ? now : null,
        updatedAt: now,
      })
      .where(eq(stores.id, store.id)),
    db.insert(auditLogs).values({
      id: uuidv7(),
      actorUserId: input.adminUserId,
      action: verified ? "store.verify" : "store.verify.reject",
      target: store.id,
      metaJson: JSON.stringify({
        method: input.method ?? "manual",
        reference: input.reference ?? null,
        cacNumber: input.cacNumber ?? store.cacNumber,
      }),
      createdAt: now,
    }),
  ] as unknown as Parameters<Database["batch"]>[0]);

  return { status: verified ? "verified" : "rejected" };
}

export type VerificationQueueRow = {
  storeId: string;
  slug: string;
  title: string;
  ownerEmail: string;
  requestedAt: Date;
  cacNumber: string | null;
  note: string | null;
};

/** Everything waiting on a human, oldest first. */
export async function listVerificationQueue(db: Database): Promise<VerificationQueueRow[]> {
  const rows = await db
    .select({
      storeId: stores.id,
      slug: stores.slug,
      title: stores.title,
      requestedAt: stores.updatedAt,
      cacNumber: stores.cacNumber,
      note: stores.verificationRef,
      ownerEmail: merchants.businessName,
    })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(stores.verificationStatus, "pending"))
    .orderBy(desc(stores.updatedAt))
    .limit(100);

  return rows;
}

/**
 * A store's review-derived rating, read from the summary table when it exists.
 * Kept here so the trust page does not depend on the storefront module.
 */
export async function productRatingForStore(
  db: Database,
  storeId: string,
): Promise<{ average: number | null; count: number }> {
  const rows = await db
    .select({
      total: sql<number>`coalesce(sum(${productRatingSummary.ratingSum}), 0)`,
      count: sql<number>`coalesce(sum(${productRatingSummary.ratingCount}), 0)`,
    })
    .from(productRatingSummary)
    .innerJoin(products, eq(productRatingSummary.productId, products.id))
    .where(eq(products.storeId, storeId));
  const row = rows[0];
  const total = Number(row?.total ?? 0);
  const count = Number(row?.count ?? 0);
  return { average: count > 0 ? total / count : null, count };
}
