/**
 * Why a listing does not fill a search result — and what the seller can do about
 * it, in their own dashboard.
 *
 * Google's merchant-listing report shows six warnings on a listing whose seller
 * has said nothing about delivery, returns, brand or reviews. Every one of them
 * is a *question Bizz has not asked*, not a missing default. The platform cannot
 * answer for the seller: a ₦0 delivery rate or an invented 7-day return window
 * is a promise made in a search result to a buyer who will hold the seller to it.
 *
 * So this module turns each warning into a task with a name, a reason and a link
 * to the field that fixes it. It is deliberately the mirror image of
 * `listing-jsonld.ts`: that file publishes only what exists, this file names what
 * is absent. Both read the same resolved `ProductIdentity`, so the dashboard can
 * never claim a brand is missing while the page publishes one.
 *
 * Nothing here is a score for its own sake. The number exists because "6 of 9
 * listings are missing a delivery price" is a sentence a busy seller can act on,
 * and a percentage at the top of a list is easier to check than six warnings
 * buried in a Google tool they have never opened.
 */

import { resolveProductIdentity } from "./product-identity";
import type { ListingKind } from "~/modules/listings/kinds";

export type ReadinessCode =
  | "missing_shipping"
  | "missing_returns"
  | "missing_identifier"
  | "no_reviews"
  | "thin_description"
  | "few_photos";

export type ReadinessSeverity = "needed" | "worth_doing";

export type ReadinessIssue = {
  code: ReadinessCode;
  severity: ReadinessSeverity;
  title: string;
  /** Why it matters, in a sentence a seller can act on. */
  detail: string;
  /** Where the fix lives. */
  fixHref: string;
  fixLabel: string;
};

export type ReadinessInput = {
  kind: ListingKind;
  name: string;
  description: string | null;
  attributes: Record<string, string> | null | undefined;
  imageCount: number;
  store: {
    title: string;
    /** What the seller declared about delivery, or null for silence. */
    deliversTo: "nationwide" | "local" | "pickup" | null;
    deliveryFeeMinor: number | null;
    /** NULL = never asked, 0 = no returns, N = a window in days. */
    returnDays: number | null;
  };
  /** Published review count for this listing. */
  reviewCount: number;
};

export type ReadinessReport = {
  score: number;
  issues: ReadinessIssue[];
  identity: ReturnType<typeof resolveProductIdentity>;
};

/** Only goods and vehicles are shipped, so only they carry merchant terms. */
function isShippable(kind: ListingKind): boolean {
  return kind === "goods" || kind === "vehicle";
}

const WEIGHT: Record<ReadinessCode, number> = {
  missing_shipping: 20,
  missing_returns: 20,
  missing_identifier: 20,
  no_reviews: 20,
  thin_description: 10,
  few_photos: 10,
};

const MIN_DESCRIPTION = 120;
const MIN_PHOTOS = 2;

export function merchantReadiness(input: ReadinessInput): ReadinessReport {
  const issues: ReadinessIssue[] = [];
  const identity = resolveProductIdentity({
    attributes: input.attributes,
    storeTitle: input.store.title,
  });

  if (isShippable(input.kind)) {
    const declaredScope = input.store.deliversTo;
    const declaredFee = input.store.deliveryFeeMinor !== null && input.store.deliveryFeeMinor >= 0;
    if (!declaredScope || !declaredFee) {
      issues.push({
        code: "missing_shipping",
        severity: "needed",
        title: "No delivery terms declared",
        detail: !declaredScope
          ? "Buyers cannot see a delivery price or arrival time in Google, because your shop has not declared one. Set it once in Shop settings and it applies to every listing."
          : "Your shop is pickup-only, so there is no delivery price to publish and Google will keep asking. Add a delivery price if you ever send items out.",
        fixHref: "/dashboard/settings#delivery",
        fixLabel: "Set delivery terms",
      });
    }
    if (input.store.returnDays === null) {
      issues.push({
        code: "missing_returns",
        severity: "needed",
        title: "Returns policy not answered",
        detail:
          "“No returns” is a real answer and clears this warning. Leaving it blank keeps the question open, so buyers assume the worst.",
        fixHref: "/dashboard/settings#returns",
        fixLabel: "Answer the returns question",
      });
    }
  }

  if (input.kind === "goods" && !identity.brand && !identity.gtin) {
    issues.push({
      code: "missing_identifier",
      severity: "needed",
      title: "No brand or barcode",
      detail:
        "Google uses a brand or a barcode to match this listing to the same product elsewhere. Add the product's real brand, say it is your own brand, or type the barcode from the pack.",
      fixHref: "/dashboard/products",
      fixLabel: "Edit the listing",
    });
  }

  if (input.reviewCount === 0) {
    issues.push({
      code: "no_reviews",
      severity: "worth_doing",
      title: "No published reviews yet",
      detail:
        "Ratings and review snippets can only appear once a buyer who opened the chat writes one and it is approved. Ask a buyer after a good sale — reviews are never fabricated for you.",
      fixHref: "/dashboard/reviews",
      fixLabel: "See review settings",
    });
  }

  const description = input.description?.replace(/\s+/g, " ").trim() ?? "";
  if (description.length < MIN_DESCRIPTION) {
    issues.push({
      code: "thin_description",
      severity: "worth_doing",
      title: "Description is thin",
      detail: `Aim for at least ${MIN_DESCRIPTION} characters describing what the item is, its condition and what is included. Search results quote this text.`,
      fixHref: "/dashboard/products",
      fixLabel: "Improve the description",
    });
  }

  if (input.imageCount < MIN_PHOTOS) {
    issues.push({
      code: "few_photos",
      severity: "worth_doing",
      title: "Fewer than two photos",
      detail: "Listings with one photo get fewer enquiries, and a rich result has nothing to show.",
      fixHref: "/dashboard/products",
      fixLabel: "Add photos",
    });
  }

  const score = Math.max(0, 100 - issues.reduce((total, issue) => total + WEIGHT[issue.code], 0));

  return { score, issues, identity };
}

export type ReadinessSummary = {
  listings: number;
  /** Average score across listings, rounded. */
  score: number;
  /** How many listings carry each issue, for the dashboard headline. */
  counts: Record<ReadinessCode, number>;
};

const EMPTY_COUNTS: Record<ReadinessCode, number> = {
  missing_shipping: 0,
  missing_returns: 0,
  missing_identifier: 0,
  no_reviews: 0,
  thin_description: 0,
  few_photos: 0,
};

export function summarizeReadiness(reports: ReadinessReport[]): ReadinessSummary {
  if (reports.length === 0) return { listings: 0, score: 0, counts: { ...EMPTY_COUNTS } };
  const counts = { ...EMPTY_COUNTS };
  let total = 0;
  for (const report of reports) {
    total += report.score;
    for (const issue of report.issues) counts[issue.code] += 1;
  }
  return {
    listings: reports.length,
    score: Math.round(total / reports.length),
    counts,
  };
}

/** The two or three issues worth a sentence on a crowded dashboard. */
export function headlineIssues(summary: ReadinessSummary): Array<{
  code: ReadinessCode;
  count: number;
}> {
  return (Object.keys(summary.counts) as ReadinessCode[])
    .filter((code) => summary.counts[code] > 0)
    .sort((a, b) => summary.counts[b] - summary.counts[a])
    .slice(0, 3)
    .map((code) => ({ code, count: summary.counts[code] }));
}
