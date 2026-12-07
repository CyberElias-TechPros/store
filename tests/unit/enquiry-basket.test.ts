import { describe, expect, it } from "vitest";
import {
  addBasketItem,
  basketMessage,
  basketRequestSchema,
  type BasketItem,
} from "~/modules/enquiries/basket";
import { openingHoursSchema } from "~/modules/stores/hours";

const item = { slug: "bag", variant: null, title: "Bag", query: "" };

describe("enquiry lists", () => {
  it("bounds list size and quantity, grouping only matching options", () => {
    let rows: BasketItem[] = [];
    for (let i = 0; i < 120; i += 1) rows = addBasketItem(rows, item);
    expect(rows).toEqual([{ ...item, quantity: 99 }]);
    for (let i = 0; i < 15; i += 1) rows = addBasketItem(rows, { ...item, variant: `option-${i}` });
    expect(rows).toHaveLength(12);
    expect(basketRequestSchema.safeParse(rows).success).toBe(true);
    expect(basketRequestSchema.safeParse([rows[0], rows[0]]).success).toBe(false);
    expect(basketRequestSchema.safeParse([{ ...rows[0], quantity: 100 }]).success).toBe(false);
  });

  it("does not add amounts in different currencies or mislabel the estimate as a sale", () => {
    const row = {
      ...item,
      quantity: 2,
      url: "https://example.test/product/bag",
      priceMinor: 12300,
      currency: "NGN",
    };
    const url = "https://example.test/store/demo";
    expect(basketMessage([row], url)).toContain("Estimated subtotal: ₦246 (before delivery)");
    expect(basketMessage([row, { ...row, currency: "USD" }], url)).not.toContain("subtotal");
    expect(basketMessage([row], url)).toContain(
      "Please confirm stock, current prices and delivery.",
    );
  });
});

it("only accepts nonblank opening hours with a named time zone", () => {
  expect(
    openingHoursSchema.parse({ weekly: " Mon–Fri 09:00–17:00 ", timeZone: "Africa/Lagos" }),
  ).toEqual({
    weekly: "Mon–Fri 09:00–17:00",
    timeZone: "Africa/Lagos",
    exceptions: null,
  });
  for (const timeZone of ["Africa/Nowhere", "Lagos", "+01:00", ""]) {
    expect(openingHoursSchema.safeParse({ weekly: "9–5", timeZone }).success).toBe(false);
  }
  expect(openingHoursSchema.safeParse({ weekly: "  ", timeZone: "UTC" }).success).toBe(false);
});
