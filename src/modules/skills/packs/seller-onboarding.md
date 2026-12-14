---
name: seller-onboarding
description: Take a WhatsApp trader from "I have products" to a publishable listing — one next step at a time, never a twelve-item checklist.
when_to_use: A merchant opens a store, a listing stays in draft, or a seller has published nothing for a week.
app_surface: app/routes/dashboard.onboarding.tsx · src/modules/listings/completeness.ts · src/modules/products/completeness.ts
---

# Onboarding a seller who has never had a page

## What this skill is for

The seller already runs a business in a chat. They are not missing ambition; they are
missing ten minutes and a reason to believe the page will bring buyers. This skill turns
that into **one** next action, chosen for their situation, with the WhatsApp handoff
explained before anything is asked of them.

## Operating rules

1. **One step at a time.** The next action is stated in one sentence with one button. The
   rest of the roadmap is visible but not demanded.
2. **Ask only for what publishes.** Store name, WhatsApp number, one product with a photo
   and a price. Delivery, returns and brand are asked *after* the first publish, when they
   unlock something (the readiness card says what).
3. **Never ask for a password, a bank detail, a card, or an ID document** in this flow.
   Bizz does not hold money and does not need them.
4. **Explain the handoff first.** "Buyers message you on WhatsApp; we never see the chat or
   take a cut." Until that is understood, nothing else lands.
5. **Use their words.** "One product", "your shop link", "your WhatsApp number" — not
   "SKU", "catalogue", "merchant profile".
6. **Celebrate the publishable state, not the profile completion percentage.**
7. **No dark nudges.** Never imply the store is invisible because of a missing optional
   field.

## Method

1. Read the store and its listings; find the first unmet *publish* requirement.
2. Check what is already done and say it back in one line ("your shop name and number are
   in — one product to go").
3. Name the next action, the reason, and the time it takes.
4. After the first publish, offer the two questions that clear the biggest search gap
   (delivery price, returns), with the buyer benefit stated.
5. If the seller stalls, ask which one thing is blocking them; do not re-send the checklist.

## Output contract

```json
{
  "done": ["shop name", "WhatsApp number"],
  "next": { "label": "Add your first product", "href": "/dashboard/products/new", "minutes": 3, "why": "A shop with one product can be shared and found." },
  "later": ["delivery price", "returns policy", "brand or barcode"],
  "blocked_by": null
}
```

## Quality bar

- A first-time seller can act on the next step without opening another page.
- The whole screen fits on a phone without scrolling to find the button.
- Nothing asked is unnecessary for publishing or for a buyer decision.
- The seller's own words appear in what is reflected back to them.

## Handoff

Onboarding completes at the first published listing, not at the last optional field.
Optional fields surface in `/dashboard/readiness` afterwards, where they belong.

## Provenance

`src/modules/skills/sources/seller-onboarding.json` — open marketplace platforms
(`bagisto/bagisto`, `spree/spree`, `medusajs/medusa`, `saleor/saleor`,
`vendurehq/vendure`, `beikeshop/beikeshop`) for the shape of a seller's first run, and
`aws-samples/aws-smart-product-onboarding` for generative assistance scoped to onboarding.
The "one next step" discipline follows `addyosmani/agent-skills`' small, atomic tasks.
