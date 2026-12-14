/**
 * "Was this draft written about the listing as it is now?"
 *
 * A seller can have the draft open on a laptop while they edit the same listing
 * on a phone. Applying the older text then silently reverts the newer edit — the
 * classic lost update, and on a marketplace it can resurrect a price the seller
 * had already corrected.
 *
 * The fix is a precondition, not a merge: the draft response carries the
 * listing's `updatedAt`, and the write refuses if the row has moved. The seller
 * re-reads two paragraphs and taps again; nothing is thrown away.
 *
 * Timestamps are compared to the millisecond because that is what the column
 * stores. A tolerance would be a guess about clock skew between a browser and a
 * database that are not the same clock; comparing exact values is predictable,
 * and the failure mode (an unnecessary "review this again") is the safe one.
 */

export function draftIsStale(expectedUpdatedAt: unknown, actualUpdatedAt: unknown): boolean {
  const expected = toMillis(expectedUpdatedAt);
  const actual = toMillis(actualUpdatedAt);
  if (expected === null || actual === null) return true;
  return expected !== actual;
}

function toMillis(value: unknown): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const time = new Date(value).getTime();
    return Number.isFinite(time) ? time : null;
  }
  return null;
}
