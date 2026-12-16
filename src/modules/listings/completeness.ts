/**
 * Listing completeness — the "why isn't this being found?" answer.
 *
 * A vendor who fills five fields instead of nine is not lazy; nobody told them
 * which five. This turns the listing form into a score with named gaps, so the
 * advice is specific ("add two more photos", "pick a category") rather than a
 * percentage with no next step.
 *
 * It is deliberately **advisory, not a gate**: publishing is already blocked
 * only by an empty description (`assertPublishable`), because a marketplace that
 * refuses a vendor's first listing is a marketplace that loses the vendor. The
 * score nudges; it does not police.
 *
 * Weights are ordered by what actually changes whether a listing is found and
 * believed, not by how easy each field is to fill: photos and description first,
 * then category and price clarity, then the kind-specific details a buyer
 * filters on. `maxScore` is the sum, so the number is always out of 100.
 */

export type ListingFacts = {
  name: string;
  description: string | null;
  imageCount: number;
  categoryId: string | null;
  priceMinor: number;
  priceType: string;
  kind: string;
  /** How many kind-specific attributes the vendor filled in. */
  attributeCount: number;
  videoKey?: string | null;
  moq?: number | null;
  wholesalePriceMinor?: number | null;
};

export type CompletenessIssue = {
  id: string;
  label: string;
  /** What to do, phrased as an action the vendor can take today. */
  fix: string;
  weight: number;
  done: boolean;
};

export type Completeness = {
  score: number;
  issues: CompletenessIssue[];
  /** The cheapest next win, or null when everything is done. */
  next: CompletenessIssue | null;
};

const MIN_DESCRIPTION = 120;

function factsToIssues(facts: ListingFacts): CompletenessIssue[] {
  const description = (facts.description ?? "").trim();
  return [
    {
      id: "photos",
      label: "At least 3 photos",
      fix: "Add two more — front, back and any fault.",
      weight: 25,
      done: facts.imageCount >= 3,
    },
    {
      id: "description",
      label: `Description of ${MIN_DESCRIPTION}+ characters`,
      fix: "Say what it is, what condition it is in, and what is included.",
      weight: 20,
      done: description.length >= MIN_DESCRIPTION,
    },
    {
      id: "category",
      label: "Filed in a category",
      fix: "Pick the closest category so it appears in filtered results.",
      weight: 15,
      done: Boolean(facts.categoryId),
    },
    {
      id: "price",
      label: "A clear price",
      fix:
        facts.priceType === "negotiable"
          ? "Add a starting figure — 'negotiable' with no number gets skipped."
          : "Set the price buyers will see.",
      weight: 15,
      done: facts.priceType !== "negotiable" && facts.priceMinor > 0,
    },
    {
      id: "attributes",
      label: "Kind details filled in",
      // Jobs, property and vehicles are filtered by these; goods mostly are not.
      fix:
        facts.kind === "goods"
          ? "Add brand, size or colour if they apply."
          : "Fill the details buyers filter by (bedrooms, mileage, salary…).",
      weight: 15,
      done: facts.attributeCount >= 2,
    },
    {
      id: "trade",
      label: "Trade offer (optional)",
      fix: "Selling in bulk? Add a minimum quantity and a wholesale price.",
      weight: 5,
      done: Boolean(facts.moq && facts.wholesalePriceMinor),
    },
    {
      id: "video",
      label: "Short video (optional)",
      fix: "A 10-second clip answers more questions than three photos.",
      weight: 5,
      done: Boolean(facts.videoKey),
    },
  ];
}

export function listingCompleteness(facts: ListingFacts): Completeness {
  const issues = factsToIssues(facts);
  const total = issues.reduce((sum, issue) => sum + issue.weight, 0);
  const earned = issues.reduce((sum, issue) => sum + (issue.done ? issue.weight : 0), 0);
  const score = total === 0 ? 0 : Math.round((earned / total) * 100);
  const next = issues.filter((issue) => !issue.done).sort((a, b) => b.weight - a.weight)[0] ?? null;
  return { score, issues, next };
}

/** One line for a card: "Complete · 100%" or "2 things missing · 72%". */
export function completenessLabel(result: Completeness): string {
  const missing = result.issues.filter((issue) => !issue.done).length;
  if (missing === 0) return "Complete";
  return `${missing} thing${missing === 1 ? "" : "s"} missing · ${result.score}%`;
}

/**
 * The fields a dashboard row actually has — `ProductListItem` shapes this way
 * (`listingType`, not `kind`; `images`, not a count; `attributes`, not a
 * count). It does not carry `videoKey`, `moq` or `wholesalePriceMinor`, so the
 * two optional trade-and-video issues are never answerable from the row.
 */
export type ListingFactsInput = {
  name: string;
  description: string | null;
  images: string[];
  priceMinor: number;
  priceType: string;
  listingType: string;
  attributes: Record<string, string>;
  categoryId: string | null;
};

export function listingFactsFrom(input: ListingFactsInput): ListingFacts {
  return {
    name: input.name,
    description: input.description,
    imageCount: input.images.length,
    categoryId: input.categoryId,
    priceMinor: input.priceMinor,
    priceType: input.priceType,
    kind: input.listingType,
    attributeCount: Object.keys(input.attributes).length,
  };
}

/** The issues that cost a listing real visibility, not optional extras. */
const SUBSTANTIVE_ISSUES = new Set(["photos", "description", "category", "price", "attributes"]);

/**
 * One line for the dashboard row: the cheapest *substantive* win, phrased as
 * "2 things missing · 72% — <the fix>".
 *
 * When only the optional trade and video issues remain the row says nothing
 * instead of nagging a one-off seller to add a wholesale price — the nudge is
 * advisory, and an optional miss is not a reason to keep the line busy. Null
 * means "structurally fine; fall back to the conversion hint."
 */
export function completenessHint(input: ListingFactsInput): string | null {
  const result = listingCompleteness(listingFactsFrom(input));
  if (result.next === null || !SUBSTANTIVE_ISSUES.has(result.next.id)) return null;
  return `${completenessLabel(result)} — ${result.next.fix}`;
}
