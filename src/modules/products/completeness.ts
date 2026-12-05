/**
 * Listing completeness — the product's answer to "will a buyer find this?".
 *
 * A marketplace lives or dies on whether a shopper can find what they want, and
 * a listing called "door" with no description is invisible: it cannot be
 * searched for, and a stranger reading the card learns nothing. The vendors on
 * this platform are small businesses who have never been taught how search
 * works, and rewriting their listings for them is not the answer — it puts words
 * in their mouth, invents specifications nobody measured, and does not scale to
 * the next hundred vendors.
 *
 * So the platform explains the cost instead of imposing a fix. This module is
 * the single definition of "incomplete" that both the web dashboard and the
 * Android app use, so the nudge cannot drift between the two. It is pure: no
 * database, no I/O, which is what makes it testable and what lets the mobile
 * list compute it from data it already fetches.
 */

/** The minimum a description has to be before it tells a buyer anything. */
export const MIN_DESCRIPTION_LENGTH = 40;

/**
 * Words that describe a category rather than a product. A listing whose entire
 * name is one of these is not a product anybody can search for: "aquarium" is
 * the shelf, not the fish tank.
 */
const GENERIC_NAMES = new Set([
  "aquarium",
  "bag",
  "bed",
  "bike",
  "book",
  "bottle",
  "box",
  "car",
  "chair",
  "cloth",
  "clothes",
  "cup",
  "curtain",
  "desk",
  "door",
  "dress",
  "electronics",
  "elevator",
  "fan",
  "food",
  "fridge",
  "furniture",
  "gadget",
  "generator",
  "item",
  "items",
  "jacket",
  "jug",
  "lamp",
  "laptop",
  "machine",
  "mirror",
  "phone",
  "product",
  "products",
  "rug",
  "sandal",
  "sandals",
  "service",
  "services",
  "shirt",
  "shoe",
  "shoes",
  "sofa",
  "table",
  "television",
  "tile",
  "tiles",
  "tool",
  "tools",
  "toy",
  "trouser",
  "trousers",
  "tv",
  "unit",
  "wallpaper",
  "watch",
]);

export type ListingIssue =
  /** The whole name is one generic word ("door", "aquarium"). */
  | "generic-name"
  /** No description at all. */
  | "missing-description"
  /** A description too short to answer a question a buyer would ask. */
  | "thin-description";

export type ListingInput = {
  name: string;
  description?: string | null;
};

/**
 * Everything wrong with a listing, worst first. Empty means it is fine — the
 * absence of issues is the only thing a caller should treat as "good".
 */
export function listingIssues(listing: ListingInput): ListingIssue[] {
  const issues: ListingIssue[] = [];
  const name = listing.name.trim();

  if (isGenericName(name)) issues.push("generic-name");

  const description = (listing.description ?? "").trim();
  if (description.length === 0) {
    issues.push("missing-description");
  } else if (description.length < MIN_DESCRIPTION_LENGTH) {
    issues.push("thin-description");
  }

  return issues;
}

/**
 * True when the entire name is a single generic word.
 *
 * Deliberately narrow: "Door" fails but "Wooden Door" and "Cedar Door Frame"
 * pass, because a name that includes a material, size or use is something a
 * person can search for. Trailing punctuation and plurals are folded so
 * "Doors!" is caught too.
 */
export function isGenericName(name: string): boolean {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  // Two or more words is a description, however plain: "Glass Door" is
  // searchable in a way that "Door" is not.
  if (words.length !== 1) return false;

  const word = words[0]!;
  return GENERIC_NAMES.has(word) || GENERIC_NAMES.has(pluralRoot(word));
}

function pluralRoot(word: string): string {
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("es") && word.length > 3) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
  return word;
}

/** A count sentence for a nudge, e.g. "2 of 7 listings need attention". */
export function completenessHeadline(total: number, incomplete: number): string | null {
  if (incomplete === 0) return null;
  return `${incomplete} of ${total} ${total === 1 ? "listing needs" : "listings need"} attention`;
}

/**
 * The single most useful thing to tell a vendor about one listing.
 *
 * Ordered by how much it costs them, not by how easy it is to fix: a generic
 * name makes the listing unfindable, so it is said first.
 */
export function primaryHint(listing: ListingInput): string | null {
  const issues = listingIssues(listing);
  if (issues.length === 0) return null;

  if (issues.includes("generic-name")) {
    return "Buyers cannot search for a category. Say what it is, what it is made of, or its size.";
  }
  return "Add a description — size, material, and what is included.";
}
