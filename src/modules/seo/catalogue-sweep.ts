/**
 * The weekly catalogue sweep: what cannot be found, what cannot be trusted, and
 * what a person should look at — proposed, never applied.
 *
 * Thirty-nine live listings with one called "Available in different sizes" is a
 * small catalogue with a real defect: the row is an advert for something the
 * seller never described, so the buyer who searches "jeans shorts 32" never sees
 * it and the seller concludes the platform does not work. At scale that becomes
 * the whole catalogue.
 *
 * Two rules shape this module:
 *
 *   1. **Propose, never write.** Every entry carries the evidence and a proposed
 *      next step; a human applies it. A batch that rewrites forty listings into
 *      one voice is not hygiene, it is a shop that stopped sounding like itself.
 *   2. **Detect structure, not taste.** A placeholder title is a pattern; a
 *      duplicate is a shared photo key; a thin description is a length. Nothing
 *      here judges whether the writing is good.
 */

import { isPlaceholderListingTitle } from "./listing-draft";
import { MIN_DESCRIPTION_LENGTH } from "~/modules/products/completeness";
import type { ListingKind } from "~/modules/listings/kinds";

export type SweepCode =
  | "placeholder_title"
  | "duplicate_photo"
  | "missing_photo"
  | "thin_description"
  | "missing_category"
  | "missing_condition";

export type SweepIssue = { code: SweepCode; evidence: string };

export type SweepEntry = {
  productId: string;
  slug: string;
  name: string;
  /** The shop, so a seller gets one message about eleven listings. */
  storeId: string;
  issues: SweepIssue[];
  /** What a person should do. Never an applied change. */
  proposal: { kind: "ask_seller" | "review_copy" | "merge_duplicate"; questions: string[] };
  requiresConfirmation: true;
};

export type SweepReport = {
  entries: SweepEntry[];
  counts: Record<SweepCode, number>;
  /** Entries grouped by store, biggest first. */
  byStore: Array<{ storeId: string; entries: SweepEntry[] }>;
};

export type SweepRow = {
  id: string;
  slug: string;
  name: string;
  storeId: string;
  listingType: ListingKind;
  description: string | null;
  categoryId: string | null;
  /** First image base key, or null. */
  image: string | null;
  attributes: Record<string, string>;
};

/** Severity order for the reviewer's queue: not-found first, thin copy last. */
const WEIGHT: Record<SweepCode, number> = {
  placeholder_title: 100,
  duplicate_photo: 80,
  missing_photo: 70,
  missing_category: 50,
  missing_condition: 30,
  thin_description: 20,
};

/** An image key without its size suffix or extension — the same photo twice. */
export function photoIdentity(key: string | null): string | null {
  if (!key) return null;
  return key.replace(/(?:-(?:thumb|medium|large))?\.(?:webp|jpg|jpeg|png)$/i, "");
}

const EMPTY_COUNTS = (): Record<SweepCode, number> => ({
  placeholder_title: 0,
  duplicate_photo: 0,
  missing_photo: 0,
  thin_description: 0,
  missing_category: 0,
  missing_condition: 0,
});

export function sweepCatalogue(rows: SweepRow[]): SweepReport {
  const counts = EMPTY_COUNTS();
  const byPhoto = new Map<string, SweepRow[]>();
  for (const row of rows) {
    const identity = photoIdentity(row.image);
    if (!identity) continue;
    byPhoto.set(identity, [...(byPhoto.get(identity) ?? []), row]);
  }

  const entries: SweepEntry[] = [];
  for (const row of rows) {
    const issues: SweepIssue[] = [];

    if (isPlaceholderListingTitle(row.name)) {
      issues.push({
        code: "placeholder_title",
        evidence: `title reads “${row.name}” — it describes a range, not an item`,
      });
    }

    const identity = photoIdentity(row.image);
    const samePhoto = identity
      ? (byPhoto.get(identity) ?? []).filter((other) => other.id !== row.id)
      : [];
    if (samePhoto.length > 0) {
      issues.push({
        code: "duplicate_photo",
        evidence: `same photo as ${samePhoto.map((other) => other.slug).join(", ")}`,
      });
    }

    if (!row.image) {
      issues.push({ code: "missing_photo", evidence: "no photo on the listing" });
    }

    const description = row.description?.replace(/\s+/g, " ").trim() ?? "";
    if (description.length < MIN_DESCRIPTION_LENGTH) {
      issues.push({
        code: "thin_description",
        evidence: `${description.length} characters of description (aim for ${MIN_DESCRIPTION_LENGTH}+)`,
      });
    }

    if (!row.categoryId) {
      issues.push({ code: "missing_category", evidence: "no category — it appears on no shelf" });
    }

    if (row.listingType === "goods" && !row.attributes.condition) {
      issues.push({ code: "missing_condition", evidence: "condition not stated" });
    }

    if (issues.length === 0) continue;
    for (const issue of issues) counts[issue.code] += 1;

    const codes = new Set(issues.map((issue) => issue.code));
    const proposal: SweepEntry["proposal"] = codes.has("duplicate_photo")
      ? {
          kind: "merge_duplicate",
          questions: ["Are these two rows the same item? Keep one and point buyers at it."],
        }
      : codes.has("placeholder_title")
        ? {
            kind: "ask_seller",
            questions: [
              "What exactly is this item — and which sizes, fit and colours do you actually have?",
              "What is included, and what condition is it in?",
            ],
          }
        : {
            kind: "review_copy",
            questions: ["What would a buyer need to know that the listing does not say yet?"],
          };

    entries.push({
      productId: row.id,
      slug: row.slug,
      name: row.name,
      storeId: row.storeId,
      issues,
      proposal,
      requiresConfirmation: true,
    });
  }

  entries.sort((a, b) => score(b) - score(a) || a.slug.localeCompare(b.slug));

  const grouped = new Map<string, SweepEntry[]>();
  for (const entry of entries) {
    grouped.set(entry.storeId, [...(grouped.get(entry.storeId) ?? []), entry]);
  }

  return {
    entries,
    counts,
    byStore: [...grouped.entries()]
      .map(([storeId, group]) => ({ storeId, entries: group }))
      .sort((a, b) => b.entries.length - a.entries.length || a.storeId.localeCompare(b.storeId)),
  };
}

function score(entry: SweepEntry): number {
  return entry.issues.reduce((total, issue) => total + WEIGHT[issue.code], 0);
}

/** One line for a dashboard: "3 listings cannot be found, 1 looks duplicated". */
export function sweepHeadline(report: SweepReport): string {
  const parts: string[] = [];
  if (report.counts.placeholder_title > 0)
    parts.push(`${report.counts.placeholder_title} with a placeholder title`);
  if (report.counts.duplicate_photo > 0)
    parts.push(`${report.counts.duplicate_photo} sharing a photo`);
  if (report.counts.missing_photo > 0) parts.push(`${report.counts.missing_photo} with no photo`);
  if (report.counts.missing_category > 0)
    parts.push(`${report.counts.missing_category} with no category`);
  if (parts.length === 0) return "Nothing structurally wrong in the catalogue.";
  return `${report.entries.length} listing${report.entries.length === 1 ? "" : "s"} need review: ${parts.join(", ")}.`;
}
