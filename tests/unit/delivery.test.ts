import { describe, expect, it } from "vitest";
import { deliverySummary, payOnDeliveryLabel } from "~/modules/stores/delivery";

describe("deliverySummary", () => {
  it("says nothing when the vendor has said nothing", () => {
    // The ordinary case, and the one that matters: most shops will never fill
    // these in, and a line inventing a delivery promise on their behalf is
    // worse than a blank row.
    const summary = deliverySummary({
      deliversTo: null,
      deliveryFeeMinor: 250_000,
      deliveryEtaDays: 2,
      deliveryAreas: "Lekki",
    });
    expect(summary).toBeNull();
  });

  it("folds where, how much and how long into one line", () => {
    const summary = deliverySummary({
      deliversTo: "nationwide",
      deliveryFeeMinor: 250_000,
      deliveryEtaDays: 3,
      deliveryAreas: null,
    });
    expect(summary?.headline).toBe("Delivers nationwide · ₦2,500 · in 3 days");
  });

  it("keeps a free delivery free", () => {
    const summary = deliverySummary({
      deliversTo: "local",
      deliveryFeeMinor: 0,
      deliveryEtaDays: null,
      deliveryAreas: "Lekki, Ikoyi",
    });
    expect(summary?.headline).toBe("Local delivery · free");
    expect(summary?.areas).toBe("Lekki, Ikoyi");
  });

  it("shows a scope with no numbers rather than nothing", () => {
    // "Delivers nationwide" answers the question that decides whether the buyer
    // keeps looking, even with no fee and no ETA.
    const summary = deliverySummary({
      deliversTo: "nationwide",
      deliveryFeeMinor: null,
      deliveryEtaDays: null,
      deliveryAreas: null,
    });
    expect(summary?.headline).toBe("Delivers nationwide");
  });

  it("does not repeat 'nationwide' as an area", () => {
    const summary = deliverySummary({
      deliversTo: "nationwide",
      deliveryFeeMinor: null,
      deliveryEtaDays: null,
      deliveryAreas: "nationwide",
    });
    expect(summary?.areas).toBeNull();
  });

  it("names pickup as pickup, not as a delivery", () => {
    const summary = deliverySummary({
      deliversTo: "pickup",
      deliveryFeeMinor: 0,
      deliveryEtaDays: null,
      deliveryAreas: null,
    });
    // A zero fee on a pickup-only shop is not "free delivery" — there is no
    // delivery to be free.
    expect(summary?.headline).toBe("Pickup only · free");
    expect(summary?.scope).toBe("pickup");
  });

  it("ignores a nonsense ETA", () => {
    const summary = deliverySummary({
      deliversTo: "nationwide",
      deliveryFeeMinor: null,
      deliveryEtaDays: 0,
      deliveryAreas: null,
    });
    expect(summary?.headline).toBe("Delivers nationwide");
  });
});

/**
 * Pay on delivery (docs/jiji-feature-gap-analysis.md §2.5 #32).
 *
 * "Pay on delivery" is the phrase that reassures a Nigerian buyer more than any
 * other, and it is the question asked before almost anything else. It was
 * previously only free text inside `paymentTerms`, which nothing could filter
 * on, badge, or prefill into the chat message.
 *
 * The rule that matters is the empty case, and it is the same rule that governs
 * the delivery terms above: a shop that has not answered must not be published
 * as *refusing* payment on delivery.
 */
describe("payOnDeliveryLabel", () => {
  it("says nothing when the vendor has not said", () => {
    // The ordinary case, and the one that matters. Most shops will never fill
    // this in, and a line inventing a refusal on their behalf would be a
    // promise the platform is not entitled to make.
    expect(payOnDeliveryLabel(null)).toBeNull();
  });

  it("says yes when the vendor accepts it", () => {
    expect(payOnDeliveryLabel(true)).toBe("Pay on delivery available");
  });

  it("says no when the vendor refuses it", () => {
    expect(payOnDeliveryLabel(false)).toBe("Payment before delivery");
  });
});
