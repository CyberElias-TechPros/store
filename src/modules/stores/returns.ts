/**
 * A shop's return policy, in the one sentence a buyer needs before they pay.
 *
 * The vendor answers a single question — how many days do you take things
 * back? — and this turns the answer into words plus the shape Google's
 * merchant-listing markup wants. Three states, and the difference between the
 * first two is the whole point of the column:
 *
 *   null  never asked. Say nothing, and publish nothing.
 *   0     no returns. The sale is final once buyer and seller agree it.
 *   N     accepted within N days, by the seller, on their own terms.
 *
 * Bizz is not a party to the return: it never held the money and never saw the
 * parcel. The sentence says so, because a buyer reading "7-day returns" on a
 * marketplace page will otherwise assume the marketplace is the one honouring
 * it.
 */

export type ReturnsInput = { returnDays: number | null };

export type ReturnsSummary = {
  /** One line, present only when the vendor actually said something. */
  headline: string;
  /** The category Google's `MerchantReturnPolicy` needs, or null when silent. */
  category: "none" | "window" | null;
};

export function returnsSummary(input: ReturnsInput): ReturnsSummary | null {
  const days = input.returnDays;
  if (days === null || days === undefined) return null;
  if (days <= 0) {
    return {
      headline: "No returns — the sale is final once you agree it in the chat",
      category: "none",
    };
  }
  const window = days === 1 ? "1 day" : `${days} days`;
  return {
    headline: `Returns accepted by the shop within ${window} — agree the details in the chat`,
    category: "window",
  };
}

/** Choices the settings form offers. `null` is a real answer, not an empty one. */
export const RETURN_POLICY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Prefer not to say" },
  { value: "0", label: "No returns — sale is final" },
  { value: "1", label: "1 day" },
  { value: "3", label: "3 days" },
  { value: "7", label: "7 days" },
  { value: "14", label: "14 days" },
  { value: "30", label: "30 days" },
];

/** Parse the settings form's value into the column's three states. */
export function parseReturnDays(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 0 || value > 90) return null;
  return value;
}
