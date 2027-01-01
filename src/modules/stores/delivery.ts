/**
 * How a shop delivers, in the one sentence a buyer needs before they chat.
 *
 * The vendor answers three things — where, how much, how long — and this turns
 * them into words. It is pure and separate from the store page so the same
 * sentence appears on the storefront, in the app, and in a search result,
 * without three copies of the grammar.
 *
 * The rule that matters is the empty case. Most stores will never fill these
 * in, and a store that has not said anything must say nothing: "Delivery: ask"
 * on every shop would be noise, and a default fee of ₦0 would be a promise the
 * vendor never made.
 */

export type DeliveryScope = "nationwide" | "local" | "pickup";

export type DeliveryInput = {
  deliversTo: DeliveryScope | null;
  deliveryFeeMinor: number | null;
  deliveryEtaDays: number | null;
  deliveryAreas: string | null;
};

export type DeliverySummary = {
  /** One line, always present when the vendor said anything at all. */
  headline: string;
  /** The places, when the vendor narrowed it. Null for nationwide/pickup. */
  areas: string | null;
  /** Null when no scope was chosen — the store simply has no delivery line. */
  scope: DeliveryScope | null;
};

const SCOPE_LABEL: Record<DeliveryScope, string> = {
  nationwide: "Delivers nationwide",
  local: "Local delivery",
  pickup: "Pickup only",
};

/**
 * The delivery line, or null when the vendor has said nothing.
 *
 * Fee and ETA are folded in when present, in the order a buyer reads them:
 * where, how much, how long. Any one of them alone is still worth showing —
 * "Delivers nationwide" with no fee beats a blank row, because it answers the
 * question that decides whether the buyer keeps looking.
 */
export function deliverySummary(input: DeliveryInput, currency = "NGN"): DeliverySummary | null {
  if (!input.deliversTo) return null;

  const parts = [SCOPE_LABEL[input.deliversTo]];
  if (input.deliveryFeeMinor !== null && input.deliveryFeeMinor >= 0) {
    parts.push(
      input.deliveryFeeMinor === 0 ? "free" : formatAmount(input.deliveryFeeMinor, currency),
    );
  }
  if (input.deliveryEtaDays !== null && input.deliveryEtaDays > 0) {
    parts.push(
      input.deliveryEtaDays === 1 ? "same day to 1 day" : `in ${input.deliveryEtaDays} days`,
    );
  }

  return {
    headline: parts.join(" · "),
    // Only meaningful when the vendor narrowed the area. "Areas: nationwide"
    // would be a sentence arguing with itself.
    areas: input.deliversTo === "local" ? input.deliveryAreas?.trim() || null : null,
    scope: input.deliversTo,
  };
}

/** A whole amount of minor units as a plain money string. Kept local so this
 *  module stays dependency-free; the display path uses `formatMoney`. */
function formatAmount(minor: number, currency: string): string {
  const symbol = currency === "NGN" ? "₦" : "";
  return `${symbol}${(minor / 100).toLocaleString("en-NG")}`;
}

export const DELIVERY_SCOPE_OPTIONS: ReadonlyArray<{ value: DeliveryScope; label: string }> = [
  { value: "nationwide", label: "Nationwide" },
  { value: "local", label: "My city / nearby" },
  { value: "pickup", label: "Pickup only" },
];

/**
 * The pay-on-delivery line, or null when the vendor has not said.
 *
 * "Pay on delivery" is the phrase that reassures a Nigerian buyer more than any
 * other, and it is the question asked before almost anything else. It was
 * previously only free text inside `paymentTerms` — which the storefront renders
 * but nothing can filter on, badge, or prefill into the chat message.
 *
 * Three states, and the empty one is the important one: `null` means the vendor
 * has not answered, and it must render nothing. A shop that never filled the
 * field in must not be published as *refusing* payment on delivery — the same
 * rule that governs the structured delivery fields above, and the same rule
 * AGENTS.md §4 applies to `shippingDetails`: publish only what the seller
 * declared.
 */
export function payOnDeliveryLabel(payOnDelivery: boolean | null): string | null {
  if (payOnDelivery === null) return null;
  return payOnDelivery ? "Pay on delivery available" : "Payment before delivery";
}
