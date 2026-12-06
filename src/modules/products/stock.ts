/**
 * Stock quantity and sale pricing — the rules, in one place.
 *
 * Both features are small but each has a trap that only shows up in
 * production, so the rules live here as pure functions with tests rather than
 * being spelled out again in the form, the API route, the card and the app.
 */

/** Below this many left, a listing says so ("Only 3 left"). */
export const LOW_STOCK_THRESHOLD = 5;

export type StockState = {
  /** The vendor's availability toggle. Still the source of truth. */
  stockStatus: "in_stock" | "out_of_stock";
  /** NULL when the vendor is not counting. */
  stockQuantity: number | null;
};

/**
 * Write a status and a quantity together, refusing the combinations that
 * cannot both be true.
 *
 * The trap: a vendor sets "Out of stock" and a quantity of 10 (they meant
 * "when it comes back"). Or sets "In stock" with a quantity of 0. Either way
 * the listing publishes something a buyer will act on and be wrong about.
 * Resolving it here — rather than trusting whichever field arrived last —
 * means the same answer on the web form, the API, and the app.
 *
 * Returns the corrected pair. Never throws: a caller has already validated
 * types, and a listing that disagrees with itself should be fixed, not
 * rejected with an error the vendor cannot act on.
 */
export function applyStock(input: {
  stockStatus?: "in_stock" | "out_of_stock" | null;
  stockQuantity?: number | null;
}): StockState {
  const quantity =
    input.stockQuantity === undefined || input.stockQuantity === null
      ? null
      : Math.max(0, Math.trunc(input.stockQuantity));
  let status = input.stockStatus ?? null;

  // A counted zero is sold out, whatever the toggle said.
  if (quantity === 0) {
    return { stockStatus: "out_of_stock", stockQuantity: 0 };
  }

  // No status given: infer it. A counted positive quantity is in stock; an
  // uncounted listing keeps the previous default of "in stock".
  if (status === null) {
    status = quantity === null || quantity > 0 ? "in_stock" : "out_of_stock";
  }

  // "In stock" with a quantity of zero is the contradiction above; it has
  // already returned. Everything else is consistent.
  return { stockStatus: status, stockQuantity: quantity };
}

export type StockBadge = {
  /** What to show beside the price. Always says something — "In stock", "Sold",
   *  or the count — because an availability slot that is sometimes blank reads
   *  as a rendering bug. */
  label: string;
  /** Drives colour: low stock is a warning, sold out is final. */
  tone: "in_stock" | "low" | "out";
};

/**
 * The buyer-facing badge for a listing.
 *
 * A counted listing under the threshold says the number — that is the whole
 * point of counting. An uncounted listing says nothing beyond the ordinary
 * "In stock", because inventing urgency ("Only 3 left!" on a listing nobody
 * counted) is a lie and a dark pattern.
 */
export function stockBadge(
  state: StockState,
  opts: { availableLabel: string; unavailableLabel: string },
): StockBadge {
  if (state.stockStatus === "out_of_stock") {
    return { label: opts.unavailableLabel, tone: "out" };
  }
  if (state.stockQuantity !== null && state.stockQuantity <= LOW_STOCK_THRESHOLD) {
    const n = state.stockQuantity;
    return { label: n === 1 ? "Only 1 left" : `Only ${n} left`, tone: "low" };
  }
  return { label: opts.availableLabel, tone: "in_stock" };
}

/**
 * Should the chat button still be offered?
 *
 * Sold out is not the same as gone: the listing stays up, keeps its search
 * ranking and its reviews, and the buyer is offered "Ask about restock"
 * instead of "Chat to buy" — which is what `kindCopy().unavailableCta`
 * already says. This exists so the decision is made once, not re-derived in
 * three templates.
 */
export function canEnquire(state: StockState): { allowed: boolean; restockOnly: boolean } {
  if (state.stockStatus === "out_of_stock" || state.stockQuantity === 0) {
    return { allowed: true, restockOnly: true };
  }
  return { allowed: true, restockOnly: false };
}

/* ── sale pricing ─────────────────────────────────────────────────────────── */

export type SalePricing = {
  priceMinor: number;
  compareAtPriceMinor: number | null;
  currency: string;
  priceType?: string | null;
};

export type SaleDisplay = {
  /** The price to show as the price. */
  priceMinor: number;
  /** The struck-through original, or null when there is no honest sale. */
  wasMinor: number | null;
  /** Whole-percent discount, or null. 20 means "-20%". */
  percentOff: number | null;
};

/**
 * Work out whether a listing is genuinely on sale.
 *
 * The trap: a vendor edits the price up without touching the "was" price, and
 * the page advertises a discount that is really an increase. A "was" price is
 * only a sale when it is strictly greater than the price — anything else is
 * stale data and is ignored rather than rendered as nonsense.
 *
 * Percentage is floored, never rounded up: "20%" on a real 19.6% discount is a
 * claim a shopper can check.
 */
export function saleDisplay(input: SalePricing): SaleDisplay {
  const price = Math.max(0, Math.trunc(input.priceMinor));
  const was = input.compareAtPriceMinor;

  // A "from" or "negotiable" listing has no single price to discount.
  const discountable =
    input.priceType === undefined || input.priceType === null || input.priceType === "fixed";
  if (!discountable || was === null || was === undefined || !(was > price) || price <= 0) {
    return { priceMinor: price, wasMinor: null, percentOff: null };
  }

  const percentOff = Math.floor(((was - price) / was) * 100);
  // A sub-1% "sale" is noise, and a 0% badge is worse than none.
  if (percentOff < 1) return { priceMinor: price, wasMinor: null, percentOff: null };

  return { priceMinor: price, wasMinor: was, percentOff };
}

/**
 * Validate a compare-at price at write time, so the database never holds the
 * contradiction in the first place. Returns the value to store.
 */
export function normalizeCompareAt(
  priceMinor: number,
  compareAt: number | null | undefined,
): number | null {
  if (compareAt === null || compareAt === undefined) return null;
  const was = Math.trunc(compareAt);
  if (!(was > priceMinor) || was <= 0) return null;
  return was;
}
