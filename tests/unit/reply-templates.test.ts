import { describe, expect, it } from "vitest";
import { applyTemplate, REPLY_TEMPLATES, replyViolatesFences } from "~/modules/enquiries/templates";

/**
 * The reply templates are canned seller-side WhatsApp text. The suite asserts
 * two things: that a block filled with the seller's own safe words passes the
 * platform's fences, and that a block that quietly becomes a platform promise
 * (refund, escrow, a delivery guarantee, free delivery, an SMS) does not.
 */
describe("seller reply templates", () => {
  const benign: Record<string, string> = {
    item: "the Ankara tote",
    delivery: "pickup in Port Harcourt, or I send it by GIG to Lagos for ₦3,500",
    payment: "transfer or cash on delivery",
    restock: "restocking early next month",
    similar: "the wax-print wrap in a similar print",
    price: "₦18,000 for two",
    bundle: "Buy two and I will knock ₦500 off the second.",
    name: "Mary",
  };

  it("has a copy-paste block for each common chat situation", () => {
    const ids = REPLY_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual([
      "stock-confirmation",
      "out-of-stock",
      "delivery-payment",
      "price-question",
      "after-delivery",
    ]);
  });

  it("passes every block's own placeholders, so nothing is left half-filled", () => {
    for (const template of REPLY_TEMPLATES) {
      const { text, open } = applyTemplate(template, benign);
      expect(open, template.id).toEqual([]);
      expect(text).not.toMatch(/\{\{/);
    }
  });

  it("keeps an unfilled slot visible instead of sending a blank", () => {
    const template = REPLY_TEMPLATES.find((t) => t.id === "out-of-stock")!;
    const { text, open } = applyTemplate(template, {});
    expect(open).toEqual(["item", "restock", "similar"]);
    expect(text).toContain("{{item}}");
  });

  it("lets the seller's own safe words through untouched", () => {
    for (const template of REPLY_TEMPLATES) {
      const { text } = applyTemplate(template, benign);
      expect(replyViolatesFences(text), template.id).toBe(false);
    }
  });

  it("catches a block that becomes a platform promise", () => {
    expect(replyViolatesFences("Your money is safe with us. We will refund you.")).toBe(true);
    expect(replyViolatesFences("We will deliver to you by Friday.")).toBe(true);
    expect(replyViolatesFences("Enjoy free delivery anywhere!")).toBe(true);
    expect(replyViolatesFences("We guarantee a refund within 7 days.")).toBe(true);
    expect(replyViolatesFences("I will text you the tracking.")).toBe(true);
  });

  it("does not mistake the seller's own logistics words for a platform promise", () => {
    // "I deliver to Lagos" is the seller's service; "we deliver" / "we will refund"
    // are the platform's. The seller's own word is allowed.
    expect(replyViolatesFences("I deliver to Lagos for ₦3,500.")).toBe(false);
    expect(replyViolatesFences("Cash on delivery is fine.")).toBe(false);
  });
});
