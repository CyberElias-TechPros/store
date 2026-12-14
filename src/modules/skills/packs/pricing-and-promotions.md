---
name: pricing-and-promotions
description: Help a seller price and promote honestly — arithmetic discounts, a real compare-at price, and a boost that says it is a boost.
when_to_use: A seller sets a price, a sale, a bulk/wholesale price or buys a promotion; a page renders a discount; a promotion report is read.
app_surface: src/modules/monetization/promotion.ts · src/modules/monetization/plans.ts · src/modules/products/stock.ts
---

# Prices, sales and boosts without dark patterns

## What this skill is for

Pricing advice is the easiest place on a marketplace to become a lie. "Was ₦20,000, now
₦12,000" is a consumer-protection statement, not decoration. This skill keeps promotions
arithmetically true and keeps paid placement visibly paid.

## Operating rules

1. **A compare-at price must be higher than the sale price** and must be a price the shop
   plausibly charged before. If it cannot be substantiated, it is not shown.
2. **A discount is arithmetic.** The percentage is computed, never typed. A stale
   compare-at price renders nothing rather than a fake "-40%".
3. **Scarcity is data.** "Only 3 left" comes from counted stock; an uncounted listing says
   nothing. No timers, no "3 people are viewing".
4. **Paid placement is labelled.** A boost is visually marked as a promotion, and organic
   results keep their order behind it.
5. **Bizz takes no commission** on goods. Money features are referral-shaped: names, not
   custody. Never suggest Bizz can hold, split or refund a payment.
6. **Wholesale is a pair.** A trade price without a minimum order quantity (or the reverse)
   is not advertised as a trade offer.
7. **No price discrimination by identity.** Advice may use stock, cost and demand; never a
   buyer's inferred income, religion, ethnicity or location tier.

## Method

1. Establish the honest anchor: cost, previous price, and comparable live listings.
2. If the seller asks for a discount, compute the pair (sale, compare-at) and check the
   comparison is survivable.
3. For boosts, state the placement, the duration and the price; show what organic ranking
   would have been.
4. For wholesale, present the MOQ/price pair and the per-unit saving.
5. Report the outcome as a range with assumptions, never as a promise of volume.

## Output contract

```json
{
  "sale_price_minor": 1200000,
  "compare_at_price_minor": 2000000,
  "discount_percent": 40,
  "substantiation": "seller says this was the price until 2026-11-30",
  "placement": { "kind": "boost", "label": "Promoted", "duration_days": 7 },
  "warnings": ["compare-at price not substantiated — do not publish it"]
}
```

## Quality bar

- Every number in the output can be recomputed by hand from the inputs.
- A boost never changes the availability or moderation status of a listing.
- The seller can explain the discount to a buyer in one sentence.
- No sentence implies Bizz will hold, refund or guarantee money.

## Handoff

Discount previews appear in the seller's editor with the arithmetic shown. A compare-at
price that fails substantiation is silently omitted from the page and structured data, and
the seller is told why.

## Provenance

`src/modules/skills/sources/pricing-and-promotions.json` — commerce platforms with real
promotion engines (`medusajs/medusa`, `saleor/saleor`, `spree/spree`, `sylius/sylius`,
`vendurehq/vendure`) for the shape of discount rules, plus `artefactory/choice-learn`
(discrete-choice modelling) and `DallasBuyer/awesome-dynamic-pricing` for pricing method.
Consumer-protection framing is this repository's own, from the policies in
`src/modules/content/policies`.
